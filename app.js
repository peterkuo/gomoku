'use strict';

(() => {
  const el = id => document.getElementById(id);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const LANG_KEY = 'gomoku.language';
  const LEVEL_KEY = 'gomoku.level';
  const RULE_KEY = 'gomoku.rule';
  const EVAL_STRENGTH_KEY = 'gomoku.evalStrength';
  const PREFS_KEY = 'gomoku.prefs';
  const PREFS_SCHEMA = 1;
  const CANONICAL_URL = 'https://peterkuo.github.io/gomoku/';

  const E = GomokuEngine;
  const AI = GomokuAI;
  const Classics = typeof GomokuClassics !== 'undefined' ? GomokuClassics : { GAMES: [], getTitle: g => g.id, getNote: () => '' };
  const P2P = GomokuP2P;

  function isCoarsePointer() {
    try {
      return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    } catch { return false; }
  }

  // --- Safe versioned preferences persistence ---
  function loadPrefs() {
    const defaults = {
      schemaVersion: PREFS_SCHEMA,
      lang: null,
      level: 3,
      rule: E.RULES.FREE,
      evalStrength: 'deep',
      showForbidden: true,
      tapConfirm: null,
      bgTheme: 'warm',
      bgCustom: '#f4f1e8'
    };
    let parsed = null;
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const candidate = JSON.parse(raw);
        if (candidate && typeof candidate === 'object' && candidate.schemaVersion === PREFS_SCHEMA) {
          parsed = candidate;
        }
      }
    } catch {}
    if (parsed) {
      return {
        schemaVersion: PREFS_SCHEMA,
        lang: matchLanguage(parsed.lang) || null,
        level: (Number.isInteger(parsed.level) && parsed.level >= 1 && parsed.level <= 6) ? parsed.level : defaults.level,
        rule: (parsed.rule === E.RULES.RENJU || parsed.rule === E.RULES.FREE) ? parsed.rule : defaults.rule,
        evalStrength: (parsed.evalStrength === 'fast' || parsed.evalStrength === 'deep' || parsed.evalStrength === 'ultra')
          ? parsed.evalStrength : defaults.evalStrength,
        showForbidden: typeof parsed.showForbidden === 'boolean' ? parsed.showForbidden : defaults.showForbidden,
        tapConfirm: typeof parsed.tapConfirm === 'boolean' ? parsed.tapConfirm : null,
        bgTheme: ['warm','parchment','sage','slate','walnut','charcoal','custom'].includes(parsed.bgTheme) ? parsed.bgTheme : 'warm',
        bgCustom: (typeof parsed.bgCustom === 'string' && /^#[0-9a-f]{6}$/i.test(parsed.bgCustom)) ? parsed.bgCustom : '#f4f1e8'
      };
    }
    // Migrate legacy individual keys safely if present
    try {
      defaults.lang = matchLanguage(localStorage.getItem(LANG_KEY)) || null;
      const lv = Number(localStorage.getItem(LEVEL_KEY));
      if (lv >= 1 && lv <= 6) defaults.level = lv;
      const rl = localStorage.getItem(RULE_KEY);
      if (rl === E.RULES.RENJU || rl === E.RULES.FREE) defaults.rule = rl;
      const es = localStorage.getItem(EVAL_STRENGTH_KEY);
      if (es === 'fast' || es === 'deep' || es === 'ultra') defaults.evalStrength = es;
    } catch {}
    return defaults;
  }

  const prefs = loadPrefs();
  function savePrefs(patch) {
    Object.assign(prefs, patch, { schemaVersion: PREFS_SCHEMA });
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {}
  }
  function resetPrefs() {
    for (const k of [PREFS_KEY, LANG_KEY, LEVEL_KEY, RULE_KEY, EVAL_STRENGTH_KEY]) {
      try { localStorage.removeItem(k); } catch {}
    }
  }
  function safeReload() {
    if (typeof window.__gomokuReload === 'function') window.__gomokuReload();
    else history.go(0);
  }

  // --- Language setup ---
  const languageEl = el('language');
  let langChoice = matchLanguage(new URLSearchParams(location.search).get('lang')) || prefs.lang;
  el('version').textContent = RELEASE;
  languageEl.add(new Option('', 'auto'));
  for (const [code, text] of Object.entries(messages)) languageEl.add(new Option(text.name, code));

  function currentLang() {
    return langChoice || detectLanguage(navigator.languages, navigator.language);
  }
  function tr(key) {
    const t = messages[currentLang()] || messages.en;
    return t[key] || messages.en[key] || key;
  }

  // --- App state ---
  let savedLevel = prefs.level;
  let savedRule = prefs.rule;
  let savedEvalStrength = prefs.evalStrength;

  let mode = 'ai'; // 'ai' | 'local' | 'online' | 'study' | 'setup'
  let aiLevel = savedLevel;
  let humanColor = E.BLACK;
  let state = E.createState(savedRule);
  let aiThinking = false;
  let aiTimer = null;
  let evalOn = false;
  let evalResults = [];
  let evalThinking = false;
  let evalTimer = null;
  let evalToken = 0;
  let evalStrength = savedEvalStrength;
  let showForbidden = prefs.showForbidden;
  let tapConfirmChoice = prefs.tapConfirm; // null = auto (on for coarse pointer)
  let pendingTap = null; // { r, c } preview before confirmation
  let toastTimer = null;
  let toastFadeTimer = null;
  let lastActionEl = null;

  function isTapConfirmEnabled() {
    return typeof tapConfirmChoice === 'boolean' ? tapConfirmChoice : isCoarsePointer();
  }

  // Study mode state
  let studyGame = null;
  let studyStates = [];
  let studyPly = 0;
  let studyGuess = false;
  let studyAutoTimer = null;
  let studyCat = 'all';
  let studyReturnBackup = null;

  // Endgame setup state
  let setupBoard = new Uint8Array(E.CELLS);
  let setupTurn = E.BLACK;
  let setupRule = savedRule;
  let setupBrush = E.BLACK;
  let setupPrevMode = 'ai';
  let setupPrevState = null;

  // Dialog draft state for New Game
  let draftRule = savedRule;
  let draftSide = E.BLACK;

  // Online P2P & 2P Computer Assist state
  let pvpSession = null;
  let pvpRole = null; // 'host' | 'guest' | 'spectator'
  let pvpMyColor = E.BLACK;
  let pvpConnected = false;
  let pvpSpectatorCount = 0;
  let localAssistMode = 'off';
  let pvpAssistMode = 'off';
  let pendingConsent = null;

  function canUseEval() {
    if (mode === 'setup') return false;
    if (mode === 'ai' || mode === 'study') return true;
    if (mode === 'local') return P2P.canUseAssist(localAssistMode, state.turn);
    if (mode === 'online') {
      if (!pvpSession || !pvpConnected || pvpRole === 'spectator') return false;
      return P2P.canUseAssist(pvpAssistMode, pvpMyColor);
    }
    return false;
  }

  function assistLabel(m) {
    const norm = P2P.normalizeAssistMode(m);
    if (norm === 'both') return tr('assistBoth');
    if (norm === 'black') return tr('assistBlack');
    if (norm === 'white') return tr('assistWhite');
    return tr('assistOff');
  }

  function hideConsentBanner() {
    pendingConsent = null;
    el('pvpConsentBanner').hidden = true;
    el('pvpConsentText').textContent = '';
  }

  function showConsentBanner(consent) {
    pendingConsent = consent;
    if (consent.type === 'undo') {
      el('pvpConsentText').textContent = tr('undoReqPrompt');
    } else {
      el('pvpConsentText').textContent = tr('assistReqPrompt').replace('{mode}', assistLabel(consent.assist));
    }
    el('pvpConsentBanner').hidden = false;
  }

  function closeAllDialogs() {
    for (const d of document.querySelectorAll('dialog[open]')) {
      try { d.close(); } catch {}
    }
  }

  window.__gomokuCanUpdate = () => state.history.length === 0 && !pvpSession;

  // Track last clicked interactive element for anchored toast
  document.addEventListener('pointerdown', ev => {
    const btn = ev.target && ev.target.closest ? ev.target.closest('button, select') : null;
    if (btn) lastActionEl = btn;
  }, true);

  // --- Populate selects ---
  const levelSelect = el('levelSelect');
  for (let lv = 1; lv <= 6; lv++) {
    levelSelect.add(new Option('Lv.' + lv, String(lv)));
  }
  levelSelect.value = String(aiLevel);
  el('evalStrengthSelect').value = evalStrength;
  el('pvpRuleSelect').value = state.rule;
  el('pvpLocalRuleSelect').value = state.rule;
  const tapConfirmToggle = el('tapConfirmToggle');
  if (tapConfirmToggle) {
    tapConfirmToggle.checked = isTapConfirmEnabled();
    tapConfirmToggle.onchange = () => {
      tapConfirmChoice = Boolean(tapConfirmToggle.checked);
      pendingTap = null;
      savePrefs({ tapConfirm: tapConfirmChoice });
      renderBoard();
    };
  }

  // R163 eye-care background presets & WCAG luminance derivation
  let bgTheme = prefs.bgTheme || 'warm';
  let bgCustom = prefs.bgCustom || '#f4f1e8';
  const BG_PRESETS = {
    warm: { bg: '#f4f1e8', surface: '#fbf9f3', btn: '#e7e2d5', btnHover: '#dfd9ca', btnActive: '#dcd5c4', ink: '#2c2a26', muted: '#5f584e', line: '#d6cfc0', accent: '#38574a', accentHover: '#2f4b3f', accentInk: '#ffffff', danger: '#a53d33', dark: false },
    parchment: { bg: '#dfd9cb', surface: '#e8e2d5', btn: '#d5cebe', btnHover: '#ccc4b2', btnActive: '#cac1af', ink: '#27231e', muted: '#524b41', line: '#c4bba8', accent: '#355245', accentHover: '#283f35', accentInk: '#ffffff', danger: '#9b2c23', dark: false },
    sage: { bg: '#d3dfd4', surface: '#dfe9e0', btn: '#c8d6c9', btnHover: '#bdd0bf', btnActive: '#bacbbb', ink: '#1e2820', muted: '#465448', line: '#b4c6b6', accent: '#2c5540', accentHover: '#214130', accentInk: '#ffffff', danger: '#9b2c23', dark: false },
    slate: { bg: '#d4dce3', surface: '#e0e7ed', btn: '#c8d2dc', btnHover: '#bcc8d4', btnActive: '#bac6d2', ink: '#1d252d', muted: '#47535f', line: '#b2beca', accent: '#2b4f6e', accentHover: '#213e57', accentInk: '#ffffff', danger: '#9b2c23', dark: false },
    walnut: { bg: '#231f1b', surface: '#2e2923', btn: '#3a332b', btnHover: '#453d34', btnActive: '#463e34', ink: '#f3ece0', muted: '#c2b6a3', line: '#4d443a', accent: '#7da68d', accentHover: '#6a937a', accentInk: '#141c17', danger: '#e06c62', dark: true },
    charcoal: { bg: '#161918', surface: '#202523', btn: '#2a312e', btnHover: '#333b38', btnActive: '#343d39', ink: '#eef1ed', muted: '#b1bbb5', line: '#3b4440', accent: '#7bb396', accentHover: '#669f82', accentInk: '#111814', danger: '#e06c62', dark: true }
  };
  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    const c = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return '#' + c(r) + c(g) + c(b);
  }
  function relLum([r, g, b]) {
    const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  function deriveCustomPalette(hex) {
    const rgb = hexToRgb(hex) || [244, 241, 232];
    const dark = relLum(rgb) < 0.32;
    const sh = d => rgbToHex(rgb[0] + d, rgb[1] + d, rgb[2] + d);
    return {
      bg: rgbToHex(...rgb),
      surface: sh(dark ? 14 : 11),
      btn: sh(dark ? 26 : -14),
      btnHover: sh(dark ? 34 : -22),
      btnActive: sh(dark ? 38 : -26),
      ink: dark ? '#f2f0eb' : '#1f1d1a',
      muted: dark ? '#c2beb5' : '#4a4640',
      line: sh(dark ? 44 : -32),
      accent: dark ? '#7cb396' : '#2f5242',
      accentHover: dark ? '#679f82' : '#233f32',
      accentInk: dark ? '#101814' : '#ffffff',
      danger: dark ? '#e06c62' : '#a53d33',
      dark
    };
  }
  function applyBgTheme(key, customHex) {
    const p = key === 'custom' ? deriveCustomPalette(customHex) : (BG_PRESETS[key] || BG_PRESETS.warm);
    const rs = document.documentElement.style;
    rs.setProperty('--bg', p.bg);
    rs.setProperty('--surface', p.surface);
    rs.setProperty('--btn', p.btn);
    rs.setProperty('--btn-hover', p.btnHover);
    rs.setProperty('--btn-active', p.btnActive);
    rs.setProperty('--ink', p.ink);
    rs.setProperty('--muted', p.muted);
    rs.setProperty('--line', p.line);
    rs.setProperty('--accent', p.accent);
    rs.setProperty('--accent-hover', p.accentHover);
    rs.setProperty('--accent-ink', p.accentInk);
    rs.setProperty('--danger', p.danger);
    document.body.dataset.bgDark = p.dark ? '1' : '0';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', p.bg);
    const picker = el('bgColorPicker');
    if (picker) picker.value = key === 'custom' ? p.bg : (BG_PRESETS[key]?.bg || '#f4f1e8');
    document.querySelectorAll('.bg-swatch').forEach(btn => {
      btn.setAttribute('aria-checked', String(btn.dataset.bgTheme === key));
    });
  }
  applyBgTheme(bgTheme, bgCustom);
  document.querySelectorAll('.bg-swatch').forEach(btn => {
    btn.onclick = () => {
      bgTheme = btn.dataset.bgTheme || 'warm';
      applyBgTheme(bgTheme, bgCustom);
      savePrefs({ bgTheme });
    };
  });
  if (el('bgColorPicker')) {
    el('bgColorPicker').oninput = ev => {
      bgCustom = ev.target.value;
      bgTheme = 'custom';
      applyBgTheme(bgTheme, bgCustom);
      savePrefs({ bgTheme, bgCustom });
    };
  }

  // --- Anchored Top-Layer Toast (#appToast) ---
  function hideToast() {
    if (toastFadeTimer) { clearTimeout(toastFadeTimer); toastFadeTimer = null; }
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    const toast = el('appToast');
    if (!toast) return;
    toast.classList.remove('is-fading', 'is-open');
    if (typeof toast.hidePopover === 'function') {
      try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
    }
  }

  function showToast(msg, opts = {}) {
    if (!msg) return;
    const toast = el('appToast');
    if (!toast) return;
    const prefix = opts.warn ? '⚠ ' : '✓ ';
    toast.textContent = prefix + msg;
    toast.classList.remove('is-fading');
    toast.classList.toggle('is-warn', Boolean(opts.warn));
    if (toastFadeTimer) { clearTimeout(toastFadeTimer); toastFadeTimer = null; }
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (typeof toast.showPopover === 'function') {
      try {
        if (toast.matches(':popover-open')) toast.hidePopover();
        toast.showPopover();
      } catch {
        toast.classList.add('is-open');
      }
    } else {
      const openDialogs = document.querySelectorAll('dialog[open]');
      const host = openDialogs.length ? openDialogs[openDialogs.length - 1] : document.body;
      if (toast.parentNode !== host) host.appendChild(toast);
      toast.classList.add('is-open');
    }

    const target = opts.anchor || lastActionEl || document.activeElement;
    const rect = target && target.getBoundingClientRect ? target.getBoundingClientRect() : null;
    if (rect && (rect.width > 0 || rect.height > 0)) {
      toast.classList.add('anchored');
      const tw = toast.offsetWidth || 180;
      const th = toast.offsetHeight || 36;
      const vw = window.innerWidth || 360;
      const vh = window.innerHeight || 640;
      let left = rect.left + rect.width / 2 - tw / 2;
      left = Math.max(10, Math.min(vw - tw - 10, left));
      let top = rect.top - th - 8;
      if (top < 10) top = Math.min(vh - th - 10, rect.bottom + 8);
      toast.style.left = Math.round(left) + 'px';
      toast.style.top = Math.round(top) + 'px';
      toast.style.bottom = 'auto';
    } else {
      toast.classList.remove('anchored');
      toast.style.left = '';
      toast.style.top = '';
      toast.style.bottom = '';
    }

    const duration = opts.ms || (opts.warn ? 2600 : 1800);
    toastFadeTimer = setTimeout(() => {
      toast.classList.add('is-fading');
      toastFadeTimer = null;
    }, Math.max(200, duration - 220));
    toastTimer = setTimeout(hideToast, duration);
  }

  // --- Global error escape hatch ---
  function showErrorEscape() {
    const box = el('errorEscape');
    if (box) box.hidden = false;
  }
  const errorReloadBtn = el('errorReloadBtn');
  if (errorReloadBtn) errorReloadBtn.onclick = () => safeReload();
  const errorResetBtn = el('errorResetBtn');
  if (errorResetBtn) errorResetBtn.onclick = () => { resetPrefs(); safeReload(); };
  const errorDismissBtn = el('errorDismissBtn');
  if (errorDismissBtn) errorDismissBtn.onclick = () => { el('errorEscape').hidden = true; };

  window.addEventListener('error', event => {
    const msg = String(event && event.message || '');
    if (/ResizeObserver loop/i.test(msg)) return;
    showErrorEscape();
  });
  window.addEventListener('unhandledrejection', event => {
    const reason = event && event.reason;
    if (reason && reason.name === 'AbortError') return;
    showErrorEscape();
  });

  async function copyText(str, okMsg, anchorEl) {
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(str);
        copied = true;
      }
    } catch {}
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        const openDialogs = document.querySelectorAll('dialog[open]');
        const host = openDialogs.length ? openDialogs[openDialogs.length - 1] : document.body;
        host.appendChild(ta);
        ta.focus();
        ta.select();
        copied = Boolean(document.execCommand('copy'));
        ta.remove();
      } catch {}
    }
    if (copied && okMsg) showToast(okMsg, { anchor: anchorEl });
    return copied;
  }

  // --- SVG helpers ---
  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    }
    return node;
  }

  const PAD = 30;
  const STEP = 30; // 14 * 30 = 420, + 2*30 = 480
  const coordXY = (r, c) => ({ x: PAD + c * STEP, y: PAD + r * STEP });

  function renderBoard() {
    const svg = el('boardSvg');
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const defs = svgEl('defs');
    const wood = svgEl('linearGradient', { id: 'woodBg', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    wood.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#eccd92' }));
    wood.appendChild(svgEl('stop', { offset: '55%', 'stop-color': '#dfb874' }));
    wood.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#cfa159' }));
    defs.appendChild(wood);

    const blackGrad = svgEl('radialGradient', { id: 'blackStone', cx: '34%', cy: '30%', r: '68%' });
    blackGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#5c6066' }));
    blackGrad.appendChild(svgEl('stop', { offset: '38%', 'stop-color': '#232629' }));
    blackGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#0b0c0e' }));
    defs.appendChild(blackGrad);

    const whiteGrad = svgEl('radialGradient', { id: 'whiteStone', cx: '34%', cy: '28%', r: '70%' });
    whiteGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#ffffff' }));
    whiteGrad.appendChild(svgEl('stop', { offset: '65%', 'stop-color': '#ebe7dc' }));
    whiteGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#cfc8b8' }));
    defs.appendChild(whiteGrad);

    svg.appendChild(defs);

    // Board surface
    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: 480, height: 480, rx: 10, fill: 'url(#woodBg)' }));

    // Grid lines
    const gridGroup = svgEl('g', { stroke: '#5a4122', 'stroke-width': 1.15, 'stroke-linecap': 'square' });
    const start = PAD, end = PAD + (E.SIZE - 1) * STEP;
    for (let i = 0; i < E.SIZE; i++) {
      const p = PAD + i * STEP;
      const sw = (i === 0 || i === E.SIZE - 1) ? 1.8 : 1.05;
      gridGroup.appendChild(svgEl('line', { x1: start, y1: p, x2: end, y2: p, 'stroke-width': sw }));
      gridGroup.appendChild(svgEl('line', { x1: p, y1: start, x2: p, y2: end, 'stroke-width': sw }));
    }
    svg.appendChild(gridGroup);

    // Edge coordinates
    const coordGroup = svgEl('g', {
      fill: '#6e512d',
      'font-size': 9.5,
      'font-family': 'system-ui, sans-serif',
      'text-anchor': 'middle',
      'dominant-baseline': 'central'
    });
    const cols = 'ABCDEFGHIJKLMNO';
    for (let i = 0; i < E.SIZE; i++) {
      const p = PAD + i * STEP;
      const tCol = svgEl('text', { x: p, y: 12 });
      tCol.textContent = cols[i];
      coordGroup.appendChild(tCol);
      const tRow = svgEl('text', { x: 12, y: p });
      tRow.textContent = String(E.SIZE - i);
      coordGroup.appendChild(tRow);
    }
    svg.appendChild(coordGroup);

    // Star points (hoshi)
    const starGroup = svgEl('g', { fill: '#4b3419' });
    for (const [r, c] of E.STAR_POINTS) {
      const { x, y } = coordXY(r, c);
      starGroup.appendChild(svgEl('circle', { cx: x, cy: y, r: 3.4 }));
    }
    svg.appendChild(starGroup);

    // Winning line highlight
    if (state.winLine && state.winLine.length >= 5) {
      const first = coordXY(state.winLine[0][0], state.winLine[0][1]);
      const last = coordXY(state.winLine[state.winLine.length - 1][0], state.winLine[state.winLine.length - 1][1]);
      svg.appendChild(svgEl('line', {
        x1: first.x, y1: first.y, x2: last.x, y2: last.y,
        stroke: '#f5b82e', 'stroke-width': 8, 'stroke-linecap': 'round', opacity: 0.65
      }));
    }

    // Faint red X on forbidden points for Black in Renju mode
    if (showForbidden && state.status === 'playing' && state.rule === E.RULES.RENJU && state.turn === E.BLACK) {
      const forb = E.getAllForbiddenPoints(state);
      const fg = svgEl('g', { stroke: '#b4352a', 'stroke-width': 2.0, 'stroke-linecap': 'round', opacity: 0.72, 'data-share-omit': '1' });
      for (const pt of forb) {
        const { x, y } = coordXY(pt.r, pt.c);
        const s = 5.2;
        fg.appendChild(svgEl('line', { x1: x - s, y1: y - s, x2: x + s, y2: y + s }));
        fg.appendChild(svgEl('line', { x1: x + s, y1: y - s, x2: x - s, y2: y + s }));
      }
      svg.appendChild(fg);
    }

    // Stones
    const stoneGroup = svgEl('g');
    const winSet = new Set((state.winLine || []).map(([r, c]) => r * E.SIZE + c));
    const lastMove = state.history.length > 0 ? state.history[state.history.length - 1] : null;

    for (let r = 0; r < E.SIZE; r++) {
      for (let c = 0; c < E.SIZE; c++) {
        const cell = state.board[r * E.SIZE + c];
        if (cell === E.EMPTY) continue;
        const { x, y } = coordXY(r, c);
        stoneGroup.appendChild(svgEl('circle', {
          cx: x + 1.2, cy: y + 1.8, r: 12.6, fill: 'rgba(28, 18, 6, 0.28)'
        }));
        const isWin = winSet.has(r * E.SIZE + c);
        stoneGroup.appendChild(svgEl('circle', {
          cx: x, cy: y, r: 12.6,
          fill: cell === E.BLACK ? 'url(#blackStone)' : 'url(#whiteStone)',
          stroke: isWin ? '#f5b82e' : (cell === E.WHITE ? '#9a9384' : '#0a0a0a'),
          'stroke-width': isWin ? 2.4 : 0.7
        }));
        if (lastMove && lastMove.r === r && lastMove.c === c) {
          stoneGroup.appendChild(svgEl('circle', {
            cx: x, cy: y, r: 3.4,
            fill: cell === E.BLACK ? '#f2c14e' : '#c64638'
          }));
        }
      }
    }
    svg.appendChild(stoneGroup);

    // Tap-to-confirm ghost stone preview
    if (pendingTap && state.status === 'playing' && mode !== 'setup' &&
        state.board[pendingTap.r * E.SIZE + pendingTap.c] === E.EMPTY) {
      const { x, y } = coordXY(pendingTap.r, pendingTap.c);
      const pg = svgEl('g', { 'data-share-omit': '1', 'pointer-events': 'none' });
      pg.appendChild(svgEl('circle', {
        cx: x, cy: y, r: 12.6,
        fill: state.turn === E.BLACK ? 'url(#blackStone)' : 'url(#whiteStone)',
        opacity: 0.48
      }));
      pg.appendChild(svgEl('circle', {
        cx: x, cy: y, r: 14.2,
        fill: 'none',
        stroke: '#38574a',
        'stroke-width': 2,
        'stroke-dasharray': '4 3'
      }));
      svg.appendChild(pg);
    }

    // Interactive click targets on empty cells (or all 225 cells in setup mode)
    const hitGroup = svgEl('g', { 'data-share-omit': '1' });
    for (let r = 0; r < E.SIZE; r++) {
      for (let c = 0; c < E.SIZE; c++) {
        if (mode !== 'setup' && state.board[r * E.SIZE + c] !== E.EMPTY) continue;
        const { x, y } = coordXY(r, c);
        const rect = svgEl('rect', {
          x: x - STEP / 2, y: y - STEP / 2, width: STEP, height: STEP,
          class: 'board-hit', 'data-r': r, 'data-c': c
        });
        rect.addEventListener('click', () => handleCellClick(r, c));
        hitGroup.appendChild(rect);
      }
    }
    svg.appendChild(hitGroup);

    // Zero-shift evalBar & Move Evaluation circular badges (top 3) — clicking a badge plays that move!
    const evalBar = el('evalBar');
    const evalBarFill = el('evalBarFill');
    const guessHide = mode === 'study' && studyGuess && studyPly < studyStates.length - 1;
    if (evalBar && evalBarFill) {
      if (!(evalOn && state.status === 'playing' && evalResults.length > 0 && canUseEval() && !guessHide)) {
        evalBar.hidden = true;
      } else {
        const best = evalResults[0];
        const rawPct = best.forcedWin ? 98 : best.winPct;
        const blackPct = Math.max(2, Math.min(98, state.turn === E.BLACK ? rawPct : 100 - rawPct));
        const isDesktop = window.matchMedia && window.matchMedia('(min-width: 720px) and (orientation: landscape)').matches;
        evalBarFill.style.width = isDesktop ? '100%' : blackPct + '%';
        evalBarFill.style.height = isDesktop ? blackPct + '%' : '100%';
        evalBar.title = `${tr('evalBarLabel')}: ${tr('black')} ${Math.round(blackPct)}%`;
        evalBar.hidden = false;
      }
    }
    if (evalOn && state.status === 'playing' && evalResults.length > 0 && canUseEval() && !guessHide) {
      const eg = svgEl('g', { 'data-share-omit': '1' });
      evalResults.forEach((ev, idx) => {
        if (state.board[ev.r * E.SIZE + ev.c] !== E.EMPTY) return;
        const { x, y } = coordXY(ev.r, ev.c);
        const bg = ev.forcedWin ? '#1f7a4c' : (idx === 0 ? '#2b6e52' : (idx === 1 ? '#487d8a' : '#7b7466'));
        const g = svgEl('g', { class: 'eval-badge-hit' });
        g.appendChild(svgEl('circle', {
          cx: x, cy: y, r: 12.2, fill: bg, opacity: 0.94, stroke: '#ffffff', 'stroke-width': 1.3
        }));
        const label = svgEl('text', {
          x, y: y + 0.5, fill: '#ffffff', 'font-size': ev.forcedWin ? 7.8 : 8.5, 'font-weight': 700,
          'text-anchor': 'middle', 'dominant-baseline': 'central', 'pointer-events': 'none'
        });
        label.textContent = ev.forcedWin ? tr('forcedWinTag') : (ev.winPct + '%');
        g.appendChild(label);
        g.addEventListener('click', () => handleCellClick(ev.r, ev.c, { direct: true }));
        eg.appendChild(g);
      });
      svg.appendChild(eg);
    }
  }

  // --- Scrollable Interactive Move Log ---
  function renderMoveLog() {
    const logEl = el('moveLog');
    while (logEl.firstChild) logEl.removeChild(logEl.firstChild);

    const played = state.history;
    const future = [];
    for (let i = state.redoStack.length - 1; i >= 0; i--) future.push(state.redoStack[i]);
    const total = played.length + future.length;

    if (total === 0) {
      const empty = document.createElement('span');
      empty.className = 'move-log-empty';
      empty.textContent = tr('moveLogEmpty');
      logEl.appendChild(empty);
      return;
    }

    const canJump = !aiThinking && mode !== 'online';

    const startChip = document.createElement('button');
    startChip.type = 'button';
    startChip.className = 'move-chip' + (played.length === 0 ? ' active' : '');
    startChip.textContent = tr('moveLogStart');
    startChip.disabled = !canJump;
    startChip.onclick = () => jumpToPly(0);
    logEl.appendChild(startChip);

    let activeChip = played.length === 0 ? startChip : null;

    for (let i = 0; i < total; i++) {
      const m = i < played.length ? played[i] : future[i - played.length];
      const ply = i + 1;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'move-chip' +
        (ply === played.length ? ' active' : '') +
        (ply > played.length ? ' is-future' : '');
      chip.disabled = !canJump;

      const dot = document.createElement('span');
      dot.className = 'chip-dot ' + (m.color === E.BLACK ? 'black' : 'white');
      chip.appendChild(dot);

      const txt = document.createTextNode(ply + '. ' + E.coordLabel(m.r, m.c));
      chip.appendChild(txt);
      chip.onclick = () => jumpToPly(ply);
      logEl.appendChild(chip);

      if (ply === played.length) activeChip = chip;
    }

    if (activeChip && typeof activeChip.scrollIntoView === 'function') {
      activeChip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  function jumpToPly(targetPly) {
    if (aiThinking || mode === 'online') return;
    cancelAI();
    const cur = state.history.length;
    if (targetPly === cur) return;
    while (state.history.length > targetPly) {
      if (!E.undoMove(state)) break;
    }
    while (state.history.length < targetPly) {
      if (!E.redoMove(state)) break;
    }
    renderAll();
  }

  function updateStatus() {
    // Toggle bars per mode
    el('playBar').hidden = (mode === 'study' || mode === 'setup');
    el('moveLog').hidden = (mode === 'study' || mode === 'setup');
    el('studyBar').hidden = mode !== 'study';
    el('setupBar').hidden = mode !== 'setup';

    // Mode badge shows mode + Free/Renju rule
    const ruleTxt = state.rule === E.RULES.RENJU ? tr('ruleRenju') : tr('ruleFree');
    const modeBadge = el('modeBadge');
    if (mode === 'online' && pvpSession) {
      const roleTxt = pvpRole === 'spectator'
        ? tr('pvpSpectating')
        : ('#' + pvpSession.roomCode);
      modeBadge.textContent = roleTxt + ' · ' + ruleTxt;
      modeBadge.className = 'mode-badge is-pvp';
    } else if (mode === 'study') {
      modeBadge.textContent = tr('modeStudy') + ' · ' + ruleTxt;
      modeBadge.className = 'mode-badge' + (state.rule === E.RULES.RENJU ? ' is-renju' : '');
    } else if (mode === 'setup') {
      modeBadge.textContent = tr('modeSetup') + ' · ' + ruleTxt;
      modeBadge.className = 'mode-badge' + (state.rule === E.RULES.RENJU ? ' is-renju' : '');
    } else if (mode === 'local') {
      modeBadge.textContent = tr('modeLocal') + ' · ' + ruleTxt;
      modeBadge.className = 'mode-badge' + (state.rule === E.RULES.RENJU ? ' is-renju' : '');
    } else {
      const sideMark = humanColor === E.BLACK ? '● ' : '○ ';
      modeBadge.textContent = sideMark + tr('modeAi') + ' · ' + ruleTxt;
      modeBadge.className = 'mode-badge' + (state.rule === E.RULES.RENJU ? ' is-renju' : '');
    }

    const evalAllowed = canUseEval();
    if (!evalAllowed && evalOn && mode === 'online') evalOn = false;

    el('levelSelect').hidden = mode !== 'ai';
    el('swapBtn').disabled = aiThinking || mode !== 'ai';
    el('evalSlot').hidden = mode === 'online' && pvpRole === 'spectator';
    el('playBar').classList.toggle('eval-open', evalOn && evalAllowed);

    el('localAssistSelect').hidden = mode !== 'local';
    el('localAssistSelect').value = localAssistMode;
    el('pvpRulesBtn').hidden = !(mode === 'online' && pvpSession && pvpRole !== 'spectator');
    el('pvpMidAssistRow').hidden = pvpRole === 'spectator';
    el('pvpMidAssistSelect').value = pvpAssistMode;

    const forbBtn = el('forbiddenToggleBtn');
    forbBtn.hidden = state.rule !== E.RULES.RENJU || mode === 'setup';
    forbBtn.classList.toggle('active', showForbidden);

    const shareGameBtn = el('shareGameBtn');
    if (shareGameBtn) {
      shareGameBtn.hidden = !((state.status === 'win' || state.status === 'draw') && mode !== 'setup');
    }

    // Show "▶ Let AI move" when reviewing history (or after swap/undo) on AI's turn
    const canResumeAi = mode === 'ai' && state.status === 'playing' && !aiThinking && state.turn !== humanColor;
    el('resumeAiBtn').hidden = !canResumeAi;
    el('backToStudyBtn').hidden = !(mode === 'ai' && studyReturnBackup);

    const dot = el('turnDot');
    const st = el('statusText');
    if (state.status === 'win') {
      dot.className = 'stone-dot ' + (state.winner === E.BLACK ? 'black' : 'white');
      st.textContent = state.winner === E.BLACK ? tr('winBlack') : tr('winWhite');
    } else if (state.status === 'draw') {
      dot.className = 'stone-dot white';
      st.textContent = tr('drawGame');
    } else if (aiThinking) {
      dot.className = 'stone-dot ' + (state.turn === E.BLACK ? 'black' : 'white');
      st.textContent = tr('aiThinking');
    } else if (mode === 'online' && pvpSession && pvpRole !== 'spectator') {
      dot.className = 'stone-dot ' + (state.turn === E.BLACK ? 'black' : 'white');
      const turnLabel = state.turn === E.BLACK ? tr('turnBlack') : tr('turnWhite');
      const specTxt = pvpSpectatorCount > 0 ? ' · ' + tr('pvpSpectators') + ' ' + pvpSpectatorCount : '';
      st.textContent = turnLabel + specTxt;
    } else if (mode === 'ai') {
      dot.className = 'stone-dot ' + (state.turn === E.BLACK ? 'black' : 'white');
      const turnLabel = state.turn === E.BLACK ? tr('turnBlack') : tr('turnWhite');
      st.textContent = state.turn === humanColor
        ? (turnLabel + ' (' + tr('youTag') + ')')
        : (turnLabel + ' (AI)');
    } else {
      dot.className = 'stone-dot ' + (state.turn === E.BLACK ? 'black' : 'white');
      st.textContent = state.turn === E.BLACK ? tr('turnBlack') : tr('turnWhite');
    }

    const totalPlies = state.history.length + state.redoStack.length;
    el('statusMeta').textContent = evalThinking
      ? tr('evalThinking')
      : (state.redoStack.length > 0
        ? (state.history.length + ' / ' + totalPlies)
        : (tr('movesCount') + ' ' + state.history.length));

    el('undoBtn').disabled = aiThinking || state.history.length === 0 || (mode === 'online' && pvpRole === 'spectator');
    el('redoBtn').disabled = aiThinking || state.redoStack.length === 0 || mode === 'online';
    el('evalBtn').setAttribute('aria-pressed', (evalOn && evalAllowed) ? 'true' : 'false');
  }

  function evalBudgetMs() {
    if (evalStrength === 'fast') return 450;
    if (evalStrength === 'ultra') return 2200;
    return 1100;
  }

  function cancelEval() {
    evalToken++;
    if (evalTimer) { clearTimeout(evalTimer); evalTimer = null; }
    evalThinking = false;
  }

  function scheduleEval() {
    cancelEval();
    evalResults = [];
    const guessHideEval = mode === 'study' && studyGuess && studyPly < studyStates.length - 1;
    if (!(evalOn && state.status === 'playing' && !aiThinking && canUseEval() && !guessHideEval)) return;
    evalThinking = true;
    const myToken = evalToken;
    const expectedKey = E.positionKey(state);
    const snapshot = E.cloneState(state);
    const budget = evalBudgetMs();
    const oppLevel = mode === 'ai' ? aiLevel : 6;

    const run = () => {
      evalTimer = setTimeout(() => {
        evalTimer = null;
        if (myToken !== evalToken) return;
        const results = AI.evaluateMoves(snapshot, 6, {
          timeMs: budget,
          opponentLevel: oppLevel
        });
        if (myToken !== evalToken || !evalOn || aiThinking || state.status !== 'playing' || !canUseEval()) return;
        if (E.positionKey(state) !== expectedKey) return;
        evalResults = results;
        evalThinking = false;
        updateStatus();
        renderBoard();
      }, 0);
    };

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (myToken === evalToken) run();
      });
    } else {
      run();
    }
  }

  function renderAll() {
    cancelEval();
    evalResults = [];
    if (pendingTap && (state.status !== 'playing' || mode === 'setup' ||
        state.board[pendingTap.r * E.SIZE + pendingTap.c] !== E.EMPTY)) {
      pendingTap = null;
    }
    const shouldEval = evalOn && state.status === 'playing' && !aiThinking && canUseEval();
    if (shouldEval) evalThinking = true;
    updateStatus();
    if (mode === 'study') renderStudyBar();
    else if (mode === 'setup') updateSetupUI();
    else renderMoveLog();
    renderBoard();
    if (shouldEval) scheduleEval();
  }

  function cancelAI() {
    if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
    aiThinking = false;
  }

  function triggerAI() {
    if (mode !== 'ai' || state.status !== 'playing') return;
    if (state.turn === humanColor) return;
    cancelAI();
    cancelEval();
    evalResults = [];
    aiThinking = true;
    updateStatus();
    aiTimer = setTimeout(() => {
      aiTimer = null;
      const move = AI.chooseMove(state, aiLevel);
      aiThinking = false;
      if (move) {
        E.applyMove(state, move.r, move.c);
      }
      renderAll();
    }, 50);
  }

  function handleCellClick(r, c, opts) {
    if (mode === 'setup') {
      pendingTap = null;
      const idx = E.idxOf(r, c);
      setupBoard[idx] = setupBoard[idx] === setupBrush ? E.EMPTY : setupBrush;
      state = E.loadCustomPosition(setupBoard, setupTurn, setupRule);
      renderAll();
      return;
    }

    if (mode === 'study') {
      if (!studyGuess || studyPly >= studyStates.length - 1 || !studyGame) return;
      if (isTapConfirmEnabled() && !(opts && opts.direct)) {
        if (!pendingTap || pendingTap.r !== r || pendingTap.c !== c) {
          pendingTap = { r, c };
          renderBoard();
          return;
        }
        pendingTap = null;
      }
      const expected = String(studyGame.moves[studyPly] || '').toUpperCase();
      const clicked = E.coordLabel(r, c);
      if (clicked === expected) {
        stopStudyAuto();
        setStudyPly(studyPly + 1);
        el('studyStatus').textContent = tr('studyGuessRight');
      } else {
        el('studyStatus').textContent = tr('studyGuessWrong');
        renderBoard();
      }
      return;
    }

    if (aiThinking || state.status !== 'playing') return;
    if (mode === 'online') {
      if (!pvpSession || !pvpConnected || pvpRole === 'spectator') return;
      if (state.turn !== pvpMyColor) return;
    } else if (mode === 'ai' && state.turn !== humanColor) {
      // If reviewing history (redoStack > 0), allow branching freely; otherwise wait for AI.
      if (state.redoStack.length === 0) return;
    }

    if (isTapConfirmEnabled() && !(opts && opts.direct)) {
      if (!pendingTap || pendingTap.r !== r || pendingTap.c !== c) {
        pendingTap = { r, c };
        renderBoard();
        return;
      }
      pendingTap = null;
    } else {
      pendingTap = null;
    }

    const plyBefore = state.history.length;
    const colorBefore = state.turn;
    const res = E.applyMove(state, r, c);
    if (!res.ok) {
      if (res.reason === 'overline') showToast(tr('forbiddenOverline'), { warn: true });
      else if (res.reason === 'double-four') showToast(tr('forbiddenDoubleFour'), { warn: true });
      else if (res.reason === 'double-three') showToast(tr('forbiddenDoubleThree'), { warn: true });
      return;
    }

    if (mode === 'online' && pvpSession) {
      const pkt = { type: 'move', ply: plyBefore, r, c, color: colorBefore };
      pvpSession.send(pkt);
      if (pvpRole === 'host') pvpSession.sendToSpectators(pkt);
    }

    renderAll();
    if (mode === 'ai' && state.status === 'playing' && state.turn !== humanColor) {
      triggerAI();
    }
  }

  function startNewGame(ruleOverride) {
    cancelAI();
    stopStudyAuto();
    studyReturnBackup = null;
    if (mode === 'study' || mode === 'setup') mode = 'ai';
    const nextRule = ruleOverride || state.rule;
    savePrefs({ rule: nextRule });
    state = E.createState(nextRule);
    el('pvpRuleSelect').value = state.rule;
    el('pvpLocalRuleSelect').value = state.rule;

    if (mode === 'online' && pvpSession && pvpConnected && pvpRole !== 'spectator') {
      const pkt = { type: 'newgame', rule: state.rule };
      pvpSession.send(pkt);
      if (pvpRole === 'host') pvpSession.sendToSpectators(pkt);
    }

    renderAll();
    if (mode === 'ai' && state.turn !== humanColor) triggerAI();
  }

  // --- Joined Action Bar Controls ---
  el('undoBtn').onclick = () => {
    if (aiThinking || state.history.length === 0) return;
    if (mode === 'online') {
      if (!pvpSession || !pvpConnected || pvpRole === 'spectator') return;
      pvpSession.send({ type: 'undo_req', ply: state.history.length });
      showToast(tr('undoReqSent'), { anchor: el('undoBtn') });
      return;
    }
    if (mode === 'ai') {
      E.undoMove(state);
      if (state.history.length > 0 && state.turn !== humanColor) E.undoMove(state);
    } else {
      E.undoMove(state);
    }
    renderAll();
  };

  el('redoBtn').onclick = () => {
    if (aiThinking || state.redoStack.length === 0 || mode === 'online') return;
    E.redoMove(state);
    if (mode === 'ai' && state.redoStack.length > 0 && state.turn !== humanColor) {
      E.redoMove(state);
    }
    renderAll();
  };

  el('swapBtn').onclick = () => {
    if (mode !== 'ai' || aiThinking) return;
    humanColor = E.oppOf(humanColor);
    renderAll();
    if (state.status === 'playing' && state.turn !== humanColor) triggerAI();
  };

  el('resumeAiBtn').onclick = () => {
    triggerAI();
  };

  el('evalBtn').onclick = () => {
    if (!canUseEval()) {
      showToast(tr('assistLockedToast'), { warn: true, anchor: el('evalBtn') });
      return;
    }
    evalOn = !evalOn;
    renderAll();
  };

  el('localAssistSelect').onchange = () => {
    localAssistMode = P2P.normalizeAssistMode(el('localAssistSelect').value);
    el('pvpLocalAssistSelect').value = localAssistMode;
    if (!canUseEval()) evalOn = false;
    renderAll();
  };

  el('pvpRulesBtn').onclick = () => openPvpModal();

  el('evalStrengthSelect').onchange = () => {
    evalStrength = el('evalStrengthSelect').value || 'deep';
    savePrefs({ evalStrength });
    if (evalOn) renderAll();
  };

  el('forbiddenToggleBtn').onclick = () => {
    showForbidden = !showForbidden;
    savePrefs({ showForbidden });
    renderAll();
  };

  levelSelect.onchange = () => {
    aiLevel = Number(levelSelect.value) || 3;
    savePrefs({ level: aiLevel });
    if (evalOn && mode === 'ai') renderAll();
  };

  // --- New Game Dialog ---
  const newGameDialog = el('newGameDialog');
  function syncNewGameDialog() {
    el('optRuleFree').setAttribute('aria-pressed', draftRule === E.RULES.FREE ? 'true' : 'false');
    el('optRuleRenju').setAttribute('aria-pressed', draftRule === E.RULES.RENJU ? 'true' : 'false');
    el('optSideBlack').setAttribute('aria-pressed', draftSide === E.BLACK ? 'true' : 'false');
    el('optSideWhite').setAttribute('aria-pressed', draftSide === E.WHITE ? 'true' : 'false');
    el('newGameSideRow').hidden = mode !== 'ai';
  }

  el('newGameQuickBtn').onclick = () => {
    draftRule = state.rule;
    draftSide = humanColor;
    syncNewGameDialog();
    newGameDialog.showModal();
  };
  el('optRuleFree').onclick = () => { draftRule = E.RULES.FREE; syncNewGameDialog(); };
  el('optRuleRenju').onclick = () => { draftRule = E.RULES.RENJU; syncNewGameDialog(); };
  el('optSideBlack').onclick = () => { draftSide = E.BLACK; syncNewGameDialog(); };
  el('optSideWhite').onclick = () => { draftSide = E.WHITE; syncNewGameDialog(); };
  el('newGameBtn').onclick = () => {
    if (mode === 'ai') humanColor = draftSide;
    newGameDialog.close();
    startNewGame(draftRule);
  };

  // --- Modes Dialog ---
  const modesDialog = el('modesDialog');
  el('menuBtn').onclick = () => modesDialog.showModal();
  el('soloAiBtn').onclick = () => {
    modesDialog.close();
    leavePvp();
    stopStudyAuto();
    studyReturnBackup = null;
    mode = 'ai';
    startNewGame(state.rule);
  };
  el('pvpModeBtn').onclick = () => {
    modesDialog.close();
    stopStudyAuto();
    openPvpModal();
  };
  el('studyLibraryBtn').onclick = () => {
    modesDialog.close();
    openStudyDialog();
  };
  el('endgameBtn').onclick = () => {
    modesDialog.close();
    enterSetupMode();
  };
  el('ioModeBtn').onclick = () => {
    modesDialog.close();
    openIoDialog();
  };

  // --- Study Mode (名局打譜) ---
  const studyDialog = el('studyDialog');

  function stopStudyAuto() {
    if (studyAutoTimer) { clearInterval(studyAutoTimer); studyAutoTimer = null; }
    const btn = el('studyPlayBtn');
    if (btn) btn.setAttribute('aria-pressed', 'false');
    const lbl = el('studyPlayLabel');
    if (lbl) lbl.textContent = tr('studyPlay');
  }

  function setStudyPly(nextPly) {
    if (!studyStates.length) return;
    studyPly = Math.max(0, Math.min(studyStates.length - 1, nextPly));
    state = E.cloneState(studyStates[studyPly]);
    renderAll();
  }

  function loadStudyGame(game, initialPly = 0) {
    stopStudyAuto();
    cancelAI();
    if (mode === 'online') leavePvp();
    studyGame = game;
    studyGuess = false;
    studyReturnBackup = null;
    el('studyStatus').textContent = '';

    const rule = game.rule === E.RULES.RENJU ? E.RULES.RENJU : E.RULES.FREE;
    let cur = game.setup
      ? E.loadCustomPosition(game.setup, game.turn || E.BLACK, rule)
      : E.createState(rule);
    if (!cur) cur = E.createState(rule);

    studyStates = [E.cloneState(cur)];
    for (let i = 0; i < game.moves.length; i++) {
      const pt = E.parseCoord(game.moves[i]);
      if (!pt) break;
      const res = E.applyMove(cur, pt.r, pt.c);
      if (!res.ok) break;
      studyStates.push(E.cloneState(cur));
    }

    mode = 'study';
    if (studyDialog.open) studyDialog.close();
    setStudyPly(initialPly);
  }

  function renderStudyBar() {
    if (!studyGame) return;
    const lang = currentLang();
    el('studyTitle').textContent = Classics.getTitle(studyGame, lang);
    const note = Classics.getNote(studyGame, lang);
    const noteEl = el('studyNote');
    noteEl.textContent = note;
    noteEl.hidden = !note;

    const movesBox = el('studyMoves');
    while (movesBox.firstChild) movesBox.removeChild(movesBox.firstChild);

    const startChip = document.createElement('button');
    startChip.type = 'button';
    startChip.className = 'move-chip' + (studyPly === 0 ? ' active' : '');
    startChip.textContent = tr('studyStartChip');
    startChip.onclick = () => { stopStudyAuto(); el('studyStatus').textContent = ''; setStudyPly(0); };
    movesBox.appendChild(startChip);

    let activeChip = studyPly === 0 ? startChip : null;
    for (let i = 1; i < studyStates.length; i++) {
      const st = studyStates[i];
      const m = st.history[st.history.length - 1];
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'move-chip' + (i === studyPly ? ' active' : '');
      const dot = document.createElement('span');
      dot.className = 'chip-dot ' + (m.color === E.BLACK ? 'black' : 'white');
      chip.appendChild(dot);
      chip.appendChild(document.createTextNode(i + '. ' + E.coordLabel(m.r, m.c)));
      chip.onclick = () => {
        stopStudyAuto();
        el('studyStatus').textContent = '';
        setStudyPly(i);
      };
      movesBox.appendChild(chip);
      if (i === studyPly) activeChip = chip;
    }

    el('studyFirstBtn').disabled = studyPly === 0;
    el('studyPrevBtn').disabled = studyPly === 0;
    el('studyNextBtn').disabled = studyPly >= studyStates.length - 1;
    el('studyEvalBtn').setAttribute('aria-pressed', evalOn ? 'true' : 'false');
    el('studyGuessBtn').setAttribute('aria-pressed', studyGuess ? 'true' : 'false');

    if (activeChip && typeof activeChip.scrollIntoView === 'function') {
      try { activeChip.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch {}
    }
  }

  function renderStudyLibrary() {
    const lang = currentLang();
    const catsEl = el('studyCats');
    while (catsEl.firstChild) catsEl.removeChild(catsEl.firstChild);
    const cats = [
      ['all', tr('studyCatAll')],
      ['opening', tr('studyCatOpening')],
      ['tactic', tr('studyCatTactic')],
      ['endgame', tr('studyCatEndgame')]
    ];
    for (const [key, label] of cats) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn';
      btn.setAttribute('aria-pressed', String(studyCat === key));
      btn.textContent = label;
      btn.onclick = () => { studyCat = key; renderStudyLibrary(); };
      catsEl.appendChild(btn);
    }

    const q = (el('studySearch').value || '').trim().toLowerCase();
    const listEl = el('studyList');
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

    for (const g of Classics.GAMES) {
      if (studyCat !== 'all' && g.cat !== studyCat) continue;
      const title = Classics.getTitle(g, lang);
      const note = Classics.getNote(g, lang);
      if (q && !title.toLowerCase().includes(q) && !note.toLowerCase().includes(q) && !g.id.includes(q)) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'study-item';
      const strong = document.createElement('strong');
      strong.textContent = title;
      const span = document.createElement('span');
      span.textContent = note;
      btn.appendChild(strong);
      btn.appendChild(span);
      btn.onclick = () => loadStudyGame(g);
      listEl.appendChild(btn);
    }
  }

  function openStudyDialog() {
    el('studySearch').placeholder = tr('studySearchPlaceholder');
    renderStudyLibrary();
    studyDialog.showModal();
  }

  el('studySearch').oninput = () => renderStudyLibrary();
  el('studyFirstBtn').onclick = () => { stopStudyAuto(); el('studyStatus').textContent = ''; setStudyPly(0); };
  el('studyPrevBtn').onclick = () => { stopStudyAuto(); el('studyStatus').textContent = ''; setStudyPly(studyPly - 1); };
  el('studyNextBtn').onclick = () => { stopStudyAuto(); el('studyStatus').textContent = ''; setStudyPly(studyPly + 1); };
  el('studyPlayBtn').onclick = () => {
    if (studyAutoTimer) {
      stopStudyAuto();
      return;
    }
    if (studyPly >= studyStates.length - 1) setStudyPly(0);
    el('studyPlayBtn').setAttribute('aria-pressed', 'true');
    el('studyPlayLabel').textContent = tr('studyPause');
    studyAutoTimer = setInterval(() => {
      if (mode !== 'study' || studyPly >= studyStates.length - 1) {
        stopStudyAuto();
        return;
      }
      setStudyPly(studyPly + 1);
    }, 1100);
  };
  el('studyEvalBtn').onclick = () => {
    evalOn = !evalOn;
    renderAll();
  };
  el('studyGuessBtn').onclick = () => {
    studyGuess = !studyGuess;
    if (studyGuess) stopStudyAuto();
    el('studyStatus').textContent = studyGuess ? tr('studyGuessPrompt') : '';
    renderStudyBar();
  };
  el('studyTakeoverBtn').onclick = () => {
    if (!studyGame || !studyStates.length) return;
    stopStudyAuto();
    studyReturnBackup = { game: studyGame, ply: studyPly };
    state = E.cloneState(studyStates[studyPly]);
    mode = 'ai';
    humanColor = state.turn;
    renderAll();
  };
  el('backToStudyBtn').onclick = () => {
    if (!studyReturnBackup) return;
    const { game, ply } = studyReturnBackup;
    loadStudyGame(game, ply);
  };
  el('studyShareBtn').onclick = () => openShareDialog();
  el('studyListBtn').onclick = () => openStudyDialog();
  el('studyExitBtn').onclick = () => {
    stopStudyAuto();
    studyReturnBackup = null;
    mode = 'ai';
    startNewGame(state.rule);
  };

  // --- Endgame Setup Mode (擺殘局) ---
  function enterSetupMode() {
    cancelAI();
    stopStudyAuto();
    if (mode === 'online') leavePvp();
    setupPrevMode = (mode === 'setup' || mode === 'study') ? 'ai' : mode;
    setupPrevState = E.cloneState(state);
    setupBoard = new Uint8Array(state.board);
    setupTurn = state.turn;
    setupRule = state.rule;
    setupBrush = E.BLACK;
    mode = 'setup';
    evalOn = false;
    state = E.loadCustomPosition(setupBoard, setupTurn, setupRule);
    renderAll();
  }

  function updateSetupUI() {
    el('setupBrushBlack').setAttribute('aria-pressed', String(setupBrush === E.BLACK));
    el('setupBrushWhite').setAttribute('aria-pressed', String(setupBrush === E.WHITE));
    el('setupBrushEmpty').setAttribute('aria-pressed', String(setupBrush === E.EMPTY));
    el('setupTurnBtn').textContent = setupTurn === E.BLACK ? tr('setupTurnBlack') : tr('setupTurnWhite');
    el('setupRuleBtn').textContent = setupRule === E.RULES.RENJU ? tr('ruleRenju') : tr('ruleFree');
  }

  el('setupBrushBlack').onclick = () => { setupBrush = E.BLACK; updateSetupUI(); };
  el('setupBrushWhite').onclick = () => { setupBrush = E.WHITE; updateSetupUI(); };
  el('setupBrushEmpty').onclick = () => { setupBrush = E.EMPTY; updateSetupUI(); };
  el('setupTurnBtn').onclick = () => {
    setupTurn = E.oppOf(setupTurn);
    state = E.loadCustomPosition(setupBoard, setupTurn, setupRule);
    renderAll();
  };
  el('setupRuleBtn').onclick = () => {
    setupRule = setupRule === E.RULES.RENJU ? E.RULES.FREE : E.RULES.RENJU;
    state = E.loadCustomPosition(setupBoard, setupTurn, setupRule);
    renderAll();
  };
  el('setupShareBtn').onclick = () => openShareDialog();
  let setupClearConfirmUntil = 0;
  let setupClearConfirmTimer = null;
  el('setupClearBtn').onclick = ev => {
    const hasStones = setupBoard.some(v => v !== E.EMPTY);
    const btn = ev.currentTarget;
    if (hasStones && Date.now() > setupClearConfirmUntil) {
      setupClearConfirmUntil = Date.now() + 3000;
      btn.classList.add('confirm-pending');
      showToast(tr('setupClear'), { warn: true, anchor: btn });
      if (setupClearConfirmTimer) clearTimeout(setupClearConfirmTimer);
      setupClearConfirmTimer = setTimeout(() => { setupClearConfirmUntil = 0; btn.classList.remove('confirm-pending'); }, 3000);
      return;
    }
    setupClearConfirmUntil = 0;
    btn.classList.remove('confirm-pending');
    if (setupClearConfirmTimer) { clearTimeout(setupClearConfirmTimer); setupClearConfirmTimer = null; }
    setupBoard = new Uint8Array(E.CELLS);
    state = E.loadCustomPosition(setupBoard, setupTurn, setupRule);
    renderAll();
  };
  el('setupCancelBtn').onclick = () => {
    mode = setupPrevMode || 'ai';
    if (setupPrevState) state = setupPrevState;
    renderAll();
  };
  el('setupStartBtn').onclick = () => {
    const next = E.loadCustomPosition(setupBoard, setupTurn, setupRule);
    if (!next || next.status === 'draw') {
      showToast(tr('setupInvalid'), { warn: true, anchor: el('setupStartBtn') });
      return;
    }
    if (next.status === 'win') {
      showToast(tr('setupAlreadyWon'), { warn: true, anchor: el('setupStartBtn') });
      return;
    }
    state = next;
    mode = 'ai';
    humanColor = setupTurn;
    studyReturnBackup = null;
    savePrefs({ rule: setupRule });
    renderAll();
  };

  // --- Save / Load Notation Dialog (#ioDialog) ---
  const ioDialog = el('ioDialog');

  function openIoDialog() {
    el('ioImportInput').placeholder = tr('ioImportPlaceholder');
    ioDialog.showModal();
  }

  el('ioCopyMovesBtn').onclick = () => {
    copyText(buildNotationText(), tr('copiedNotation'), el('ioCopyMovesBtn'));
  };

  el('ioCopyUrlBtn').onclick = () => {
    copyText(buildPositionUrl(), tr('copiedLink'), el('ioCopyUrlBtn'));
  };

  el('ioDownloadTxtBtn').onclick = () => {
    const txt = buildNotationText() + '\n';
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('href', dlUrl);
    a.setAttribute('download', 'gomoku-notation.txt');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
    showToast(tr('ioDownloadedTxt'), { anchor: el('ioDownloadTxtBtn') });
  };

  el('ioImportBtn').onclick = () => {
    const raw = el('ioImportInput').value;
    const res = E.parseNotationOrPosition(raw, state.rule);
    if (!res.ok) {
      let msg = tr('ioImportInvalid');
      if (res.reason === 'empty') msg = tr('ioImportEmpty');
      else if (res.reason === 'overline') msg = tr('forbiddenOverline');
      else if (res.reason === 'double-four') msg = tr('forbiddenDoubleFour');
      else if (res.reason === 'double-three') msg = tr('forbiddenDoubleThree');
      showToast(msg, { warn: true, anchor: el('ioImportBtn') });
      return;
    }
    cancelAI();
    stopStudyAuto();
    if (mode === 'online') leavePvp();
    state = res.state;
    mode = (mode === 'local') ? 'local' : 'ai';
    humanColor = state.turn;
    studyReturnBackup = null;
    evalOn = false;
    el('ioImportInput').value = '';
    ioDialog.close();
    renderAll();
    showToast(tr('ioImportLoaded'));
  };

  // --- Share & QR Dialogs ---
  const shareDialog = el('shareDialog');
  const qrDialog = el('qrDialog');

  function cleanBaseUrl() {
    if (location.protocol === 'file:') return CANONICAL_URL;
    return location.origin + location.pathname;
  }

  function buildPositionUrl() {
    const u = new URL(cleanBaseUrl());
    const isCustom = Boolean(state.baseBoard) || mode === 'setup';
    if (isCustom) {
      u.searchParams.set('pos', E.encodeBoard(state.board));
      u.searchParams.set('turn', state.turn === E.WHITE ? 'w' : 'b');
      u.searchParams.set('rule', state.rule);
      return u.toString();
    }
    const movesStr = state.history.map(m => E.coordLabel(m.r, m.c)).join(',');
    if (movesStr) {
      u.searchParams.set('rule', state.rule);
      u.searchParams.set('m', movesStr);
    } else if (state.rule === E.RULES.RENJU) {
      u.searchParams.set('rule', state.rule);
    }
    return u.toString();
  }

  async function shareCurrentLink(anchorEl) {
    const url = buildPositionUrl();
    if (navigator.share) {
      try {
        await navigator.share({ title: tr('appTitle'), url });
        showToast(tr('sharedLink'), { anchor: anchorEl });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    await copyText(url, tr('copiedLink'), anchorEl);
  }

  function buildNotationText() {
    const header = tr('appTitle') + ' (' + (state.rule === E.RULES.RENJU ? tr('ruleRenju') : tr('ruleFree')) + ')';
    if (state.history.length === 0) return header;
    const moves = state.history.map((m, i) => (i + 1) + '. ' + E.coordLabel(m.r, m.c)).join(' ');
    return header + '\n' + moves;
  }

  function renderQrInto(container, url) {
    while (container.firstChild) container.removeChild(container.firstChild);
    if (typeof QrEncode !== 'function') return;
    try {
      const svgStr = QrEncode(url, 'svg', { border: 2, scale: 1 });
      const doc = new DOMParser().parseFromString(svgStr, 'image/svg+xml');
      if (doc.documentElement && doc.documentElement.nodeName.toLowerCase() === 'svg') {
        container.appendChild(document.importNode(doc.documentElement, true));
      }
    } catch {}
  }

  function openQrDialog(url, captionText) {
    renderQrInto(el('qrBox'), url);
    el('qrCaption').textContent = captionText || tr('qrCaption');
    qrDialog.showModal();
  }

  function openShareDialog() {
    const roomBox = el('shareRoomBox');
    if (mode === 'online' && pvpSession) {
      roomBox.hidden = false;
      el('shareRoomDesc').textContent = '#' + pvpSession.roomCode + ' · ' + (pvpRole === 'spectator' ? tr('pvpSpectating') : tr('pvpConnected'));
    } else {
      roomBox.hidden = true;
    }
    shareDialog.showModal();
  }

  el('quickShareBtn').onclick = () => openShareDialog();
  const shareGameBtnEl = el('shareGameBtn');
  if (shareGameBtnEl) shareGameBtnEl.onclick = () => shareCurrentLink(shareGameBtnEl);
  el('shareLinkBtn').onclick = () => shareCurrentLink(el('shareLinkBtn'));

  el('shareRoomLinkBtn').onclick = () => {
    if (!pvpSession) return;
    copyText(buildInviteUrl(pvpSession.roomCode), tr('copiedLink'), el('shareRoomLinkBtn'));
  };

  el('shareRoomQrBtn').onclick = () => {
    if (!pvpSession) return;
    openQrDialog(buildInviteUrl(pvpSession.roomCode), '#' + pvpSession.roomCode);
  };

  el('showQrBtn').onclick = () => {
    openQrDialog(buildPositionUrl(), tr('qrCaption'));
  };

  el('copyShareUrlBtn').onclick = () => {
    copyText(buildPositionUrl(), tr('copiedLink'), el('copyShareUrlBtn'));
  };

  el('copyNotationBtn').onclick = () => {
    copyText(buildNotationText(), tr('copiedNotation'), el('copyNotationBtn'));
  };

  async function renderBoardPngFile() {
    if (typeof XMLSerializer === 'undefined') return null;
    try {
      const clone = el('boardSvg').cloneNode(true);
      clone.setAttribute('xmlns', SVG_NS);
      clone.setAttribute('width', '960');
      clone.setAttribute('height', '960');
      for (const node of clone.querySelectorAll('[data-share-omit]')) node.remove();
      const svgText = new XMLSerializer().serializeToString(clone);
      const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      const svgUrl = URL.createObjectURL(svgBlob);
      try {
        const img = await new Promise((resolve, reject) => {
          const elImg = new Image();
          elImg.onload = () => resolve(elImg);
          elImg.onerror = reject;
          elImg.setAttribute('src', svgUrl);
        });
        const footerH = 60;
        const canvas = document.createElement('canvas');
        canvas.width = 960;
        canvas.height = 960 + footerH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.fillStyle = '#f4f1e8';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, 960, 960);
        ctx.fillStyle = '#e7e2d5';
        ctx.fillRect(0, 960, 960, footerH);
        ctx.fillStyle = '#2c2a26';
        ctx.font = '600 26px system-ui, -apple-system, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        let caption = tr('appTitle') + ' · ' + (state.rule === E.RULES.RENJU ? tr('ruleRenju') : tr('ruleFree')) + ' (' + state.history.length + ')';
        if (state.status === 'win') caption += ' · ' + (state.winner === E.BLACK ? tr('winBlack') : tr('winWhite'));
        else if (state.status === 'draw') caption += ' · ' + tr('drawGame');
        ctx.fillText(caption, 24, 960 + footerH / 2);
        ctx.fillStyle = '#5f584e';
        ctx.font = '500 22px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('TaiOne Gomoku', 936, 960 + footerH / 2);

        const pngBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!pngBlob) return null;
        return new File([pngBlob], 'gomoku-board.png', { type: 'image/png' });
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    } catch {
      return null;
    }
  }

  el('shareBoardBtn').onclick = async () => {
    const btn = el('shareBoardBtn');
    const url = buildPositionUrl();
    const file = await renderBoardPngFile();
    if (file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ title: tr('appTitle'), url, files: [file] });
        showToast(tr('sharedBoard'), { anchor: btn });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    if (file) {
      const dlUrl = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.setAttribute('href', dlUrl);
      a.setAttribute('download', 'gomoku-board.png');
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
      await copyText(url, null, btn);
      showToast(tr('downloadedPng'), { anchor: btn });
    } else {
      await copyText(url, tr('copiedLink'), btn);
    }
  };

  // --- Two-Player Dialog (Online P2P + Same Device) ---
  const pvpDialog = el('pvpDialog');

  function setPvpTab(tab) {
    el('pvpTabCreate').setAttribute('aria-pressed', tab === 'create' ? 'true' : 'false');
    el('pvpTabJoin').setAttribute('aria-pressed', tab === 'join' ? 'true' : 'false');
    el('pvpTabLocal').setAttribute('aria-pressed', tab === 'local' ? 'true' : 'false');
    el('pvpPaneCreate').hidden = tab !== 'create';
    el('pvpPaneJoin').hidden = tab !== 'join';
    el('pvpPaneLocal').hidden = tab !== 'local';
  }
  el('pvpTabCreate').onclick = () => setPvpTab('create');
  el('pvpTabJoin').onclick = () => setPvpTab('join');
  el('pvpTabLocal').onclick = () => setPvpTab('local');

  function setPvpError(msg) {
    const e = el('pvpErrorText');
    if (!msg) { e.hidden = true; e.textContent = ''; }
    else { e.textContent = msg; e.hidden = false; }
  }

  function buildInviteUrl(code) {
    if (location.protocol === 'file:') return '?room=' + code;
    const u = new URL(location.href);
    u.searchParams.delete('m');
    u.searchParams.set('room', code);
    return u.toString();
  }

  function openPvpModal() {
    setPvpError('');
    el('pvpRuleSelect').value = state.rule;
    el('pvpLocalRuleSelect').value = state.rule;
    const active = Boolean(pvpSession);
    el('pvpLobbyView').hidden = active;
    el('pvpActiveView').hidden = !active;
    if (!active) setPvpTab('create');
    if (location.protocol === 'file:') {
      setPvpError(tr('pvpOfflineNote'));
    }
    if (!pvpDialog.open) pvpDialog.showModal();
  }

  function buildSyncPayload(kind) {
    return {
      type: kind,
      rule: state.rule,
      assist: pvpAssistMode,
      hostColor: pvpMyColor,
      moves: state.history.map(m => [m.r, m.c]),
      turn: state.turn
    };
  }

  function applySyncPayload(msg) {
    state = E.createState(msg.rule === E.RULES.RENJU ? E.RULES.RENJU : E.RULES.FREE);
    el('pvpRuleSelect').value = state.rule;
    pvpAssistMode = P2P.normalizeAssistMode(msg.assist);
    el('pvpMidAssistSelect').value = pvpAssistMode;
    if (Array.isArray(msg.moves)) {
      for (const pair of msg.moves) {
        if (Array.isArray(pair) && pair.length === 2) E.applyMove(state, pair[0], pair[1]);
      }
    }
    if (!canUseEval()) evalOn = false;
    renderAll();
  }

  function leavePvp() {
    if (pvpSession) {
      pvpSession.close();
      pvpSession = null;
    }
    hideConsentBanner();
    pvpRole = null;
    pvpConnected = false;
    pvpSpectatorCount = 0;
    pvpAssistMode = 'off';
    if (location.protocol !== 'file:') {
      const u = new URL(location.href);
      if (u.searchParams.has('room')) {
        u.searchParams.delete('room');
        history.replaceState(null, '', u);
      }
    }
  }

  function startPvp(role, code, ruleForHost, assistForHost) {
    leavePvp();
    cancelAI();
    mode = 'online';
    pvpRole = role;
    pvpMyColor = role === 'host' ? E.BLACK : E.WHITE;
    pvpConnected = false;
    pvpSpectatorCount = 0;
    pvpAssistMode = role === 'host' ? P2P.normalizeAssistMode(assistForHost) : 'off';
    el('pvpMidAssistSelect').value = pvpAssistMode;
    evalOn = false;
    if (role === 'host') {
      state = E.createState(ruleForHost || state.rule);
    }
    el('pvpCodeDisplay').textContent = code;
    renderQrInto(el('pvpQrBox'), buildInviteUrl(code));
    el('pvpLobbyView').hidden = true;
    el('pvpActiveView').hidden = false;
    el('pvpModalStatus').textContent = tr('pvpWaiting');
    setPvpError('');

    const cb = {
      onStatus(st, detail) {
        if (st === 'waiting' || st === 'signaling' || st === 'connecting') {
          el('pvpModalStatus').textContent = tr('pvpWaiting');
        } else if (st === 'connected') {
          pvpConnected = true;
          el('pvpModalStatus').textContent = tr('pvpConnected');
          if (pvpRole === 'host') pvpSession.send(buildSyncPayload('hello'));
          if (pvpDialog.open) pvpDialog.close();
          renderAll();
        } else if (st === 'disconnected') {
          pvpConnected = false;
          el('pvpModalStatus').textContent = tr('pvpDisconnected');
          showToast(tr('pvpDisconnected'), { warn: true });
          updateStatus();
        } else if (st === 'error') {
          pvpConnected = false;
          const msg = detail === 'roomNotFound' ? tr('pvpErrorNotFound')
            : detail === 'roomTaken' ? tr('pvpErrorTaken')
            : tr('pvpErrorGeneric');
          setPvpError(msg);
          el('pvpModalStatus').textContent = msg;
        }
      },
      onSpectator(ev, count, sendOne) {
        pvpSpectatorCount = count;
        if (ev === 'joined' && sendOne) sendOne(buildSyncPayload('spectate'));
        updateStatus();
      },
      onMessage(msg) {
        if (!msg || !msg.type) return;
        if (msg.type === 'hello') {
          pvpRole = 'guest';
          pvpMyColor = msg.hostColor === E.BLACK ? E.WHITE : E.BLACK;
          applySyncPayload(msg);
        } else if (msg.type === 'spectate') {
          pvpRole = 'spectator';
          applySyncPayload(msg);
        } else if (msg.type === 'move') {
          const expected = pvpRole === 'spectator' ? null : E.oppOf(pvpMyColor);
          const v = P2P.validateIncomingMove(E, state, msg, expected);
          if (!v.ok) return;
          E.applyMove(state, msg.r, msg.c);
          if (pvpRole === 'host') pvpSession.sendToSpectators(msg);
          renderAll();
        } else if (msg.type === 'undo') {
          if (state.history.length > 0) E.undoMove(state);
          if (pvpRole === 'host') pvpSession.sendToSpectators(msg);
          renderAll();
        } else if (msg.type === 'undo_req') {
          if (pvpRole !== 'spectator' && state.history.length > 0) {
            showConsentBanner({ type: 'undo', ply: msg.ply });
          }
        } else if (msg.type === 'undo_res') {
          if (msg.accept) {
            if (state.history.length > 0) E.undoMove(state);
            hideConsentBanner();
            if (pvpRole === 'host') pvpSession.sendToSpectators({ type: 'undo', ply: state.history.length });
            renderAll();
            showToast(tr('undoAccepted'));
          } else {
            showToast(tr('undoDeclined'), { warn: true });
          }
        } else if (msg.type === 'newgame') {
          hideConsentBanner();
          state = E.createState(msg.rule === E.RULES.RENJU ? E.RULES.RENJU : E.RULES.FREE);
          if (pvpRole === 'host') pvpSession.sendToSpectators(msg);
          renderAll();
        } else if (msg.type === 'assist_req') {
          if (pvpRole !== 'spectator') {
            showConsentBanner({ type: 'assist', assist: P2P.normalizeAssistMode(msg.assist) });
          }
        } else if (msg.type === 'assist_res') {
          if (msg.accept) {
            pvpAssistMode = P2P.normalizeAssistMode(msg.assist);
            el('pvpMidAssistSelect').value = pvpAssistMode;
            if (!canUseEval()) evalOn = false;
            hideConsentBanner();
            closeAllDialogs();
            if (pvpRole === 'host') pvpSession.sendToSpectators({ type: 'assist_sync', assist: pvpAssistMode });
            renderAll();
            showToast(tr('assistUpdated').replace('{mode}', assistLabel(pvpAssistMode)));
          } else {
            el('pvpMidAssistSelect').value = pvpAssistMode;
            showToast(tr('assistDeclined'), { warn: true });
          }
        } else if (msg.type === 'assist_sync') {
          pvpAssistMode = P2P.normalizeAssistMode(msg.assist);
          el('pvpMidAssistSelect').value = pvpAssistMode;
          updateStatus();
        }
      }
    };

    pvpSession = role === 'host'
      ? P2P.createRoom('gomoku', code, cb)
      : P2P.joinRoom('gomoku', code, cb);
    renderAll();
  }

  el('pvpCreateBtn').onclick = () => {
    const code = P2P.generateRoomCode();
    const rule = el('pvpRuleSelect').value === E.RULES.RENJU ? E.RULES.RENJU : E.RULES.FREE;
    const assist = P2P.normalizeAssistMode(el('pvpAssistSelect').value);
    startPvp('host', code, rule, assist);
  };

  el('pvpJoinBtn').onclick = () => {
    const code = P2P.sanitizeRoomCode(el('pvpCodeInput').value);
    if (code.length < 4) {
      setPvpError(tr('pvpEnterCode'));
      return;
    }
    startPvp('guest', code);
  };

  el('pvpStartLocalBtn').onclick = () => {
    leavePvp();
    mode = 'local';
    localAssistMode = P2P.normalizeAssistMode(el('pvpLocalAssistSelect').value);
    el('localAssistSelect').value = localAssistMode;
    evalOn = false;
    const rule = el('pvpLocalRuleSelect').value === E.RULES.RENJU ? E.RULES.RENJU : E.RULES.FREE;
    pvpDialog.close();
    startNewGame(rule);
  };

  el('pvpMidAssistSelect').onchange = () => {
    const next = P2P.normalizeAssistMode(el('pvpMidAssistSelect').value);
    if (next === pvpAssistMode) return;
    if (!pvpSession || pvpRole === 'spectator') return;
    if (!pvpConnected) {
      pvpAssistMode = next;
      renderAll();
      return;
    }
    el('pvpMidAssistSelect').value = pvpAssistMode;
    pvpSession.send({ type: 'assist_req', assist: next });
    showToast(tr('assistReqSent'), { anchor: el('pvpMidAssistSelect') });
  };

  el('pvpAcceptBtn').onclick = () => {
    if (!pendingConsent || !pvpSession || !pvpConnected) {
      hideConsentBanner();
      return;
    }
    const req = pendingConsent;
    hideConsentBanner();
    if (req.type === 'undo') {
      if (state.history.length > 0) E.undoMove(state);
      pvpSession.send({ type: 'undo_res', accept: true, ply: state.history.length });
      if (pvpRole === 'host') pvpSession.sendToSpectators({ type: 'undo', ply: state.history.length });
      renderAll();
      showToast(tr('undoAccepted'));
      return;
    }
    const next = P2P.normalizeAssistMode(req.assist);
    pvpAssistMode = next;
    el('pvpMidAssistSelect').value = pvpAssistMode;
    if (!canUseEval()) evalOn = false;
    pvpSession.send({ type: 'assist_res', accept: true, assist: next });
    if (pvpRole === 'host') pvpSession.sendToSpectators({ type: 'assist_sync', assist: next });
    closeAllDialogs();
    renderAll();
    showToast(tr('assistUpdated').replace('{mode}', assistLabel(pvpAssistMode)));
  };

  el('pvpDeclineBtn').onclick = () => {
    if (pendingConsent && pvpSession && pvpConnected) {
      if (pendingConsent.type === 'undo') {
        pvpSession.send({ type: 'undo_res', accept: false });
      } else {
        pvpSession.send({ type: 'assist_res', accept: false, assist: pendingConsent.assist });
      }
    }
    hideConsentBanner();
  };

  el('pvpCopyBtn').onclick = () => {
    if (!pvpSession) return;
    copyText(buildInviteUrl(pvpSession.roomCode), tr('copiedLink'), el('pvpCopyBtn'));
  };

  el('pvpLeaveBtn').onclick = () => {
    leavePvp();
    mode = 'ai';
    if (pvpDialog.open) pvpDialog.close();
    startNewGame(state.rule);
  };

  // --- Translate UI ---
  const helpDialog = el('helpDialog');

  function translate() {
    const code = currentLang();
    const t = messages[code] || messages.en;
    document.documentElement.lang = code;
    document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
    document.title = t.appTitle;
    languageEl.options[0].textContent = t.auto;
    languageEl.value = langChoice || 'auto';
    for (const id of ['language', 'help', 'close']) el(id).setAttribute('aria-label', t[id]);
    el('pvpCloseBtn').setAttribute('aria-label', t.close);
    if (el('errorDismissBtn')) el('errorDismissBtn').setAttribute('aria-label', t.close);
    el('quickShareBtn').setAttribute('aria-label', t.share);
    el('quickShareBtn').title = t.share;
    levelSelect.setAttribute('aria-label', t.difficulty);
    el('evalStrengthSelect').setAttribute('aria-label', t.evalStrength);
    el('localAssistSelect').setAttribute('aria-label', t.assistRule);
    for (let lv = 1; lv <= 6; lv++) {
      levelSelect.options[lv - 1].textContent = t['level' + lv];
    }
    el('pvpCodeInput').placeholder = t.pvpEnterCode;
    el('ioImportInput').placeholder = t.ioImportPlaceholder;
    if (pendingConsent) {
      el('pvpConsentText').textContent = pendingConsent.type === 'undo'
        ? t.undoReqPrompt
        : t.assistReqPrompt.replace('{mode}', assistLabel(pendingConsent.assist));
    }
    for (const node of document.querySelectorAll('[data-text]')) {
      const val = t[node.dataset.text];
      if (val) node.textContent = val;
    }
    updateStatus();
    if (mode === 'study') renderStudyBar();
    else if (mode === 'setup') updateSetupUI();
    else renderMoveLog();
    const swatchNames = { warm: 'bgWarm', parchment: 'bgParchment', sage: 'bgSage', slate: 'bgSlate', walnut: 'bgWalnut', charcoal: 'bgCharcoal' };
    document.querySelectorAll('.bg-swatch').forEach(btn => {
      const lbl = t[swatchNames[btn.dataset.bgTheme]];
      if (lbl) { btn.title = lbl; btn.setAttribute('aria-label', lbl); }
    });
    if (el('bgColorPicker')) el('bgColorPicker').setAttribute('aria-label', t.bgCustom || t.bgThemeLabel);
    if (el('evalBar')) el('evalBar').setAttribute('aria-label', t.evalBarLabel || t.evaluate);
    if (studyDialog.open) renderStudyLibrary();
    if (evalOn) renderBoard();
  }

  languageEl.onchange = () => {
    langChoice = matchLanguage(languageEl.value);
    savePrefs({ lang: langChoice || null });
    if (location.protocol !== 'file:') {
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      history.replaceState(null, '', url);
    }
    translate();
  };
  window.addEventListener('languagechange', () => { if (!langChoice) translate(); });
  el('help').onclick = () => helpDialog.showModal();

  // Unified keyboard shortcuts: '?' opens Help, 'Esc' clears transient toast (dialogs handle Esc natively).
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented) return;
    const tgt = event.target;
    const isEditing = tgt && (tgt.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tgt.tagName));
    if (event.key === '?' && !isEditing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (!document.querySelector('dialog[open]')) {
        event.preventDefault();
        helpDialog.showModal();
      }
    } else if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
      hideToast();
    }
  });

  // --- Load shared URL position or room on startup ---
  const params = new URLSearchParams(location.search);
  const urlRule = params.get('rule');
  const urlPos = params.get('pos');
  const urlTurn = params.get('turn');
  const urlMoves = params.get('m');
  const parsedRule = urlRule === E.RULES.RENJU ? E.RULES.RENJU : (urlRule === E.RULES.FREE ? E.RULES.FREE : state.rule);
  if (urlPos) {
    const decoded = E.decodeBoard(urlPos);
    if (decoded) {
      const tColor = (urlTurn === 'w' || urlTurn === '2') ? E.WHITE : E.BLACK;
      const custom = E.loadCustomPosition(decoded, tColor, parsedRule);
      if (custom) {
        state = custom;
        humanColor = tColor;
      }
    }
  } else {
    if (urlRule === E.RULES.RENJU || urlRule === E.RULES.FREE) {
      state = E.createState(urlRule);
    }
    if (urlMoves) {
      const tokens = urlMoves.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
      for (const tok of tokens) {
        const pt = E.parseCoord(tok);
        if (pt) {
          if (!E.applyMove(state, pt.r, pt.c).ok) break;
        }
      }
    }
  }

  translate();
  renderAll();

  const roomParam = P2P.sanitizeRoomCode(params.get('room'));
  if (roomParam.length >= 4 && location.protocol !== 'file:') {
    el('pvpCodeInput').value = roomParam;
    openPvpModal();
    startPvp('guest', roomParam);
  }
})();
