(() => {
  'use strict';

  const SOLO_TOTAL_STAGES = 10;
  const WORLD_W = 800;
  const WORLD_H = 580;
  const BEST_KEY = 'broken_brick_best_score_v1';
  const NICK_KEY = 'broken_brick_nickname_v1';

  const BRICK_COLS = 10;
  const BRICK_GAP = 6;
  const BRICK_SIDE = 34;
  const BRICK_TOP = 58;
  const BRICK_H = 22;
  const BRICK_W = (WORLD_W - BRICK_SIDE * 2 - BRICK_GAP * (BRICK_COLS - 1)) / BRICK_COLS;

  const PADDLE_Y = WORLD_H - 36;
  const PADDLE_H = 14;
  const BASE_PADDLE_W = 114;
  const BALL_R = 7.5;
  const TIME_SPEED_INCREASE_INTERVAL = 15;
  const TIME_SPEED_INCREASE_STEP = 0.05;
  const MAX_TIME_SPEED_MULTIPLIER = 1.4;

  const MAX_SAFE_BRICK_BOTTOM = PADDLE_Y - 118;

  const PALETTES = [
    ['#38bdf8', '#818cf8', '#f472b6', '#fb923c', '#facc15'],
    ['#2dd4bf', '#38bdf8', '#a78bfa', '#f472b6', '#fb7185'],
    ['#4ade80', '#22d3ee', '#60a5fa', '#c084fc', '#fb923c'],
    ['#facc15', '#fb923c', '#fb7185', '#f472b6', '#a78bfa'],
    ['#67e8f9', '#818cf8', '#e879f9', '#fda4af', '#fde047'],
  ];

  const POWERUP_TYPES = [
    { id: 'wide', label: '확장', short: 'W', color: '#34d399', weight: 30 },
    { id: 'multi', label: '멀티볼', short: 'M', color: '#38bdf8', weight: 28 },
    { id: 'slow', label: '느리게', short: 'S', color: '#a78bfa', weight: 18 },
    { id: 'pierce', label: '관통', short: 'P', color: '#fb923c', weight: 14 },
    { id: 'life', label: '+1 생명', short: '♥', color: '#fb7185', weight: 10 },
  ];

  const ATTACK_TYPES = [
    { kind: 'addRow', label: '벽돌 +1줄' },
    { kind: 'shrink', label: '패들 축소' },
    { kind: 'speedUp', label: '공 가속' },
  ];

  // Seeded PRNG (mulberry32) so both players receive identical random maps
  function createRng(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeRandomSeed() {
    if (window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return buf[0] || 1;
    }
    return Math.floor(Math.random() * 0xffffffff) || 1;
  }

  // DOM elements
  const app = document.getElementById('app');
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const hudStage = document.getElementById('hud-stage');
  const hudScore = document.getElementById('hud-score');
  const hudBestLabel = document.getElementById('hud-best-label');
  const hudBest = document.getElementById('hud-best');
  const hudModeItem = document.getElementById('hud-mode-item');
  const hudModeBadge = document.getElementById('hud-mode-badge');
  const hudBallSpeed = document.getElementById('hud-ball-speed');
  const hudPlayTime = document.getElementById('hud-play-time');
  const hudLives = document.getElementById('hud-lives');
  const stageDots = document.getElementById('stage-dots');
  const statusPills = document.getElementById('status-pills');
  const attackAlert = document.getElementById('attack-alert');

  const overlay = document.getElementById('overlay');
  const overlayCard = document.getElementById('overlay-card');
  const overlayKicker = document.getElementById('overlay-kicker');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayDesc = document.getElementById('overlay-desc');
  const statusBallSpeed = document.getElementById('status-ball-speed');
  const statusPlayTime = document.getElementById('status-play-time');
  const overlayStats = document.getElementById('overlay-stats');
  const overlayLegend = document.getElementById('overlay-legend');
  const btnPrimary = document.getElementById('btn-primary');
  const btnVsOpen = document.getElementById('btn-vs-open');
  const btnSecondary = document.getElementById('btn-secondary');

  const btnReroll = document.getElementById('btn-reroll');
  const btnSound = document.getElementById('btn-sound');
  const btnPause = document.getElementById('btn-pause');
  const btnHome = document.getElementById('btn-home');

  // Lobby DOM
  const lobbyOverlay = document.getElementById('lobby-overlay');
  const btnLobbyClose = document.getElementById('btn-lobby-close');
  const inputNickname = document.getElementById('input-nickname');
  const lobbyMain = document.getElementById('lobby-main');
  const lobbyRoom = document.getElementById('lobby-room');
  const ruleGroup = document.getElementById('rule-group');
  const stagesGroup = document.getElementById('stages-group');
  const btnCreateRoom = document.getElementById('btn-create-room');
  const inputRoomCode = document.getElementById('input-room-code');
  const btnJoinRoom = document.getElementById('btn-join-room');
  const roomCodeDisplay = document.getElementById('room-code-display');
  const btnCopyCode = document.getElementById('btn-copy-code');
  const btnCopyLink = document.getElementById('btn-copy-link');
  const lobbyPlayers = document.getElementById('lobby-players');
  const lobbyRuleSummary = document.getElementById('lobby-rule-summary');
  const btnStartMatch = document.getElementById('btn-start-match');
  const btnLeaveRoom = document.getElementById('btn-leave-room');
  const lobbyStatus = document.getElementById('lobby-status');

  // Opponent Panel DOM
  const opponentPanel = document.getElementById('opponent-panel');
  const opponentList = document.getElementById('opponent-list');
  const opponentCards = new Map();

  // HiDPI setup
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = WORLD_W * dpr;
    canvas.height = WORLD_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    for (const card of opponentCards.values()) {
      card.canvas.width = 400 * dpr;
      card.canvas.height = 290 * dpr;
      card.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  // Audio synthesizer
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    ensure() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    tone(freq, duration, type = 'sine', volume = 0.08, endFreq = null) {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    }

    paddle() { this.tone(240, 0.06, 'triangle', 0.09, 320); }
    wall() { this.tone(180, 0.04, 'sine', 0.05, 140); }
    brick(combo) {
      const base = 360 + Math.min(combo, 12) * 32;
      this.tone(base, 0.08, 'triangle', 0.085, base * 1.18);
    }
    steel() { this.tone(520, 0.05, 'square', 0.04, 380); }
    toughHit() { this.tone(300, 0.07, 'square', 0.05, 220); }
    powerup() {
      this.tone(520, 0.08, 'sine', 0.08, 780);
      setTimeout(() => this.tone(780, 0.12, 'sine', 0.08, 1040), 60);
    }
    attackSend() {
      this.tone(620, 0.09, 'square', 0.05, 920);
      setTimeout(() => this.tone(920, 0.12, 'triangle', 0.07, 1180), 70);
    }
    attackRecv() {
      this.tone(240, 0.16, 'sawtooth', 0.08, 110);
      setTimeout(() => this.tone(180, 0.18, 'sawtooth', 0.07, 90), 95);
    }
    loseLife() { this.tone(280, 0.22, 'sawtooth', 0.07, 90); }
    stageClear() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        setTimeout(() => this.tone(f, 0.18, 'triangle', 0.09), i * 85);
      });
    }
    victory() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        setTimeout(() => this.tone(f, 0.25, 'triangle', 0.1), i * 100);
      });
    }
    gameOver() {
      [330, 293.66, 261.63, 196].forEach((f, i) => {
        setTimeout(() => this.tone(f, 0.22, 'sawtooth', 0.06), i * 120);
      });
    }
  }

  const sfx = new SoundFX();
  const net = window.NetTransport ? new window.NetTransport() : null;
  const netUtils = window.BrokenBrickNetUtils || { sanitizeCode: (s) => s };

  // Core game state
  let mode = 'title'; // 'title' | 'playing' | 'paused' | 'stageClear' | 'gameOver' | 'victory' | 'vsResult'
  let sessionType = 'solo'; // 'solo' | 'vs'
  let totalStages = SOLO_TOTAL_STAGES;
  let stage = 1;
  let score = 0;
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
  let lives = 3;
  let combo = 0;
  let shakeTime = 0;
  let shakePower = 0;
  let stageBannerTimer = 0;
  let playElapsed = 0;
  let alertTimer = null;
  let lastTime = 0;
  let lastAttackCombo = 0;

  let paddle = { x: WORLD_W / 2 - BASE_PADDLE_W / 2, w: BASE_PADDLE_W, targetW: BASE_PADDLE_W };
  let balls = [];
  let bricks = [];
  let powerups = [];
  let particles = [];
  let popups = [];

  // Buffs & debuffs (seconds)
  let effects = {
    wide: 0,
    slow: 0,
    pierce: 0,
    shrink: 0,
    speedUp: 0,
  };

  // Input state
  const keys = { left: false, right: false };
  let pointerActive = false;
  let pointerX = WORLD_W / 2;

  // Online Multiplayer State
  const vs = {
    lobbyOpen: false,
    rule: 'race', // 'race' | 'battle'
    stages: 3,
    matchSeed: 1,
    myName: localStorage.getItem(NICK_KEY) || '',
    hostName: '방장',
    playerId: 'host',
    players: new Map(),
    connected: false,
    matchActive: false,
    pingMs: null,
    pingTimer: null,
    stateTimer: 0,
    bricksDirty: false,
    myRematch: false,
    rematchPlayers: new Set(),
  };

  function createPlayerState() {
    return {
      stage: 1,
      score: 0,
      lives: 3,
      bricksLeft: 0,
      paddleX: WORLD_W / 2 - BASE_PADDLE_W / 2,
      paddleW: BASE_PADDLE_W,
      balls: [],
      bricks: [],
      dead: false,
      cleared: false,
      shrink: false,
      speedUp: false,
      wide: false,
      connected: true,
    };
  }

  if (vs.myName) {
    inputNickname.value = vs.myName;
  }

  // Helpers
  function rand(min, max, rng = Math.random) {
    return min + rng() * (max - min);
  }

  function randInt(min, max, rng = Math.random) {
    return Math.floor(rand(min, max + 1, rng));
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function getMyName() {
    const val = (inputNickname.value || '').trim().slice(0, 10);
    if (val) {
      vs.myName = val;
      localStorage.setItem(NICK_KEY, val);
      return val;
    }
    if (net && net.isHost()) return '방장';
    return '플레이어';
  }

  function getRuleLabel(rule) {
    return rule === 'battle' ? '배틀(방해)' : '레이스';
  }

  function pickPowerupType() {
    const total = POWERUP_TYPES.reduce((sum, p) => sum + p.weight, 0);
    let r = Math.random() * total;
    for (const p of POWERUP_TYPES) {
      r -= p.weight;
      if (r <= 0) return p;
    }
    return POWERUP_TYPES[0];
  }

  function getBaseBallSpeed(stageNum) {
    return 335 + (stageNum - 1) * 24;
  }

  function getTimeSpeedMultiplier() {
    const steps = playElapsed / TIME_SPEED_INCREASE_INTERVAL;
    return Math.min(1 + steps * TIME_SPEED_INCREASE_STEP, MAX_TIME_SPEED_MULTIPLIER);
  }

  function getTargetPaddleW() {
    if (effects.shrink > 0) return BASE_PADDLE_W * 0.66;
    if (effects.wide > 0) return BASE_PADDLE_W * 1.48;
    return BASE_PADDLE_W;
  }

  function getCurrentBallSpeed(ball) {
    let effectMultiplier = 1;
    if (effects.speedUp > 0) effectMultiplier = 1.28;
    else if (effects.slow > 0) effectMultiplier = 0.72;
    return ball.speed * getTimeSpeedMultiplier() * effectMultiplier;
  }

  // Seed-capable random symmetric brick layout generator
  function generateStageBricks(stageNum, seed = null, attempt = 0) {
    const rng = seed !== null ? createRng((seed + attempt * 7919) >>> 0) : Math.random;
    const list = [];
    const palette = PALETTES[(stageNum - 1 + randInt(0, PALETTES.length - 1, rng)) % PALETTES.length];
    const rows = clamp(4 + Math.floor((stageNum + 1) / 2), 4, 9);
    const halfCols = Math.ceil(BRICK_COLS / 2);

    const patternStyle = randInt(0, 3, rng);
    const density = clamp(0.62 + stageNum * 0.025 + rand(-0.06, 0.06, rng), 0.56, 0.92);
    const hp2Chance = stageNum >= 2 ? clamp((stageNum - 1) * 0.065, 0.08, 0.36) : 0;
    const hp3Chance = stageNum >= 4 ? clamp((stageNum - 3) * 0.045, 0.06, 0.24) : 0;
    const steelChance = stageNum >= 6 ? clamp((stageNum - 5) * 0.022, 0.03, 0.09) : 0;
    const itemChance = 0.14;

    let steelCount = 0;
    const maxSteel = Math.min(4, Math.floor((stageNum - 4) / 2) * 2);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < halfCols; c++) {
        let filled = rng() < density;

        if (patternStyle === 1) {
          const centerDist = Math.abs(c - (halfCols - 1)) + Math.abs(r - (rows - 1) / 2);
          filled = centerDist < rows * 0.72 && rng() < density + 0.15;
        } else if (patternStyle === 2) {
          if ((r + c) % 2 === 0) filled = rng() < Math.min(0.95, density + 0.2);
          else filled = rng() < Math.max(0.25, density - 0.32);
        } else if (patternStyle === 3) {
          if (r % 3 === 1 && rng() < 0.35) filled = false;
        }

        if (!filled) continue;

        const mirrorC = BRICK_COLS - 1 - c;
        const isCenter = c === mirrorC;

        let type = 'normal';
        let maxHp = 1;
        let hasItem = false;

        const roll = rng();
        if (
          r >= 1 &&
          r < rows - 1 &&
          !isCenter &&
          steelCount + 2 <= maxSteel &&
          roll < steelChance
        ) {
          type = 'steel';
          maxHp = Infinity;
          steelCount += 2;
        } else if (roll < steelChance + hp3Chance) {
          maxHp = 3;
        } else if (roll < steelChance + hp3Chance + hp2Chance) {
          maxHp = 2;
        }

        if (type !== 'steel' && rng() < itemChance) {
          hasItem = true;
        }

        const color = palette[r % palette.length];
        const colsToPlace = isCenter ? [c] : [c, mirrorC];

        for (const col of colsToPlace) {
          list.push({
            x: BRICK_SIDE + col * (BRICK_W + BRICK_GAP),
            y: BRICK_TOP + r * (BRICK_H + BRICK_GAP),
            w: BRICK_W,
            h: BRICK_H,
            hp: maxHp,
            maxHp,
            type,
            color,
            hasItem,
            flash: 0,
            alive: true,
          });
        }
      }
    }

    const breakable = list.filter((b) => b.type !== 'steel');
    if (breakable.length < 12 && attempt < 8) {
      return generateStageBricks(stageNum, seed, attempt + 1);
    }

    if (breakable.length < 12) {
      for (let c = 0; c < BRICK_COLS; c++) {
        list.push({
          x: BRICK_SIDE + c * (BRICK_W + BRICK_GAP),
          y: BRICK_TOP + (BRICK_H + BRICK_GAP),
          w: BRICK_W,
          h: BRICK_H,
          hp: 1,
          maxHp: 1,
          type: 'normal',
          color: palette[c % palette.length],
          hasItem: c === 4,
          flash: 0,
          alive: true,
        });
      }
      return list;
    }

    if (!breakable.some((b) => b.hasItem)) {
      breakable[randInt(0, breakable.length - 1, rng)].hasItem = true;
    }

    return list;
  }

  function createAttachedBall() {
    const speed = getBaseBallSpeed(stage);
    return {
      x: paddle.x + paddle.w / 2,
      y: PADDLE_Y - BALL_R - 1,
      vx: 0,
      vy: 0,
      r: BALL_R,
      speed,
      attached: true,
      trail: [],
    };
  }

  function launchAttachedBalls() {
    let launched = false;
    for (const ball of balls) {
      if (ball.attached) {
        const angle = -Math.PI / 2 + rand(-0.42, 0.42);
        const speed = getCurrentBallSpeed(ball);
        ball.vx = Math.cos(angle) * speed;
        ball.vy = Math.sin(angle) * speed;
        ball.attached = false;
        launched = true;
      }
    }
    if (launched) sfx.paddle();
  }

  function normalizeBallSpeed(ball) {
    if (ball.attached) return;
    const current = Math.hypot(ball.vx, ball.vy);
    const target = getCurrentBallSpeed(ball);
    if (current > 0.001) {
      const ratio = target / current;
      ball.vx *= ratio;
      ball.vy *= ratio;
    }
    const minVy = target * 0.24;
    if (Math.abs(ball.vy) < minVy) {
      const signY = ball.vy >= 0 ? 1 : -1;
      const signX = ball.vx >= 0 ? 1 : -1;
      ball.vy = signY * minVy;
      ball.vx = signX * Math.sqrt(Math.max(1, target * target - ball.vy * ball.vy));
    }
  }

  function resetEffects() {
    effects.wide = 0;
    effects.slow = 0;
    effects.pierce = 0;
    effects.shrink = 0;
    effects.speedUp = 0;
  }

  function getStageSeed(stageNum) {
    if (sessionType !== 'vs') return null;
    return (vs.matchSeed + stageNum * 9973) >>> 0;
  }

  function loadStage(stageNum, { keepEffects = false } = {}) {
    stage = stageNum;
    bricks = generateStageBricks(stageNum, getStageSeed(stageNum));
    powerups = [];
    particles = [];
    popups = [];
    combo = 0;
    lastAttackCombo = 0;

    if (!keepEffects) {
      resetEffects();
    }

    paddle.targetW = getTargetPaddleW();
    paddle.w = paddle.targetW;
    paddle.x = clamp(paddle.x, 8, WORLD_W - paddle.w - 8);
    balls = [createAttachedBall()];
    stageBannerTimer = 1.5;

    if (sessionType === 'vs') {
      vs.bricksDirty = true;
      sendBricksSnapshot();
      sendStateSnapshot();
    }

    updateHUD();
  }

  function enterSoloLayout() {
    sessionType = 'solo';
    totalStages = SOLO_TOTAL_STAGES;
    app.classList.remove('vs-active');
    opponentPanel.hidden = true;
    hudModeItem.hidden = true;
    hudBestLabel.textContent = '최고';
    hudBest.textContent = bestScore.toLocaleString('ko-KR');
    btnReroll.disabled = false;
    btnPause.disabled = false;
  }

  function enterVsLayout() {
    sessionType = 'vs';
    totalStages = vs.stages;
    app.classList.add('vs-active');
    opponentPanel.hidden = false;
    hudModeItem.hidden = false;
    hudModeBadge.textContent = getRuleLabel(vs.rule);
    hudModeBadge.classList.toggle('battle', vs.rule === 'battle');
    hudBestLabel.textContent = '상대';
    hudBest.textContent = String(getRoster()
      .filter((player) => player.id !== vs.playerId)
      .reduce((best, player) => Math.max(best, player.state.score), 0)
      .toLocaleString('ko-KR'));
    btnReroll.disabled = true;
    btnPause.disabled = true;
    renderOpponentCards();
  }

  function startSoloGame() {
    closeLobby();
    const shouldDisconnect = vs.matchActive || (net && net.isConnected());
    vs.matchActive = false;
    if (shouldDisconnect && net) net.disconnect();
    stopPingLoop();
    enterSoloLayout();

    playElapsed = 0;
    score = 0;
    lives = 3;
    paddle.x = WORLD_W / 2 - BASE_PADDLE_W / 2;
    loadStage(1, { keepEffects: false });
    mode = 'playing';
    hideOverlay();
    sfx.ensure();
  }

  function startVsMatch(payload) {
    if (Array.isArray(payload.players)) {
      vs.players = new Map(payload.players.map((player) => [
        player.id,
        { id: player.id, name: player.name, state: createPlayerState() },
      ]));
    }
    if (!net.isHost() && payload.playerId) vs.playerId = payload.playerId;
    if (!vs.players.has(vs.playerId)) {
      vs.players.set(vs.playerId, { id: vs.playerId, name: getMyName(), state: createPlayerState() });
    }
    closeLobby();
    vs.matchSeed = payload.matchSeed;
    vs.rule = payload.rule;
    vs.stages = payload.totalStages;
    vs.hostName = payload.hostName || vs.hostName;
    vs.matchActive = true;
    vs.myRematch = false;
    vs.rematchPlayers.clear();
    vs.stateTimer = 0;
    for (const player of vs.players.values()) {
      player.state = createPlayerState();
    }
    renderOpponentCards();
    enterVsLayout();
    startPingLoop();

    playElapsed = 0;
    score = 0;
    lives = 3;
    paddle.x = WORLD_W / 2 - BASE_PADDLE_W / 2;
    loadStage(1, { keepEffects: false });
    mode = 'playing';
    hideOverlay();
    showAttackAlert(
      vs.rule === 'battle' ? '배틀 대전 시작! 5콤보로 공격하세요!' : '레이스 대전 시작! 먼저 클리어하세요!',
      true,
      2000
    );
    sfx.ensure();
  }

  function goHome() {
    const shouldDisconnect = vs.matchActive || (net && net.isConnected());
    vs.matchActive = false;
    if (shouldDisconnect && net) net.disconnect();
    stopPingLoop();
    vs.connected = false;
    closeLobby();
    enterSoloLayout();
    score = 0;
    lives = 3;
    loadStage(1, { keepEffects: false });
    mode = 'title';
    showTitleOverlay();
  }

  function showTitleOverlay() {
    btnVsOpen.hidden = false;
    showOverlay({
      kicker: '10 STAGES & ONLINE 2-4P',
      title: '브로큰 브릭',
      desc: '총 10판, 판마다 랜덤으로 배치되는 벽돌을 모두 깨보세요!<br>혼자 즐기거나, 초대 링크로 가족·친구와 실시간 대전할 수 있어요.',
      primaryLabel: '혼자 시작',
      showStats: false,
      showLegend: true,
    });
  }

  function nextStage() {
    if (stage < totalStages) {
      loadStage(stage + 1, { keepEffects: false });
      mode = 'playing';
      hideOverlay();
    } else if (sessionType === 'solo') {
      startSoloGame();
    }
  }

  function rerollCurrentStage() {
    if (sessionType === 'vs') return;
    if (mode !== 'playing' && mode !== 'paused') return;
    loadStage(stage, { keepEffects: false });
    mode = 'playing';
    hideOverlay();
    addPopup(WORLD_W / 2, WORLD_H * 0.44, '랜덤 재배치!', '#38bdf8', 22);
  }

  function togglePause() {
    if (sessionType === 'vs') return;
    if (mode === 'playing') {
      mode = 'paused';
      btnVsOpen.hidden = true;
      showOverlay({
        kicker: 'PAUSED',
        title: '일시정지',
        desc: `현재 ${stage}스테이지 진행 중입니다.`,
        primaryLabel: '계속하기',
        secondaryLabel: '처음부터',
        showStats: true,
        showLegend: false,
      });
    } else if (mode === 'paused') {
      mode = 'playing';
      hideOverlay();
    }
  }

  function updateBestScore() {
    if (sessionType !== 'solo') return;
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }
  }

  function getBreakableLeft() {
    let count = 0;
    for (const b of bricks) {
      if (b.alive && b.type !== 'steel') count += 1;
    }
    return count;
  }

  // Attack Banner
  function showAttackAlert(text, isSent = false, duration = 1700) {
    attackAlert.textContent = text;
    attackAlert.classList.toggle('sent', isSent);
    attackAlert.hidden = false;
    if (alertTimer) clearTimeout(alertTimer);
    alertTimer = setTimeout(() => {
      attackAlert.hidden = true;
    }, duration);
  }

  // Battle Mode Attacks
  function sendRandomAttack(reasonText) {
    if (sessionType !== 'vs' || vs.rule !== 'battle' || !vs.connected) return;
    const attack = ATTACK_TYPES[randInt(0, ATTACK_TYPES.length - 1)];
    net.send('attack', { kind: attack.kind, label: attack.label, from: getMyName() });
    sfx.attackSend();
    showAttackAlert(`⚔ ${reasonText} → 다른 참가자 ${attack.label}!`, true, 1600);
    addPopup(WORLD_W / 2, WORLD_H * 0.36, `공격 전송: ${attack.label}!`, '#38bdf8', 18);
  }

  function applyIncomingAttack(payload) {
    if (sessionType !== 'vs' || mode !== 'playing' || !vs.matchActive) return;
    const kind = payload?.kind;
    sfx.attackRecv();
    addShake(7, 0.24);

    if (kind === 'shrink') {
      effects.wide = 0;
      effects.shrink = 7;
      paddle.targetW = getTargetPaddleW();
      showAttackAlert('⚠ 공격 받음! 패들 축소 (7초)', false, 1900);
      addPopup(paddle.x + paddle.w / 2, PADDLE_Y - 26, '패들 축소!', '#fb7185', 18);
    } else if (kind === 'speedUp') {
      effects.slow = 0;
      effects.speedUp = 6;
      balls.forEach(normalizeBallSpeed);
      showAttackAlert('⚠ 공격 받음! 공 가속 (6초)', false, 1900);
      addPopup(WORLD_W / 2, WORLD_H * 0.45, '공 가속!', '#fb7185', 18);
    } else if (kind === 'addRow') {
      addGarbageRow();
      showAttackAlert('⚠ 공격 받음! 벽돌 +1줄 추가!', false, 1900);
      addPopup(WORLD_W / 2, WORLD_H * 0.45, '벽돌 +1줄!', '#fb7185', 18);
    }

    updateHUD();
    vs.bricksDirty = true;
    sendBricksSnapshot();
    sendStateSnapshot();
  }

  function addGarbageRow() {
    const stepY = BRICK_H + BRICK_GAP;
    let maxBottom = 0;
    for (const b of bricks) {
      if (b.alive && b.y + b.h > maxBottom) maxBottom = b.y + b.h;
    }

    // Only push existing bricks down if there is comfortable room above the paddle
    if (maxBottom + stepY <= MAX_SAFE_BRICK_BOTTOM) {
      for (const b of bricks) {
        if (b.alive) b.y += stepY;
      }
      const palette = ['#fb7185', '#f43f5e', '#e11d48', '#f97316'];
      const hole1 = randInt(0, 4);
      const hole2 = BRICK_COLS - 1 - hole1;
      for (let c = 0; c < BRICK_COLS; c++) {
        if (c === hole1 || c === hole2) continue;
        bricks.push({
          x: BRICK_SIDE + c * (BRICK_W + BRICK_GAP),
          y: BRICK_TOP,
          w: BRICK_W,
          h: BRICK_H,
          hp: 1,
          maxHp: 1,
          type: 'normal',
          color: palette[c % palette.length],
          hasItem: false,
          flash: 0.2,
          alive: true,
        });
      }
    } else {
      // Board is already low: reinforce up to 4 existing breakable bricks instead of overlapping paddle
      const candidates = bricks.filter((b) => b.alive && b.type !== 'steel' && b.maxHp < 3);
      for (let i = 0; i < Math.min(4, candidates.length); i++) {
        const idx = randInt(0, candidates.length - 1);
        const target = candidates.splice(idx, 1)[0];
        target.hp += 1;
        target.maxHp = Math.min(3, Math.max(target.maxHp, target.hp));
        target.flash = 0.22;
      }
    }
  }

  // UI helpers
  function updateHUD() {
    hudStage.textContent = `${stage} / ${totalStages}`;
    hudScore.textContent = score.toLocaleString('ko-KR');
    updateGameStatus();

    if (sessionType === 'vs') {
      const bestOpponentScore = getRoster()
        .filter((player) => player.id !== vs.playerId)
        .reduce((best, player) => Math.max(best, player.state.score), 0);
      hudBest.textContent = bestOpponentScore.toLocaleString('ko-KR');
    } else {
      hudBest.textContent = bestScore.toLocaleString('ko-KR');
    }

    hudLives.innerHTML = '';
    const maxDisplay = Math.max(3, lives);
    for (let i = 0; i < maxDisplay; i++) {
      const dot = document.createElement('span');
      dot.className = 'life-heart' + (i >= lives ? ' lost' : '');
      hudLives.appendChild(dot);
    }

    stageDots.innerHTML = '';
    for (let i = 1; i <= totalStages; i++) {
      const el = document.createElement('span');
      el.className = 'stage-dot';
      if (i < stage || (mode === 'victory' && i <= totalStages)) {
        el.classList.add('cleared');
      } else if (i === stage && mode !== 'victory') {
        el.classList.add('current');
      }
      stageDots.appendChild(el);
    }

    statusPills.innerHTML = '';
    const activeList = [
      { key: 'wide', label: '패들 확장', color: '#34d399' },
      { key: 'slow', label: '슬로우', color: '#a78bfa' },
      { key: 'pierce', label: '관통볼', color: '#fb923c' },
      { key: 'shrink', label: '패들 축소', color: '#fb7185' },
      { key: 'speedUp', label: '공 가속', color: '#f97316' },
    ];
    for (const item of activeList) {
      if (effects[item.key] > 0) {
        const pill = document.createElement('span');
        pill.className = 'pill';
        pill.style.background = item.color;
        pill.textContent = `${item.label} ${Math.ceil(effects[item.key])}s`;
        statusPills.appendChild(pill);
      }
    }

    if (sessionType === 'vs') renderOpponentCards();
  }

  function updateGameStatus() {
    const ball = balls[0] || { speed: getBaseBallSpeed(stage) };
    const speed = Math.round(getCurrentBallSpeed(ball));
    const totalSeconds = Math.floor(playElapsed);
    const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
    const seconds = String(totalSeconds % 60).padStart(2, '0');
    const timeLabel = `${minutes}:${seconds}`;
    statusBallSpeed.textContent = String(speed);
    statusPlayTime.textContent = timeLabel;
    hudBallSpeed.textContent = String(speed);
    hudPlayTime.textContent = timeLabel;
  }

  function showOverlay({
    kicker,
    title,
    desc,
    primaryLabel,
    secondaryLabel = null,
    showStats = false,
    statsHtml = null,
    showLegend = false,
    showVsBtn = false,
  }) {
    updateGameStatus();
    overlayCard.classList.toggle('pause-card', kicker === 'PAUSED');
    overlay.classList.toggle('pause-overlay', kicker === 'PAUSED');
    overlayKicker.textContent = kicker;
    overlayTitle.textContent = title;
    overlayDesc.innerHTML = desc;
    btnPrimary.textContent = primaryLabel;
    btnPrimary.disabled = false;
    btnVsOpen.hidden = !showVsBtn && mode !== 'title';

    if (secondaryLabel) {
      btnSecondary.textContent = secondaryLabel;
      btnSecondary.hidden = false;
    } else {
      btnSecondary.hidden = true;
    }

    if (statsHtml) {
      overlayStats.hidden = false;
      overlayStats.innerHTML = statsHtml;
    } else if (showStats) {
      overlayStats.hidden = false;
      overlayStats.innerHTML = `
        <div class="stat-box"><span>스테이지</span><strong>${stage} / ${totalStages}</strong></div>
        <div class="stat-box"><span>점수</span><strong>${score.toLocaleString('ko-KR')}</strong></div>
        <div class="stat-box"><span>최고 점수</span><strong>${bestScore.toLocaleString('ko-KR')}</strong></div>
      `;
    } else {
      overlayStats.hidden = true;
    }

    overlayLegend.style.display = showLegend ? 'flex' : 'none';
    overlay.classList.remove('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  // Lobby helpers
  function setLobbyStatus(text, type = '') {
    lobbyStatus.textContent = text;
    lobbyStatus.className = 'lobby-status' + (type ? ` ${type}` : '');
  }

  function createOpponentCard(player) {
    const root = document.createElement('section');
    root.className = 'opponent-card';

    const header = document.createElement('div');
    header.className = 'opponent-card-header';
    const nameWrap = document.createElement('div');
    nameWrap.className = 'opponent-card-name';
    const dot = document.createElement('span');
    dot.className = 'conn-dot';
    const name = document.createElement('strong');
    name.textContent = player.name;
    nameWrap.append(dot, name);
    const ping = document.createElement('span');
    ping.className = 'opp-ping';
    ping.textContent = '-- ms';
    header.append(nameWrap, ping);

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'opp-canvas-wrap';
    const cardCanvas = document.createElement('canvas');
    cardCanvas.width = 400;
    cardCanvas.height = 290;
    const badge = document.createElement('div');
    badge.className = 'opp-badge';
    badge.hidden = true;
    canvasWrap.append(cardCanvas, badge);

    const stats = document.createElement('div');
    stats.className = 'opp-stats';
    const values = {};
    for (const [key, label] of [['stage', '스테이지'], ['bricks', '남은 벽돌'], ['score', '점수'], ['lives', '생명']]) {
      const stat = document.createElement('div');
      stat.className = 'opp-stat';
      const caption = document.createElement('span');
      caption.textContent = label;
      const value = document.createElement('strong');
      stat.append(caption, value);
      stats.appendChild(stat);
      values[key] = value;
    }

    root.append(header, canvasWrap, stats);
    const card = {
      root,
      dot,
      name,
      ping,
      canvas: cardCanvas,
      ctx: cardCanvas.getContext('2d'),
      badge,
      values,
    };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    card.canvas.width = 400 * dpr;
    card.canvas.height = 290 * dpr;
    card.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return card;
  }

  function getRoster() {
    return Array.from(vs.players.values()).sort((a, b) => {
      if (a.id === 'host') return -1;
      if (b.id === 'host') return 1;
      return a.name.localeCompare(b.name);
    });
  }

  function renderOpponentCards() {
    const opponents = getRoster().filter((player) => player.id !== vs.playerId);
    const ids = new Set(opponents.map((player) => player.id));
    for (const [id, card] of opponentCards) {
      if (!ids.has(id)) {
        card.root.remove();
        opponentCards.delete(id);
      }
    }
    for (const player of opponents) {
      let card = opponentCards.get(player.id);
      if (!card) {
        card = createOpponentCard(player);
        opponentCards.set(player.id, card);
        opponentList.appendChild(card.root);
      }
      card.name.textContent = player.name;
      card.dot.classList.toggle('off', !player.state.connected);
      card.values.stage.textContent = `${player.state.stage} / ${totalStages}`;
      card.values.bricks.textContent = String(player.state.bricksLeft);
      card.values.score.textContent = player.state.score.toLocaleString('ko-KR');
      card.values.lives.textContent = player.state.lives > 0
        ? '♥'.repeat(Math.min(5, player.state.lives))
        : '탈락';
      card.badge.hidden = true;
      if (player.state.dead) {
        card.badge.textContent = '생명 소진';
        card.badge.hidden = false;
      } else if (player.state.cleared) {
        card.badge.textContent = '클리어!';
        card.badge.hidden = false;
      } else if (!player.state.connected) {
        card.badge.textContent = '연결 끊김';
        card.badge.hidden = false;
      }
    }
  }

  function refreshLobbyRoomView() {
    const code = net ? net.getCode() : '';
    roomCodeDisplay.textContent = code || '----';
    lobbyPlayers.replaceChildren();
    const roster = getRoster();
    for (let i = 0; i < Math.max(2, roster.length); i++) {
      const player = roster[i];
      const slot = document.createElement('div');
      slot.className = 'player-slot';
      const role = document.createElement('span');
      role.className = 'player-role';
      role.textContent = player ? (player.id === 'host' ? '방장' : `참가자 ${i}`) : '참가 대기';
      const name = document.createElement('strong');
      name.textContent = player ? player.name : '초대 링크 공유';
      if (!player) name.className = 'waiting-text';
      slot.append(role, name);
      lobbyPlayers.appendChild(slot);
    }
    lobbyRuleSummary.textContent = `규칙: ${getRuleLabel(vs.rule)} · 총 ${vs.stages}판 (동일 랜덤 시드)`;

    const isHost = net && net.isHost();
    const playerCount = roster.length;
    btnStartMatch.hidden = !isHost;
    btnStartMatch.disabled = playerCount < 2;
    btnStartMatch.textContent = playerCount < 2 ? '참가자를 기다리는 중...' : `대전 시작하기 (${playerCount}명)`;
  }

  function openLobby(prefillCode = '') {
    vs.lobbyOpen = true;
    hideOverlay();
    lobbyOverlay.classList.remove('hidden');
    if (prefillCode) {
      inputRoomCode.value = netUtils.sanitizeCode(prefillCode);
    }
    if (net && (net.getCode() || net.isConnected())) {
      lobbyMain.hidden = true;
      lobbyRoom.hidden = false;
      refreshLobbyRoomView();
    } else {
      lobbyMain.hidden = false;
      lobbyRoom.hidden = true;
      setLobbyStatus('');
    }
  }

  function closeLobby() {
    vs.lobbyOpen = false;
    lobbyOverlay.classList.add('hidden');
    if (mode === 'title' && !vs.matchActive) {
      showTitleOverlay();
    }
  }

  // Particles & Popups
  function spawnParticles(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(60, 240);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        size: rand(2.5, 5.5),
        color,
        life: rand(0.28, 0.56),
        maxLife: 0.56,
      });
    }
  }

  function addPopup(x, y, text, color = '#f8fafc', size = 15) {
    popups.push({ x, y, text, color, size, life: 0.85, maxLife: 0.85 });
  }

  function addShake(power, duration = 0.12) {
    shakePower = Math.max(shakePower, power);
    shakeTime = Math.max(shakeTime, duration);
  }

  function spawnPowerup(x, y) {
    const info = pickPowerupType();
    powerups.push({ x, y, vy: 145, r: 12, ...info });
  }

  function applyPowerup(p) {
    sfx.powerup();
    score += 100;
    updateBestScore();

    if (p.id === 'wide') {
      effects.shrink = 0;
      effects.wide = 12;
      paddle.targetW = getTargetPaddleW();
      addPopup(p.x, p.y, '패들 확장!', p.color, 16);
    } else if (p.id === 'slow') {
      effects.speedUp = 0;
      effects.slow = 10;
      balls.forEach(normalizeBallSpeed);
      addPopup(p.x, p.y, '공 느리게!', p.color, 16);
    } else if (p.id === 'pierce') {
      effects.pierce = 8;
      addPopup(p.x, p.y, '관통볼!', p.color, 16);
    } else if (p.id === 'life') {
      if (lives < 5) {
        lives += 1;
        addPopup(p.x, p.y, '+1 생명!', p.color, 17);
      } else {
        score += 300;
        addPopup(p.x, p.y, '+300 보너스!', p.color, 16);
      }
    } else if (p.id === 'multi') {
      const source = balls.find((b) => !b.attached) || balls[0];
      if (source && balls.length < 7) {
        const baseSpeed = getCurrentBallSpeed(source);
        const baseAngle = source.attached ? -Math.PI / 2 : Math.atan2(source.vy, source.vx);
        [-0.38, 0.38].forEach((offset) => {
          if (balls.length >= 7) return;
          const a = baseAngle + offset;
          balls.push({
            x: source.x,
            y: source.y,
            vx: Math.cos(a) * baseSpeed,
            vy: Math.sin(a) * baseSpeed,
            r: BALL_R,
            speed: getBaseBallSpeed(stage),
            attached: false,
            trail: [],
          });
        });
        balls.forEach(normalizeBallSpeed);
      }
      addPopup(p.x, p.y, '멀티볼!', p.color, 16);
    }

    updateHUD();
  }

  // Collisions
  function handleBrickCollision(ball, brick) {
    const closestX = clamp(ball.x, brick.x, brick.x + brick.w);
    const closestY = clamp(ball.y, brick.y, brick.y + brick.h);
    const dx = ball.x - closestX;
    const dy = ball.y - closestY;

    if (dx * dx + dy * dy > ball.r * ball.r) return false;

    const pierceActive = effects.pierce > 0 && brick.type !== 'steel';

    if (!pierceActive) {
      const overlapLeft = ball.x + ball.r - brick.x;
      const overlapRight = brick.x + brick.w - (ball.x - ball.r);
      const overlapTop = ball.y + ball.r - brick.y;
      const overlapBottom = brick.y + brick.h - (ball.y - ball.r);
      const minX = Math.min(overlapLeft, overlapRight);
      const minY = Math.min(overlapTop, overlapBottom);

      if (minX < minY) {
        ball.vx = -ball.vx;
        ball.x += overlapLeft < overlapRight ? -minX : minX;
      } else {
        ball.vy = -ball.vy;
        ball.y += overlapTop < overlapBottom ? -minY : minY;
      }
      normalizeBallSpeed(ball);
    }

    if (brick.type === 'steel') {
      brick.flash = 0.14;
      sfx.steel();
      spawnParticles(closestX, closestY, '#cbd5e1', 5);
      return true;
    }

    brick.hp -= 1;
    brick.flash = 0.16;

    if (brick.hp <= 0) {
      brick.alive = false;
      combo += 1;
      const pts = (50 + (brick.maxHp - 1) * 40) * Math.min(combo, 8);
      score += pts;
      updateBestScore();
      sfx.brick(combo);
      spawnParticles(brick.x + brick.w / 2, brick.y + brick.h / 2, brick.color, 13);
      addShake(brick.maxHp >= 2 ? 3.5 : 1.8, 0.08);

      if (combo >= 3) {
        addPopup(brick.x + brick.w / 2, brick.y, `${combo}콤보 +${pts}`, '#fde047', 13);
      } else {
        addPopup(brick.x + brick.w / 2, brick.y, `+${pts}`, '#e2e8f0', 12);
      }

      if (brick.hasItem) {
        spawnPowerup(brick.x + brick.w / 2, brick.y + brick.h / 2);
        if (sessionType === 'vs' && vs.rule === 'battle' && Math.random() < 0.45) {
          sendRandomAttack('아이템 벽돌');
        }
      }

      if (
        sessionType === 'vs' &&
        vs.rule === 'battle' &&
        combo > 0 &&
        combo % 5 === 0 &&
        combo !== lastAttackCombo
      ) {
        lastAttackCombo = combo;
        sendRandomAttack(`${combo}콤보`);
      }

      if (sessionType === 'vs') vs.bricksDirty = true;
      updateHUD();
    } else {
      score += 20;
      updateBestScore();
      sfx.toughHit();
      spawnParticles(closestX, closestY, '#f8fafc', 6);
      addShake(2.2, 0.06);
      if (sessionType === 'vs') vs.bricksDirty = true;
      updateHUD();
    }

    return true;
  }

  function finishVsMatch({ winnerId, reason, standings = [] }) {
    if (!vs.matchActive && mode === 'vsResult') return;
    vs.matchActive = false;
    mode = 'vsResult';
    vs.myRematch = false;
    vs.rematchPlayers.clear();
    btnVsOpen.hidden = true;

    const didWin = winnerId === vs.playerId;
    if (didWin) sfx.victory();
    else sfx.gameOver();

    const resultRows = standings
      .slice()
      .sort((a, b) => b.stage - a.stage || b.score - a.score)
      .map((player, index) => `
        <div class="stat-box"><span>${index + 1}위 · ${player.name}</span><strong>${player.stage}판 · ${player.score.toLocaleString('ko-KR')}점</strong></div>
      `)
      .join('');
    showOverlay({
      kicker: `${getRuleLabel(vs.rule)} · ${totalStages}판 대전 결과`,
      title: didWin ? '🏆 우승했습니다!' : '아쉽지만 패배!',
      desc: reason,
      primaryLabel: '다시 대결하기',
      secondaryLabel: '메뉴로',
      statsHtml: resultRows,
      showLegend: false,
      showVsBtn: false,
    });
    updateHUD();
  }

  function getMatchStandings() {
    return getRoster().map((player) => ({
      id: player.id,
      name: player.name,
      stage: player.state.stage,
      score: player.state.score,
    }));
  }

  function resolveMatchResult(winnerId, reason) {
    if (!net || !net.isHost() || !vs.matchActive) return;
    const standings = getMatchStandings();
    const payload = { winnerId, reason, standings };
    net.send('matchResult', payload);
    finishVsMatch(payload);
  }

  function handlePlayerOutcome(playerId, outcome, payload = {}) {
    if (!net || !net.isHost() || !vs.matchActive) return;
    const player = vs.players.get(playerId);
    if (!player) return;
    player.state.stage = payload.stage ?? player.state.stage;
    player.state.score = payload.score ?? player.state.score;

    if (outcome === 'cleared') {
      player.state.cleared = true;
      resolveMatchResult(playerId, `${player.name}님이 먼저 모든 스테이지를 클리어했습니다!`);
      return;
    }

    player.state.dead = true;
    player.state.lives = 0;
    const stillPlaying = getRoster().filter((entry) =>
      entry.state.connected && !entry.state.dead && !entry.state.cleared
    );
    if (stillPlaying.length > 1) return;
    if (stillPlaying.length === 1) {
      resolveMatchResult(stillPlaying[0].id, `${stillPlaying[0].name}님이 최후의 생존자가 되었습니다!`);
      return;
    }

    const winner = getRoster().filter((entry) => entry.state.connected).sort((a, b) =>
      b.state.stage - a.state.stage || b.state.score - a.state.score
    )[0];
    if (winner) resolveMatchResult(winner.id, '모든 참가자의 생명이 소진되어 진행도와 점수로 순위를 결정했습니다.');
  }

  function reportPlayerOutcome(outcome) {
    const payload = { stage, score };
    const ownPlayer = vs.players.get(vs.playerId);
    if (ownPlayer) {
      ownPlayer.state.stage = stage;
      ownPlayer.state.score = score;
      ownPlayer.state.dead = outcome === 'dead';
      ownPlayer.state.cleared = outcome === 'cleared';
      if (outcome === 'dead') ownPlayer.state.lives = 0;
    }
    if (net.isHost()) handlePlayerOutcome(vs.playerId, outcome, payload);
    else net.send('matchEnd', { outcome, ...payload });
    if (outcome === 'dead' && mode === 'playing') {
      mode = 'vsEliminated';
      showAttackAlert('탈락했습니다. 다른 참가자의 경기를 관전합니다.', false, 3000);
    }
  }

  function checkStageClear() {
    if (getBreakableLeft() > 0) return;

    const bonus = 500 + stage * 150;
    score += bonus;
    updateBestScore();
    updateHUD();

    if (sessionType === 'vs') {
      if (stage >= totalStages) {
        reportPlayerOutcome('cleared');
      } else {
        sfx.stageClear();
        if (vs.rule === 'battle') {
          sendRandomAttack(`${stage}판 돌파`);
        } else {
          showAttackAlert(`${stage}판 클리어! 다음 판 진입 (+${bonus}점)`, true, 1600);
        }
        loadStage(stage + 1, { keepEffects: false });
      }
      return;
    }

    // Solo mode
    btnVsOpen.hidden = true;
    if (stage >= totalStages) {
      mode = 'victory';
      sfx.victory();
      showOverlay({
        kicker: 'ALL CLEAR!',
        title: '10판 올 클리어! 🎉',
        desc: `모든 랜덤 스테이지를 돌파했습니다!<br>클리어 보너스 +${bonus.toLocaleString('ko-KR')}점`,
        primaryLabel: '새로 도전하기',
        secondaryLabel: '메뉴로',
        showStats: true,
        showLegend: false,
      });
    } else {
      mode = 'stageClear';
      sfx.stageClear();
      showOverlay({
        kicker: `STAGE ${stage} CLEAR`,
        title: `${stage}판 클리어!`,
        desc: `클리어 보너스 +${bonus.toLocaleString('ko-KR')}점<br>다음 판은 새로운 랜덤 배치로 시작합니다.`,
        primaryLabel: `${stage + 1}판 시작하기`,
        secondaryLabel: '처음부터',
        showStats: true,
        showLegend: false,
      });
    }
  }

  // Networking sync
  function sendBricksSnapshot() {
    if (sessionType !== 'vs' || !net || !net.isConnected()) return;
    const compact = [];
    for (const b of bricks) {
      if (!b.alive) continue;
      compact.push([
        Math.round(b.x),
        Math.round(b.y),
        b.hp === Infinity ? 99 : b.hp,
        b.maxHp === Infinity ? 99 : b.maxHp,
        b.type === 'steel' ? 1 : 0,
        b.color,
        b.hasItem ? 1 : 0,
      ]);
    }
    const payload = { playerId: vs.playerId, bricks: compact, left: getBreakableLeft() };
    const player = vs.players.get(vs.playerId);
    if (player) {
      player.state.bricks = compact;
      player.state.bricksLeft = payload.left;
    }
    net.send('bricks', payload);
    vs.bricksDirty = false;
  }

  function sendStateSnapshot() {
    if (sessionType !== 'vs' || !net || !net.isConnected()) return;
    const payload = {
      playerId: vs.playerId,
      stage,
      score,
      lives,
      bricksLeft: getBreakableLeft(),
      paddleX: Math.round(paddle.x),
      paddleW: Math.round(paddle.w),
      balls: balls.map((b) => [Math.round(b.x), Math.round(b.y)]),
      dead: lives <= 0,
      cleared: mode === 'vsResult' && stage >= totalStages && getBreakableLeft() === 0,
      shrink: effects.shrink > 0,
      speedUp: effects.speedUp > 0,
      wide: effects.wide > 0,
    };
    const player = vs.players.get(vs.playerId);
    if (player) Object.assign(player.state, payload, { connected: true });
    net.send('state', payload);
  }

  function sendRoomInfoTo(peerId) {
    net.sendTo(peerId, 'roomInfo', {
      playerId: peerId,
      hostName: vs.hostName,
      rule: vs.rule,
      stages: vs.stages,
      players: getRoster().map(({ id, name }) => ({ id, name })),
    });
  }

  function broadcastRoomInfo() {
    for (const peerId of net.getPeerIds()) sendRoomInfoTo(peerId);
    refreshLobbyRoomView();
  }

  function updatePlayerFromMessage(playerId, payload, type) {
    let player = vs.players.get(playerId);
    if (!player) {
      player = { id: playerId, name: '참가자', state: createPlayerState() };
      vs.players.set(playerId, player);
    }
    player.state.connected = true;
    if (type === 'state') {
      Object.assign(player.state, payload);
    } else {
      player.state.bricks = payload.bricks || [];
      player.state.bricksLeft = payload.left ?? player.state.bricksLeft;
    }
  }

  function everyoneWantsRematch() {
    return getRoster().filter((player) => player.state.connected)
      .every((player) => vs.rematchPlayers.has(player.id));
  }

  function startPingLoop() {
    stopPingLoop();
    vs.pingTimer = setInterval(() => {
      if (net && net.isConnected()) {
        net.send('ping', { t: Date.now() });
      }
    }, 2200);
  }

  function stopPingLoop() {
    if (vs.pingTimer) {
      clearInterval(vs.pingTimer);
      vs.pingTimer = null;
    }
    vs.pingMs = null;
  }

  if (net) {
    net.on('open', () => {
      const myName = getMyName();
      if (net.isHost()) {
        vs.connected = net.getPeerCount() > 0;
        vs.hostName = myName;
        const host = vs.players.get('host');
        if (host) host.name = myName;
      } else {
        vs.connected = true;
        net.send('hello', { name: myName });
      }
      setLobbyStatus('참가자와 연결되었습니다!', 'ok');
      refreshLobbyRoomView();
      updateHUD();
    });

    net.on('message', ({ type, payload, from }) => {
      if (type === 'hello') {
        if (net.isHost()) {
          if (vs.matchActive || vs.players.size >= net.maxPlayers) {
            net.sendTo(from, 'roomFull', { maxPlayers: net.maxPlayers });
            return;
          }
          vs.players.set(from, {
            id: from,
            name: payload.name || '참가자',
            state: createPlayerState(),
          });
          broadcastRoomInfo();
        }
      } else if (type === 'roomInfo') {
        vs.playerId = payload.playerId;
        vs.players = new Map((payload.players || []).map((player) => [
          player.id,
          { id: player.id, name: player.name, state: createPlayerState() },
        ]));
        if (!vs.players.has(vs.playerId)) {
          vs.players.set(vs.playerId, { id: vs.playerId, name: getMyName(), state: createPlayerState() });
        }
        vs.hostName = payload.hostName || '방장';
        vs.rule = payload.rule || 'race';
        vs.stages = payload.stages || 3;
        refreshLobbyRoomView();
      } else if (type === 'roomFull') {
        setLobbyStatus(`방이 가득 찼습니다. 최대 ${payload.maxPlayers || 4}명까지 참가할 수 있습니다.`, 'error');
        net.disconnect({ silent: true });
      } else if (type === 'matchStart') {
        startVsMatch(payload);
      } else if (type === 'state') {
        const playerId = net.isHost() ? from : payload.playerId || 'host';
        updatePlayerFromMessage(playerId, payload, 'state');
        if (net.isHost()) net.broadcast('state', { ...payload, playerId }, from);
        updateHUD();
      } else if (type === 'bricks') {
        const playerId = net.isHost() ? from : payload.playerId || 'host';
        updatePlayerFromMessage(playerId, payload, 'bricks');
        if (net.isHost()) net.broadcast('bricks', { ...payload, playerId }, from);
        renderOpponentCards();
      } else if (type === 'attack') {
        const playerId = net.isHost() ? from : payload.playerId || 'host';
        if (playerId !== vs.playerId) applyIncomingAttack(payload);
        if (net.isHost()) net.broadcast('attack', { ...payload, playerId }, from);
      } else if (type === 'matchEnd') {
        if (net.isHost()) handlePlayerOutcome(from, payload.outcome, payload);
      } else if (type === 'matchResult') {
        finishVsMatch(payload);
      } else if (type === 'playerLeft') {
        const player = vs.players.get(payload.playerId);
        if (player) {
          player.state.connected = false;
          player.state.dead = true;
          player.state.lives = 0;
          renderOpponentCards();
        }
      } else if (type === 'rematch') {
        const playerId = net.isHost() ? from : payload.playerId;
        if (playerId) vs.rematchPlayers.add(playerId);
        if (net.isHost()) {
          net.broadcast('rematch', { playerId }, from);
          if (everyoneWantsRematch()) triggerHostMatchStart();
        } else if (mode === 'vsResult' && !vs.myRematch) {
          const requester = vs.players.get(playerId);
          overlayDesc.textContent = `${requester ? requester.name : '참가자'}님이 재대결을 원합니다.`;
        }
      } else if (type === 'ping') {
        if (net.isHost()) net.sendTo(from, 'pong', { t: payload.t });
        else net.send('pong', { t: payload.t });
      } else if (type === 'pong') {
        vs.pingMs = Math.max(1, Date.now() - payload.t);
      }
    });

    net.on('close', ({ reason, peerId }) => {
      if (net.isHost() && peerId) {
        const player = vs.players.get(peerId);
        if (player) {
          player.state.connected = false;
          if (vs.matchActive) {
            net.broadcast('playerLeft', { playerId: peerId });
            handlePlayerOutcome(peerId, 'dead', player.state);
          } else {
            vs.players.delete(peerId);
            broadcastRoomInfo();
          }
        }
        vs.connected = net.getPeerCount() > 0;
        updateHUD();
        return;
      }
      vs.connected = false;
      stopPingLoop();
      updateHUD();

      if (vs.matchActive && (reason === 'host_left' || reason === 'opponent_left')) {
        vs.matchActive = false;
        mode = 'vsResult';
        showOverlay({
          kicker: 'DISCONNECTED',
          title: '연결이 끊겼습니다',
          desc: '방장과의 연결이 종료되었습니다.',
          primaryLabel: '로비로 돌아가기',
          secondaryLabel: '메뉴로',
          showStats: false,
          showVsBtn: false,
        });
      } else if (vs.lobbyOpen) {
        setLobbyStatus('방장과의 연결이 종료되었습니다.', 'error');
        refreshLobbyRoomView();
      }
    });

    net.on('error', (err) => {
      if (vs.lobbyOpen) {
        setLobbyStatus(err.message || '연결 오류가 발생했습니다.', 'error');
      }
    });
  }

  function triggerHostMatchStart() {
    if (!net || !net.isHost()) return;
    const players = getRoster().filter((player) => player.state.connected);
    if (players.length < 2) return;
    vs.players = new Map(players.map((player) => [player.id, player]));
    const payload = {
      matchSeed: makeRandomSeed(),
      rule: vs.rule,
      totalStages: vs.stages,
      hostName: getMyName(),
      players: players.map(({ id, name }) => ({ id, name })),
    };
    net.send('matchStart', payload);
    startVsMatch(payload);
  }

  // Update loop
  let pillTick = 0;
  function update(dt) {
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakePower = 0;
    }

    if (stageBannerTimer > 0) {
      stageBannerTimer = Math.max(0, stageBannerTimer - dt);
    }

    if (mode !== 'playing') return;

    playElapsed += dt;
    balls.forEach(normalizeBallSpeed);

    // Effect timers
    let effectsChanged = false;
    for (const key of ['wide', 'slow', 'pierce', 'shrink', 'speedUp']) {
      if (effects[key] > 0) {
        effects[key] = Math.max(0, effects[key] - dt);
        if (effects[key] === 0) {
          effectsChanged = true;
          if (key === 'wide' || key === 'shrink') paddle.targetW = getTargetPaddleW();
          if (key === 'slow' || key === 'speedUp') balls.forEach(normalizeBallSpeed);
        }
      }
    }
    pillTick += dt;
    if (effectsChanged || pillTick >= 0.25) {
      pillTick = 0;
      updateHUD();
    }

    // Smooth paddle width transition
    const prevW = paddle.w;
    paddle.w += (paddle.targetW - paddle.w) * Math.min(1, dt * 10);
    paddle.x -= (paddle.w - prevW) / 2;

    // Paddle movement
    const paddleSpeed = 620;
    if (keys.left) {
      pointerActive = false;
      paddle.x -= paddleSpeed * dt;
    }
    if (keys.right) {
      pointerActive = false;
      paddle.x += paddleSpeed * dt;
    }
    if (pointerActive) {
      const targetX = pointerX - paddle.w / 2;
      paddle.x += (targetX - paddle.x) * Math.min(1, dt * 22);
    }
    paddle.x = clamp(paddle.x, 8, WORLD_W - paddle.w - 8);

    // Brick flash decay
    for (const b of bricks) {
      if (b.flash > 0) b.flash = Math.max(0, b.flash - dt);
    }

    // Balls (snapshot stage so transitioning mid-loop stops iterating stale balls/bricks)
    const stageBeforeBalls = stage;
    for (let i = balls.length - 1; i >= 0; i--) {
      const ball = balls[i];
      if (!ball) continue;

      if (ball.attached) {
        ball.x = paddle.x + paddle.w / 2;
        ball.y = PADDLE_Y - ball.r - 1;
        ball.trail.length = 0;
        continue;
      }

      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 9) ball.trail.shift();

      const steps = 2;
      const subDt = dt / steps;
      let fellOut = false;

      for (let s = 0; s < steps; s++) {
        ball.x += ball.vx * subDt;
        ball.y += ball.vy * subDt;

        if (ball.x - ball.r < 0) {
          ball.x = ball.r;
          ball.vx = Math.abs(ball.vx);
          sfx.wall();
        } else if (ball.x + ball.r > WORLD_W) {
          ball.x = WORLD_W - ball.r;
          ball.vx = -Math.abs(ball.vx);
          sfx.wall();
        }
        if (ball.y - ball.r < 0) {
          ball.y = ball.r;
          ball.vy = Math.abs(ball.vy);
          sfx.wall();
        }

        if (
          ball.vy > 0 &&
          ball.y + ball.r >= PADDLE_Y &&
          ball.y - ball.r <= PADDLE_Y + PADDLE_H &&
          ball.x + ball.r >= paddle.x &&
          ball.x - ball.r <= paddle.x + paddle.w
        ) {
          ball.y = PADDLE_Y - ball.r;
          const hitRatio = clamp((ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2), -1, 1);
          const maxAngle = Math.PI * 0.37;
          const angle = -Math.PI / 2 + hitRatio * maxAngle;
          const speed = getCurrentBallSpeed(ball);
          ball.vx = Math.cos(angle) * speed;
          ball.vy = Math.sin(angle) * speed;
          combo = 0;
          lastAttackCombo = 0;
          sfx.paddle();
          spawnParticles(ball.x, PADDLE_Y, effects.shrink > 0 ? '#fb7185' : '#38bdf8', 5);
        }

        let hitOne = false;
        for (const brick of bricks) {
          if (!brick.alive) continue;
          if (handleBrickCollision(ball, brick)) {
            hitOne = true;
            if (!(effects.pierce > 0 && brick.type !== 'steel')) break;
          }
        }
        if (hitOne) {
          checkStageClear();
          if (mode !== 'playing' || stage !== stageBeforeBalls) return;
        }

        if (ball.y - ball.r > WORLD_H + 12) {
          fellOut = true;
          break;
        }
      }

      if (fellOut) balls.splice(i, 1);
    }

    // Lose life
    if (balls.length === 0) {
      lives -= 1;
      combo = 0;
      lastAttackCombo = 0;
      resetEffects();
      paddle.targetW = getTargetPaddleW();
      addShake(6, 0.2);
      sfx.loseLife();
      updateHUD();

      if (lives <= 0) {
        if (sessionType === 'vs') {
          sendStateSnapshot();
          reportPlayerOutcome('dead');
          return;
        }

        mode = 'gameOver';
        btnVsOpen.hidden = true;
        sfx.gameOver();
        showOverlay({
          kicker: 'GAME OVER',
          title: '아쉽습니다!',
          desc: `${stage}판에서 모든 생명을 잃었습니다.<br>다시 도전해서 10판까지 깨보세요!`,
          primaryLabel: '다시 시작하기',
          secondaryLabel: '메뉴로',
          showStats: true,
          showLegend: false,
        });
      } else {
        balls = [createAttachedBall()];
      }
    }

    // Power-ups
    for (let i = powerups.length - 1; i >= 0; i--) {
      const p = powerups[i];
      p.y += p.vy * dt;

      if (
        p.y + p.r >= PADDLE_Y &&
        p.y - p.r <= PADDLE_Y + PADDLE_H &&
        p.x + p.r >= paddle.x &&
        p.x - p.r <= paddle.x + paddle.w
      ) {
        applyPowerup(p);
        powerups.splice(i, 1);
        continue;
      }

      if (p.y - p.r > WORLD_H + 20) powerups.splice(i, 1);
    }

    // Particles & Popups
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 320 * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    for (let i = popups.length - 1; i >= 0; i--) {
      const pp = popups[i];
      pp.y -= 38 * dt;
      pp.life -= dt;
      if (pp.life <= 0) popups.splice(i, 1);
    }

    // Sync to opponent (~12Hz)
    if (sessionType === 'vs' && vs.connected) {
      vs.stateTimer += dt;
      if (vs.stateTimer >= 0.08) {
        vs.stateTimer = 0;
        sendStateSnapshot();
        if (vs.bricksDirty) sendBricksSnapshot();
      }
    }
  }

  // Rendering
  function drawRoundedRect(targetCtx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    targetCtx.beginPath();
    targetCtx.moveTo(x + rr, y);
    targetCtx.arcTo(x + w, y, x + w, y + h, rr);
    targetCtx.arcTo(x + w, y + h, x, y + h, rr);
    targetCtx.arcTo(x, y + h, x, y, rr);
    targetCtx.arcTo(x, y, x + w, y, rr);
    targetCtx.closePath();
  }

  function render() {
    ctx.save();

    if (shakeTime > 0) {
      ctx.translate(rand(-shakePower, shakePower), rand(-shakePower, shakePower));
    }

    const bgGrad = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    bgGrad.addColorStop(0, '#0f172a');
    bgGrad.addColorStop(1, '#090e1a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Subtle grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
    ctx.lineWidth = 1;
    for (let x = 40; x < WORLD_W; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD_H); ctx.stroke();
    }
    for (let y = 40; y < WORLD_H; y += 40) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD_W, y); ctx.stroke();
    }

    // Bricks
    const timeSec = performance.now() / 1000;
    for (const b of bricks) {
      if (!b.alive) continue;
      drawRoundedRect(ctx, b.x, b.y, b.w, b.h, 5);

      if (b.type === 'steel') {
        const g = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
        g.addColorStop(0, '#94a3b8');
        g.addColorStop(0.5, '#475569');
        g.addColorStop(1, '#334155');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(b.x + 4, b.y + 4, 2.5, 2.5);
        ctx.fillRect(b.x + b.w - 6.5, b.y + 4, 2.5, 2.5);
        ctx.fillRect(b.x + 4, b.y + b.h - 6.5, 2.5, 2.5);
        ctx.fillRect(b.x + b.w - 6.5, b.y + b.h - 6.5, 2.5, 2.5);
      } else {
        if (b.maxHp === 3) {
          const g = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
          g.addColorStop(0, '#fef08a');
          g.addColorStop(0.5, '#f59e0b');
          g.addColorStop(1, '#b45309');
          ctx.fillStyle = g;
        } else if (b.maxHp === 2) {
          const g = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
          g.addColorStop(0, '#f1f5f9');
          g.addColorStop(0.5, '#94a3b8');
          g.addColorStop(1, '#475569');
          ctx.fillStyle = g;
        } else {
          ctx.fillStyle = b.color;
        }
        ctx.fill();

        const shine = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h * 0.55);
        shine.addColorStop(0, 'rgba(255,255,255,0.34)');
        shine.addColorStop(1, 'rgba(255,255,255,0.0)');
        drawRoundedRect(ctx, b.x + 1, b.y + 1, b.w - 2, b.h * 0.55, 4);
        ctx.fillStyle = shine;
        ctx.fill();

        if (b.hp < b.maxHp) {
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(b.x + b.w * 0.3, b.y + 2);
          ctx.lineTo(b.x + b.w * 0.48, b.y + b.h * 0.5);
          ctx.lineTo(b.x + b.w * 0.4, b.y + b.h - 2);
          if (b.maxHp - b.hp >= 2) {
            ctx.moveTo(b.x + b.w * 0.7, b.y + 3);
            ctx.lineTo(b.x + b.w * 0.56, b.y + b.h * 0.62);
            ctx.lineTo(b.x + b.w * 0.74, b.y + b.h - 2);
          }
          ctx.stroke();
        }

        if (b.hasItem) {
          const pulse = 0.55 + Math.sin(timeSec * 6 + b.x) * 0.45;
          ctx.save();
          ctx.globalAlpha = pulse;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(b.x + b.w / 2, b.y + b.h / 2, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          drawRoundedRect(ctx, b.x + 1, b.y + 1, b.w - 2, b.h - 2, 4);
          ctx.strokeStyle = `rgba(255, 255, 255, ${0.4 + pulse * 0.4})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      if (b.flash > 0) {
        drawRoundedRect(ctx, b.x, b.y, b.w, b.h, 5);
        ctx.fillStyle = `rgba(255,255,255,${b.flash * 4})`;
        ctx.fill();
      }
    }

    // Power-ups
    for (const p of powerups) {
      ctx.save();
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.short, p.x, p.y + 0.5);
    }

    // Paddle
    ctx.save();
    let paddleColor = '#38bdf8';
    let paddleDark = '#0284c7';
    if (effects.shrink > 0) {
      paddleColor = '#fb7185';
      paddleDark = '#be123c';
    } else if (effects.wide > 0) {
      paddleColor = '#34d399';
      paddleDark = '#059669';
    }
    ctx.shadowColor = paddleColor;
    ctx.shadowBlur = 14;
    const pGrad = ctx.createLinearGradient(paddle.x, PADDLE_Y, paddle.x, PADDLE_Y + PADDLE_H);
    pGrad.addColorStop(0, '#f8fafc');
    pGrad.addColorStop(0.35, paddleColor);
    pGrad.addColorStop(1, paddleDark);
    drawRoundedRect(ctx, paddle.x, PADDLE_Y, paddle.w, PADDLE_H, 7);
    ctx.fillStyle = pGrad;
    ctx.fill();
    ctx.restore();

    // Balls
    for (const ball of balls) {
      const isFast = effects.speedUp > 0;
      const ballColor = effects.pierce > 0 ? '#fb923c' : isFast ? '#fda4af' : '#f8fafc';
      const trailRgb = effects.pierce > 0 ? '251, 146, 60' : isFast ? '251, 113, 133' : '56, 189, 248';

      for (let i = 0; i < ball.trail.length; i++) {
        const t = ball.trail[i];
        const ratio = (i + 1) / ball.trail.length;
        ctx.fillStyle = `rgba(${trailRgb}, ${ratio * 0.34})`;
        ctx.beginPath();
        ctx.arc(t.x, t.y, ball.r * (0.45 + ratio * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.shadowColor = `rgb(${trailRgb})`;
      ctx.shadowBlur = 14;
      ctx.fillStyle = ballColor;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (mode === 'playing' && balls.some((b) => b.attached)) {
      ctx.save();
      ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.font = '600 13px "Pretendard", "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('클릭 또는 Space 키로 발사', WORLD_W / 2, PADDLE_Y - 26);
      ctx.restore();
    }

    if (mode === 'playing' && stageBannerTimer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, stageBannerTimer);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 28px "Pretendard", "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(56, 189, 248, 0.7)';
      ctx.shadowBlur = 16;
      ctx.fillText(`STAGE ${stage}`, WORLD_W / 2, WORLD_H * 0.62);
      ctx.restore();
    }

    for (const pt of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      ctx.restore();
    }

    for (const pp of popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pp.life / pp.maxLife);
      ctx.fillStyle = pp.color;
      ctx.font = `700 ${pp.size}px "Pretendard", "Noto Sans KR", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(pp.text, pp.x, pp.y);
      ctx.restore();
    }

    ctx.restore();
  }

  function renderOpponent() {
    if (sessionType !== 'vs') return;
    const s = 0.5;
    for (const player of getRoster()) {
      if (player.id === vs.playerId) continue;
      const card = opponentCards.get(player.id);
      if (!card) continue;
      const opponentCtx = card.ctx;
      opponentCtx.fillStyle = '#0b1120';
      opponentCtx.fillRect(0, 0, 400, 290);

      for (const b of player.state.bricks) {
        const [bx, by, hp, maxHp, isSteel, color, hasItem] = b;
        const x = bx * s;
        const y = by * s;
        const w = BRICK_W * s;
        const h = BRICK_H * s;
        drawRoundedRect(opponentCtx, x, y, w, h, 2.5);
        if (isSteel) opponentCtx.fillStyle = '#64748b';
        else if (maxHp === 3) opponentCtx.fillStyle = hp >= 3 ? '#f59e0b' : hp === 2 ? '#fbbf24' : '#fde68a';
        else if (maxHp === 2) opponentCtx.fillStyle = hp >= 2 ? '#cbd5e1' : '#64748b';
        else opponentCtx.fillStyle = color || '#38bdf8';
        opponentCtx.fill();

        if (hasItem && !isSteel) {
          opponentCtx.fillStyle = '#ffffff';
          opponentCtx.beginPath();
          opponentCtx.arc(x + w / 2, y + h / 2, 1.8, 0, Math.PI * 2);
          opponentCtx.fill();
        }
      }

      const px = player.state.paddleX * s;
      const pw = player.state.paddleW * s;
      opponentCtx.fillStyle = player.state.shrink ? '#fb7185' : player.state.wide ? '#34d399' : '#38bdf8';
      drawRoundedRect(opponentCtx, px, PADDLE_Y * s, pw, PADDLE_H * s, 3.5);
      opponentCtx.fill();
      opponentCtx.fillStyle = player.state.speedUp ? '#fda4af' : '#f8fafc';
      for (const [bx, by] of player.state.balls) {
        opponentCtx.beginPath();
        opponentCtx.arc(bx * s, by * s, BALL_R * s, 0, Math.PI * 2);
        opponentCtx.fill();
      }
    }
  }

  function loop(timestamp) {
    if (!lastTime) lastTime = timestamp;
    const dt = Math.min(0.033, (timestamp - lastTime) / 1000);
    lastTime = timestamp;

    try {
      update(dt);
      render();
      renderOpponent();
    } catch (err) {
      console.error('[Broken Brick loop error]', err);
    }
    requestAnimationFrame(loop);
  }

  // Event listeners
  function getCanvasX(clientX) {
    const rect = canvas.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * WORLD_W;
  }

  canvas.addEventListener('pointermove', (e) => {
    if (mode !== 'playing') return;
    pointerActive = true;
    pointerX = getCanvasX(e.clientX);
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'playing') return;
    sfx.ensure();
    pointerActive = true;
    pointerX = getCanvasX(e.clientX);
    launchAttachedBalls();
  });

  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA';
    if (isTyping) return;

    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      keys.left = true;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      keys.right = true;
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (vs.lobbyOpen) return;
      if (mode === 'playing') {
        sfx.ensure();
        launchAttachedBalls();
      } else if (mode === 'title' || mode === 'gameOver' || mode === 'victory') {
        startSoloGame();
      } else if (mode === 'stageClear') {
        nextStage();
      } else if (mode === 'paused') {
        togglePause();
      }
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (vs.lobbyOpen) {
        closeLobby();
        return;
      }
      togglePause();
    } else if (e.code === 'KeyR' && mode === 'playing' && sessionType === 'solo') {
      rerollCurrentStage();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
  });

  window.addEventListener('blur', () => {
    keys.left = false;
    keys.right = false;
  });

  // Main Overlay Buttons
  btnPrimary.addEventListener('click', () => {
    sfx.ensure();
    if (mode === 'vsResult') {
      if (!vs.connected) {
        openLobby();
        return;
      }
      vs.myRematch = true;
      vs.rematchPlayers.add(vs.playerId);
      net.send('rematch', { playerId: vs.playerId });
      if (net.isHost() && everyoneWantsRematch()) {
        triggerHostMatchStart();
      } else {
        btnPrimary.disabled = true;
        btnPrimary.textContent = '참가자 수락 대기 중...';
        overlayDesc.textContent = '모든 참가자가 재대결을 수락하면 시작합니다.';
      }
      return;
    }

    if (mode === 'title' || mode === 'gameOver' || mode === 'victory') {
      startSoloGame();
    } else if (mode === 'stageClear') {
      nextStage();
    } else if (mode === 'paused') {
      togglePause();
    }
  });

  btnVsOpen.addEventListener('click', () => {
    sfx.ensure();
    openLobby();
  });

  btnSecondary.addEventListener('click', () => {
    sfx.ensure();
    if (mode === 'vsResult' || mode === 'gameOver' || mode === 'victory') {
      goHome();
    } else {
      startSoloGame();
    }
  });

  btnPause.addEventListener('click', () => togglePause());
  btnReroll.addEventListener('click', () => { sfx.ensure(); rerollCurrentStage(); });
  btnHome.addEventListener('click', () => goHome());

  btnSound.addEventListener('click', () => {
    sfx.muted = !sfx.muted;
    btnSound.textContent = sfx.muted ? '🔇' : '🔊';
    btnSound.classList.toggle('muted', sfx.muted);
    if (!sfx.muted) sfx.ensure();
  });

  // Lobby Controls
  btnLobbyClose.addEventListener('click', () => closeLobby());

  ruleGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    vs.rule = btn.dataset.rule;
    ruleGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    if (net && net.isHost()) broadcastRoomInfo();
  });

  stagesGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    vs.stages = Number(btn.dataset.stages);
    stagesGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    if (net && net.isHost()) broadcastRoomInfo();
  });

  btnCreateRoom.addEventListener('click', async () => {
    if (!net) return;
    const myName = getMyName();
    vs.playerId = 'host';
    vs.hostName = myName;
    vs.players = new Map([['host', { id: 'host', name: myName, state: createPlayerState() }]]);
    btnCreateRoom.disabled = true;
    setLobbyStatus('방을 생성하는 중...');

    try {
      await net.createRoom();
      lobbyMain.hidden = true;
      lobbyRoom.hidden = false;
      refreshLobbyRoomView();
      setLobbyStatus('초대 링크를 공유하세요. 2명 이상 모이면 시작할 수 있습니다.', 'ok');
    } catch (err) {
      setLobbyStatus(err.message, 'error');
    } finally {
      btnCreateRoom.disabled = false;
    }
  });

  btnJoinRoom.addEventListener('click', async () => {
    if (!net) return;
    const code = netUtils.sanitizeCode(inputRoomCode.value);
    if (code.length < 4) {
      setLobbyStatus('방 코드 4자리를 입력해 주세요.', 'error');
      return;
    }
    const myName = getMyName();
    vs.players.clear();
    btnJoinRoom.disabled = true;
    setLobbyStatus(`방(${code})에 연결하는 중...`);

    try {
      await net.joinRoom(code);
      lobbyMain.hidden = true;
      lobbyRoom.hidden = false;
      refreshLobbyRoomView();
      setLobbyStatus('연결되었습니다. 방장이 대전을 시작할 때까지 기다려 주세요.', 'ok');
    } catch (err) {
      setLobbyStatus(err.message, 'error');
    } finally {
      btnJoinRoom.disabled = false;
    }
  });

  inputRoomCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnJoinRoom.click();
  });

  btnCopyCode.addEventListener('click', async () => {
    const code = net?.getCode();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setLobbyStatus(`방 코드(${code})를 복사했습니다!`, 'ok');
    } catch (_) {
      setLobbyStatus(`방 코드: ${code}`, 'ok');
    }
  });

  btnCopyLink.addEventListener('click', async () => {
    const url = net?.getInviteUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setLobbyStatus('초대 링크를 복사했습니다! 카톡·디스코드로 보내세요.', 'ok');
    } catch (_) {
      setLobbyStatus('링크 복사 실패 — 주소창이나 방 코드를 공유해 주세요.', 'error');
    }
  });

  btnStartMatch.addEventListener('click', () => {
    sfx.ensure();
    if (!net || net.getPeerCount() < 1) {
      setLobbyStatus('시작하려면 참가자가 한 명 이상 필요합니다.', 'error');
      return;
    }
    triggerHostMatchStart();
  });

  btnLeaveRoom.addEventListener('click', () => {
    if (net) net.disconnect();
    stopPingLoop();
    vs.connected = false;
    vs.players.clear();
    vs.playerId = 'host';
    lobbyMain.hidden = false;
    lobbyRoom.hidden = true;
    setLobbyStatus('방을 나왔습니다.');
  });

  // Init
  enterSoloLayout();
  loadStage(1, { keepEffects: false });
  showTitleOverlay();

  // Auto-open lobby when visiting an invite link (?room=XXXX)
  const urlRoom = new URLSearchParams(window.location.search).get('room');
  if (urlRoom) {
    openLobby(urlRoom);
    setLobbyStatus(`초대 코드(${netUtils.sanitizeCode(urlRoom)})가 입력되었습니다. 입장하기를 눌러주세요!`, 'ok');
  }

  requestAnimationFrame(loop);
})();
