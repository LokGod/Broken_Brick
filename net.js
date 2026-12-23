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
   * Decoupled transport layer (WebRTC via PeerJS, Star Topology).
   * - Host maintains up to `maxPeers` (3) guest connections (total 4 players).
   * - Guest maintains 1 connection to Host.
   * Exposes a minimal message/event interface so swapping to a
   * WebSocket relay server later only requires replacing this file.
   */
  class NetTransport {
    constructor({ maxPlayers = 4 } = {}) {
      this.maxPlayers = maxPlayers;
      this.maxPeers = Math.max(1, maxPlayers - 1);
      this.peer = null;
      this.conns = new Map(); // peerId -> DataConnection (host: many, guest: single host conn)
      this.pendingPeers = new Set();
      this.role = null; // 'host' | 'guest' | null
      this.code = null;
      this.hostPeerId = null;
      this.listeners = new Map();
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
      for (const conn of this.conns.values()) {
        if (conn && conn.open) return true;
      }
      return false;
    }

    getPeerCount() {
      let count = 0;
      for (const conn of this.conns.values()) {
        if (conn && conn.open) count += 1;
      }
      return count;
    }

    getPeerIds() {
      const list = [];
      for (const [id, conn] of this.conns.entries()) {
        if (conn && conn.open) list.push(id);
      }
      return list;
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
      const peerId = conn.peer;

      // Replace stale connection with same peerId if any
      const prev = this.conns.get(peerId);
      if (prev && prev !== conn) {
        try { prev.close(); } catch (_) {}
      }
      this.conns.set(peerId, conn);

      let opened = false;

      conn.on('open', () => {
        opened = true;
        this.emit('status', 'connected');
        this.emit('open', {
          role: this.role,
          code: this.code,
          peerId,
          count: this.getPeerCount(),
        });
      });

      conn.on('data', (raw) => {
        if (!raw || typeof raw !== 'object' || !raw.type) return;
        this.emit('message', {
          type: raw.type,
          payload: raw.payload || {},
          from: peerId,
          ts: raw.ts || Date.now(),
        });
      });

      conn.on('close', () => {
        if (this.conns.get(peerId) !== conn) return;
        this.conns.delete(peerId);
        if (opened) {
          this.emit('status', this.isConnected() ? 'connected' : 'closed');
          this.emit('close', {
            reason: this.isHost() ? 'guest_left' : 'host_left',
            peerId,
            count: this.getPeerCount(),
          });
        }
      });

      conn.on('error', (err) => {
        this.emit('error', {
          code: err?.type || 'conn_error',
          message: '연결 중 오류가 발생했습니다. 네트워크 상태를 확인해 주세요.',
          peerId,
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
          this.hostPeerId = peerId;
          this.emit('status', 'waiting');
          resolve({ code, inviteUrl: buildInviteUrl(code) });
        });

        peer.on('connection', (conn) => {
          // Enforce maxPlayers (host + maxPeers guests)
          if (this.getPeerCount() + this.pendingPeers.size >= this.maxPeers) {
            conn.on('open', () => {
              try {
                conn.send({ type: 'roomFull', payload: { maxPlayers: this.maxPlayers } });
              } catch (_) {}
              setTimeout(() => {
                try { conn.close(); } catch (_) {}
              }, 140);
            });
            return;
          }
          this.pendingPeers.add(conn.peer);
          const releasePending = () => this.pendingPeers.delete(conn.peer);
          conn.on('open', releasePending);
          conn.on('close', releasePending);
          conn.on('error', releasePending);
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
          this.hostPeerId = targetId;
          const conn = peer.connect(targetId, { reliable: true, serialization: 'json' });
          this._bindConnection(conn);

          conn.on('open', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({ code, peerId: targetId });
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

    sendTo(peerId, type, payload = {}) {
      const conn = this.conns.get(peerId);
      if (!conn || !conn.open) return false;
      try {
        conn.send({ type, payload, ts: Date.now() });
        return true;
      } catch (err) {
        console.warn('[NetTransport] sendTo failed:', err);
        return false;
      }
    }

    broadcast(type, payload = {}, excludePeerId = null) {
      let sent = 0;
      for (const [peerId, conn] of this.conns.entries()) {
        if (peerId === excludePeerId) continue;
        if (!conn || !conn.open) continue;
        try {
          conn.send({ type, payload, ts: Date.now() });
          sent += 1;
        } catch (err) {
          console.warn('[NetTransport] broadcast failed:', err);
        }
      }
      return sent;
    }

    // Guest sends to host; Host broadcasts to all guests.
    send(type, payload = {}) {
      if (this.isHost()) {
        return this.broadcast(type, payload) > 0;
      }
      return this.sendTo(this.hostPeerId, type, payload);
    }

    disconnect({ silent = false } = {}) {
      this.destroyed = true;
      const hadConns = this.isConnected();

      for (const conn of this.conns.values()) {
        try { conn.close(); } catch (_) {}
      }
      this.conns.clear();
      this.pendingPeers.clear();

      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
        this.peer = null;
      }

      this.role = null;
      this.code = null;
      this.hostPeerId = null;

      if (!silent && hadConns) {
        this.emit('status', 'closed');
        this.emit('close', { reason: 'local_disconnect', count: 0 });
      }
    }
  }

  window.NetTransport = NetTransport;
  window.BrokenBrickNetUtils = { sanitizeCode, buildInviteUrl, generateRoomCode };
})();
