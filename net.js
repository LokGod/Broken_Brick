(() => {
  'use strict';

  const PEER_PREFIX = 'broken-brick-vs-';
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];

  function generateRoomCode(length = 4) {
    let out = '';
    for (let i = 0; i < length; i++) {
      out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    return out;
  }

  function sanitizeCode(raw) {
    return String(raw || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
  }

  function buildInviteUrl(code) {
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    url.hash = '';
    return url.toString();
  }

  /**
   * Decoupled transport layer (currently WebRTC via PeerJS).
   * Exposes a minimal event/message interface so swapping to a
   * WebSocket relay server later only requires replacing this file.
   */
  class NetTransport {
    constructor() {
      this.peer = null;
      this.conn = null;
      this.role = null; // 'host' | 'guest' | null
      this.code = null;
      this.listeners = new Map();
      this.connected = false;
      this.destroyed = false;
    }

    on(event, handler) {
      if (!this.listeners.has(event)) {
        this.listeners.set(event, new Set());
      }
      this.listeners.get(event).add(handler);
      return () => this.listeners.get(event)?.delete(handler);
    }

    emit(event, data) {
      const set = this.listeners.get(event);
      if (!set) return;
      for (const fn of set) {
        try {
          fn(data);
        } catch (err) {
          console.error('[NetTransport] listener error:', err);
        }
      }
    }

    isAvailable() {
      return typeof window.Peer === 'function';
    }

    isHost() {
      return this.role === 'host';
    }

    isConnected() {
      return Boolean(this.connected && this.conn && this.conn.open);
    }

    getCode() {
      return this.code;
    }

    getInviteUrl() {
      return this.code ? buildInviteUrl(this.code) : '';
    }

    _makePeer(id) {
      return new window.Peer(id, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
    }

    _bindConnection(conn) {
      if (this.conn && this.conn !== conn) {
        try {
          this.conn.close();
        } catch (_) {}
      }
      this.conn = conn;

      conn.on('open', () => {
        this.connected = true;
        this.emit('status', 'connected');
        this.emit('open', { role: this.role, code: this.code });
      });

      conn.on('data', (raw) => {
        if (!raw || typeof raw !== 'object' || !raw.type) return;
        this.emit('message', raw);
      });

      conn.on('close', () => {
        const wasConnected = this.connected;
        this.connected = false;
        this.conn = null;
        if (wasConnected) {
          this.emit('status', 'closed');
          this.emit('close', { reason: 'opponent_left' });
        }
      });

      conn.on('error', (err) => {
        this.emit('error', {
          code: err?.type || 'conn_error',
          message: '연결 중 오류가 발생했습니다. 네트워크 상태를 확인해 주세요.',
          raw: err,
        });
      });
    }

    async createRoom(customCode = null, retryLeft = 3) {
      if (!this.isAvailable()) {
        throw new Error('PeerJS 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.');
      }

      this.disconnect({ silent: true });
      this.destroyed = false;
      this.role = 'host';

      const code = sanitizeCode(customCode) || generateRoomCode(4);
      const peerId = `${PEER_PREFIX}${code}`;

      return new Promise((resolve, reject) => {
        let settled = false;
        let peer;

        try {
          peer = this._makePeer(peerId);
        } catch (err) {
          reject(err);
          return;
        }

        this.peer = peer;
        this.emit('status', 'creating');

        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          this.disconnect({ silent: true });
          reject(new Error('방 생성 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.'));
        }, 12000);

        peer.on('open', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.code = code;
          this.emit('status', 'waiting');
          resolve({ code, inviteUrl: buildInviteUrl(code) });
        });

        peer.on('connection', (conn) => {
          // Only allow one opponent at a time
          if (this.isConnected()) {
            conn.on('open', () => {
              conn.send({ type: 'roomFull', payload: {} });
              setTimeout(() => conn.close(), 120);
            });
            return;
          }
          this._bindConnection(conn);
        });

        peer.on('error', (err) => {
          if (err?.type === 'unavailable-id' && !settled && retryLeft > 0) {
            settled = true;
            clearTimeout(timer);
            try { peer.destroy(); } catch (_) {}
            this.createRoom(null, retryLeft - 1).then(resolve, reject);
            return;
          }

          const message =
            err?.type === 'unavailable-id'
              ? '이미 사용 중인 방 코드입니다. 다시 시도해 주세요.'
              : err?.type === 'network'
              ? '네트워크 오류가 발생했습니다. 인터넷 연결을 확인해 주세요.'
              : '서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.';

          if (!settled) {
            settled = true;
            clearTimeout(timer);
            this.disconnect({ silent: true });
            reject(new Error(message));
          } else {
            this.emit('error', { code: err?.type || 'peer_error', message, raw: err });
          }
        });
      });
    }

    async joinRoom(rawCode) {
      if (!this.isAvailable()) {
        throw new Error('PeerJS 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.');
      }

      const code = sanitizeCode(rawCode);
      if (code.length < 4) {
        throw new Error('방 코드 4자리를 정확히 입력해 주세요.');
      }

      this.disconnect({ silent: true });
      this.destroyed = false;
      this.role = 'guest';
      this.code = code;

      return new Promise((resolve, reject) => {
        let settled = false;
        let peer;

        try {
          peer = this._makePeer();
        } catch (err) {
          reject(err);
          return;
        }

        this.peer = peer;
        this.emit('status', 'connecting');

        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          this.disconnect({ silent: true });
          reject(new Error('상대방 방에 연결하지 못했습니다. 방 코드와 네트워크 상태를 확인해 주세요.'));
        }, 16000);

        peer.on('open', () => {
          const targetId = `${PEER_PREFIX}${code}`;
          const conn = peer.connect(targetId, { reliable: true, serialization: 'json' });
          this._bindConnection(conn);

          conn.on('open', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({ code });
          });

          conn.on('error', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            this.disconnect({ silent: true });
            reject(new Error('상대방과 P2P 연결에 실패했습니다. (방화벽 또는 공유기 환경 확인)'));
          });
        });

        peer.on('error', (err) => {
          const message =
            err?.type === 'peer-unavailable'
              ? `방 코드(${code})를 찾을 수 없습니다. 코드를 다시 확인해 주세요.`
              : err?.type === 'network'
              ? '네트워크 오류가 발생했습니다. 인터넷 연결을 확인해 주세요.'
              : '연결에 실패했습니다. 잠시 후 다시 시도해 주세요.';

          if (!settled) {
            settled = true;
            clearTimeout(timer);
            this.disconnect({ silent: true });
            reject(new Error(message));
          } else {
            this.emit('error', { code: err?.type || 'peer_error', message, raw: err });
          }
        });
      });
    }

    send(type, payload = {}) {
      if (!this.isConnected()) return false;
      try {
        this.conn.send({ type, payload, ts: Date.now() });
        return true;
      } catch (err) {
        console.warn('[NetTransport] send failed:', err);
        return false;
      }
    }

    disconnect({ silent = false } = {}) {
      this.destroyed = true;
      const wasConnected = this.connected;
      this.connected = false;

      if (this.conn) {
        try { this.conn.close(); } catch (_) {}
        this.conn = null;
      }
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
        this.peer = null;
      }

      this.role = null;
      this.code = null;

      if (!silent && wasConnected) {
        this.emit('status', 'closed');
        this.emit('close', { reason: 'local_disconnect' });
      }
    }
  }

  window.NetTransport = NetTransport;
  window.BrokenBrickNetUtils = { sanitizeCode, buildInviteUrl, generateRoomCode };
})();
