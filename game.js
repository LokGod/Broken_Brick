(() => {
  'use strict';

  const TOTAL_STAGES = 10;
  const WORLD_W = 800;
  const WORLD_H = 580;
  const BEST_KEY = 'broken_brick_best_score_v1';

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

  // DOM elements
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const hudStage = document.getElementById('hud-stage');
  const hudScore = document.getElementById('hud-score');
  const hudBest = document.getElementById('hud-best');
  const hudLives = document.getElementById('hud-lives');
  const stageDots = document.getElementById('stage-dots');
  const statusPills = document.getElementById('status-pills');

  const overlay = document.getElementById('overlay');
  const overlayKicker = document.getElementById('overlay-kicker');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayDesc = document.getElementById('overlay-desc');
  const overlayStats = document.getElementById('overlay-stats');
  const overlayLegend = document.getElementById('overlay-legend');
  const btnPrimary = document.getElementById('btn-primary');
  const btnSecondary = document.getElementById('btn-secondary');

  const btnReroll = document.getElementById('btn-reroll');
  const btnSound = document.getElementById('btn-sound');
  const btnPause = document.getElementById('btn-pause');

  // HiDPI canvas setup
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = WORLD_W * dpr;
    canvas.height = WORLD_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  // Audio synthesizer (no external files)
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

    paddle() {
      this.tone(240, 0.06, 'triangle', 0.09, 320);
    }

    wall() {
      this.tone(180, 0.04, 'sine', 0.05, 140);
    }

    brick(combo) {
      const base = 360 + Math.min(combo, 12) * 32;
      this.tone(base, 0.08, 'triangle', 0.085, base * 1.18);
    }

    steel() {
      this.tone(520, 0.05, 'square', 0.04, 380);
    }

    toughHit() {
      this.tone(300, 0.07, 'square', 0.05, 220);
    }

    powerup() {
      this.tone(520, 0.08, 'sine', 0.08, 780);
      setTimeout(() => this.tone(780, 0.12, 'sine', 0.08, 1040), 60);
    }

    loseLife() {
      this.tone(280, 0.22, 'sawtooth', 0.07, 90);
    }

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

  // Game state
  let mode = 'title'; // 'title' | 'playing' | 'paused' | 'stageClear' | 'gameOver' | 'victory'
  let stage = 1;
  let score = 0;
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
  let lives = 3;
  let combo = 0;
  let shakeTime = 0;
  let shakePower = 0;
  let stageBannerTimer = 0;
  let lastTime = 0;

  let paddle = { x: WORLD_W / 2 - BASE_PADDLE_W / 2, w: BASE_PADDLE_W, targetW: BASE_PADDLE_W };
  let balls = [];
  let bricks = [];
  let powerups = [];
  let particles = [];
  let popups = [];

  // Temporary effect timers (seconds)
  let effects = {
    wide: 0,
    slow: 0,
    pierce: 0,
  };

  // Input state
  const keys = { left: false, right: false };
  let pointerActive = false;
  let pointerX = WORLD_W / 2;

  // Helpers
  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function randInt(min, max) {
    return Math.floor(rand(min, max + 1));
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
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
    return 335 + (stageNum - 1) * 19;
  }

  // Generate random symmetric brick pattern for the given stage (1~10)
  function generateStageBricks(stageNum, attempt = 0) {
    const list = [];
    const palette = PALETTES[(stageNum - 1 + randInt(0, PALETTES.length - 1)) % PALETTES.length];
    const rows = clamp(4 + Math.floor((stageNum + 1) / 2), 4, 9);
    const halfCols = Math.ceil(BRICK_COLS / 2);

    // Pick a random pattern bias per generation so every run feels distinct
    const patternStyle = randInt(0, 3);
    const density = clamp(0.62 + stageNum * 0.025 + rand(-0.06, 0.06), 0.56, 0.92);
    const hp2Chance = stageNum >= 2 ? clamp((stageNum - 1) * 0.065, 0.08, 0.36) : 0;
    const hp3Chance = stageNum >= 4 ? clamp((stageNum - 3) * 0.045, 0.06, 0.24) : 0;
    const steelChance = stageNum >= 6 ? clamp((stageNum - 5) * 0.022, 0.03, 0.09) : 0;
    const itemChance = 0.14;

    let steelCount = 0;
    const maxSteel = Math.min(4, Math.floor((stageNum - 4) / 2) * 2); // Always even for symmetry

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < halfCols; c++) {
        let filled = Math.random() < density;

        if (patternStyle === 1) {
          // Diamond / pyramid bias
          const centerDist = Math.abs(c - (halfCols - 1)) + Math.abs(r - (rows - 1) / 2);
          filled = centerDist < rows * 0.72 && Math.random() < density + 0.15;
        } else if (patternStyle === 2) {
          // Checkerboard-inspired clusters
          if ((r + c) % 2 === 0) filled = Math.random() < Math.min(0.95, density + 0.2);
          else filled = Math.random() < Math.max(0.25, density - 0.32);
        } else if (patternStyle === 3) {
          // Horizontal bands with gaps
          if (r % 3 === 1 && Math.random() < 0.35) filled = false;
        }

        if (!filled) continue;

        const mirrorC = BRICK_COLS - 1 - c;
        const isCenter = c === mirrorC;

        // Choose brick type
        let type = 'normal';
        let maxHp = 1;
        let hasItem = false;

        const roll = Math.random();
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
        } else {
          maxHp = 1;
        }

        if (type !== 'steel' && Math.random() < itemChance) {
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

    // Guarantee at least 12 breakable bricks so a stage is always meaningful
    const breakable = list.filter((b) => b.type !== 'steel');
    if (breakable.length < 12 && attempt < 8) {
      return generateStageBricks(stageNum, attempt + 1);
    }

    // Fallback: ensure a solid row if repeated random draws were too sparse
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

    // Guarantee at least 1 item brick per stage
    if (!breakable.some((b) => b.hasItem)) {
      breakable[randInt(0, breakable.length - 1)].hasItem = true;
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
    if (launched) {
      sfx.paddle();
    }
  }

  function getCurrentBallSpeed(ball) {
    const slowMult = effects.slow > 0 ? 0.72 : 1;
    return ball.speed * slowMult;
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
    // Prevent nearly-horizontal infinite bouncing
    const minVy = target * 0.24;
    if (Math.abs(ball.vy) < minVy) {
      const signY = ball.vy >= 0 ? 1 : -1;
      const signX = ball.vx >= 0 ? 1 : -1;
      ball.vy = signY * minVy;
      ball.vx = signX * Math.sqrt(Math.max(1, target * target - ball.vy * ball.vy));
    }
  }

  function loadStage(stageNum, { keepEffects = false } = {}) {
    stage = stageNum;
    bricks = generateStageBricks(stageNum);
    powerups = [];
    particles = [];
    popups = [];
    combo = 0;

    if (!keepEffects) {
      effects.wide = 0;
      effects.slow = 0;
      effects.pierce = 0;
    }

    paddle.targetW = effects.wide > 0 ? BASE_PADDLE_W * 1.48 : BASE_PADDLE_W;
    paddle.w = paddle.targetW;
    paddle.x = clamp(paddle.x, 8, WORLD_W - paddle.w - 8);
    balls = [createAttachedBall()];
    stageBannerTimer = 1.6;
    updateHUD();
  }

  function startNewGame() {
    score = 0;
    lives = 3;
    paddle.x = WORLD_W / 2 - BASE_PADDLE_W / 2;
    loadStage(1, { keepEffects: false });
    mode = 'playing';
    hideOverlay();
    sfx.ensure();
  }

  function nextStage() {
    if (stage < TOTAL_STAGES) {
      loadStage(stage + 1, { keepEffects: false });
      mode = 'playing';
      hideOverlay();
    } else {
      startNewGame();
    }
  }

  function rerollCurrentStage() {
    if (mode !== 'playing' && mode !== 'paused') return;
    loadStage(stage, { keepEffects: false });
    mode = 'playing';
    hideOverlay();
    addPopup(WORLD_W / 2, WORLD_H * 0.44, '랜덤 재배치!', '#38bdf8', 22);
  }

  function togglePause() {
    if (mode === 'playing') {
      mode = 'paused';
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
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }
  }

  // UI helpers
  function updateHUD() {
    hudStage.textContent = `${stage} / ${TOTAL_STAGES}`;
    hudScore.textContent = score.toLocaleString('ko-KR');
    hudBest.textContent = bestScore.toLocaleString('ko-KR');

    // Lives
    hudLives.innerHTML = '';
    const maxDisplay = Math.max(3, lives);
    for (let i = 0; i < maxDisplay; i++) {
      const dot = document.createElement('span');
      dot.className = 'life-heart' + (i >= lives ? ' lost' : '');
      hudLives.appendChild(dot);
    }

    // Stage progress dots
    stageDots.innerHTML = '';
    for (let i = 1; i <= TOTAL_STAGES; i++) {
      const el = document.createElement('span');
      el.className = 'stage-dot';
      if (i < stage || (mode === 'victory' && i <= TOTAL_STAGES)) {
        el.classList.add('cleared');
      } else if (i === stage && mode !== 'victory') {
        el.classList.add('current');
      }
      stageDots.appendChild(el);
    }

    // Power-up pills
    statusPills.innerHTML = '';
    const activeList = [
      { key: 'wide', label: '패들 확장', color: '#34d399' },
      { key: 'slow', label: '슬로우', color: '#a78bfa' },
      { key: 'pierce', label: '관통볼', color: '#fb923c' },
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
  }

  function showOverlay({
    kicker,
    title,
    desc,
    primaryLabel,
    secondaryLabel = null,
    showStats = false,
    showLegend = false,
  }) {
    overlayKicker.textContent = kicker;
    overlayTitle.textContent = title;
    overlayDesc.innerHTML = desc;
    btnPrimary.textContent = primaryLabel;

    if (secondaryLabel) {
      btnSecondary.textContent = secondaryLabel;
      btnSecondary.hidden = false;
    } else {
      btnSecondary.hidden = true;
    }

    if (showStats) {
      overlayStats.hidden = false;
      overlayStats.innerHTML = `
        <div class="stat-box"><span>스테이지</span><strong>${stage} / ${TOTAL_STAGES}</strong></div>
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
    popups.push({
      x,
      y,
      text,
      color,
      size,
      life: 0.85,
      maxLife: 0.85,
    });
  }

  function addShake(power, duration = 0.12) {
    shakePower = Math.max(shakePower, power);
    shakeTime = Math.max(shakeTime, duration);
  }

  function spawnPowerup(x, y) {
    const info = pickPowerupType();
    powerups.push({
      x,
      y,
      vy: 145,
      r: 12,
      ...info,
    });
  }

  function applyPowerup(p) {
    sfx.powerup();
    score += 100;
    updateBestScore();

    if (p.id === 'wide') {
      effects.wide = 12;
      paddle.targetW = BASE_PADDLE_W * 1.48;
      addPopup(p.x, p.y, '패들 확장!', p.color, 16);
    } else if (p.id === 'slow') {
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
    // Circle vs AABB closest point
    const closestX = clamp(ball.x, brick.x, brick.x + brick.w);
    const closestY = clamp(ball.y, brick.y, brick.y + brick.h);
    const dx = ball.x - closestX;
    const dy = ball.y - closestY;

    if (dx * dx + dy * dy > ball.r * ball.r) return false;

    const pierceActive = effects.pierce > 0 && brick.type !== 'steel';

    if (!pierceActive) {
      // Determine reflection axis via overlap depth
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
      }
      updateHUD();
    } else {
      score += 20;
      updateBestScore();
      sfx.toughHit();
      spawnParticles(closestX, closestY, '#f8fafc', 6);
      addShake(2.2, 0.06);
      updateHUD();
    }

    return true;
  }

  function checkStageClear() {
    const remaining = bricks.some((b) => b.alive && b.type !== 'steel');
    if (remaining) return;

    const bonus = 500 + stage * 150;
    score += bonus;
    updateBestScore();
    updateHUD();

    if (stage >= TOTAL_STAGES) {
      mode = 'victory';
      sfx.victory();
      showOverlay({
        kicker: 'ALL CLEAR!',
        title: '10판 올 클리어! 🎉',
        desc: `모든 랜덤 스테이지를 돌파했습니다!<br>클리어 보너스 +${bonus.toLocaleString('ko-KR')}점`,
        primaryLabel: '새로 도전하기',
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

    // Always animate particles/popups gently if playing
    if (mode !== 'playing') return;

    // Timers
    let effectsChanged = false;
    for (const key of ['wide', 'slow', 'pierce']) {
      if (effects[key] > 0) {
        effects[key] = Math.max(0, effects[key] - dt);
        if (effects[key] === 0) {
          effectsChanged = true;
          if (key === 'wide') paddle.targetW = BASE_PADDLE_W;
          if (key === 'slow') balls.forEach(normalizeBallSpeed);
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

    // Balls
    for (let i = balls.length - 1; i >= 0; i--) {
      const ball = balls[i];

      if (ball.attached) {
        ball.x = paddle.x + paddle.w / 2;
        ball.y = PADDLE_Y - ball.r - 1;
        ball.trail.length = 0;
        continue;
      }

      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 9) ball.trail.shift();

      // Sub-stepping prevents tunneling on fast balls
      const steps = 2;
      const subDt = dt / steps;
      let fellOut = false;

      for (let s = 0; s < steps; s++) {
        ball.x += ball.vx * subDt;
        ball.y += ball.vy * subDt;

        // Walls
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

        // Paddle collision
        if (
          ball.vy > 0 &&
          ball.y + ball.r >= PADDLE_Y &&
          ball.y - ball.r <= PADDLE_Y + PADDLE_H &&
          ball.x + ball.r >= paddle.x &&
          ball.x - ball.r <= paddle.x + paddle.w
        ) {
          ball.y = PADDLE_Y - ball.r;
          const hitRatio = clamp((ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2), -1, 1);
          const maxAngle = Math.PI * 0.37; // ~66.6 deg
          const angle = -Math.PI / 2 + hitRatio * maxAngle;
          const speed = getCurrentBallSpeed(ball);
          ball.vx = Math.cos(angle) * speed;
          ball.vy = Math.sin(angle) * speed;
          combo = 0;
          sfx.paddle();
          spawnParticles(ball.x, PADDLE_Y, '#38bdf8', 5);
        }

        // Brick collisions
        let hitOne = false;
        for (const brick of bricks) {
          if (!brick.alive) continue;
          if (handleBrickCollision(ball, brick)) {
            hitOne = true;
            if (!(effects.pierce > 0 && brick.type !== 'steel')) {
              break;
            }
          }
        }
        if (hitOne) {
          checkStageClear();
          if (mode !== 'playing') return;
        }

        // Bottom out
        if (ball.y - ball.r > WORLD_H + 12) {
          fellOut = true;
          break;
        }
      }

      if (fellOut) {
        balls.splice(i, 1);
      }
    }

    // Lose life if all balls are gone
    if (balls.length === 0) {
      lives -= 1;
      combo = 0;
      effects.wide = 0;
      effects.slow = 0;
      effects.pierce = 0;
      paddle.targetW = BASE_PADDLE_W;
      addShake(6, 0.2);
      sfx.loseLife();
      updateHUD();

      if (lives <= 0) {
        mode = 'gameOver';
        sfx.gameOver();
        showOverlay({
          kicker: 'GAME OVER',
          title: '아쉽습니다!',
          desc: `${stage}판에서 모든 생명을 잃었습니다.<br>다시 도전해서 10판까지 깨보세요!`,
          primaryLabel: '다시 시작하기',
          showStats: true,
          showLegend: false,
        });
      } else {
        balls = [createAttachedBall()];
      }
    }

    // Falling power-ups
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

      if (p.y - p.r > WORLD_H + 20) {
        powerups.splice(i, 1);
      }
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 320 * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    // Floating popups
    for (let i = popups.length - 1; i >= 0; i--) {
      const pp = popups[i];
      pp.y -= 38 * dt;
      pp.life -= dt;
      if (pp.life <= 0) popups.splice(i, 1);
    }
  }

  // Rendering
  function drawRoundedRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function render() {
    ctx.save();

    if (shakeTime > 0) {
      const sx = rand(-shakePower, shakePower);
      const sy = rand(-shakePower, shakePower);
      ctx.translate(sx, sy);
    }

    // Background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    bgGrad.addColorStop(0, '#0f172a');
    bgGrad.addColorStop(1, '#090e1a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Subtle background grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
    ctx.lineWidth = 1;
    for (let x = 40; x < WORLD_W; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_H);
      ctx.stroke();
    }
    for (let y = 40; y < WORLD_H; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_W, y);
      ctx.stroke();
    }

    // Bricks
    const timeSec = performance.now() / 1000;
    for (const b of bricks) {
      if (!b.alive) continue;

      drawRoundedRect(b.x, b.y, b.w, b.h, 5);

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

        // Corner rivets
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

        // Gloss highlight
        const shine = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h * 0.55);
        shine.addColorStop(0, 'rgba(255,255,255,0.34)');
        shine.addColorStop(1, 'rgba(255,255,255,0.0)');
        drawRoundedRect(b.x + 1, b.y + 1, b.w - 2, b.h * 0.55, 4);
        ctx.fillStyle = shine;
        ctx.fill();

        // Damage crack lines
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

        // Item brick sparkle indicator
        if (b.hasItem) {
          const pulse = 0.55 + Math.sin(timeSec * 6 + b.x) * 0.45;
          ctx.save();
          ctx.globalAlpha = pulse;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(b.x + b.w / 2, b.y + b.h / 2, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          drawRoundedRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2, 4);
          ctx.strokeStyle = `rgba(255, 255, 255, ${0.4 + pulse * 0.4})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      if (b.flash > 0) {
        drawRoundedRect(b.x, b.y, b.w, b.h, 5);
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
    const paddleColor = effects.wide > 0 ? '#34d399' : '#38bdf8';
    ctx.shadowColor = paddleColor;
    ctx.shadowBlur = 14;
    const pGrad = ctx.createLinearGradient(paddle.x, PADDLE_Y, paddle.x, PADDLE_Y + PADDLE_H);
    pGrad.addColorStop(0, '#f8fafc');
    pGrad.addColorStop(0.35, paddleColor);
    pGrad.addColorStop(1, effects.wide > 0 ? '#059669' : '#0284c7');
    drawRoundedRect(paddle.x, PADDLE_Y, paddle.w, PADDLE_H, 7);
    ctx.fillStyle = pGrad;
    ctx.fill();
    ctx.restore();

    // Balls + trails
    for (const ball of balls) {
      const ballColor = effects.pierce > 0 ? '#fb923c' : '#f8fafc';
      for (let i = 0; i < ball.trail.length; i++) {
        const t = ball.trail[i];
        const ratio = (i + 1) / ball.trail.length;
        ctx.fillStyle =
          effects.pierce > 0
            ? `rgba(251, 146, 60, ${ratio * 0.35})`
            : `rgba(56, 189, 248, ${ratio * 0.28})`;
        ctx.beginPath();
        ctx.arc(t.x, t.y, ball.r * (0.45 + ratio * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.shadowColor = effects.pierce > 0 ? '#fb923c' : '#7dd3fc';
      ctx.shadowBlur = 14;
      ctx.fillStyle = ballColor;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Launch hint when ball is attached
    if (mode === 'playing' && balls.some((b) => b.attached)) {
      ctx.save();
      ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.font = '600 13px "Pretendard", "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('클릭 또는 Space 키로 발사', WORLD_W / 2, PADDLE_Y - 26);
      ctx.restore();
    }

    // Stage banner flash
    if (mode === 'playing' && stageBannerTimer > 0) {
      const alpha = Math.min(1, stageBannerTimer);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 28px "Pretendard", "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(56, 189, 248, 0.7)';
      ctx.shadowBlur = 16;
      ctx.fillText(`STAGE ${stage}`, WORLD_W / 2, WORLD_H * 0.62);
      ctx.restore();
    }

    // Particles
    for (const pt of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      ctx.restore();
    }

    // Popups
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

  function loop(timestamp) {
    if (!lastTime) lastTime = timestamp;
    const dt = Math.min(0.033, (timestamp - lastTime) / 1000);
    lastTime = timestamp;

    update(dt);
    render();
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
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      keys.left = true;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      keys.right = true;
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (mode === 'playing') {
        sfx.ensure();
        launchAttachedBalls();
      } else if (mode === 'title' || mode === 'gameOver' || mode === 'victory') {
        startNewGame();
      } else if (mode === 'stageClear') {
        nextStage();
      } else if (mode === 'paused') {
        togglePause();
      }
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      togglePause();
    } else if (e.code === 'KeyR' && mode === 'playing') {
      rerollCurrentStage();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      keys.left = false;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      keys.right = false;
    }
  });

  window.addEventListener('blur', () => {
    keys.left = false;
    keys.right = false;
  });

  btnPrimary.addEventListener('click', () => {
    sfx.ensure();
    if (mode === 'title' || mode === 'gameOver' || mode === 'victory') {
      startNewGame();
    } else if (mode === 'stageClear') {
      nextStage();
    } else if (mode === 'paused') {
      togglePause();
    }
  });

  btnSecondary.addEventListener('click', () => {
    sfx.ensure();
    startNewGame();
  });

  btnPause.addEventListener('click', () => {
    togglePause();
  });

  btnReroll.addEventListener('click', () => {
    sfx.ensure();
    rerollCurrentStage();
  });

  btnSound.addEventListener('click', () => {
    sfx.muted = !sfx.muted;
    btnSound.textContent = sfx.muted ? '🔇' : '🔊';
    btnSound.classList.toggle('muted', sfx.muted);
    if (!sfx.muted) sfx.ensure();
  });

  // Initial preview board behind title overlay
  loadStage(1, { keepEffects: false });
  showOverlay({
    kicker: '10 STAGES · RANDOM BRICKS',
    title: '브로큰 브릭',
    desc: '총 10판, 판마다 랜덤으로 배치되는 벽돌을 모두 깨보세요!<br>마우스/터치 또는 방향키(← →)로 조작할 수 있어요.',
    primaryLabel: '게임 시작',
    showStats: false,
    showLegend: true,
  });

  requestAnimationFrame(loop);
})();
