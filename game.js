(function () {
  'use strict';

  const THEMES = window.GP_THEMES;
  const I18N   = window.GP_I18N;
  const FONT_STACK = '"Vazirmatn","Segoe UI",Tahoma,"Geeza Pro","Noto Naskh Arabic",system-ui,sans-serif';
  const STORAGE_KEY = 'gp_state_v1';

  /* ---------- grid limits ---------- */
  const MIN_COLS = 14, MAX_COLS = 28;
  const MIN_ROWS = 11, MAX_ROWS = 22;
  const MIN_CELL = 20, MAX_CELL = 72;

  /* ---------- state ---------- */
  const state = {
    cols: 22, rows: 18, cell: 48,
    boxW: 124, boxH: 52,
    snake: [],
    dir: { x: 1, y: 0 },
    queue: [],
    score: 0,
    best: 0,
    greenEaten: 0,
    boxes: [],
    acc: 0,
    speed: 7,
    paused: false,
    over: false,
    won: false,
    overlayKind: null,
    theme: 'sprout',
    lang: 'fa'
  };

  let canvas, ctx, lastTs = 0, msgTimer = null;
  let deferredPrompt = null;
  let resizeTimer = null;
  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* =========================================================
     HELPERS
     ========================================================= */
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function hexToRgb(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function mix(c1, c2, t) {
    const a = hexToRgb(c1), b = hexToRgb(c2);
    const r = Math.round(a[0] + (b[0] - a[0]) * t);
    const g = Math.round(a[1] + (b[1] - a[1]) * t);
    const bl = Math.round(a[2] + (b[2] - a[2]) * t);
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
  }

  function currentTheme() {
    return THEMES.find(t => t.id === state.theme) || THEMES[0];
  }

  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  /* =========================================================
     PERSISTENCE (localStorage)
     ========================================================= */
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      return JSON.parse(raw);
    } catch (e) { return {}; }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        best: state.best,
        theme: state.theme,
        lang: state.lang,
        speed: state.speed
      }));
    } catch (e) { /* quota / private mode – ignore */ }
  }

  /* =========================================================
     DYNAMIC GRID (based on available space)
     ========================================================= */
  function computeGrid() {
    const wrap = document.getElementById('board-wrap');
    const availW = Math.max(320, wrap.clientWidth - 4);
    const availH = Math.max(280, wrap.clientHeight - 4);

    let cell = 48;
    let cols = Math.floor(availW / cell);
    let rows = Math.floor(availH / cell);

    // Too many cells? grow the cell
    while ((cols > MAX_COLS || rows > MAX_ROWS) && cell < MAX_CELL) {
      cell += 2;
      cols = Math.floor(availW / cell);
      rows = Math.floor(availH / cell);
    }

    // Too few cells? shrink the cell
    while ((cols < MIN_COLS || rows < MIN_ROWS) && cell > MIN_CELL) {
      cell -= 2;
      cols = Math.floor(availW / cell);
      rows = Math.floor(availH / cell);
    }

    cols = Math.max(MIN_COLS, Math.min(MAX_COLS, cols));
    rows = Math.max(MIN_ROWS, Math.min(MAX_ROWS, rows));

    return { cols, rows, cell };
  }

  function initCanvas(grid) {
    const g = grid || computeGrid();
    state.cols = g.cols;
    state.rows = g.rows;
    state.cell = g.cell;

    // box dimensions scale gently with cell size
    state.boxW = Math.max(72, Math.min(130, Math.round(state.cell * 2.5)));
    state.boxH = Math.max(30, Math.min(54, Math.round(state.cell * 1.05)));

    canvas.width  = state.cols * state.cell;
    canvas.height = state.rows * state.cell;
  }

  /* =========================================================
     THEME + LANGUAGE
     ========================================================= */
  function applyTheme(id) {
    const t = THEMES.find(x => x.id === id) || THEMES[0];
    state.theme = t.id;
    const root = document.documentElement;
    Object.keys(t.css).forEach(k => root.style.setProperty(k, t.css[k]));
    root.style.colorScheme = t.dark ? 'dark' : 'light';
  }

  function buildThemeSelect() {
    const sel = document.getElementById('theme-select');
    const cur = state.theme;
    sel.innerHTML = '';
    THEMES.forEach(t => {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.name[state.lang];
      sel.appendChild(o);
    });
    sel.value = cur;
  }

  function updatePauseBtn() {
    const btn = document.getElementById('pause-btn');
    btn.textContent = state.paused ? I18N.dict.resume[state.lang] : I18N.dict.pause[state.lang];
    btn.setAttribute('aria-pressed', state.paused ? 'true' : 'false');
  }

  function applyLanguage(lang) {
    state.lang = lang;
    document.documentElement.lang = lang;
    document.documentElement.dir = (lang === 'fa') ? 'rtl' : 'ltr';

    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      const entry = I18N.dict[key];
      if (entry) el.textContent = entry[lang];
    });

    buildThemeSelect();
    updatePauseBtn();
    updateHUD();
    if (state.overlayKind) showOverlay(state.overlayKind);
  }

  /* =========================================================
     HUD / MESSAGE
     ========================================================= */
  function updateHUD() {
    document.getElementById('val-score').textContent = state.score;
    document.getElementById('val-best').textContent  = state.best;
    document.getElementById('val-len').textContent   = state.snake.length;

    const leftGreen = state.boxes.filter(b => b.type === 'green').length;
    document.getElementById('val-left').textContent = leftGreen;

    const pct = Math.round((state.greenEaten / 10) * 100);
    document.getElementById('bar-fill').style.width = pct + '%';
    document.getElementById('bar-text').textContent = pct + '%';
    document.getElementById('growth-bar').setAttribute('aria-valuenow', pct);
  }

  function showMessage(text, type) {
    const el = document.getElementById('message');
    el.textContent = text;
    el.className = 'message' + (type ? ' ' + type : '');
    el.style.opacity = '1';
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => { el.style.opacity = '.62'; }, 3200);
  }

  function showMsgFromList(list, type) {
    const item = pick(list);
    showMessage(item[state.lang], type);
  }

  /* =========================================================
     GAME SETUP
     ========================================================= */
  function resetGame() {
    const sx = Math.floor(state.cols / 2);
    const sy = Math.floor(state.rows / 2);

    state.snake = [];
    for (let i = 0; i < 4; i++) state.snake.push({ x: sx - i, y: sy });

    state.dir = { x: 1, y: 0 };
    state.queue = [];
    state.score = 0;
    state.greenEaten = 0;
    state.acc = 0;
    state.paused = false;
    state.over = false;
    state.won = false;
    state.overlayKind = null;

    document.getElementById('overlay').classList.remove('show');

    spawnBoxes();
    updatePauseBtn();
    updateHUD();

    showMessage(
      state.lang === 'fa'
        ? 'با کلیدهای جهت‌دار جوانه را هدایت کن و عوامل موفقیت را جمع کن.'
        : 'Use the arrow keys to guide the sprout and collect success factors.',
      ''
    );
  }

  function spawnBoxes() {
    state.boxes = [];
    const pool = [];
    I18N.greenItems.forEach(it => pool.push({ type: 'green', item: it }));
    I18N.redItems.forEach(it   => pool.push({ type: 'red',   item: it }));
    shuffle(pool);

    const W = state.cols * state.cell;
    const H = state.rows * state.cell;
    const BW = state.boxW, BH = state.boxH;
    const placed = [];

    for (const entry of pool) {
      let ok = false, tries = 0, pos = null;

      while (!ok && tries < 600) {
        tries++;
        pos = {
          x: BW / 2 + 8 + Math.random() * Math.max(1, W - BW - 16),
          y: BH / 2 + 8 + Math.random() * Math.max(1, H - BH - 16)
        };
        ok = true;

        for (const p of placed) {
          if (Math.abs(p.x - pos.x) < BW + 8 && Math.abs(p.y - pos.y) < BH + 8) {
            ok = false; break;
          }
        }
        if (ok) {
          for (const s of state.snake) {
            const px = s.x * state.cell + state.cell / 2;
            const py = s.y * state.cell + state.cell / 2;
            if (Math.abs(px - pos.x) < BW / 2 + state.cell &&
                Math.abs(py - pos.y) < BH / 2 + state.cell) {
              ok = false; break;
            }
          }
        }
      }

      const angle = Math.random() * Math.PI * 2;
      const speed = prefersReducedMotion ? 0 : (14 + Math.random() * 16);

      const box = {
        x: pos.x, y: pos.y,
        w: BW, h: BH,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        type: entry.type,
        item: entry.item
      };
      placed.push(box);
      state.boxes.push(box);
    }
  }

  /* =========================================================
     MOVEMENT
     ========================================================= */
  function updateBoxes(dt) {
    if (prefersReducedMotion) return;

    const W = state.cols * state.cell;
    const H = state.rows * state.cell;

    for (const b of state.boxes) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      const hw = b.w / 2, hh = b.h / 2;
      if (b.x - hw < 0) { b.x = hw; b.vx = Math.abs(b.vx); }
      if (b.x + hw > W) { b.x = W - hw; b.vx = -Math.abs(b.vx); }
      if (b.y - hh < 0) { b.y = hh; b.vy = Math.abs(b.vy); }
      if (b.y + hh > H) { b.y = H - hh; b.vy = -Math.abs(b.vy); }
    }
  }

  function findBoxAtCell(cx, cy) {
    const px = cx * state.cell + state.cell / 2;
    const py = cy * state.cell + state.cell / 2;
    for (let i = 0; i < state.boxes.length; i++) {
      const b = state.boxes[i];
      if (px > b.x - b.w / 2 && px < b.x + b.w / 2 &&
          py > b.y - b.h / 2 && py < b.y + b.h / 2) {
        return i;
      }
    }
    return -1;
  }

  function queueDir(x, y) {
    if (state.over || state.paused) return;
    const last = state.queue.length ? state.queue[state.queue.length - 1] : state.dir;
    if (last.x === -x && last.y === -y) return;
    if (last.x === x && last.y === y) return;
    if (state.queue.length < 2) state.queue.push({ x: x, y: y });
  }

  function step() {
    if (state.queue.length) {
      const d = state.queue.shift();
      if (!(d.x === -state.dir.x && d.y === -state.dir.y)) state.dir = d;
    }

    const head = state.snake[0];
    const nx = head.x + state.dir.x;
    const ny = head.y + state.dir.y;

    if (nx < 0 || ny < 0 || nx >= state.cols || ny >= state.rows) {
      endGame('wall');
      return;
    }

    for (let i = 0; i < state.snake.length - 1; i++) {
      if (state.snake[i].x === nx && state.snake[i].y === ny) {
        endGame('self');
        return;
      }
    }

    state.snake.unshift({ x: nx, y: ny });

    const bi = findBoxAtCell(nx, ny);

    if (bi >= 0) {
      const box = state.boxes[bi];
      state.boxes.splice(bi, 1);

      if (box.type === 'green') {
        state.score += 10;
        state.greenEaten++;
        if (state.score > state.best) { state.best = state.score; saveSettings(); }
        showMsgFromList(I18N.msgGood, 'good');

        if (state.greenEaten >= 10) {
          updateHUD();
          endGame('win');
          return;
        }
      } else {
        state.score = Math.max(0, state.score - 5);
        state.snake.pop();
        if (state.snake.length > 2) state.snake.pop();
        showMsgFromList(I18N.msgBad, 'bad');
      }
    } else {
      state.snake.pop();
    }

    updateHUD();
  }

  /* =========================================================
     END / OVERLAY
     ========================================================= */
  function endGame(kind) {
    state.over = true;
    state.won = (kind === 'win');
    state.overlayKind = kind;
    updateHUD();
    showOverlay(kind);
  }

  function showOverlay(kind) {
    const ov = document.getElementById('overlay');
    const title = document.getElementById('ov-title');
    const text = document.getElementById('ov-text');
    const btn = document.getElementById('ov-btn');
    const L = state.lang;

    if (kind === 'win') {
      title.textContent = L === 'fa' ? '🎉 پیروزی!' : '🎉 Victory!';
      text.textContent = L === 'fa'
        ? 'تبریک! تمام موانع را کنار زدی و جوانه‌ات شکوفا شد. رشد فردی تو کامل شد.'
        : 'Congratulations! You cleared every obstacle and your sprout bloomed. Your personal growth is complete.';
    } else if (kind === 'wall') {
      title.textContent = L === 'fa' ? 'پایان بازی' : 'Game Over';
      text.textContent = L === 'fa'
        ? 'جوانه به دیوار برخورد کرد. دوباره تلاش کن و مسیر بهتری انتخاب کن!'
        : 'The sprout hit the wall. Try again and choose a better path!';
    } else {
      title.textContent = L === 'fa' ? 'پایان بازی' : 'Game Over';
      text.textContent = L === 'fa'
        ? 'جوانه با خودش برخورد کرد. مسیر حرکت را بهتر مدیریت کن!'
        : 'The sprout collided with itself. Manage your path better!';
    }

    btn.textContent = I18N.dict.restart[L];
    ov.classList.add('show');
  }

  /* =========================================================
     RENDERING
     ========================================================= */
  function drawBox(b, c) {
    const isGreen = b.type === 'green';
    const bg     = isGreen ? c.greenBg     : c.redBg;
    const border = isGreen ? c.greenBorder : c.redBorder;
    const txt    = isGreen ? c.greenText   : c.redText;

    ctx.save();
    ctx.shadowColor = border;
    ctx.shadowBlur = 12;
    roundRect(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 12);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.restore();

    roundRect(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 12);
    ctx.lineWidth = 2;
    ctx.strokeStyle = border;
    ctx.stroke();

    const label = b.item[state.lang] || b.item.fa;
    let fs = Math.min(14, Math.round(b.h * 0.32));
    ctx.font = 'bold ' + fs + 'px ' + FONT_STACK;
    while (ctx.measureText(label).width > b.w - 12 && fs > 7) {
      fs -= 0.5;
      ctx.font = 'bold ' + fs + 'px ' + FONT_STACK;
    }
    ctx.fillStyle = txt;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, b.x, b.y + 1);
  }

  function drawLeaf(x, y, angle, color, scale) {
    const s = scale || 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.ellipse(0, 0, 9 * s, 5.5 * s, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10 * s;
    ctx.fill();
    ctx.restore();
  }

  function drawSnake(c) {
    const s = state.snake;
    const n = s.length;
    const cell = state.cell;
    const scale = cell / 48;

    for (let i = n - 1; i >= 0; i--) {
      const seg = s[i];
      const cx = seg.x * cell + cell / 2;
      const cy = seg.y * cell + cell / 2;
      const t = n > 1 ? i / (n - 1) : 0;
      const rad = cell * (0.40 - 0.14 * t);

      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fillStyle = (i === 0) ? c.head : mix(c.body, c.tail, t);
      ctx.shadowColor = (i === 0) ? c.head : c.body;
      ctx.shadowBlur = (i === 0) ? 20 : 8;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    const h = s[0];
    const hx = h.x * cell + cell / 2;
    const hy = h.y * cell + cell / 2;

    const dx = state.dir.x, dy = state.dir.y;
    const px = -dy, py = dx;
    const off = cell * 0.15;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.arc(hx + dx * off + px * off, hy + dy * off + py * off, 2.4 * scale, 0, Math.PI * 2);
    ctx.arc(hx + dx * off - px * off, hy + dy * off - py * off, 2.4 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = c.leaf;
    ctx.lineWidth = 2.6 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx, hy - cell * 0.18);
    ctx.lineTo(hx, hy - cell * 0.46);
    ctx.stroke();

    drawLeaf(hx - 9 * scale, hy - cell * 0.52,  0.75, c.leaf, scale);
    drawLeaf(hx + 9 * scale, hy - cell * 0.52, -0.75, c.leaf, scale);
  }

  function render() {
    const c = currentTheme().canvas;
    const W = state.cols * state.cell;
    const H = state.rows * state.cell;

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= state.cols; x++) {
      ctx.moveTo(x * state.cell + 0.5, 0);
      ctx.lineTo(x * state.cell + 0.5, H);
    }
    for (let y = 0; y <= state.rows; y++) {
      ctx.moveTo(0, y * state.cell + 0.5);
      ctx.lineTo(W, y * state.cell + 0.5);
    }
    ctx.stroke();

    for (const b of state.boxes) drawBox(b, c);

    drawSnake(c);

    if (state.paused && !state.over) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px ' + FONT_STACK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(state.lang === 'fa' ? 'توقف' : 'Paused', W / 2, H / 2);
    }
  }

  /* =========================================================
     MAIN LOOP
     ========================================================= */
  function loop(ts) {
    requestAnimationFrame(loop);

    if (!lastTs) lastTs = ts;
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.1) dt = 0.1;

    if (!state.over && !state.paused) {
      updateBoxes(dt);

      state.acc += dt;
      const stepTime = 1 / state.speed;
      let guard = 0;

      while (state.acc >= stepTime && !state.over && guard < 5) {
        state.acc -= stepTime;
        step();
        guard++;
      }
    }

    render();
  }

  /* =========================================================
     INPUT
     ========================================================= */
  function bindEvents() {
    window.addEventListener('keydown', function (e) {
      const k = e.key;

      if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' ||
          k === 'ArrowRight' || k === ' ') {
        e.preventDefault();
      }

      if (k === 'ArrowUp'    || k === 'w' || k === 'W') queueDir(0, -1);
      else if (k === 'ArrowDown'  || k === 's' || k === 'S') queueDir(0, 1);
      else if (k === 'ArrowLeft'  || k === 'a' || k === 'A') queueDir(-1, 0);
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') queueDir(1, 0);
      else if (k === ' ' || k === 'p' || k === 'P') togglePause();
      else if (k === 'r' || k === 'R') resetGame();
    });

    let touchStart = null;

    canvas.addEventListener('touchstart', function (e) {
      const t = e.touches[0];
      touchStart = { x: t.clientX, y: t.clientY };
    }, { passive: true });

    canvas.addEventListener('touchmove', function (e) {
      e.preventDefault();
    }, { passive: false });

    canvas.addEventListener('touchend', function (e) {
      if (!touchStart) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStart.x;
      const dy = t.clientY - touchStart.y;
      touchStart = null;

      if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;

      if (Math.abs(dx) > Math.abs(dy)) queueDir(dx > 0 ? 1 : -1, 0);
      else queueDir(0, dy > 0 ? 1 : -1);
    }, { passive: true });

    document.getElementById('theme-select').addEventListener('change', function (e) {
      applyTheme(e.target.value);
      saveSettings();
    });

    document.getElementById('lang-select').addEventListener('change', function (e) {
      applyLanguage(e.target.value);
      updateHUD();
      saveSettings();
    });

    document.getElementById('speed').addEventListener('input', function (e) {
      state.speed = parseInt(e.target.value, 10);
      document.getElementById('speed-val').textContent = e.target.value;
      saveSettings();
    });

    document.getElementById('restart-btn').addEventListener('click', resetGame);
    document.getElementById('ov-btn').addEventListener('click', resetGame);
    document.getElementById('pause-btn').addEventListener('click', togglePause);

    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        const g = computeGrid();
        if (g.cols !== state.cols || g.rows !== state.rows || g.cell !== state.cell) {
          initCanvas(g);
          resetGame();
        }
      }, 250);
    });

    window.addEventListener('orientationchange', function () {
      setTimeout(function () {
        const g = computeGrid();
        if (g.cols !== state.cols || g.rows !== state.rows || g.cell !== state.cell) {
          initCanvas(g);
          resetGame();
        }
      }, 400);
    });
  }

  function togglePause() {
    if (state.over) return;
    state.paused = !state.paused;
    state.acc = 0;
    updatePauseBtn();
  }

  /* =========================================================
     PWA INSTALL PROMPT
     ========================================================= */
  function bindInstall() {
    const btn = document.getElementById('install-btn');
    if (!btn) return;

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      btn.hidden = false;
    });

    btn.addEventListener('click', async function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try {
        await deferredPrompt.userChoice;
      } catch (err) { /* ignore */ }
      deferredPrompt = null;
      btn.hidden = true;
    });

    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      btn.hidden = true;
    });
  }

  /* =========================================================
     SERVICE WORKER REGISTRATION
     ========================================================= */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function (err) {
        console.warn('SW registration failed:', err);
      });
    });
  }

  /* =========================================================
     BOOT
     ========================================================= */
  function init() {
    canvas = document.getElementById('game');
    ctx = canvas.getContext('2d');

    // restore saved settings
    const saved = loadSettings();
    if (saved.theme && THEMES.find(t => t.id === saved.theme)) state.theme = saved.theme;
    if (saved.lang === 'fa' || saved.lang === 'en') state.lang = saved.lang;
    if (typeof saved.speed === 'number') state.speed = Math.max(4, Math.min(14, saved.speed));
    if (typeof saved.best === 'number') state.best = saved.best;

    applyTheme(state.theme);
    initCanvas();
    bindEvents();
    bindInstall();
    registerSW();

    applyLanguage(state.lang);

    document.getElementById('lang-select').value = state.lang;
    document.getElementById('speed').value = state.speed;
    document.getElementById('speed-val').textContent = state.speed;

    resetGame();
    requestAnimationFrame(loop);

    // second layout pass once fonts / widths settle
    setTimeout(function () {
      const g = computeGrid();
      if (g.cols !== state.cols || g.rows !== state.rows || g.cell !== state.cell) {
        initCanvas(g);
        resetGame();
      }
    }, 150);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();