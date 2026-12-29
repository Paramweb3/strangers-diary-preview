/* A Stranger's Diary — a live 3D ring-bound book.
   The binder, paper physics, lighting and touch controls come from the
   ring-binder build; pages are now ruled diary paper written on by strangers. */
(function () {
  'use strict';

  const PI = Math.PI;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* --------------------------------------------------------------- dimensions */

  const W = 4.6;          // page width (hinge -> free edge)
  const H = 6.3;          // page height
  const PW = 1024;        // page canvas pixels
  const PH = 1400;
  const LEAF_COUNT = 4;   // 4 leaves -> 8 pages
  const PAGE_T = 0.052;   // separation between stacked leaves (visible page block)
  const COVER_T = 0.105;  // cover board thickness
  const COVER_W = W + 0.34;
  const COVER_H = H + 0.34;
  const COVER_R = 0.14;
  const PAGE_BASE = COVER_T + 0.012; // underside of page stack (top of covers)

  const FONT_SERIF = '"Cormorant Garamond", Georgia, "Times New Roman", serif';
  const FONT_HAND = 'Caveat, "Bradley Hand", "Segoe Print", cursive';
  const FONT_KALAM = 'Kalam, Caveat, cursive';
  const FONT_UI = '"Instrument Sans", -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';

  const STORY_MIN = 30;
  const STORY_MAX = 5000;
  const TITLE_MAX = 60;
  const PEN_MAX = 24;
  const DEFAULT_PEN = 'A stranger';

  const MOODS = [
    { key: 'ink', label: 'Black ink', color: '#2a2420' },
    { key: 'sepia', label: 'Sepia', color: '#6a4424' },
    { key: 'burgundy', label: 'Bordeaux', color: '#6f2533' },
    { key: 'midnight', label: 'Midnight', color: '#1f2c48' },
    { key: 'moss', label: 'Moss', color: '#34472f' },
  ];
  const MOOD_MAP = {};
  for (const m of MOODS) MOOD_MAP[m.key] = m;

  const SELF_HARM_RE = /\b(kill(?:ing)?\s+myself|kill(?:ing)?\s+me|suicid(?:e|al)|end(?:ing)?\s+(?:my\s+life|it\s+all)|want(?:ed|s)?\s+to\s+die|don'?t\s+want\s+to\s+(?:live|be\s+here)|do\s+not\s+want\s+to\s+(?:live|be\s+here)|self[-\s]?harm(?:ing)?|cut(?:ting)?\s+myself|hurt(?:ing)?\s+myself|overdos(?:e|ed|ing)|no\s+reason\s+to\s+live)\b/i;

  const CRISIS_RESOURCES = [
    { region: 'United States & Canada', detail: 'Call or text 988 (Suicide & Crisis Lifeline).' },
    { region: 'United Kingdom & Ireland', detail: 'Call Samaritans on 116 123, any time.' },
    { region: 'India', detail: 'Tele-MANAS 14416, or AASRA on +91 98204 66726.' },
    { region: 'Anywhere', detail: 'If you are in immediate danger, call your local emergency number. findahelpline.com lists free lines by country.' },
  ];

  const STORE = {
    draft: 'asd_draft_v1',
    seen: 'asd_seen_v1',
    sound: 'asd_sound_v1',
    reader: 'asd_reader_v1',
    flatSize: 'asd_flat_size_v1',
  };

  const dom = {
    stage: document.getElementById('stage'),
    canvas: document.getElementById('scene'),
    loader: document.getElementById('loader'),
    toast: document.getElementById('toast'),
    hint: document.getElementById('hint'),
    backBtn: document.getElementById('backBtn'),
    muteBtn: document.getElementById('muteBtn'),
    homeActions: document.getElementById('homeActions'),
    writeBtn: document.getElementById('writeBtn'),
    readBtn: document.getElementById('readBtn'),
    readBar: document.getElementById('readBar'),
    prevBtn: document.getElementById('prevBtn'),
    nextBtn: document.getElementById('nextBtn'),
    pageLabel: document.getElementById('pageLabel'),
    flatBtn: document.getElementById('flatBtn'),
    reportBtn: document.getElementById('reportBtn'),
    writeBar: document.getElementById('writeBar'),
    titleInput: document.getElementById('titleInput'),
    penInput: document.getElementById('penInput'),
    inkChips: document.getElementById('inkChips'),
    charCount: document.getElementById('charCount'),
    draftNote: document.getElementById('draftNote'),
    clearDraftBtn: document.getElementById('clearDraftBtn'),
    submitBtn: document.getElementById('submitBtn'),
    crisisPanel: document.getElementById('crisisPanel'),
    crisisList: document.getElementById('crisisList'),
    flatReader: document.getElementById('flatReader'),
    flatBackBtn: document.getElementById('flatBackBtn'),
    flatSmaller: document.getElementById('flatSmaller'),
    flatLarger: document.getElementById('flatLarger'),
    flatReportBtn: document.getElementById('flatReportBtn'),
    flatMeta: document.getElementById('flatMeta'),
    flatText: document.getElementById('flatText'),
    flatNextBtn: document.getElementById('flatNextBtn'),
    flatWriteBtn: document.getElementById('flatWriteBtn'),
    storyInput: document.getElementById('storyInput'),
    dialog: document.getElementById('dialog'),
  };

  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const pointerWorld = new THREE.Vector3();

  let renderer, scene, camera;
  let coverMesh, backCoverMesh, spineRod;
  let stackR, stackL;
  let ringMeshes = [];
  let endCaps = [];
  let tableMat, contactMat;
  let envRT = null;
  let skyMats = [];

  // shelf, flying-book proxy, dust and pen
  let binderGroup = null;
  let binderMats = null;
  let shelfGroup = null;
  let shelfMats = [];
  let shelfFade = 1;
  let shelfBooks = [];
  let shelfInstances = null;
  let shelfBands = null;
  let proxyBook = null;
  let bookThickness = 0.44;
  let flight = null;
  let dust = null;
  let penGroup = null;
  let penGlow = null;
  let penState = null;

  const leaves = [];
  const pages = [];
  let pageSeq = 0;

  const cover = { p: 0, v: 0, target: 0 };
  const cameraRig = {
    az: 0, el: 0.92, radius: 16.8,
    tAz: 0, tEl: 0.92, tRadius: 16.8,
  };
  const CAM = {
    minAz: -0.62, maxAz: 0.62,
    minEl: 0.52, maxEl: 1.2,
    minR: 5.5, maxR: 30,
    homeAz: 0, homeEl: 0.92, homeR: 16.8,
    shelfX: 1.0, shelfY: 1.15, shelfZ: -0.18, shelfR: 23.0,
  };
  let lastFitRadius = 0;
  let lastShelfRadius = 0;

  function computeFitRadius() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const need = 5.18 / (Math.tan(16 * PI / 180) * aspect);
    return clamp(need, 16.8, 56);
  }

  function computeShelfRadius() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const needW = 8.9 / (Math.tan(16 * PI / 180) * Math.max(aspect, 0.3));
    return clamp(Math.max(23.0, needW), 23.0, 36);
  }

  function computeWriteRadius() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const need = 2.66 / (Math.tan(16 * PI / 180) * aspect);
    return Math.max(13.15, need);
  }

  function fitCameraToViewport(force) {
    const fit = computeFitRadius();
    const shelfR = computeShelfRadius();
    if (!force && Math.abs(fit - lastFitRadius) < 0.4 && Math.abs(shelfR - lastShelfRadius) < 0.4) return;
    lastFitRadius = fit;
    lastShelfRadius = shelfR;
    CAM.homeR = fit;
    CAM.shelfR = shelfR;
    CAM.maxR = Math.max(28, fit * 1.85, computeWriteRadius() * 1.5, shelfR * 1.25);
    CAM.minR = Math.max(5.5, Math.min(fit * 0.45, computeWriteRadius() * 0.72));
    if (mode === 'home' || !mode) {
      cameraRig.tRadius = shelfR;
      cameraRig.radius = shelfR;
    }
  }

  /* ------------------------------------------------------------------- state */

  let mode = 'home';            // 'home' | 'write' | 'read' | 'leaving'
  let busy = false;             // a transition or request is in flight
  let flatMode = false;
  let story = null;             // current story being read
  let readLayout = null;
  let readLeavesNeeded = 0;
  let readReported = false;
  let readSavedPage = 0;
  let readFinishSent = false;
  let readResumePage = 1;
  let flatProgressTimer = 0;
  let writeState = { title: '', penName: '', story: '', mood: 'ink' };
  let writeLayout = null;
  let writePagesCount = 1;
  let writeActive = false;
  let writeInputFocused = false;
  let writeCaretAtEnd = true;
  let writeReveal = { visible: 0, total: 0, wet: new Map(), carry: 0, lastInputAt: 0 };
  let lastRevealPaintAt = 0;
  let draftSaveTimer = 0;
  let crisisVisible = false;
  let hintTimer = 0;
  let wasOpen = false;
  let flatSizeIndex = -1;
  let storedMute = false;
  let reducedMotion = false;
  let modalOpen = false;
  let audioCtx = null;
  let soundOn = true;
  let lastTouchLike = false;
  let currentShelfSlot = -1;
  let activeVariant = null;

  let interaction = null;       // pointer gesture in progress
  let camLift = 0;
  let viewShiftX = 0, viewShiftY = 0.02, viewShiftZ = 0;   // smoothed camera focus offset
  let viewTargetX = 0, viewTargetY = 0.02, viewTargetZ = 0;
  const pointers = new Map();
  let pinch = null;
  let fan = null;
  let resetting = false;
  let elapsed = 0;
  let lastTime = 0;
  let frameCount = 0;

  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();

  /* ------------------------------------------------------------ local helpers */

  function safeGet(key) {
    try { return window.localStorage.getItem(key); } catch (err) { return null; }
  }
  function safeSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (err) { return false; }
  }
  function safeRemove(key) {
    try { window.localStorage.removeItem(key); } catch (err) { /* ignore */ }
  }
  function reducedMotionNow() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    catch (err) { return false; }
  }
  function sleep(ms) { return new Promise((resolve) => window.setTimeout(resolve, ms)); }
  async function waitUntil(cond, timeout) {
    const start = performance.now();
    const limit = timeout || 3000;
    while (performance.now() - start < limit) {
      if (cond()) return true;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return cond();
  }

  /* ------------------------------------------------------------------ helpers */

  function toast(msg) {
    if (!dom.toast) return;
    dom.toast.textContent = msg;
    dom.toast.classList.add('show');
    window.clearTimeout(toast._t);
    toast._t = window.setTimeout(() => dom.toast.classList.remove('show'), 1900);
  }

  function setHint(msg) {
    if (dom.hint) dom.hint.textContent = msg;
  }

  function showLoader(done) {
    if (!dom.loader) return;
    dom.loader.classList.toggle('is-done', !!done);
  }

  function isSettled(v, target) {
    return Math.abs(v.p - target) < 0.002 && Math.abs(v.v) < 0.01;
  }

  function coverSettled() {
    return isSettled(cover, cover.target);
  }

  function leavesSettled() {
    return leaves.every((l) => isSettled(l, l.target));
  }

  function leafRestZRight(i) { return PAGE_BASE + (LEAF_COUNT - 1 - i) * PAGE_T; }
  function leafRestZLeft(i) { return PAGE_BASE + i * PAGE_T; }

  /* ---------------------------------------------------------- canvas utilities */

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function measureText(ctx, text) { return ctx.measureText(text).width; }

  function wrapLines(ctx, text, maxWidth) {
    const words = String(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
      const test = line ? line + ' ' + word : word;
      if (measureText(ctx, test) <= maxWidth || !line) {
        line = test;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  // draws wrapped text; returns the y after the last line
  function drawWrapped(ctx, text, x, y, maxWidth, lineHeight) {
    const paragraphs = String(text).split(/\n/);
    let cy = y;
    for (const para of paragraphs) {
      if (!para.trim()) { cy += lineHeight * 0.55; continue; }
      const lines = wrapLines(ctx, para, maxWidth);
      for (const line of lines) {
        ctx.fillText(line, x, cy);
        cy += lineHeight;
      }
    }
    return cy;
  }

  function drawCoverImage(ctx, img, x, y, w, h) {
    const iw = img.width || img.naturalWidth;
    const ih = img.height || img.naturalHeight;
    if (!iw || !ih) return;
    const targetRatio = w / h;
    const srcRatio = iw / ih;
    let sx = 0, sy = 0, sw = iw, sh = ih;
    if (srcRatio > targetRatio) {
      sw = ih * targetRatio;
      sx = (iw - sw) / 2;
    } else {
      sh = iw / targetRatio;
      sy = (ih - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }

  /* =========================================================================
     PROCEDURAL TEXTURES
     ========================================================================= */

  function drawGrain(ctx, w, h, rand, count, light, dark) {
    for (let i = 0; i < count; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const len = 1 + rand() * 5;
      const a = rand() * PI;
      ctx.strokeStyle = rand() > 0.5 ? light : dark;
      ctx.globalAlpha = 0.02 + rand() * 0.055;
      ctx.lineWidth = 0.5 + rand() * 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function paperEdgeShade(ctx, w, h) {
    // edge darkening
    let g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(70,40,18,.16)');
    g.addColorStop(.075, 'rgba(70,40,18,0)');
    g.addColorStop(.93, 'rgba(70,40,18,0)');
    g.addColorStop(1, 'rgba(70,40,18,.14)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(70,40,18,.12)');
    g.addColorStop(.06, 'rgba(70,40,18,0)');
    g.addColorStop(.94, 'rgba(70,40,18,0)');
    g.addColorStop(1, 'rgba(70,40,18,.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function paperBase(ctx, style, seed) {
    const rand = mulberry32(seed || 1);
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const palettes = {
      cream: ['#efe1c9', '#e8d7bc'],
      ivory: ['#f2e6d2', '#e8d9c2'],
      pink: ['#e7c4bd', '#dfb6ae'],
      butter: ['#eedba6', '#e4cf94'],
      kraft: ['#c8a67c', '#bb9769'],
      gingham: ['#f0e6d2', '#e6d9c0'],
      stripe: ['#ece3d2', '#e4d8c3'],
      lace: ['#f0e7d6', '#e7dcc7'],
    };
    const pal = palettes[style] || palettes.cream;
    let g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, pal[0]);
    g.addColorStop(1, pal[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    if (style === 'gingham') {
      ctx.save();
      ctx.globalAlpha = 0.19;
      const step = 68;
      ctx.fillStyle = '#bb5548';
      for (let x = 0; x < w; x += step) ctx.fillRect(x, 0, step * 0.52, h);
      for (let y = 0; y < h; y += step) ctx.fillRect(0, y, w, step * 0.52);
      ctx.globalCompositeOperation = 'multiply';
      for (let x = 0; x < w; x += step) ctx.fillRect(x, 0, step * 0.52, h);
      for (let y = 0; y < h; y += step) ctx.fillRect(0, y, w, step * 0.52);
      ctx.restore();
    }

    if (style === 'stripe') {
      ctx.save();
      ctx.globalAlpha = 0.20;
      ctx.fillStyle = '#56708e';
      const step = 92;
      for (let x = 20; x < w; x += step) ctx.fillRect(x, 0, step * 0.34, h);
      ctx.restore();
    }

    if (style === 'lace') {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = '#fffaf0';
      ctx.lineWidth = 4;
      for (let y = 60; y < h; y += 110) {
        for (let x = 40; x < w; x += 110) {
          ctx.beginPath();
          ctx.arc(x + ((y / 110) % 2 ? 55 : 0), y, 26, 0, PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x + ((y / 110) % 2 ? 55 : 0), y, 12, 0, PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // grain + fibres
    drawGrain(ctx, w, h, rand, 1600, 'rgba(255,246,226,.8)', 'rgba(96,62,34,.8)');

    // soft uneven mottling
    for (let i = 0; i < 8; i++) {
      const x = rand() * w, y = rand() * h;
      const r = 90 + rand() * 260;
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      const warm = rand() > 0.5;
      rg.addColorStop(0, warm ? 'rgba(150,96,50,.05)' : 'rgba(255,250,238,.07)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // faint stains
    const stainCount = 2 + Math.floor(rand() * 3);
    for (let i = 0; i < stainCount; i++) {
      const x = rand() * w, y = rand() * h;
      const r = 26 + rand() * 70;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rand() * PI);
      ctx.strokeStyle = 'rgba(126,82,42,.11)';
      ctx.lineWidth = 3 + rand() * 6;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * (0.6 + rand() * 0.5), 0, 0, PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(140,92,48,.035)';
      ctx.fill();
      ctx.restore();
    }
    if (rand() > 0.35) {
      const x = w * (0.72 + rand() * 0.2), y = h * (0.1 + rand() * 0.25);
      const r = 34 + rand() * 40;
      ctx.save();
      ctx.strokeStyle = 'rgba(108,66,36,.12)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y, r, 0.2, 5.6); ctx.stroke();
      ctx.restore();
    }

    paperEdgeShade(ctx, w, h);
    return rand;
  }

  function makeNormalFromHeight(heightCanvas, strength) {
    const w = heightCanvas.width, h = heightCanvas.height;
    const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
    const out = makeCanvas(w, h);
    const octx = out.getContext('2d');
    const img = octx.createImageData(w, h);
    const d = img.data;
    const s = strength == null ? 2.2 : strength;
    const at = (x, y) => {
      x = (x + w) % w; y = (y + h) % h;
      return src[(y * w + x) * 4] / 255;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * s;
        const dy = (at(x, y + 1) - at(x, y - 1)) * s;
        const nx = -dx, ny = -dy, nz = 1;
        const il = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        const i = (y * w + x) * 4;
        d[i] = (nx * il * 0.5 + 0.5) * 255;
        d[i + 1] = (ny * il * 0.5 + 0.5) * 255;
        d[i + 2] = (nz * il * 0.5 + 0.5) * 255;
        d[i + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    return out;
  }

  function makeLeatherMaps(opts) {
    const o = Object.assign({ w: 1024, h: 1400, label: true, worn: 0.5, seed: 11 }, opts || {});
    const w = o.w, h = o.h;
    const rand = mulberry32(o.seed);

    const height = makeCanvas(w, h);
    const hctx = height.getContext('2d');
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, w, h);

    // leather grain: fine pores and creases in the height map
    for (let i = 0; i < 5200; i++) {
      const x = rand() * w, y = rand() * h;
      const r = 0.8 + rand() * 4.2;
      const v = rand() > 0.5 ? 255 : 0;
      hctx.globalAlpha = 0.04 + rand() * 0.12;
      hctx.fillStyle = `rgb(${v},${v},${v})`;
      hctx.beginPath();
      hctx.ellipse(x, y, r, r * (0.5 + rand() * 0.8), rand() * PI, 0, PI * 2);
      hctx.fill();
    }
    hctx.globalAlpha = 1;
    for (let i = 0; i < 90; i++) {
      // crease valleys
      const x = rand() * w, y = rand() * h;
      const len = 40 + rand() * 180;
      const a = rand() * PI;
      hctx.strokeStyle = 'rgba(20,20,20,.16)';
      hctx.lineWidth = 1 + rand() * 2.4;
      hctx.beginPath();
      hctx.moveTo(x, y);
      hctx.bezierCurveTo(
        x + Math.cos(a) * len * 0.4 + (rand() - .5) * 40, y + Math.sin(a) * len * 0.4 + (rand() - .5) * 40,
        x + Math.cos(a) * len * 0.8 + (rand() - .5) * 50, y + Math.sin(a) * len * 0.8 + (rand() - .5) * 50,
        x + Math.cos(a) * len, y + Math.sin(a) * len
      );
      hctx.stroke();
    }

    // color map
    const color = makeCanvas(w, h);
    const cctx = color.getContext('2d');
    cctx.fillStyle = '#573725';
    cctx.fillRect(0, 0, w, h);
    // large tonal variation
    for (let i = 0; i < 40; i++) {
      const x = rand() * w, y = rand() * h, r = 80 + rand() * 280;
      const rg = cctx.createRadialGradient(x, y, 0, x, y, r);
      const dark = rand() > 0.45;
      rg.addColorStop(0, dark ? 'rgba(32,18,11,.16)' : 'rgba(164,112,74,.14)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      cctx.fillStyle = rg;
      cctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // tint from height for pores
    const hdata = hctx.getImageData(0, 0, w, h).data;
    const cdata = cctx.getImageData(0, 0, w, h);
    const cd = cdata.data;
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const i = (py * w + px) * 4;
        const hv = (hdata[i] - 128) / 128;
        const mul = 1 + hv * 0.16;
        cd[i] = clamp(cd[i] * mul + hv * 5, 0, 255);
        cd[i + 1] = clamp(cd[i + 1] * mul + hv * 3, 0, 255);
        cd[i + 2] = clamp(cd[i + 2] * mul + hv * 2, 0, 255);
      }
    }
    cctx.putImageData(cdata, 0, 0);

    // wear on corners/edges, light scuffing
    const worn = cctx.createRadialGradient(w * 0.12, h * 0.86, 10, w * 0.12, h * 0.86, w * 0.5);
    worn.addColorStop(0, `rgba(196,148,102,${0.28 * o.worn})`);
    worn.addColorStop(.5, `rgba(160,112,74,${0.1 * o.worn})`);
    worn.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = worn;
    cctx.fillRect(0, 0, w, h);
    const worn2 = cctx.createRadialGradient(w * 0.92, h * 0.08, 8, w * 0.92, h * 0.08, w * 0.36);
    worn2.addColorStop(0, `rgba(186,136,90,${0.3 * o.worn})`);
    worn2.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = worn2;
    cctx.fillRect(0, 0, w, h);
    // dark edge burn
    const eg = cctx.createLinearGradient(0, 0, w, h);
    eg.addColorStop(0, 'rgba(25,13,8,.22)');
    eg.addColorStop(.12, 'rgba(25,13,8,0)');
    eg.addColorStop(.88, 'rgba(25,13,8,0)');
    eg.addColorStop(1, 'rgba(25,13,8,.26)');
    cctx.fillStyle = eg;
    cctx.fillRect(0, 0, w, h);

    // stitched border
    const stitchInset = 44;
    const drawStitches = (ctx, dash, gap, lw, colorStyle, offsetX, offsetY) => {
      ctx.save();
      ctx.setLineDash([dash, gap]);
      ctx.lineDashOffset = offsetX || 0;
      ctx.lineWidth = lw;
      ctx.strokeStyle = colorStyle;
      ctx.lineCap = 'round';
      roundRectPath(ctx, stitchInset + (offsetX || 0) * 0, stitchInset + (offsetY || 0) * 0, w - stitchInset * 2, h - stitchInset * 2, 60);
      ctx.stroke();
      ctx.restore();
    };
    // shadow line below stitches, then cream waxed thread
    drawStitches(cctx, 14, 11, 4.6, 'rgba(26,14,8,.46)', 1.5, 2.5);
    drawStitches(cctx, 14, 11, 2.5, '#cdb088');

    if (o.label) {
      // cream label at bottom-left like the reference
      const lx = 78, ly = h - 318, lw = 404, lh = 196;
      cctx.save();
      cctx.shadowColor = 'rgba(0,0,0,.42)';
      cctx.shadowBlur = 12;
      cctx.shadowOffsetY = 5;
      cctx.fillStyle = '#e2d2b5';
      roundRectPath(cctx, lx, ly, lw, lh, 8);
      cctx.fill();
      cctx.restore();
      const lg = cctx.createLinearGradient(lx, ly, lx + lw, ly + lh);
      lg.addColorStop(0, 'rgba(255,250,236,.5)');
      lg.addColorStop(1, 'rgba(180,146,102,.26)');
      cctx.fillStyle = lg;
      roundRectPath(cctx, lx, ly, lw, lh, 8);
      cctx.fill();
      cctx.strokeStyle = 'rgba(74,45,27,.36)';
      cctx.lineWidth = 2;
      roundRectPath(cctx, lx + 8, ly + 8, lw - 16, lh - 16, 4);
      cctx.stroke();
      cctx.fillStyle = '#2e1c13';
      cctx.font = `600 42px ${FONT_SERIF}`;
      cctx.textAlign = 'center';
      cctx.textBaseline = 'middle';
      cctx.fillText('A STRANGER’S', lx + lw / 2, ly + 68);
      cctx.font = `600 66px ${FONT_SERIF}`;
      cctx.fillText('DIARY', lx + lw / 2, ly + 124);
      cctx.font = `600 11.5px ${FONT_UI}`;
      cctx.fillStyle = 'rgba(46,28,19,.65)';
      cctx.fillText('LEAVE A PAGE  ·  READ A PAGE', lx + lw / 2, ly + 169);
      // label height/texture into height map
      hctx.fillStyle = '#bcbcbc';
      roundRectPath(hctx, lx, ly, lw, lh, 8);
      hctx.fill();
      hctx.fillStyle = '#d8d8d8';
      roundRectPath(hctx, lx + 8, ly + 8, lw - 16, lh - 16, 4);
      hctx.fill();
      hctx.fillStyle = '#8a8a8a';
      hctx.font = `600 42px ${FONT_SERIF}`;
      hctx.textAlign = 'center';
      hctx.textBaseline = 'middle';
      hctx.fillText('A STRANGER’S', lx + lw / 2, ly + 68);
      hctx.font = `600 66px ${FONT_SERIF}`;
      hctx.fillText('DIARY', lx + lw / 2, ly + 124);
      // stitches onto height
      drawStitches(hctx, 15, 12, 3.2, '#c8c8c8');
    }

    // roughness map: base dark-ish tan noise
    const rough = makeCanvas(w, h);
    const rctx = rough.getContext('2d');
    rctx.fillStyle = '#b4b4b4';
    rctx.fillRect(0, 0, w, h);
    const rdata = rctx.getImageData(0, 0, w, h);
    for (let i = 0; i < rdata.data.length; i += 4) {
      const hv = (hdata[i] - 128) / 128;
      const base = 176 + hv * 34 + (rand() - .5) * 10;
      rdata.data[i] = rdata.data[i + 1] = rdata.data[i + 2] = clamp(base, 0, 255);
      rdata.data[i + 3] = 255;
    }
    rctx.putImageData(rdata, 0, 0);
    // smoother worn patches are shinier (darker roughness)
    rctx.save();
    rctx.globalAlpha = 0.5;
    rctx.fillStyle = '#7e7e7e';
    rctx.beginPath(); rctx.arc(w * 0.12, h * 0.86, w * 0.32, 0, PI * 2); rctx.fill();
    rctx.beginPath(); rctx.arc(w * 0.92, h * 0.08, w * 0.22, 0, PI * 2); rctx.fill();
    rctx.restore();
    // stitches smoother
    rctx.save();
    rctx.setLineDash([15, 12]);
    rctx.lineWidth = 3.2;
    rctx.strokeStyle = '#8c8c8c';
    roundRectPath(rctx, stitchInset, stitchInset, w - stitchInset * 2, h - stitchInset * 2, 60);
    rctx.stroke();
    rctx.restore();

    const normal = makeNormalFromHeight(height, 3.0);
    return { color, roughness: rough, normal, height };
  }

  function makeLiningMaps() {
    const w = 1024, h = 1400;
    const rand = mulberry32(77);
    // dusty pink cloth lining
    const hCanvas = makeCanvas(w, h);
    const hctx = hCanvas.getContext('2d');
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3200; i++) {
      const x = rand() * w, y = rand() * h;
      const a = rand() * PI, len = 3 + rand() * 12;
      hctx.strokeStyle = rand() > 0.5 ? 'rgba(255,255,255,.1)' : 'rgba(0,0,0,.1)';
      hctx.lineWidth = 1 + rand() * 1.4;
      hctx.beginPath(); hctx.moveTo(x, y); hctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); hctx.stroke();
    }
    const color = makeCanvas(w, h);
    const c = color.getContext('2d');
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#c19089');
    g.addColorStop(.55, '#b5857e');
    g.addColorStop(1, '#a5766f');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    // tiny sprigs pattern
    for (let y = 60; y < h; y += 130) {
      for (let x = 50; x < w; x += 150) {
        const ox = x + ((Math.floor(y / 130) % 2) ? 75 : 0);
        c.save();
        c.translate(ox, y);
        c.rotate(rand() * PI);
        c.strokeStyle = 'rgba(247,232,214,.20)';
        c.fillStyle = 'rgba(247,232,214,.12)';
        c.lineWidth = 3;
        c.beginPath(); c.moveTo(-22, 0); c.lineTo(22, 0); c.stroke();
        for (let k = 0; k < 4; k++) {
          c.beginPath(); c.ellipse(-12 + k * 8, (k % 2 ? -8 : 8), 9, 4.5, k % 2 ? .6 : -.6, 0, PI * 2); c.fill();
        }
        c.restore();
      }
    }
    // cloth weave
    c.save();
    c.globalAlpha = .08;
    for (let y = 0; y < h; y += 4) {
      c.fillStyle = y % 8 ? '#fff2e2' : '#5c3130';
      c.fillRect(0, y, w, 1.5);
    }
    c.restore();
    paperEdgeShade(c, w, h);
    // stitched edge
    c.save();
    const inset = 34;
    c.setLineDash([15, 12]);
    c.lineWidth = 5.5;
    c.strokeStyle = 'rgba(60,28,24,.3)';
    roundRectPath(c, inset + 1.5, inset + 2.5, w - inset * 2, h - inset * 2, 42);
    c.stroke();
    c.lineWidth = 3.2;
    c.strokeStyle = '#ecd6b2';
    roundRectPath(c, inset, inset, w - inset * 2, h - inset * 2, 42);
    c.stroke();
    c.restore();
    // a little ink stamp pressed onto the cloth
    c.save();
    c.translate(w * 0.72, h * 0.31);
    c.rotate(0.08);
    c.globalAlpha = 0.28;
    c.strokeStyle = '#4a2520';
    c.lineWidth = 5;
    c.beginPath(); c.arc(0, 0, 98, 0, PI * 2); c.stroke();
    c.lineWidth = 2;
    c.beginPath(); c.arc(0, 0, 84, 0, PI * 2); c.stroke();
    c.fillStyle = '#4a2520';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `600 25px ${FONT_SERIF}`;
    c.fillText('A STRANGER’S', 0, -18);
    c.font = `600 42px ${FONT_SERIF}`;
    c.fillText('DIARY', 0, 30);
    c.restore();

    // a card tucked into the pocket, peeking over its lip
    c.save();
    c.translate(w * 0.44, h * 0.54);
    c.rotate(-0.035);
    c.shadowColor = 'rgba(0,0,0,.3)';
    c.shadowBlur = 16;
    c.shadowOffsetY = 6;
    c.fillStyle = '#eee0c6';
    roundRectPath(c, -w * 0.24, -h * 0.125, w * 0.48, h * 0.25, 6);
    c.fill();
    c.restore();
    c.save();
    c.translate(w * 0.44, h * 0.54);
    c.rotate(-0.035);
    const cg = c.createLinearGradient(-w * 0.24, 0, w * 0.24, 0);
    cg.addColorStop(0, 'rgba(255,250,238,.32)');
    cg.addColorStop(0.5, 'rgba(255,250,238,0)');
    cg.addColorStop(1, 'rgba(120,86,52,.16)');
    c.fillStyle = cg;
    roundRectPath(c, -w * 0.24, -h * 0.125, w * 0.48, h * 0.25, 6);
    c.fill();
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.fillStyle = 'rgba(48,29,18,.82)';
    c.font = `600 17px ${FONT_UI}`;
    try { c.letterSpacing = '3px'; } catch (err) {}
    c.fillText('THIS BOOK', -w * 0.2, -h * 0.07);
    try { c.letterSpacing = '0px'; } catch (err) {}
    c.font = `600 36px ${FONT_HAND}`;
    c.fillStyle = 'rgba(48,29,18,.78)';
    c.fillText('if found, read me.', -w * 0.2, -h * 0.012);
    c.font = `600 32px ${FONT_HAND}`;
    c.fillText('leave a page for a stranger', -w * 0.2, h * 0.042);
    c.strokeStyle = 'rgba(70,44,26,.25)';
    c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(-w * 0.2, h * 0.052); c.lineTo(w * 0.2, h * 0.052); c.stroke();
    c.beginPath(); c.moveTo(-w * 0.2, h * 0.09); c.lineTo(w * 0.13, h * 0.09); c.stroke();
    c.restore();

    // inner pocket (a slightly darker rectangle at the bottom)
    c.save();
    c.shadowColor = 'rgba(0,0,0,.25)';
    c.shadowBlur = 14;
    c.shadowOffsetY = -3;
    c.fillStyle = '#ab7b74';
    roundRectPath(c, 110, h * 0.63, w - 220, h * 0.28, 10);
    c.fill();
    c.restore();
    c.save();
    c.strokeStyle = 'rgba(238,214,184,.7)';
    c.lineWidth = 3;
    c.setLineDash([10, 7]);
    c.beginPath(); c.moveTo(114, h * 0.64); c.lineTo(w - 114, h * 0.64); c.stroke();
    c.restore();
    paperEdgeShade(c, w, h);

    // roughness: matte cloth
    const rough = makeCanvas(256, 350);
    const rc = rough.getContext('2d');
    rc.fillStyle = '#d6d6d6';
    rc.fillRect(0, 0, 256, 350);
    const normal = makeNormalFromHeight(hCanvas, 2.2);
    return { color, roughness: rough, normal };
  }

  function makeWoodTexture() {
    const w = 1024, h = 1024;
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d');
    const rand = mulberry32(321);
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#2c1b13');
    g.addColorStop(.5, '#24160f');
    g.addColorStop(1, '#1a0f0b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // planks
    const plankH = 256;
    for (let py = 0; py < h; py += plankH) {
      ctx.fillStyle = `rgba(${10 + rand() * 14},${6 + rand() * 8},4,${0.12 + rand() * .12})`;
      ctx.fillRect(0, py, w, plankH);
      // grain lines
      for (let k = 0; k < 46; k++) {
        const y0 = py + rand() * plankH;
        ctx.strokeStyle = rand() > 0.4 ? 'rgba(112,72,44,.18)' : 'rgba(10,5,3,.28)';
        ctx.lineWidth = .6 + rand() * 2.2;
        ctx.beginPath();
        ctx.moveTo(0, y0);
        for (let x = 0; x <= w; x += 48) {
          const y = y0 + Math.sin((x / w) * PI * (1 + rand() * .3) + k) * (4 + rand() * 9) + (rand() - .5) * 5;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // knot
      if (rand() > .3) {
        const kx = rand() * w, ky = py + 48 + rand() * 140;
        for (let r = 1; r <= 5; r++) {
          ctx.strokeStyle = 'rgba(10,6,4,.26)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(kx, ky, r * 13, r * 6, rand(), 0, PI * 2);
          ctx.stroke();
        }
      }
      // seam
      ctx.fillStyle = 'rgba(6,3,2,.62)';
      ctx.fillRect(0, py, w, 3);
      ctx.fillStyle = 'rgba(150,104,66,.08)';
      ctx.fillRect(0, py + 3, w, 2);
    }
    // subtle shadow / vignette
    const vg = ctx.createRadialGradient(w * .42, h * .36, 80, w * .5, h * .5, w * .78);
    vg.addColorStop(0, 'rgba(200,150,100,.1)');
    vg.addColorStop(.55, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.45)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
    return c;
  }

  function makeContactShadowTexture() {
    const s = 512;
    const c = makeCanvas(s, s);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, s, s);
    const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.08, s / 2, s / 2, s * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,.68)');
    g.addColorStop(.45, 'rgba(0,0,0,.42)');
    g.addColorStop(.78, 'rgba(0,0,0,.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    return c;
  }

  /* =========================================================================
     GEOMETRY HELPERS
     ========================================================================= */

  function roundedContour(w, h, r, seg) {
    const hw = w / 2, hh = h / 2;
    const pts = [];
    const corners = [
      [hw - r, hh - r, 0],
      [-hw + r, hh - r, PI / 2],
      [-hw + r, -hh + r, PI],
      [hw - r, -hh + r, PI * 1.5],
    ];
    for (const [cx, cy, a0] of corners) {
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (i / seg) * (PI / 2);
        pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
      }
    }
    return pts;
  }

  // Slab with rounded corners, thickness along z. Groups: 0 top, 1 bottom, 2 sides.
  function makeSlabGeometry(w, h, depth, r, seg) {
    const s = seg || 7;
    const contour = roundedContour(w, h, r, s);
    const pos = [], nor = [], uv = [], idx = [];

    const addFace = (z, sign) => {
      const startIdx = idx.length;
      const center = pos.length / 3;
      pos.push(0, 0, z); nor.push(0, 0, sign); uv.push(.5, .5);
      const ringStart = pos.length / 3;
      for (const p of contour) {
        pos.push(p.x, p.y, z);
        nor.push(0, 0, sign);
        uv.push((p.x + w / 2) / w, (p.y + h / 2) / h);
      }
      for (let i = 0; i < contour.length; i++) {
        const j = (i + 1) % contour.length;
        if (sign > 0) idx.push(center, ringStart + i, ringStart + j);
        else idx.push(center, ringStart + j, ringStart + i);
      }
      return { start: startIdx, count: idx.length - startIdx };
    };

    const top = addFace(depth / 2, 1);
    const bottom = addFace(-depth / 2, -1);

    const sidesStart = idx.length;
    let cum = 0;
    for (let i = 0; i < contour.length; i++) {
      const a = contour[i], b = contour[(i + 1) % contour.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1e-6;
      const nx = dy / len, ny = -dx / len;
      const vStart = pos.length / 3;
      const v = [
        [a.x, a.y, -depth / 2, cum, 0],
        [b.x, b.y, -depth / 2, cum + len, 0],
        [b.x, b.y, depth / 2, cum + len, 1],
        [a.x, a.y, depth / 2, cum, 1],
      ];
      for (const [x, y, z, u, vv] of v) {
        pos.push(x, y, z); nor.push(nx, ny, 0); uv.push(u, vv);
      }
      idx.push(vStart, vStart + 1, vStart + 2);
      idx.push(vStart, vStart + 2, vStart + 3);
      cum += len;
    }
    const sides = { start: sidesStart, count: idx.length - sidesStart };

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.addGroup(top.start, top.count, 0);
    g.addGroup(bottom.start, bottom.count, 1);
    g.addGroup(sides.start, sides.count, 2);
    return g;
  }

  /* =========================================================================
     PAGES: ruled diary paper, story layout, pagination, ring marks
     ========================================================================= */

  const PAGE_STYLE = {
    headerY: 92,
    ruleY: 116,
    textX: 118,
    textRight: 906,
    textW: 788,
    marginX: 104,
    bottomY: 1300,
    titleY: 208,
    restFirst: 178,
    bodyFonts: [38, 36, 35, 34, 33, 32, 31, 30],
  };

  const paperBgs = [];
  const measureCanvas = makeCanvas(8, 8);
  const measureCtx = measureCanvas.getContext('2d');

  function pageMoodColor(key) {
    return (MOOD_MAP[key] || MOOD_MAP.ink).color;
  }

  function withAlpha(hex, alpha) {
    const h = String(hex || '#2a2420').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const r = parseInt(full.slice(0, 2), 16) || 42;
    const g = parseInt(full.slice(2, 4), 16) || 36;
    const b = parseInt(full.slice(4, 6), 16) || 32;
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function buildPaperBackground(seed) {
    const c = makeCanvas(PW, PH);
    const ctx = c.getContext('2d');
    paperBase(ctx, 'ivory', seed);
    // a little extra warmth and paper tooth on top of the shared base
    const warm = ctx.createLinearGradient(0, 0, PW, PH);
    warm.addColorStop(0, 'rgba(255, 245, 224, .12)');
    warm.addColorStop(0.55, 'rgba(255, 245, 224, 0)');
    warm.addColorStop(1, 'rgba(74, 43, 22, .09)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, PW, PH);
    return c;
  }

  function ensurePaperBgs() {
    if (paperBgs.length) return;
    paperBgs.push(buildPaperBackground(211));
    paperBgs.push(buildPaperBackground(317));
  }

  function formatPageDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10).toUpperCase();
    try {
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase();
    } catch (err) {
      return d.toISOString().slice(0, 10).toUpperCase();
    }
  }

  function drawPageTop(ctx, headerRight) {
    ctx.save();
    ctx.font = `600 17px ${FONT_UI}`;
    ctx.fillStyle = 'rgba(54, 38, 27, .68)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    try { ctx.letterSpacing = '2.6px'; } catch (err) { /* older canvas */ }
    ctx.fillText('A STRANGER’S DIARY', PAGE_STYLE.textX, PAGE_STYLE.headerY);
    try { ctx.letterSpacing = '0px'; } catch (err) {}
    if (headerRight) {
      ctx.textAlign = 'right';
      ctx.font = `600 14px ${FONT_UI}`;
      ctx.fillStyle = 'rgba(54, 38, 27, .52)';
      try { ctx.letterSpacing = '1.8px'; } catch (err) {}
      ctx.fillText(String(headerRight), PAGE_STYLE.textRight, PAGE_STYLE.headerY);
      try { ctx.letterSpacing = '0px'; } catch (err) {}
    }
    ctx.strokeStyle = 'rgba(62, 42, 26, .28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(PAGE_STYLE.textX, PAGE_STYLE.ruleY);
    ctx.lineTo(PAGE_STYLE.textRight, PAGE_STYLE.ruleY);
    ctx.stroke();
    ctx.restore();
  }

  function drawMarginAndFooter(ctx) {
    ctx.save();
    ctx.strokeStyle = 'rgba(150, 80, 68, .24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(PAGE_STYLE.marginX, 140);
    ctx.lineTo(PAGE_STYLE.marginX, 1318);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(62, 42, 26, .22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(PAGE_STYLE.textX, 1326);
    ctx.lineTo(PAGE_STYLE.textRight, 1326);
    ctx.stroke();
    ctx.font = `500 25px ${FONT_HAND}`;
    ctx.fillStyle = 'rgba(60, 40, 26, .5)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('no names. no faces. just pages.', PW / 2, 1356);
    ctx.restore();
  }

  function drawRuleSlots(ctx, firstBaseline, lineH, count) {
    ctx.save();
    ctx.strokeStyle = 'rgba(76, 96, 110, .2)';
    ctx.lineWidth = 1.25;
    for (let i = 0; i < count; i++) {
      const y = firstBaseline + i * lineH + 11;
      ctx.beginPath();
      ctx.moveTo(PAGE_STYLE.textX, y);
      ctx.lineTo(PAGE_STYLE.textRight, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function wrapStoryLines(ctx, text, fontPx, maxW) {
    ctx.save();
    ctx.font = `500 ${fontPx}px ${FONT_KALAM}`;
    const paras = String(text || '').replace(/\r\n?/g, '\n').split(/\n+/);
    const lines = [];
    for (let pi = 0; pi < paras.length; pi++) {
      const para = paras[pi].replace(/[ \t]+/g, ' ').trim();
      if (!para) continue;
      if (pi > 0 && lines.length) lines.push('');
      const words = para.split(' ');
      let line = '';
      for (let w of words) {
        // break extremely long tokens so nothing runs past the page edge
        while (ctx.measureText(w).width > maxW) {
          let take = w.length;
          while (take > 1 && ctx.measureText(w.slice(0, take)).width > maxW) take--;
          if (line) { lines.push(line); line = ''; }
          lines.push(w.slice(0, take));
          w = w.slice(take);
        }
        const test = line ? line + ' ' + w : w;
        if (ctx.measureText(test).width <= maxW || !line) line = test;
        else { lines.push(line); line = w; }
      }
      if (line) lines.push(line);
    }
    ctx.restore();
    return lines;
  }

  function measureStoryLayout(meta, fontPx) {
    const mctx = measureCtx;
    const titleText = String(meta.title || '').trim();
    let titleFont = 52;
    let titleLines = [];
    if (titleText) {
      for (const s of [52, 48, 44, 40, 36, 33, 30]) {
        mctx.save();
        mctx.font = `italic 600 ${s}px ${FONT_SERIF}`;
        titleLines = wrapLines(mctx, titleText, PAGE_STYLE.textW);
        mctx.restore();
        titleFont = s;
        if (titleLines.length <= 2) break;
      }
      if (titleLines.length > 2) titleLines = titleLines.slice(0, 2);
    }
    const lineH = Math.round(fontPx * 1.34);
    const titleLH = Math.round(titleFont * 1.08);
    const titleY = PAGE_STYLE.titleY;
    const bylineY = titleLines.length
      ? titleY + (titleLines.length - 1) * titleLH + 62
      : 232;
    const ruleY = bylineY + 28;
    const firstBaseline = ruleY + lineH + 12;
    const restFirst = PAGE_STYLE.restFirst;
    const firstCap = Math.max(1, Math.floor((PAGE_STYLE.bottomY - firstBaseline) / lineH) + 1);
    const restCap = Math.max(1, Math.floor((PAGE_STYLE.bottomY - restFirst) / lineH) + 1);

    const allLines = wrapStoryLines(mctx, String(meta.story || ''), fontPx, PAGE_STYLE.textW);
    const pages = [];
    if (!allLines.length) {
      pages.push({ lines: [] });
    } else {
      let cursor = 0;
      let pageNo = 0;
      while (cursor < allLines.length) {
        const cap = pageNo === 0 ? firstCap : restCap;
        let chunk = allLines.slice(cursor, cursor + cap);
        cursor += cap;
        if (pageNo > 0) {
          while (chunk.length && chunk[0] === '') chunk.shift();
        }
        if (chunk.length) pages.push({ lines: chunk });
        pageNo++;
      }
      if (!pages.length) pages.push({ lines: [] });
    }

    return {
      fontPx,
      lineH,
      titleFont,
      titleLH,
      titleLines,
      titleY,
      bylineY,
      ruleY,
      firstBaseline,
      firstCap,
      restFirst,
      restCap,
      pages,
      totalPages: pages.length,
    };
  }

  function compactStoryText(text) {
    const paras = String(text || '')
      .replace(/\r\n?/g, '\n')
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (!paras.length) return '';
    const groups = [];
    let cur = '';
    for (const p of paras) {
      if (!cur) cur = p;
      else if (cur.length < 80) cur += ' ' + p;
      else { groups.push(cur); cur = p; }
    }
    if (cur) groups.push(cur);
    return groups.join('\n\n');
  }

  function buildStoryLayout(meta) {
    ensurePaperBgs();
    for (const fontPx of PAGE_STYLE.bodyFonts) {
      const layout = measureStoryLayout(meta, fontPx);
      if (layout.totalPages <= LEAF_COUNT * 2) return layout;
    }
    // A page full of one-word paragraphs would otherwise run past the eight
    // pages the binder holds. Gently merge tiny paragraphs and tighten the hand.
    const compact = Object.assign({}, meta, { story: compactStoryText(meta.story) });
    let layout = null;
    for (const fontPx of [30, 28, 26, 24]) {
      layout = measureStoryLayout(compact, fontPx);
      layout.compact = true;
      if (layout.totalPages <= LEAF_COUNT * 2) return layout;
    }
    return layout;
  }

  // punched holes and the soft shadow of the chrome rings, aligned with the three spine rings
  function drawRingMarks(ctx, pageIndex) {
    // Odd faces are the backs of leaves and are displayed mirrored on the left of the
    // spine, so their punch holes live on the right edge of the canvas.
    const holeX = pageIndex % 2 === 0 ? 67 : PW - 67;
    const ys = [PH / 2 - 0.305 * PH, PH / 2, PH / 2 + 0.305 * PH];
    for (const cy of ys) {
      const shDx = pageIndex % 2 === 0 ? 15 : -15;
      ctx.save();
      const sh = ctx.createRadialGradient(holeX + shDx, cy + 12, 2, holeX + shDx, cy + 12, 38);
      sh.addColorStop(0, 'rgba(22,10,5,.34)');
      sh.addColorStop(1, 'rgba(22,10,5,0)');
      ctx.fillStyle = sh;
      ctx.beginPath(); ctx.ellipse(holeX + shDx, cy + 12, 38, 30, 0.5, 0, PI * 2); ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.fillStyle = 'rgba(246,233,208,.94)';
      ctx.beginPath(); ctx.arc(holeX, cy, 27, 0, PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(96,64,38,.45)';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(holeX, cy, 27, 0, PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,250,238,.6)';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(holeX, cy, 23, PI * 1.05, PI * 1.7); ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.fillStyle = '#1b100b';
      ctx.beginPath(); ctx.arc(holeX, cy, 12.5, 0, PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(244,229,204,.5)';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(holeX, cy, 12.5, -2.2, 0.4); ctx.stroke();
      ctx.restore();
    }
  }

  function drawPaperAge(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    const g = ctx.createLinearGradient(0, 0, PW, PH);
    g.addColorStop(0, 'rgba(255,238,206,.10)');
    g.addColorStop(0.5, 'rgba(255,238,206,0)');
    g.addColorStop(1, 'rgba(56,30,16,.14)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, PW, PH);
    ctx.restore();
  }

  const REVEAL_DRY_MS = 760;
  const REVEAL_GLOW = '#bf8124';

  function mixHex(a, b, t) {
    const k = clamp(t, 0, 1);
    const pa = shelfHash(a), pb = shelfHash(b);
    const r = Math.round((pa[0] + (pb[0] - pa[0]) * k) * 255);
    const g = Math.round((pa[1] + (pb[1] - pa[1]) * k) * 255);
    const bl = Math.round((pa[2] + (pb[2] - pa[2]) * k) * 255);
    return `rgb(${r},${g},${bl})`;
  }

  function layoutRenderedInfo(layout) {
    const pagesOut = (layout && layout.pages) || [];
    const lens = [];
    const starts = [];
    let acc = 0;
    for (const p of pagesOut) {
      const len = (p.lines || []).reduce((n, l) => n + l.length, 0);
      starts.push(acc);
      lens.push(len);
      acc += len;
    }
    return { lens, starts, total: acc };
  }

  function findRevealPageIndex(info, visible, totalPages) {
    if (!totalPages) return 0;
    if (visible <= 0) return 0;
    for (let i = 0; i < totalPages; i++) {
      const s = info.starts[i], e = s + info.lens[i];
      if (info.lens[i] > 0 && visible > s && visible <= e) return i;
      if (info.lens[i] === 0 && visible === s && s > 0) return i;
    }
    for (let i = totalPages - 1; i >= 0; i--) if (info.lens[i] > 0) return i;
    return Math.max(0, totalPages - 1);
  }

  function pageCaretForChars(lines, charCount) {
    let cum = 0;
    let lastNonEmpty = -1;
    for (let i = 0; i < lines.length; i++) {
      const L = (lines[i] || '').length;
      if (L > 0) lastNonEmpty = i;
      if (charCount < cum + L) return { line: i, chars: charCount - cum };
      if (charCount === cum + L && L > 0) return { line: i, chars: L };
      cum += L;
    }
    if (lastNonEmpty >= 0) return { line: lastNonEmpty, chars: (lines[lastNonEmpty] || '').length };
    return { line: 0, chars: 0 };
  }

  function storyFaceSignature(faceIndex, spec) {
    if (!spec || spec.kind !== 'story') return 'blank|' + faceIndex;
    const page = (spec.layout.pages[spec.pageIndex] && spec.layout.pages[spec.pageIndex].lines) || [];
    const wet = spec.wet || [];
    const wetKey = wet.map((w) => w.i + ':' + Math.round(clamp(w.t, 0, 1) * 7)).join(',');
    return [
      'story', faceIndex, spec.mode, spec.pageIndex, spec.totalPages,
      spec.activeIndex === spec.pageIndex ? 'active' : '',
      spec.focused ? 'focus' : '',
      spec.storyEmpty ? 'empty' : '',
      spec.titlePlaceholder ? 'titleph' : '',
      spec.meta.title || '', spec.meta.penName || '', spec.meta.mood || '', spec.meta.createdAt || '',
      spec.layout.fontPx, spec.layout.lineH, spec.layout.titleFont, spec.layout.totalPages,
      spec.mode === 'write' && spec.pageHasReveal ? 'rev' + Math.round(spec.pageReveal) + '|' + wetKey : '',
      page.join('\n'),
    ].join('|');
  }

  function paintBlankFace(faceIndex) {
    const face = pages[faceIndex];
    if (!face) return;
    const spec = { kind: 'blank' };
    const sig = 'blank|' + faceIndex;
    if (face._sig === sig) return;
    face._sig = sig;
    const ctx = face.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, PW, PH);
    ctx.drawImage(paperBgs[faceIndex % paperBgs.length], 0, 0);
    drawPageTop(ctx, '');
    drawRuleSlots(ctx, 178, 51, 23);
    drawMarginAndFooter(ctx);
    drawRingMarks(ctx, faceIndex);
    drawPaperAge(ctx);
    face.texture.needsUpdate = true;
  }

  function paintFaceFromSpec(faceIndex, spec) {
    const face = pages[faceIndex];
    if (!face) return;
    ensurePaperBgs();
    const sig = storyFaceSignature(faceIndex, spec);
    if (face._sig === sig) return;
    face._sig = sig;
    const ctx = face.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, PW, PH);
    ctx.drawImage(paperBgs[faceIndex % paperBgs.length], 0, 0);

    if (!spec || spec.kind !== 'story') {
      drawPageTop(ctx, '');
      drawRuleSlots(ctx, 178, 51, 23);
      drawMarginAndFooter(ctx);
      drawRingMarks(ctx, faceIndex);
      drawPaperAge(ctx);
      face.texture.needsUpdate = true;
      return;
    }

    const layout = spec.layout;
    const meta = spec.meta;
    const pageIndex = spec.pageIndex;
    const page = layout.pages[pageIndex] || { lines: [] };
    const modeLabel = spec.mode;
    const mood = pageMoodColor(meta.mood);
    const isFirst = pageIndex === 0;
    const firstBase = isFirst ? layout.firstBaseline : layout.restFirst;
    const cap = isFirst ? layout.firstCap : layout.restCap;

    drawPageTop(ctx, `PAGE ${pageIndex + 1} OF ${spec.totalPages}`);
    drawRuleSlots(ctx, firstBase, layout.lineH, cap);

    if (isFirst) {
      // title
      if (layout.titleLines.length) {
        ctx.save();
        ctx.font = `italic 600 ${layout.titleFont}px ${FONT_SERIF}`;
        ctx.fillStyle = mood;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        layout.titleLines.forEach((line, i) => {
          ctx.fillText(line, PAGE_STYLE.textX, layout.titleY + i * layout.titleLH);
        });
        ctx.restore();
      } else if (modeLabel === 'write' && spec.titlePlaceholder) {
        ctx.save();
        ctx.font = `italic 600 35px ${FONT_SERIF}`;
        ctx.fillStyle = withAlpha(mood, 0.34);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText('Title (optional)', PAGE_STYLE.textX, layout.bylineY - 34);
        ctx.restore();
      }
      // byline
      ctx.save();
      ctx.font = `600 33px ${FONT_KALAM}`;
      ctx.fillStyle = withAlpha(mood, 0.84);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('by ' + (meta.penName || DEFAULT_PEN), PAGE_STYLE.textX, layout.bylineY);
      ctx.restore();
      // right side of byline: date in read mode, a quiet DRAFT stamp in write mode
      const rightMeta = modeLabel === 'write' ? 'DRAFT' : formatPageDate(meta.createdAt);
      if (rightMeta) {
        ctx.save();
        ctx.font = `600 13px ${FONT_UI}`;
        ctx.fillStyle = 'rgba(54, 38, 27, .48)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'alphabetic';
        try { ctx.letterSpacing = '1.7px'; } catch (err) {}
        ctx.fillText(rightMeta, PAGE_STYLE.textRight, layout.bylineY - 4);
        try { ctx.letterSpacing = '0px'; } catch (err) {}
        ctx.restore();
      }
      ctx.save();
      ctx.strokeStyle = 'rgba(62, 42, 26, .24)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(PAGE_STYLE.textX, layout.ruleY);
      ctx.lineTo(PAGE_STYLE.textRight, layout.ruleY);
      ctx.stroke();
      ctx.restore();
    }

    // story lines (write mode can reveal only the first N rendered characters)
    const pageLen = page.lines.reduce((n, l) => n + l.length, 0);
    const hasReveal = modeLabel === 'write' && !!spec.pageHasReveal;
    const drawLimit = hasReveal ? clamp(Math.round(spec.pageReveal), 0, pageLen) : pageLen;
    const wetMap = new Map();
    if (modeLabel === 'write' && spec.wet) {
      for (const w of spec.wet) wetMap.set(w.i, w.t);
    }
    ctx.save();
    ctx.font = `500 ${layout.fontPx}px ${FONT_KALAM}`;
    ctx.fillStyle = mood;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let consumed = 0;
    for (let i = 0; i < page.lines.length && i < cap; i++) {
      const line = page.lines[i] || '';
      const L = line.length;
      if (!L) continue;
      if (consumed >= drawLimit) break;
      const show = Math.min(L, drawLimit - consumed);
      if (show <= 0) break;
      const y = firstBase + i * layout.lineH;
      let firstWet = -1, lastWet = -1;
      if (wetMap.size) {
        for (let j = 0; j < show; j++) {
          if (wetMap.has(consumed + j)) {
            if (firstWet < 0) firstWet = j;
            lastWet = j;
          }
        }
      }
      if (firstWet < 0) {
        ctx.fillStyle = mood;
        ctx.shadowBlur = 0;
        ctx.shadowColor = 'transparent';
        ctx.fillText(show === L ? line : line.slice(0, show), PAGE_STYLE.textX, y);
      } else {
        ctx.shadowBlur = 0;
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = mood;
        if (firstWet > 0) ctx.fillText(line.slice(0, firstWet), PAGE_STYLE.textX, y);
        for (let j = firstWet; j <= lastWet && j < show; j++) {
          const ch = line[j];
          if (!ch) continue;
          const x = PAGE_STYLE.textX + ctx.measureText(line.slice(0, j)).width;
          let fill = mood, blur = 0, shadow = 'transparent';
          if (wetMap.has(consumed + j)) {
            const tt = easeInOutCubic(clamp(wetMap.get(consumed + j), 0, 1));
            fill = mixHex(REVEAL_GLOW, mood, tt);
            if (tt < 0.72) {
              blur = 9 * (1 - tt);
              shadow = 'rgba(255,196,92,' + (0.62 * (1 - tt)).toFixed(3) + ')';
            }
          }
          ctx.fillStyle = fill;
          ctx.shadowColor = shadow;
          ctx.shadowBlur = blur;
          ctx.fillText(ch, x, y);
        }
        ctx.shadowBlur = 0;
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = mood;
        if (lastWet + 1 < show) {
          const sx = PAGE_STYLE.textX + ctx.measureText(line.slice(0, lastWet + 1)).width;
          ctx.fillText(line.slice(lastWet + 1, show), sx, y);
        }
      }
      consumed += L;
      if (show < L) break;
    }
    ctx.restore();

    // writing prompts + caret
    if (modeLabel === 'write') {
      if (isFirst && spec.storyEmpty) {
        ctx.save();
        ctx.font = `italic 500 ${layout.fontPx}px ${FONT_KALAM}`;
        ctx.fillStyle = withAlpha(mood, 0.32);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText('Start writing here…', PAGE_STYLE.textX, firstBase + 2);
        ctx.restore();
      }
      if (pageIndex === spec.activeIndex) {
        ctx.save();
        ctx.font = `500 ${layout.fontPx}px ${FONT_KALAM}`;
        const caretChars = hasReveal ? drawLimit : pageLen;
        const cpos = pageCaretForChars(page.lines, caretChars);
        const caretLine = Math.min(cpos.line, Math.max(0, cap - 1));
        const lineText = page.lines[caretLine] || '';
        const caretBase = firstBase + caretLine * layout.lineH;
        const caretX = PAGE_STYLE.textX + ctx.measureText(lineText.slice(0, Math.min(cpos.chars, lineText.length))).width;
        const caretH = Math.round(layout.fontPx * 0.96);
        ctx.globalAlpha = spec.focused ? 0.85 : 0.42;
        ctx.fillStyle = mood;
        ctx.fillRect(caretX + 2, caretBase - caretH + 6, 2.4, caretH);
        ctx.restore();
      }
    }

    drawMarginAndFooter(ctx);
    drawRingMarks(ctx, faceIndex);
    drawPaperAge(ctx);
    face.texture.needsUpdate = true;
  }

  function paintStoryFaces(layout, meta, modeLabel, opts) {
    ensurePaperBgs();
    const o = opts || {};
    const total = layout ? layout.totalPages : 0;
    const activeIndex = o.activeIndex == null ? -1 : o.activeIndex;
    for (let i = 0; i < LEAF_COUNT * 2; i++) {
      if (layout && i < total) {
        paintFaceFromSpec(i, {
          kind: 'story',
          mode: modeLabel,
          pageIndex: i,
          totalPages: total,
          layout,
          meta,
          activeIndex,
          focused: !!o.focused,
          storyEmpty: !!o.storyEmpty,
          titlePlaceholder: !!o.titlePlaceholder,
        });
      } else {
        paintBlankFace(i);
      }
    }
  }
  function buildPageFaces() {
    ensurePaperBgs();
    for (let i = 0; i < LEAF_COUNT * 2; i++) {
      const canvas = makeCanvas(PW, PH);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(paperBgs[i % paperBgs.length], 0, 0);
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      pages.push({ index: i, canvas, ctx, texture: tex, _sig: '' });
    }
    for (let i = 0; i < pages.length; i++) paintBlankFace(i);
  }

  /* =========================================================================
     SCENE
     ========================================================================= */

  function initRenderer() {
    renderer = new THREE.WebGLRenderer({
      canvas: dom.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x120b09);
    scene.fog = new THREE.FogExp2(0x120b09, 0.03);

    camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.1, 80);
    fitCameraToViewport(true);

    binderGroup = new THREE.Group();
    binderGroup.name = 'binder';
    scene.add(binderGroup);

    setupLights();
    setupEnvironment();
    setupTable();
    buildBinder();
    buildPageFaces();
    buildLeaves();
    buildStacks();
    buildBookshelf();
    buildFlyingBook();
    buildDust();
    buildPen();
    layoutPages();
    setupEvents();
    updateStacks();
    binderGroup.visible = false; // the home scene is an empty table and a waiting shelf
    if (scene.userData.contactShadow) scene.userData.contactShadow.visible = false;
    updateCamera(0, true);
  }

  function setupLights() {
    const hemi = new THREE.HemisphereLight(0xffe2c0, 0x1a0d0a, 0.42);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffd2a2, 1.5);
    key.position.set(-5.2, 4.2, 9.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -8;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 30;
    key.shadow.bias = -0.0006;
    key.shadow.radius = 5;
    scene.add(key);
    scene.add(key.target);
    key.target.position.set(0, 0, 0.4);
    scene.userData.keyLight = key;

    const fill = new THREE.DirectionalLight(0xd7b4c0, 0.34);
    fill.position.set(7, -3.5, 4.5);
    scene.add(fill);

    const rim = new THREE.PointLight(0xffc7a0, 0.32, 22, 2);
    rim.position.set(4, 5, 4.5);
    scene.add(rim);
  }

  function setupEnvironment() {
    try {
      const w = 1024, h = 512;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');

      // dark studio dome with a warmer floor and soft brown walls
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#050302');
      g.addColorStop(.46, '#140c09');
      g.addColorStop(.52, '#3a2418');
      g.addColorStop(.72, '#20130d');
      g.addColorStop(1, '#080504');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      // soft wall glows so polished metal picks up broad warm tones
      const glow = (x, y, r, color, alpha) => {
        const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, color);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = alpha;
        ctx.fillStyle = rg;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
        ctx.globalAlpha = 1;
      };
      glow(190, 120, 250, '#c78f63', .30);
      glow(820, 330, 220, '#6f3d34', .28);

      // bright, crisp softboxes for chrome highlights
      const softbox = (x, y, bw, bh, color, rot, alpha, blur) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.filter = `blur(${blur}px)`;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
        ctx.restore();
      };
      softbox(170, 96, 210, 66, '#fffaf1', -.16, 0.98, 9);   // hero key strip (upper-left)
      softbox(330, 62, 70, 120, '#ffffff', .08, 0.9, 6);    // crisp vertical glint
      softbox(760, 140, 110, 96, '#a6c4e6', .1, 0.55, 12);  // cool kicker
      softbox(640, 280, 300, 70, '#c3ccd6', .05, 0.30, 22); // broad cool side fill
      softbox(860, 380, 160, 72, '#e3a59c', -.12, 0.5, 14); // dusty pink bounce
      softbox(520, 470, 260, 50, '#ffd9b0', 0, 0.38, 12);   // table bounce
      // tiny specular points
      softbox(250, 190, 22, 22, '#ffffff', 0, .95, 3);
      softbox(610, 90, 16, 16, '#ffffff', 0, .85, 2);

      const tex = new THREE.CanvasTexture(c);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.encoding = THREE.sRGBEncoding;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      scene.environment = tex;
      envRT = { texture: tex };
    } catch (err) {
      console.warn('environment skipped', err);
    }
  }

  function setupTable() {
    const woodTex = new THREE.CanvasTexture(makeWoodTexture());
    woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
    woodTex.repeat.set(4.6, 3.8);
    woodTex.encoding = THREE.sRGBEncoding;
    woodTex.minFilter = THREE.LinearMipmapLinearFilter;
    woodTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

    tableMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.82,
      metalness: 0.0,
      color: 0xffffff,
    });
    const table = new THREE.Mesh(new THREE.PlaneGeometry(34, 28, 1, 1), tableMat);
    table.position.z = -0.012;
    table.receiveShadow = true;
    scene.add(table);

    const contactTex = new THREE.CanvasTexture(makeContactShadowTexture());
    contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
      color: 0x000000,
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 9.6), contactMat);
    shadow.position.set(0, 0, -0.004);
    shadow.renderOrder = -1;
    scene.add(shadow);
    scene.userData.contactShadow = shadow;
  }

  /* =========================================================================
     BOOKSHELF, FLYING BOOK, DUST AND PEN
     ========================================================================= */

  const SHELF = {
    x: 1.0, y: 4.45, z: 0.045,
    w: 11.6, h: 4.9, depth: 0.96,
    rows: [
      { boardY: -2.45, baseY: -2.375 },
      { boardY: 0.02, baseY: 0.095 },
    ],
  };
  const SHELF_CLEAN_COLORS = ['#8a6a4e', '#9a7a5c', '#7c5c43', '#936f50', '#6f523b'];

  function shelfHash(hex) {
    const h = String(hex || '#4a3628').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    return [parseInt(full.slice(0, 2), 16) / 255, parseInt(full.slice(2, 4), 16) / 255, parseInt(full.slice(4, 6), 16) / 255];
  }

  function makeSoftDotTexture(inner, outer) {
    const c = makeCanvas(128, 128);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, inner);
    g.addColorStop(0.35, outer);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return tex;
  }

  function buildBookshelf() {
    const group = new THREE.Group();
    group.name = 'shelf';
    group.position.set(SHELF.x, SHELF.y, SHELF.z);
    shelfGroup = group;
    scene.add(group);

    const woodCanvas = makeWoodTexture();
    const frameTex = new THREE.CanvasTexture(woodCanvas);
    frameTex.wrapS = frameTex.wrapT = THREE.RepeatWrapping;
    frameTex.repeat.set(2.3, 1.15);
    frameTex.encoding = THREE.sRGBEncoding;
    frameTex.anisotropy = Math.min(2, renderer.capabilities.getMaxAnisotropy());

    const backTex = new THREE.CanvasTexture(woodCanvas);
    backTex.wrapS = backTex.wrapT = THREE.RepeatWrapping;
    backTex.repeat.set(2.0, 1.0);
    backTex.encoding = THREE.sRGBEncoding;
    backTex.anisotropy = 2;

    const frameMat = new THREE.MeshStandardMaterial({
      map: frameTex, color: 0x6f5140, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.22,
    });
    const backMat = new THREE.MeshStandardMaterial({
      map: backTex, color: 0x302018, roughness: 0.96, metalness: 0.0, envMapIntensity: 0.12,
    });

    // backboard
    const back = new THREE.Mesh(new THREE.PlaneGeometry(SHELF.w + 0.08, SHELF.h + 0.12), backMat);
    back.position.set(0, 0.02, 0.02);
    group.add(back);

    // side panels
    const sideGeo = new THREE.BoxGeometry(0.18, SHELF.h + 0.18, SHELF.depth + 0.06);
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(sideGeo, frameMat);
      side.position.set(sx * (SHELF.w / 2 + 0.09), 0.02, SHELF.depth / 2 + 0.03);
      side.receiveShadow = true;
      group.add(side);
    }
    // crown and lower rail
    for (const sy of [SHELF.h / 2 + 0.06, -SHELF.h / 2 - 0.06]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(SHELF.w + 0.36, 0.16, SHELF.depth + 0.08), frameMat);
      rail.position.set(0, sy, SHELF.depth / 2 + 0.03);
      rail.receiveShadow = true;
      group.add(rail);
    }
    // shelves
    const boardGeo = new THREE.BoxGeometry(SHELF.w + 0.18, 0.14, SHELF.depth);
    for (const row of SHELF.rows) {
      const board = new THREE.Mesh(boardGeo, frameMat);
      board.position.set(0, row.boardY, SHELF.depth / 2 + 0.03);
      board.receiveShadow = true;
      group.add(board);
    }
    const topBoard = new THREE.Mesh(boardGeo, frameMat);
    topBoard.position.set(0, 2.49, SHELF.depth / 2 + 0.03);
    topBoard.receiveShadow = true;
    group.add(topBoard);

    // one shared leather texture for every shelf book, tinted per instance
    const leather = makeLeatherMaps({ w: 256, h: 512, label: false, worn: 0.58, seed: 77 });
    const bookTex = new THREE.CanvasTexture(leather.color);
    bookTex.wrapS = bookTex.wrapT = THREE.RepeatWrapping;
    bookTex.encoding = THREE.sRGBEncoding;
    bookTex.anisotropy = 2;
    const bookMat = new THREE.MeshStandardMaterial({
      map: bookTex, color: 0xffffff, roughness: 0.8, metalness: 0.02, envMapIntensity: 0.32,
    });
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0xa78752, metalness: 0.52, roughness: 0.38, envMapIntensity: 0.55,
    });

    const rng = mulberry32(8621);
    shelfBooks = [];
    const rowCount = 13;
    for (let row = 0; row < SHELF.rows.length; row++) {
      const baseY = SHELF.rows[row].baseY;
      const widths = [];
      const gaps = [];
      let total = 0;
      for (let j = 0; j < rowCount; j++) {
        const w = 0.4 + rng() * 0.42;
        const g = j < rowCount - 1 ? 0.055 + rng() * 0.11 : 0;
        widths.push(w);
        gaps.push(g);
        total += w + g;
      }
      const maxW = SHELF.w - 0.55;
      const squeeze = total > maxW ? maxW / total : 1;
      let cursor = -((total * squeeze) / 2);
      for (let j = 0; j < rowCount; j++) {
        const w = widths[j] * squeeze;
        const g = gaps[j] * squeeze;
        const clean = (row === 0 && (j === 0 || j === 5 || j === 10)) || (row === 1 && (j === 3 || j === 8));
        const colorHex = clean
          ? SHELF_CLEAN_COLORS[(row * 3 + j) % SHELF_CLEAN_COLORS.length]
          : ['#3f2d23', '#4b3628', '#33261f', '#573d2c', '#2e3a2f', '#3a2b36', '#29323b', '#4a3330', '#5b4632', '#44342c', '#3d4735', '#4f3a2c', '#2f2a26'][(row * 5 + j) % 13];
        const height = clean ? 1.62 + rng() * 0.42 : 1.48 + rng() * 0.76;
        const depth = 0.82 + rng() * 0.12;
        const x = cursor + w / 2;
        cursor += w + g;
        shelfBooks.push({
          index: shelfBooks.length,
          row, clean, color: new THREE.Color(colorHex),
          x, baseY, height, thickness: w, depth, z: 0.5,
          gapAfter: g,
        });
      }
    }

    const dummy = new THREE.Object3D();
    shelfInstances = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bookMat, shelfBooks.length);
    shelfInstances.frustumCulled = false;
    shelfInstances.castShadow = false;
    shelfInstances.receiveShadow = false;
    shelfBands = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bandMat, shelfBooks.length * 2);
    shelfBands.frustumCulled = false;
    group.add(shelfInstances, shelfBands);

    shelfBooks.forEach((book, i) => {
      dummy.position.set(book.x, book.baseY + book.height / 2, book.z);
      dummy.scale.set(book.thickness, book.height, book.depth);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      book.matrix = dummy.matrix.clone();
      shelfInstances.setMatrixAt(i, dummy.matrix);
      shelfInstances.setColorAt(i, book.color);

      book.bandMatrices = [];
      for (let b = 0; b < 2; b++) {
        const by = book.baseY + book.height * (b === 0 ? 0.2 : 0.8);
        dummy.position.set(book.x, by, book.z + book.depth / 2 + 0.008);
        dummy.scale.set(book.thickness * 0.92, 0.032, 0.02);
        dummy.updateMatrix();
        book.bandMatrices.push(dummy.matrix.clone());
        const bi = i * 2 + b;
        shelfBands.setMatrixAt(bi, dummy.matrix);
        shelfBands.setColorAt(bi, new THREE.Color(b === 0 ? 0xa78752 : 0x8f7040));
      }
    });
    shelfInstances.instanceMatrix.needsUpdate = true;
    if (shelfInstances.instanceColor) shelfInstances.instanceColor.needsUpdate = true;
    shelfBands.instanceMatrix.needsUpdate = true;
    if (shelfBands.instanceColor) shelfBands.instanceColor.needsUpdate = true;

    // collect the shelf materials once so the whole shelf can fade as one piece
    // while a book leaves or returns (opaque again whenever the shelf is at rest)
    shelfMats = [];
    group.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || shelfMats.includes(m)) continue;
        m.userData.__shelfFadeMode = false;
        shelfMats.push(m);
      }
    });
  }

  function setShelfFade(value) {
    shelfFade = clamp(value, 0, 1);
    const fading = shelfFade < 0.999;
    for (const m of shelfMats) {
      if (!m) continue;
      m.opacity = shelfFade;
      if (m.userData.__shelfFadeMode !== fading) {
        m.userData.__shelfFadeMode = fading;
        m.transparent = fading;
        m.depthWrite = !fading;
        m.needsUpdate = true;
      }
    }
  }

  function setShelfBookVisible(index, visible) {
    const book = shelfBooks[index];
    if (!book || !shelfInstances) return;
    const zero = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
    if (visible) {
      shelfInstances.setMatrixAt(index, book.matrix);
      if (book.bandMatrices) {
        shelfBands.setMatrixAt(index * 2, book.bandMatrices[0]);
        shelfBands.setMatrixAt(index * 2 + 1, book.bandMatrices[1]);
      }
    } else {
      shelfInstances.setMatrixAt(index, zero);
      shelfBands.setMatrixAt(index * 2, zero);
      shelfBands.setMatrixAt(index * 2 + 1, zero);
    }
    shelfInstances.instanceMatrix.needsUpdate = true;
    shelfBands.instanceMatrix.needsUpdate = true;
  }

  function shelfBookWorld(book) {
    return new THREE.Vector3(SHELF.x + book.x, SHELF.y + book.baseY + book.height / 2, SHELF.z + book.z);
  }

  function pickShelfBook(variant, excludeIndex) {
    const wantClean = variant === 'write';
    let pool = shelfBooks.filter((b) => b.clean === wantClean && b.index !== excludeIndex);
    if (!pool.length) pool = shelfBooks.filter((b) => b.index !== excludeIndex);
    if (!pool.length) pool = shelfBooks;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function buildFlyingBook() {
    const zTop = PAGE_BASE + (LEAF_COUNT - 1) * PAGE_T + PAGE_T * 0.7 + 0.025 + COVER_T / 2;
    bookThickness = zTop + COVER_T / 2;

    proxyBook = new THREE.Group();
    proxyBook.name = 'flying-book';
    proxyBook.visible = false;
    scene.add(proxyBook);

    const frontMat = binderMats.frontTopMat.clone();
    const sideMat = binderMats.sideMat.clone();
    const backMat = binderMats.backBottomMat.clone();
    const frontInner = binderMats.frontBottomMat;

    const frontGeo = makeSlabGeometry(COVER_W, COVER_H, COVER_T, COVER_R, 7);
    const front = new THREE.Mesh(frontGeo, [frontMat, frontInner, sideMat]);
    front.position.z = bookThickness / 2 - COVER_T / 2;
    front.castShadow = true;
    proxyBook.add(front);

    const backGeo = makeSlabGeometry(COVER_W, COVER_H, COVER_T, COVER_R, 7);
    const back = new THREE.Mesh(backGeo, [binderMats.backTopMat, backMat, sideMat]);
    back.position.z = -bookThickness / 2 + COVER_T / 2;
    back.castShadow = true;
    proxyBook.add(back);

    const blockMat = stackR ? stackR.material.clone() : new THREE.MeshStandardMaterial({ color: 0xe6d6bb, roughness: 0.94 });
    const blockThickness = Math.max(0.05, bookThickness - 2 * COVER_T - 0.02);
    const block = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, H + 0.02, blockThickness), blockMat);
    block.castShadow = true;
    proxyBook.add(block);

    proxyBook.userData = {
      frontMat, sideMat, backMat, blockMat,
      center: new THREE.Vector3(COVER_W / 2, 0, bookThickness / 2),
    };
  }

  function setBookVariant(variant) {
    const clean = variant === 'write';
    const tint = clean ? 0xfff2df : 0xcdb39d;
    if (binderMats) {
      for (const m of [binderMats.frontTopMat, binderMats.backBottomMat, binderMats.sideMat, binderMats.backSideMat]) {
        if (m && m.color) m.color.setHex(tint);
      }
    }
    if (proxyBook && proxyBook.userData) {
      for (const m of [proxyBook.userData.frontMat, proxyBook.userData.sideMat, proxyBook.userData.backMat]) {
        if (m && m.color) m.color.setHex(tint);
      }
      const bm = proxyBook.userData.blockMat;
      if (bm) {
        if (bm.color) bm.color.setHex(clean ? 0xefe3cc : 0xd4bd9a);
        bm.roughness = clean ? 0.9 : 0.99;
      }
    }
    if (scene.userData.contactShadow) scene.userData.contactShadow.visible = true;
  }

  function buildDust() {
    const dot = makeSoftDotTexture('rgba(255,236,205,.95)', 'rgba(214,176,128,.5)');
    const count = 26;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: dot, color: 0xe6c69a, size: 0.34, sizeAttenuation: true,
      transparent: true, opacity: 0, depthWrite: false, blending: THREE.NormalBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.visible = false;
    points.renderOrder = 12;
    scene.add(points);
    dust = {
      points, geo, mat, positions, count,
      velocities: Array.from({ length: count }, () => new THREE.Vector3()),
      life: 0, duration: 0.9, active: false,
    };
  }

  function spawnDust(origin) {
    if (!dust) return;
    const rnd = Math.random;
    for (let i = 0; i < dust.count; i++) {
      const side = rnd() > 0.5 ? 1 : -1;
      const ex = origin.x + side * (COVER_W * (0.28 + rnd() * 0.24));
      const ey = origin.y - COVER_H * (0.36 + rnd() * 0.1) + rnd() * 0.5;
      const ez = origin.z - 0.06 + rnd() * 0.2;
      dust.positions[i * 3] = ex;
      dust.positions[i * 3 + 1] = ey;
      dust.positions[i * 3 + 2] = ez;
      const v = dust.velocities[i];
      v.set(side * (0.35 + rnd() * 0.9), 0.25 + rnd() * 0.65, 0.15 + rnd() * 0.55);
    }
    dust.geo.attributes.position.needsUpdate = true;
    dust.life = 0;
    dust.active = true;
    dust.points.visible = true;
    dust.mat.opacity = 0.55;
  }

  function updateDust(dt) {
    if (!dust || !dust.active) return;
    dust.life += dt;
    const k = dust.life / dust.duration;
    if (k >= 1) {
      dust.active = false;
      dust.points.visible = false;
      dust.mat.opacity = 0;
      return;
    }
    const damp = Math.exp(-2.6 * dt);
    for (let i = 0; i < dust.count; i++) {
      const v = dust.velocities[i];
      dust.positions[i * 3] += v.x * dt;
      dust.positions[i * 3 + 1] += v.y * dt;
      dust.positions[i * 3 + 2] += v.z * dt;
      v.multiplyScalar(damp);
    }
    dust.geo.attributes.position.needsUpdate = true;
    dust.mat.opacity = 0.55 * Math.pow(1 - k, 1.5);
  }

  function easeInOutCubic(t) {
    t = clamp(t, 0, 1);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function cubicBezierPoint(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return new THREE.Vector3(
      a * p0.x + b * p1.x + c * p2.x + d * p3.x,
      a * p0.y + b * p1.y + c * p2.y + d * p3.y,
      a * p0.z + b * p1.z + c * p2.z + d * p3.z
    );
  }

  function flightThud() {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(86, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.24);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    } catch (err) { /* sound is a nicety */ }
  }

  const SHELF_FLIGHT_CLEAR = 1.05;

  function makeToTableFlight(variant, book) {
    const end = proxyBook.userData.center.clone();
    const start = shelfBookWorld(book);
    const startScale = new THREE.Vector3(book.depth / COVER_W, book.height / COVER_H, book.thickness / bookThickness);
    const front = start.clone().add(new THREE.Vector3(0, 0.04, SHELF_FLIGHT_CLEAR));
    const side = front.x >= end.x ? 1 : -1;
    return {
      active: true,
      phase: 'toTable',
      variant,
      slot: book.index,
      book,
      t: 0,
      duration: 1.86,
      slotPos: start,
      frontPos: front,
      slideOutT: 0.24,
      p0: front.clone(),
      p1: front.clone().add(new THREE.Vector3(0, 0.05, 0.45)),
      p2: end.clone().add(new THREE.Vector3(side * 2.35, 0.35, 2.0)),
      p3: end.clone(),
      startScale,
      endScale: new THREE.Vector3(1, 1, 1),
      startRot: new THREE.Euler(0, -PI / 2, 0),
      endRot: new THREE.Euler(0, 0, 0),
      side,
    };
  }

  function makeToShelfFlight(book) {
    const start = proxyBook.userData.center.clone();
    const end = shelfBookWorld(book);
    const endScale = new THREE.Vector3(book.depth / COVER_W, book.height / COVER_H, book.thickness / bookThickness);
    const approach = end.clone().add(new THREE.Vector3(0, 0.04, SHELF_FLIGHT_CLEAR));
    const side = approach.x >= start.x ? 1 : -1;
    return {
      active: true,
      phase: 'toShelf',
      variant: activeVariant,
      slot: book.index,
      book,
      t: 0,
      duration: 1.45,
      slotPos: end,
      approachPos: approach,
      slideInT: 0.8,
      p0: start.clone(),
      p1: start.clone().add(new THREE.Vector3(side * 2.2, 0.15, 2.0)),
      p2: approach.clone().add(new THREE.Vector3(0, 0.4, 1.2)),
      p3: approach.clone(),
      startScale: new THREE.Vector3(1, 1, 1),
      endScale,
      startRot: new THREE.Euler(0, 0, 0),
      endRot: new THREE.Euler(0, -PI / 2, 0),
      side,
    };
  }

  function poseFlight(f, t) {
    const tt = clamp(t, 0, 1);
    if (f.phase === 'toTable') {
      // 1) slide straight out of the gap while still book-shaped for the shelf
      if (tt <= f.slideOutT) {
        const s = easeInOutCubic(tt / f.slideOutT);
        const p = new THREE.Vector3().lerpVectors(f.slotPos, f.frontPos, s);
        p.y += Math.sin(PI * s) * 0.05;
        proxyBook.position.copy(p);
        proxyBook.rotation.copy(f.startRot);
        proxyBook.scale.copy(f.startScale);
        return;
      }
      // 2) only once clear of the shelf: drop to the table, then curve, turn and grow
      const u = (tt - f.slideOutT) / (1 - f.slideOutT);
      const e = easeInOutCubic(u);
      const dropU = clamp(u / 0.34, 0, 1);
      const dropE = easeInOutCubic(dropU);
      const pos = cubicBezierPoint(f.p0, f.p1, f.p2, f.p3, e);
      pos.y = lerp(f.p0.y, f.p3.y, dropE) + Math.sin(PI * dropU) * 0.12;
      proxyBook.position.copy(pos);
      const sE = easeInOutCubic(clamp((u - 0.08) / 0.84, 0, 1));
      proxyBook.scale.set(
        lerp(f.startScale.x, f.endScale.x, sE),
        lerp(f.startScale.y, f.endScale.y, sE),
        lerp(f.startScale.z, f.endScale.z, sE)
      );
      const sway = Math.sin(PI * u);
      proxyBook.rotation.set(
        lerp(f.startRot.x, f.endRot.x, e) + sway * 0.11,
        lerp(f.startRot.y, f.endRot.y, e) + sway * 0.13 * f.side,
        lerp(f.startRot.z, f.endRot.z, e) + sway * 0.13 * f.side
      );
      if (tt >= 1) {
        proxyBook.position.copy(f.p3);
        proxyBook.rotation.copy(f.endRot);
        proxyBook.scale.copy(f.endScale);
      }
      return;
    }

    // toShelf: 1) fly to a point in front of the gap, turning and shrinking
    if (tt >= f.slideInT) {
      // 2) already spine-out and shelf-sized: slide straight into the gap
      const s = easeInOutCubic((tt - f.slideInT) / (1 - f.slideInT));
      proxyBook.position.copy(new THREE.Vector3().lerpVectors(f.approachPos, f.slotPos, s));
      proxyBook.rotation.copy(f.endRot);
      proxyBook.scale.copy(f.endScale);
      return;
    }
    const u = tt / f.slideInT;
    const e = easeInOutCubic(u);
    const pos = cubicBezierPoint(f.p0, f.p1, f.p2, f.p3, e);
    // shrink and turn while still low; rise to the shelf only once small
    const riseE = easeInOutCubic(clamp((u - 0.58) / 0.42, 0, 1));
    pos.y = lerp(f.p0.y, f.p3.y, riseE);
    proxyBook.position.copy(pos);
    const sE = easeInOutCubic(clamp(u / 0.6, 0, 1));
    const rotE = easeInOutCubic(clamp(u / 0.6, 0, 1));
    proxyBook.scale.set(
      lerp(f.startScale.x, f.endScale.x, sE),
      lerp(f.startScale.y, f.endScale.y, sE),
      lerp(f.startScale.z, f.endScale.z, sE)
    );
    const sway = Math.sin(PI * u);
    proxyBook.rotation.set(
      lerp(f.startRot.x, f.endRot.x, rotE) + sway * 0.07,
      lerp(f.startRot.y, f.endRot.y, rotE) + sway * 0.08 * f.side,
      lerp(f.startRot.z, f.endRot.z, rotE) + sway * 0.08 * f.side
    );
  }

  function startFlight(f, resolve) {
    proxyBook.visible = true;
    binderGroup.visible = false;
    if (scene.userData.contactShadow) scene.userData.contactShadow.visible = false;
    f.resolve = resolve;
    flight = f;
    setShelfFade(f.phase === 'toTable' ? 1 : 0);
    poseFlight(f, 0);
  }

  function completeFlight() {
    const f = flight;
    if (!f || !f.active) return;
    f.active = false;
    flight = null;
    if (f.phase === 'toTable') {
      proxyBook.visible = false;
      binderGroup.visible = true;
      cover.p = 0; cover.v = 0; cover.target = 0;
      resetLeavesInstant();
      updateCover(0.0001);
      updateStacks();
      if (scene.userData.contactShadow) scene.userData.contactShadow.visible = true;
      currentShelfSlot = f.slot;
      activeVariant = f.variant;
      setShelfFade(0);
      spawnDust(f.p3);
      flightThud();
    } else {
      proxyBook.visible = false;
      binderGroup.visible = false;
      if (scene.userData.contactShadow) scene.userData.contactShadow.visible = false;
      setShelfBookVisible(f.slot, true);
      setShelfFade(1);
      currentShelfSlot = -1;
      activeVariant = null;
    }
    const resolve = f.resolve;
    if (resolve) resolve();
  }

  function updateFlight(dt) {
    if (!flight || !flight.active) return;
    flight.t = Math.min(1, flight.t + dt / flight.duration);
    poseFlight(flight, flight.t);
    if (flight.phase === 'toTable') {
      // shelf fades away as soon as the book has slid out of its gap
      setShelfFade(1 - easeInOutCubic(clamp((flight.t - 0.04) / 0.2, 0, 1)));
    } else {
      // shelf fades back in only while the small, aligned book slides home
      setShelfFade(easeInOutCubic(clamp((flight.t - 0.8) / 0.16, 0, 1)));
    }
    if (flight.t >= 1) completeFlight();
  }

  function skipBookFlight() {
    if (!flight || !flight.active) return;
    flight.t = Math.max(flight.t, 0.93);
  }

  async function flyBookToTable(variant, excludeSlot) {
    const book = pickShelfBook(variant, excludeSlot);
    currentShelfSlot = book.index;
    activeVariant = variant;
    setBookVariant(variant);
    setShelfBookVisible(book.index, false);

    if (reducedMotionNow()) {
      proxyBook.visible = false;
      binderGroup.visible = true;
      setShelfFade(0);
      cover.p = 0; cover.v = 0; cover.target = 0;
      resetLeavesInstant();
      updateCover(0.0001);
      updateStacks();
      if (scene.userData.contactShadow) scene.userData.contactShadow.visible = true;
      return book;
    }
    const f = makeToTableFlight(variant, book);
    return new Promise((resolve) => { startFlight(f, () => resolve(book)); });
  }

  async function flyBookToShelf() {
    if (currentShelfSlot < 0) {
      if (proxyBook) proxyBook.visible = false;
      if (binderGroup) binderGroup.visible = false;
      if (scene.userData.contactShadow) scene.userData.contactShadow.visible = false;
      return;
    }
    const book = shelfBooks[currentShelfSlot];
    if (reducedMotionNow()) {
      proxyBook.visible = false;
      binderGroup.visible = false;
      setShelfBookVisible(book.index, true);
      setShelfFade(1);
      currentShelfSlot = -1;
      activeVariant = null;
      if (scene.userData.contactShadow) scene.userData.contactShadow.visible = false;
      updateStacks();
      return;
    }
    const f = makeToShelfFlight(book);
    binderGroup.visible = false;
    if (scene.userData.contactShadow) scene.userData.contactShadow.visible = false;
    proxyBook.position.copy(f.p0);
    proxyBook.rotation.copy(f.startRot);
    proxyBook.scale.set(1, 1, 1);
    proxyBook.visible = true;
    return new Promise((resolve) => { startFlight(f, () => resolve()); });
  }

  function buildPen() {
    penGroup = new THREE.Group();
    penGroup.name = 'magic-pen';
    penGroup.visible = false;
    penGroup.renderOrder = 20;
    scene.add(penGroup);

    const gold = new THREE.MeshStandardMaterial({
      color: 0xd9b163, metalness: 0.92, roughness: 0.22, envMapIntensity: 1.7,
      emissive: 0x3b260c, emissiveIntensity: 0.4,
    });
    const goldSoft = new THREE.MeshStandardMaterial({
      color: 0xc9a257, metalness: 0.78, roughness: 0.3, envMapIntensity: 1.25,
      emissive: 0x3d280e, emissiveIntensity: 0.35,
    });
    const nibMetal = new THREE.MeshStandardMaterial({
      color: 0x8a7c6b, metalness: 0.9, roughness: 0.28, envMapIntensity: 1.3,
      emissive: 0x2a1d0c, emissiveIntensity: 0.25,
    });
    const lacquer = new THREE.MeshStandardMaterial({
      color: 0x1c1412, metalness: 0.35, roughness: 0.24, envMapIntensity: 1.15,
    });

    // local origin is the nib tip; the pen rises along +Y
    const nib = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.25, 12), nibMetal);
    nib.rotation.z = Math.PI;
    nib.position.y = 0.125;
    penGroup.add(nib);

    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.13, 0.006), gold);
    slit.position.set(0, 0.12, 0.034);
    penGroup.add(slit);

    const section = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.062, 0.16, 14), goldSoft);
    section.position.y = 0.33;
    penGroup.add(section);

    const band = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.011, 8, 20), gold);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.425;
    penGroup.add(band);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.058, 0.5, 18), lacquer);
    barrel.position.y = 0.68;
    penGroup.add(barrel);

    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.078, 0.13, 18), gold);
    tail.position.y = 1.0;
    penGroup.add(tail);

    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.3, 0.026), gold);
    clip.position.set(0, 0.77, 0.076);
    penGroup.add(clip);

    const glowTex = makeSoftDotTexture('rgba(255,232,171,.98)', 'rgba(240,188,92,.52)');
    penGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffd78f, transparent: true, opacity: 0.42,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    penGlow.position.set(0, 0.16, 0.05);
    penGlow.scale.set(1.15, 1.15, 1);
    penGroup.add(penGlow);

    penState = {
      pos: new THREE.Vector3(0, 0, 1),
      vel: new THREE.Vector3(),
      target: new THREE.Vector3(0, 0, 1),
      pageIndex: -1,
      targetPage: -1,
      idle: 0,
      lastScratch: 0,
      ready: false,
      writing: 0,
    };
  }

  function buildBinder() {
    const leatherFront = makeLeatherMaps({ w: 1024, h: 1400, label: true, worn: 0.55, seed: 13 });
    const leatherBack = makeLeatherMaps({ w: 1024, h: 1400, label: false, worn: 0.7, seed: 29 });
    const lining = makeLiningMaps();

    const tex = (canvas, repeat, srgb) => {
      const t = new THREE.CanvasTexture(canvas);
      t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      if (srgb) t.encoding = THREE.sRGBEncoding;
      return t;
    };

    // leather side wrap texture (repeat)
    const sideCol = tex(leatherBack.color, true, true);
    sideCol.repeat.set(0.45, 0.45);

    const frontTopMat = new THREE.MeshStandardMaterial({
      map: tex(leatherFront.color, false, true),
      roughnessMap: tex(leatherFront.roughness, false, false),
      normalMap: tex(leatherFront.normal, false, false),
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.5,
    });
    // inside front cover: after the 180° flip, flip U again so the pocket card reads correctly
    const frontLiningColor = tex(lining.color, false, true);
    const frontLiningNormal = tex(lining.normal, false, false);
    for (const t of [frontLiningColor, frontLiningNormal]) {
      t.wrapS = THREE.RepeatWrapping;
      t.repeat.x = -1;
      t.offset.x = 1;
    }
    const frontBottomMat = new THREE.MeshStandardMaterial({
      map: frontLiningColor,
      normalMap: frontLiningNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.25,
    });
    const sideMat = new THREE.MeshStandardMaterial({
      map: sideCol,
      roughness: 0.88,
      metalness: 0.0,
      color: 0xffffff,
    });

    const frontGeo = makeSlabGeometry(COVER_W, COVER_H, COVER_T, COVER_R, 7);
    frontGeo.translate(COVER_W / 2, 0, 0);
    coverMesh = new THREE.Mesh(frontGeo, [frontTopMat, frontBottomMat, sideMat]);
    coverMesh.castShadow = true;
    coverMesh.receiveShadow = true;
    coverMesh.matrixAutoUpdate = true;
    binderGroup.add(coverMesh);

    const backTopMat = new THREE.MeshStandardMaterial({
      map: tex(lining.color, false, true),
      normalMap: tex(lining.normal, false, false),
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.25,
    });
    const backBottomMat = new THREE.MeshStandardMaterial({
      map: tex(leatherBack.color, false, true),
      roughnessMap: tex(leatherBack.roughness, false, false),
      normalMap: tex(leatherBack.normal, false, false),
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.4,
    });
    const backSideMat = new THREE.MeshStandardMaterial({
      map: sideCol,
      roughness: 0.88,
      metalness: 0.0,
      color: 0xffffff,
    });
    const backGeo = makeSlabGeometry(COVER_W, COVER_H, COVER_T, COVER_R, 7);
    backGeo.translate(COVER_W / 2, 0, 0);
    backCoverMesh = new THREE.Mesh(backGeo, [backTopMat, backBottomMat, backSideMat]);
    backCoverMesh.position.z = COVER_T / 2;
    backCoverMesh.castShadow = true;
    backCoverMesh.receiveShadow = true;
    binderGroup.add(backCoverMesh);

    binderMats = { frontTopMat, frontBottomMat, sideMat, backTopMat, backBottomMat, backSideMat };

    // chrome hardware
    const chrome = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 1.0,
      roughness: 0.065,
      envMapIntensity: 1.85,
      emissive: 0x16191d,
      emissiveIntensity: 1.0,
    });
    const chromeDark = new THREE.MeshStandardMaterial({
      color: 0xd0d6dc,
      metalness: 1.0,
      roughness: 0.2,
      envMapIntensity: 1.3,
    });
    // The ring centre sits at the height of the top page so the rings pass through
    // the punched holes; the lower arcs disappear below the table.
    const ringZ = PAGE_BASE + (LEAF_COUNT - 1) * PAGE_T - 0.004;
    scene.userData.ringZ = ringZ;

    // leather spine backplate so the covers meet around metal, not air
    const spineMat = new THREE.MeshStandardMaterial({
      map: sideCol,
      roughness: 0.9,
      metalness: 0.0,
      color: 0x8f7664,
    });
    const spineBoard = new THREE.Mesh(new THREE.BoxGeometry(0.52, COVER_H + 0.02, COVER_T + 0.015), spineMat);
    spineBoard.position.set(0, 0, COVER_T / 2);
    spineBoard.castShadow = true;
    spineBoard.receiveShadow = true;
    binderGroup.add(spineBoard);
    scene.userData.spineBoard = spineBoard;

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, H + 0.24, 18, 1), chrome);
    rod.position.set(0, 0, ringZ);
    rod.castShadow = true;
    binderGroup.add(rod);
    spineRod = rod;
    for (const sy of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), chromeDark);
      cap.position.set(0, sy * (H / 2 + 0.12), ringZ);
      binderGroup.add(cap);
      endCaps.push(cap);
    }

    const ringYs = [-H * 0.305, 0, H * 0.305];
    for (const y of ringYs) {
      const g = new THREE.Group();
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.036, 16, 56), chrome);
      torus.rotation.x = PI / 2;
      torus.castShadow = true;
      g.add(torus);
      // small collar at the rod
      const collar = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 12), chromeDark);
      g.add(collar);
      g.position.set(0, y, ringZ);
      // the torus is centred at the rod; give it a slight opening lean
      g.rotation.z = 0;
      binderGroup.add(g);
      ringMeshes.push(g);
    }
  }

  function buildLeaves() {
    // page faces must exist before leaf shader uniforms bind textures
    const baseGeo = new THREE.PlaneGeometry(W, H, 56, 28);
    baseGeo.translate(W / 2, 0, 0);

    for (let i = 0; i < LEAF_COUNT; i++) {
      const front = pages[i * 2];
      const back = pages[i * 2 + 1];
      const uniforms = {
        uFront: { value: front.texture },
        uBack: { value: back.texture },
        uProgress: { value: 0 },
        uBend: { value: 0.94 },
        uTwist: { value: 0 },
        uLift: { value: leafRestZRight(i) },
        uPageW: { value: W },
        uPageH: { value: H },
        uKeyDir: { value: new THREE.Vector3(-0.58, 0.42, 0.82).normalize() },
        uFillDir: { value: new THREE.Vector3(0.6, -0.2, 0.55).normalize() },
      };
      const mat = new THREE.ShaderMaterial({
        uniforms,
        side: THREE.DoubleSide,
        vertexShader: PAGE_VERT,
        fragmentShader: PAGE_FRAG,
      });
      const mesh = new THREE.Mesh(baseGeo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2 + i;
      binderGroup.add(mesh);
      leaves.push({
        index: i,
        mesh,
        uniforms,
        p: 0,
        v: 0,
        target: 0,
        twist: 0,
        twistTarget: 0,
        rest: 0,
      });
    }
  }

  function buildStacks() {
    // a fine lined paper-edge texture so the block reads as many sheets, not a solid slab
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    const rand = mulberry32(303);
    ctx.fillStyle = '#e5d5ba';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 62; i++) {
      const x = i * 4.1 + rand() * 1.5;
      ctx.strokeStyle = rand() > 0.5 ? 'rgba(92,62,36,.26)' : 'rgba(255,250,236,.45)';
      ctx.lineWidth = 0.7 + rand() * 1.3;
      ctx.beginPath();
      ctx.moveTo(x, -4);
      ctx.bezierCurveTo(x + (rand() - 0.5) * 2.2, 80, x + (rand() - 0.5) * 2.2, 176, x, 260);
      ctx.stroke();
    }
    for (let i = 0; i < 40; i++) {
      const y = i * 6.4 + rand() * 2;
      ctx.strokeStyle = rand() > 0.5 ? 'rgba(92,62,36,.16)' : 'rgba(255,250,236,.26)';
      ctx.lineWidth = 0.7 + rand() * 1.0;
      ctx.beginPath(); ctx.moveTo(-4, y); ctx.bezierCurveTo(80, y + (rand() - 0.5) * 3, 176, y + (rand() - 0.5) * 3, 260, y); ctx.stroke();
    }
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,248,232,.2)' : 'rgba(90,60,34,.12)';
      const fx = rand() * 256, fy = rand() * 256;
      ctx.fillRect(fx, fy, 1 + rand() * 2, 1 + rand() * 9);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.2,
    });
    const geo = new THREE.BoxGeometry(1, 1, 1);
    stackR = new THREE.Mesh(geo, mat);
    stackL = new THREE.Mesh(geo, mat);
    for (const m of [stackR, stackL]) {
      m.receiveShadow = true;
      m.castShadow = false;
      binderGroup.add(m);
    }
  }

  function setStackMesh(mesh, cx, topZ) {
    const bottom = PAGE_BASE - 0.006;
    const h = topZ - 0.002 - bottom;
    if (!(h > 0.003)) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    mesh.scale.set(W + 0.09, H + 0.09, h);
    mesh.position.set(cx, -0.034, bottom + h / 2);
  }

  function updateStacks() {
    if (!stackR || !stackL) return;
    // resting leaves only: the pile under a turning leaf should not follow the leaf upward
    let minR = Infinity, maxL = -1;
    for (const l of leaves) {
      if (l.p < 0.06) minR = Math.min(minR, l.index);
      if (l.p > 0.94) maxL = Math.max(maxL, l.index);
    }
    if (minR !== Infinity) setStackMesh(stackR, W / 2, leafRestZRight(minR));
    else stackR.visible = false;
    if (maxL >= 0) setStackMesh(stackL, -W / 2, leafRestZLeft(maxL));
    else stackL.visible = false;
  }

  const PAGE_VERT = `
    precision highp float;
    varying vec2 vUv;
    varying vec3 vWorldNormal;
    varying vec3 vWorldPos;
    uniform float uProgress;
    uniform float uBend;
    uniform float uTwist;
    uniform float uLift;
    uniform float uPageW;
    uniform float uPageH;
    const float PI = 3.141592653589793;

    vec3 sheetPoint(float s, float t) {
      float pinch = sin(PI * clamp(uProgress, 0.0, 1.0));
      float A = PI * uProgress - 0.30 * pinch + uTwist * (t - 0.5) * pinch;
      float b = uBend * pinch * (1.0 + 0.32 * uTwist * (t - 0.5));
      float a = A + b * (s - 0.5);
      float a0 = A - b * 0.5;
      float x, z;
      if (abs(b) > 0.0001) {
        x = uPageW * (sin(a) - sin(a0)) / b;
        z = uPageW * (-cos(a) + cos(a0)) / b;
      } else {
        x = uPageW * s * cos(A);
        z = uPageW * s * sin(A);
      }
      float wave = (0.034 * sin(6.28318 * (t * 1.15 + s * 0.85)) + 0.016 * sin(6.28318 * (s * 1.9 - t * 0.6))) * pinch;
      return vec3(x, (t - 0.5) * uPageH, z + uLift + wave);
    }

    void main() {
      vUv = uv;
      float s = uv.x, t = uv.y;
      vec3 P = sheetPoint(s, t);
      float e = 0.008;
      vec3 Ps = sheetPoint(min(s + e, 1.0), t) - sheetPoint(max(s - e, 0.0), t);
      vec3 Pt = sheetPoint(s, min(t + e, 1.0)) - sheetPoint(s, max(t - e, 0.0));
      vec3 N = normalize(cross(Ps, Pt));
      vec4 world = modelMatrix * vec4(P, 1.0);
      vWorldPos = world.xyz;
      vWorldNormal = normalize(mat3(modelMatrix) * N);
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `;

  const PAGE_FRAG = `
    precision highp float;
    uniform sampler2D uFront;
    uniform sampler2D uBack;
    uniform vec3 uKeyDir;
    uniform vec3 uFillDir;
    varying vec2 vUv;
    varying vec3 vWorldNormal;
    varying vec3 vWorldPos;

    void main() {
      bool front = gl_FrontFacing;
      vec3 base;
      if (front) base = texture2D(uFront, vUv).rgb;
      else base = texture2D(uBack, vec2(1.0 - vUv.x, vUv.y)).rgb;

      vec3 N = normalize(vWorldNormal) * (front ? 1.0 : -1.0);
      float key = max(dot(N, normalize(uKeyDir)), 0.0);
      float fill = max(dot(N, normalize(uFillDir)), 0.0);

      // soft inner-margin shading and a hint of thickness at the free edge
      float sCoord = front ? vUv.x : 1.0 - vUv.x;
      float gutter = mix(0.78, 1.0, smoothstep(0.0, 0.11, sCoord));
      float edge = mix(0.9, 1.0, smoothstep(0.0, 0.02, 1.0 - vUv.x));

      // paper is matte: mostly diffuse, tiny sheen from the key
      float light = 0.44 + 0.74 * key + 0.13 * fill;
      vec3 col = base * light * gutter * edge;

      // gentle warm bloom in the highlights, like paper near a lamp
      col += base * vec3(1.0, 0.84, 0.62) * 0.05 * key;

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  function layoutPages() {
    // premultiply page textures once generated; leaves built after faces
  }

  function computeLift(l) {
    const p = clamp(l.p, 0, 1);
    const base = lerp(leafRestZRight(l.index), leafRestZLeft(l.index), smoothstep(0, 1, p));
    const arc = 0.20 * Math.sin(PI * p);
    return base + arc;
  }

  function updateLeaves(dt) {
    for (const l of leaves) {
      // spring toward target (targets only apply after release)
      if (!l.manual) {
        const target = l.target;
        if (Math.abs(target - l.p) > 0.0001 || Math.abs(l.v) > 0.002) {
          const k = 118, c = 19;
          let steps = Math.max(1, Math.ceil(dt / 0.008));
          const h = Math.min(dt / steps, 0.008);
          for (let s = 0; s < steps; s++) {
            const a = (target - l.p) * k - l.v * c;
            l.v += a * h;
            l.p += l.v * h;
            if (l.p < -0.03) { l.p = -0.03; l.v = Math.max(0, l.v); }
            if (l.p > 1.03) { l.p = 1.03; l.v = Math.min(0, l.v); }
          }
          if (Math.abs(target - l.p) < 0.0012 && Math.abs(l.v) < 0.012) {
            l.p = target; l.v = 0;
          }
        }
      }
      const pClamped = clamp(l.p, 0, 1.03);
      l.uniforms.uProgress.value = pClamped;
      l.uniforms.uLift.value = computeLift(l);
      l.uniforms.uTwist.value += (l.twistTarget - l.uniforms.uTwist.value) * Math.min(1, dt * 10);
      // tiny sag/twist from motion
      l.uniforms.uBend.value = 0.94 + 0.12 * Math.sin(PI * clamp(l.p, 0, 1));
    }
  }

  function updateCover(dt) {
    if (!cover.manual) {
      const target = cover.target;
      if (Math.abs(target - cover.p) > 0.0001 || Math.abs(cover.v) > 0.002) {
        const k = 76, c = 17;
        let steps = Math.max(1, Math.ceil(dt / 0.008));
        const h = Math.min(dt / steps, 0.008);
        for (let s = 0; s < steps; s++) {
          const a = (target - cover.p) * k - cover.v * c;
          cover.v += a * h;
          cover.p += cover.v * h;
          if (cover.p < -0.02) { cover.p = -0.02; cover.v = Math.max(0, cover.v); }
          if (cover.p > 1.02) { cover.p = 1.02; cover.v = Math.min(0, cover.v); }
        }
        if (Math.abs(target - cover.p) < 0.0014 && Math.abs(cover.v) < 0.014) {
          cover.p = target; cover.v = 0;
        }
      }
    }
    const p = clamp(cover.p, 0, 1);
    const ang = -PI * p;
    const zTop = PAGE_BASE + (LEAF_COUNT - 1) * PAGE_T + PAGE_T * 0.7 + 0.025 + COVER_T / 2;
    const zLow = COVER_T / 2;
    const drop = smoothstep(0.58, 1.0, p);
    coverMesh.rotation.y = ang;
    coverMesh.position.z = lerp(zTop, zLow, drop);
    // rings ride just above the closed cover, then settle down through the page holes
    const ringBase = scene.userData.ringZ || 0;
    const ringLift = 0.185 * (1 - smoothstep(0.08, 0.72, p));
    const ringNow = ringBase + ringLift;
    for (const g of ringMeshes) g.position.z = ringNow;
    if (spineRod) spineRod.position.z = ringNow;
    for (const cap of endCaps) cap.position.z = ringNow;
    // the shadow follows the front cover footprint, tightening as it opens
    if (scene.userData.contactShadow) {
      const s = scene.userData.contactShadow;
      scene.userData.contactTargetX = 0.5 * COVER_W * (1 - smoothstep(0.1, 0.9, p));
      s.scale.setScalar(lerp(1.0, 1.07, p));
    }
  }

  /* =========================================================================
     CAMERA
     ========================================================================= */

  function writeSingleTarget() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const portrait = aspect < 0.9;
    return {
      tx: W * 0.5 + 0.02,
      tz: portrait ? -0.95 : -0.84,
      r: computeWriteRadius(),
      el: portrait ? 0.98 : 0.95,
    };
  }

  function updateViewTargets(instant) {
    let tx = 0, ty = 0.02, tz = 0, r = CAM.homeR, el = CAM.homeEl;
    const shelfView = (mode === 'home' || mode === 'leaving' || !mode || (flight && flight.active));
    if (shelfView) {
      tx = CAM.shelfX;
      ty = CAM.shelfY;
      tz = CAM.shelfZ;
      r = CAM.shelfR;
      el = CAM.homeEl;
    } else if (mode === 'write') {
      const aspect = window.innerWidth / Math.max(1, window.innerHeight);
      const portrait = aspect < 0.9;
      if (writePagesCount <= 1) {
        const t = writeSingleTarget();
        tx = t.tx; ty = 0.02; tz = t.tz; r = t.r; el = t.el;
      } else {
        // while writing across a spread, lift the book so the bottom lines clear the write bar
        tx = 0; ty = 0.02;
        tz = portrait ? -0.62 : -0.46;
        r = CAM.homeR * (portrait ? 1.06 : 1.0);
        el = CAM.homeEl;
      }
    }
    viewTargetX = tx;
    viewTargetY = ty;
    viewTargetZ = tz;
    cameraRig.tAz = 0;
    cameraRig.tEl = clamp(el, CAM.minEl, CAM.maxEl);
    cameraRig.tRadius = clamp(r, CAM.minR, CAM.maxR);
    if (instant) {
      viewShiftX = viewTargetX;
      viewShiftY = viewTargetY;
      viewShiftZ = viewTargetZ;
      cameraRig.az = 0;
      cameraRig.el = cameraRig.tEl;
      cameraRig.radius = cameraRig.tRadius;
    }
  }

  function updateCamera(dt, snap) {
    const reduced = reducedMotionNow();
    const t = (snap || reduced) ? 1 : Math.min(1, dt * 5.2);
    cameraRig.az += (cameraRig.tAz - cameraRig.az) * t;
    cameraRig.el += (cameraRig.tEl - cameraRig.el) * t;
    cameraRig.radius += (cameraRig.tRadius - cameraRig.radius) * t;
    viewShiftX += (viewTargetX - viewShiftX) * t;
    viewShiftY += (viewTargetY - viewShiftY) * t;
    viewShiftZ += (viewTargetZ - viewShiftZ) * t;

    // The camera lifts while a page or cover is in flight, then settles back so the
    // spread is centred when at rest and tall curls never leave the frame.
    let curl = 0.85 * Math.sin(PI * clamp(cover.p, 0, 1));
    for (const l of leaves) curl = Math.max(curl, Math.sin(PI * clamp(l.p, 0, 1)));
    const liftScale = clamp(17.0 / (CAM.homeR || 17.0), 0.32, 1);
    const wantLift = reduced ? 0 : 0.82 * curl * liftScale;
    camLift += (wantLift - camLift) * ((snap || reduced) ? 1 : Math.min(1, dt * 6.5));

    const open = smoothstep(0, 1, clamp(cover.p, 0, 1));
    const tx = lerp(CAM.shelfX, viewShiftX, open);
    const ty = lerp(CAM.shelfY, viewShiftY, open);
    const tz = lerp(CAM.shelfZ, 0.64, open) + camLift * 0.35 + open * viewShiftZ;
    const az = cameraRig.az, el = cameraRig.el, r = cameraRig.radius;
    const cx = tx + r * Math.cos(el) * Math.sin(az);
    const cy = ty - r * Math.cos(el) * Math.cos(az);
    const cz = tz + r * Math.sin(el);
    camera.position.set(cx, cy, cz);
    camera.lookAt(tx, ty, tz);
  }

  /* =========================================================================
     POINTER INTERACTION
     ========================================================================= */

  function setPointer(e) {
    const r = dom.canvas.getBoundingClientRect();
    pointerNDC.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointerNDC.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
  }

  function pointerOnPlane(e, z) {
    setPointer(e);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -z);
    const hit = raycaster.ray.intersectPlane(plane, pointerWorld);
    return hit ? pointerWorld.clone() : null;
  }

  function projectPageSpanX(x0, x1, y, z) {
    const r = dom.canvas.getBoundingClientRect();
    tmpV.set(x0, y, z).project(camera);
    tmpV2.set(x1, y, z).project(camera);
    return Math.abs((tmpV2.x - tmpV.x) * 0.5 * r.width);
  }

  function topRightLeaf() {
    for (let i = 0; i < leaves.length; i++) {
      const l = leaves[i];
      if (!l.manual && l.target === 0 && Math.abs(l.p) < 0.025 && Math.abs(l.v) < 0.04) return l;
    }
    return null;
  }

  function topLeftLeaf() {
    for (let i = leaves.length - 1; i >= 0; i--) {
      const l = leaves[i];
      if (!l.manual && l.target === 1 && Math.abs(l.p - 1) < 0.025 && Math.abs(l.v) < 0.04) return l;
    }
    return null;
  }

  function allLeavesSettled() {
    return leaves.every((l) => !l.manual && Math.abs(l.p - l.target) < 0.01 && Math.abs(l.v) < 0.04);
  }

  function leavesOutCount() {
    let n = 0;
    for (const l of leaves) if (l.target === 1) n++;
    return n;
  }

  function canInteractPages() {
    return cover.target === 1 && Math.abs(cover.p - 1) < 0.015 && Math.abs(cover.v) < 0.04
      && !fan && !resetting && !busy && !modalOpen && !flatMode;
  }

  function pickFaceAt(e, rightLeaf, leftLeaf) {
    if (!e) return null;
    if (rightLeaf) {
      const z = leafRestZRight(rightLeaf.index);
      const p = pointerOnPlane(e, z);
      if (p && p.x >= -0.01 && p.x <= W + 0.01 && Math.abs(p.y) <= H / 2 + 0.01) {
        return { face: pages[rightLeaf.index * 2], u: p.x / W, v: p.y / H + 0.5, z, leaf: rightLeaf, side: 'right' };
      }
    }
    if (leftLeaf) {
      const z = leafRestZLeft(leftLeaf.index);
      const p = pointerOnPlane(e, z);
      if (p && p.x <= 0.01 && p.x >= -W - 0.01 && Math.abs(p.y) <= H / 2 + 0.01) {
        return { face: pages[leftLeaf.index * 2 + 1], u: 1 + p.x / W, v: p.y / H + 0.5, z, leaf: leftLeaf, side: 'left' };
      }
    }
    return null;
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (flight && flight.active) { e.preventDefault(); skipBookFlight(); return; }
    if (busy || modalOpen || flatMode || resetting) return;
    if (dom.dialog && dom.dialog.open) return;

    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });

    if (pointers.size === 2) {
      if (interaction) releaseInteraction(true);
      const pts = [...pointers.values()];
      pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        radius: cameraRig.tRadius,
      };
      interaction = { type: 'pinch', id: e.pointerId };
      return;
    }
    if (pointers.size > 2) return;
    if (interaction) return;

    try { dom.canvas.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }

    // home: the cover can be pulled open; it springs back unless pulled well past halfway
    if (mode === 'home' && binderGroup && binderGroup.visible && cover.p < 0.85) {
      setPointer(e);
      const hits = raycaster.intersectObject(coverMesh, false);
      if (hits.length) {
        const span = projectPageSpanX(0, COVER_W, 0, coverMesh.position.z) || 260;
        interaction = {
          type: 'cover',
          id: e.pointerId,
          sx: e.clientX, sy: e.clientY,
          startP: cover.p,
          span: Math.max(90, span),
          startT: performance.now(),
          lastP: cover.p, lastT: performance.now(), v: 0,
        };
        cover.manual = true;
        cover.v = 0;
        dom.canvas.style.cursor = 'grabbing';
        return;
      }
    }

    if (canInteractPages() && (mode === 'write' || mode === 'read')) {
      const right = topRightLeaf();
      const left = topLeftLeaf();
      const hit = pickFaceAt(e, right, left);
      if (hit) {
        if (mode === 'write') {
          // in write mode the page is the paper: tapping it puts the caret in the story
          interaction = { type: 'writeTap', id: e.pointerId, sx: e.clientX, sy: e.clientY, startT: performance.now() };
          dom.canvas.style.cursor = 'text';
          return;
        }
        const turned = leavesOutCount();
        const canForward = turned < readLeavesNeeded;
        if (hit.side === 'right' && right && canForward) {
          const span = projectPageSpanX(0, W, 0, hit.z) || 220;
          interaction = {
            type: 'page', id: e.pointerId, leaf: right, side: 'right',
            sx: e.clientX, sy: e.clientY, startT: performance.now(),
            startP: right.p, span: Math.max(70, span),
            lastP: right.p, lastT: performance.now(), v: 0,
          };
          right.manual = true;
          right.v = 0;
          dom.canvas.style.cursor = 'grabbing';
          return;
        }
        if (hit.side === 'left' && left && turned > 0) {
          const span = projectPageSpanX(0, W, 0, hit.z) || 220;
          interaction = {
            type: 'page', id: e.pointerId, leaf: left, side: 'left',
            sx: e.clientX, sy: e.clientY, startT: performance.now(),
            startP: left.p, span: Math.max(70, span),
            lastP: left.p, lastT: performance.now(), v: 0,
          };
          left.manual = true;
          left.v = 0;
          dom.canvas.style.cursor = 'grabbing';
          return;
        }
        // at the end of a story the page is a click target, not a draggable leaf
        interaction = { type: 'pageTap', id: e.pointerId, side: hit.side, sx: e.clientX, sy: e.clientY, startT: performance.now() };
        dom.canvas.style.cursor = 'pointer';
        return;
      }
    }

    interaction = {
      type: 'orbit',
      id: e.pointerId,
      sx: e.clientX, sy: e.clientY,
      startAz: cameraRig.tAz, startEl: cameraRig.tEl,
    };
    dom.canvas.style.cursor = 'grabbing';
  }

  function onPointerMove(e) {
    if (pointers.has(e.pointerId)) {
      const pt = pointers.get(e.pointerId);
      pt.x = e.clientX; pt.y = e.clientY;
    }
    if (pinch && pointers.size >= 2) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (dist > 10) {
        cameraRig.tRadius = clamp(pinch.radius * (pinch.dist / dist), CAM.minR, CAM.maxR);
      }
      return;
    }
    if (!interaction || interaction.id !== e.pointerId) return;
    const now = performance.now();

    if (interaction.type === 'orbit') {
      const dx = e.clientX - interaction.sx;
      const dy = e.clientY - interaction.sy;
      cameraRig.tAz = clamp(interaction.startAz - dx * 0.0052, CAM.minAz, CAM.maxAz);
      cameraRig.tEl = clamp(interaction.startEl + dy * 0.0042, CAM.minEl, CAM.maxEl);
      return;
    }

    if (interaction.type === 'cover') {
      const dx = e.clientX - interaction.sx;
      const p = clamp(interaction.startP - dx / interaction.span, 0, 1);
      const dt = Math.max(1, now - interaction.lastT) / 1000;
      interaction.v = interaction.v * 0.6 + ((p - interaction.lastP) / dt) * 0.4;
      interaction.lastP = p;
      interaction.lastT = now;
      cover.p = p;
      return;
    }

    if (interaction.type === 'page') {
      const dx = e.clientX - interaction.sx;
      const p = clamp(interaction.startP - dx / interaction.span, 0, 1);
      const dt = Math.max(1, now - interaction.lastT) / 1000;
      interaction.v = interaction.v * 0.6 + ((p - interaction.lastP) / dt) * 0.4;
      interaction.lastP = p;
      interaction.lastT = now;
      const leaf = interaction.leaf;
      leaf.p = p;
      leaf.v = interaction.v;
      leaf.twistTarget = interaction.side === 'right' ? 0.36 : -0.36;
      return;
    }
  }

  function releaseInteraction(cancelled, info) {
    if (!interaction) return;
    const it = interaction;
    interaction = null;
    dom.canvas.style.cursor = '';

    if (it.type === 'cover') {
      cover.manual = false;
      if (cancelled) {
        cover.target = 0;
        cover.v = 0;
        return;
      }
      const projected = it.lastP + clamp(it.v, -4, 4) * 0.13;
      if (projected > 0.68) {
        cover.target = 1;
        cover.v = 0;
        cover.manual = false;
        updateViewTargets(false);
        startRead({ fromCover: true });
      } else {
        cover.target = 0;
        cover.v = clamp(it.v, -2, 0);
      }
      return;
    }

    if (it.type === 'page') {
      const leaf = it.leaf;
      leaf.manual = false;
      leaf.twistTarget = 0;
      const moved = info && Number.isFinite(info.moved) ? info.moved : 0;
      const duration = info && Number.isFinite(info.duration) ? info.duration : 0;

      if (!cancelled && moved < 8 && duration < 600) {
        // a tap: turn the page (or go back) rather than spring the leaf back silently
        leaf.target = it.startP > 0.5 ? 1 : 0;
        leaf.v = 0;
        paperSound(0.35);
        handlePageClick(it.side);
        updateReadUI();
        return;
      }
      if (cancelled) {
        leaf.target = it.startP > 0.5 ? 1 : 0;
        leaf.v = 0;
        updateReadUI();
        return;
      }
      const projected = clamp(leaf.p + clamp(it.v, -5, 5) * 0.14, 0, 1);
      leaf.target = projected > 0.5 ? 1 : 0;
      leaf.v = clamp(it.v, -4, 4);
      if (!reducedMotionNow()) paperSound(leaf.target === 1 ? 0.9 : 0.7);
      updateReadUI();
      return;
    }

    if (it.type === 'pageTap') {
      const moved = info && Number.isFinite(info.moved) ? info.moved : 0;
      const duration = info && Number.isFinite(info.duration) ? info.duration : 0;
      if (!cancelled && moved < 9 && duration < 650) handlePageClick(it.side);
      return;
    }

    if (it.type === 'writeTap') {
      const moved = info && Number.isFinite(info.moved) ? info.moved : 0;
      if (!cancelled && moved < 9 && mode === 'write') focusStoryInput(false);
      return;
    }
  }

  function onPointerUp(e) {
    let info = null;
    if (interaction && interaction.id === e.pointerId) {
      const it = interaction;
      const moved = Math.hypot(e.clientX - (it.sx == null ? e.clientX : it.sx), e.clientY - (it.sy == null ? e.clientY : it.sy));
      const duration = it.startT ? performance.now() - it.startT : 0;
      info = { moved, duration };
    }
    pointers.delete(e.pointerId);
    try { dom.canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }

    if (interaction && interaction.type === 'pinch') {
      if (pointers.size < 2) { pinch = null; interaction = null; }
      return;
    }
    if (pinch) {
      if (pointers.size < 2) pinch = null;
      if (interaction && interaction.type === 'pinch') return;
    }
    if (interaction && interaction.id === e.pointerId) {
      releaseInteraction(e.type === 'pointercancel', info || { moved: 0, duration: 0 });
    }
  }

  function onWheel(e) {
    if (flatMode || modalOpen) return;
    e.preventDefault();
    const k = Math.exp(clamp(e.deltaY, -120, 120) * 0.0014);
    cameraRig.tRadius = clamp(cameraRig.tRadius * k, CAM.minR, CAM.maxR);
  }

  function onKeyDown(e) {
    if (dom.dialog && dom.dialog.open) return;
    if (flight && flight.active) {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); skipBookFlight(); }
      return;
    }
    if (e.key === 'Escape') {
      if (flatMode) { e.preventDefault(); toggleFlat(false); return; }
      if (mode === 'write' || mode === 'read') {
        e.preventDefault();
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) { active.blur(); return; }
        closeToHome();
      }
      return;
    }
    if (mode !== 'read' || flatMode || modalOpen || busy) return;
    const target = e.target;
    const tag = target && target.tagName ? target.tagName.toUpperCase() : '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable);
    if (typing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); readNext(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); readPrev(); }
    else if (e.key === ' ' && !e.shiftKey) {
      if (tag === 'BUTTON') return;
      e.preventDefault();
      readNext();
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      toggleFlat(true);
    }
  }

  function setupEvents() {
    dom.canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    dom.canvas.addEventListener('wheel', onWheel, { passive: false });
    dom.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.canvas.addEventListener('dblclick', () => {
      if (mode === 'home' || mode === 'read') {
        cameraRig.tAz = 0;
        cameraRig.tEl = CAM.homeEl;
        cameraRig.tRadius = CAM.homeR;
      }
    });
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', unlockAudioIfNeeded, { passive: true });
  }

  function onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fitCameraToViewport(false);
    updateViewTargets(false);
  }

  /* =========================================================================
     UI HELPERS, DIALOGS, CRISIS SUPPORT
     ========================================================================= */

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function detectSelfHarmText(text) {
    return SELF_HARM_RE.test(String(text || ''));
  }

  function renderCrisisList() {
    if (!dom.crisisList) return;
    dom.crisisList.textContent = '';
    for (const r of CRISIS_RESOURCES) {
      const li = el('li');
      li.appendChild(el('strong', '', r.region));
      li.appendChild(el('span', '', r.detail));
      dom.crisisList.appendChild(li);
    }
  }

  function updateCrisisPanel(show) {
    const shouldShow = !!show && mode === 'write';
    crisisVisible = shouldShow;
    if (dom.crisisPanel) dom.crisisPanel.hidden = !shouldShow;
  }

  function appendCrisisBlock(parent) {
    const box = el('div', 'dialog-crisis');
    box.appendChild(el('strong', '', 'If this is about self-harm, you deserve support right now.'));
    for (const r of CRISIS_RESOURCES) {
      box.appendChild(el('p', '', r.region + ': ' + r.detail));
    }
    parent.appendChild(box);
  }

  function openDialog(opts) {
    const dlg = dom.dialog;
    if (!dlg) return Promise.resolve(null);
    if (dlg.open) { try { dlg.close(); } catch (err) { /* ignore */ } }
    dlg.textContent = '';

    const card = el('div', 'dialog-card');
    const title = el('h2', 'dialog-title', opts.title || '');
    title.id = 'dialogTitle';
    card.appendChild(title);

    const body = el('div', 'dialog-body');
    for (const p of (opts.paragraphs || [])) {
      if (p == null) continue;
      if (p.nodeType) body.appendChild(p);
      else body.appendChild(el('p', opts.small ? 'dialog-small' : '', String(p)));
    }
    if (opts.preview) body.appendChild(el('div', 'dialog-preview', opts.preview));
    if (opts.crisis) appendCrisisBlock(body);
    if (typeof opts.buildBody === 'function') opts.buildBody(body);
    card.appendChild(body);

    const actionsWrap = el('div', 'dialog-actions');
    card.appendChild(actionsWrap);
    dlg.appendChild(card);

    return new Promise((resolve) => {
      let resolved = false;
      let onCancel = null;
      const buttons = [];
      const finish = (value) => {
        if (resolved) return;
        resolved = true;
        modalOpen = false;
        if (onCancel) dlg.removeEventListener('cancel', onCancel);
        if (dlg.open) { try { dlg.close(); } catch (err) { /* ignore */ } }
        resolve(value);
      };

      for (const a of (opts.actions || [{ label: 'Close', value: null }])) {
        const b = el('button', 'dlg-btn' + (a.primary ? ' primary' : ''), a.label);
        b.type = 'button';
        if (a.disabled) b.disabled = true;
        b.addEventListener('click', () => finish(a.value));
        actionsWrap.appendChild(b);
        buttons.push(b);
      }
      onCancel = (event) => { event.preventDefault(); finish(null); };
      dlg.addEventListener('cancel', onCancel);
      dlg.addEventListener('close', () => {
        if (!resolved) { resolved = true; modalOpen = false; resolve(null); }
      }, { once: true });

      modalOpen = true;
      try {
        dlg.showModal();
      } catch (err) {
        modalOpen = false;
        resolved = true;
        resolve(null);
        return;
      }
      window.setTimeout(() => {
        const primary = buttons.find((b) => b.classList.contains('primary') && !b.disabled);
        const target = primary || buttons[buttons.length - 1] || buttons[0];
        if (target) { try { target.focus(); } catch (err) { /* ignore */ } }
      }, 30);
    });
  }

  /* =========================================================================
     LOCAL DATA, API, DRAFT, AUDIO
     ========================================================================= */

  let readerIdCache = '';

  function randomHex(bytes) {
    const arr = new Uint8Array(bytes);
    try { window.crypto.getRandomValues(arr); }
    catch (err) { for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256); }
    return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function getReaderId() {
    if (readerIdCache) return readerIdCache;
    let id = safeGet(STORE.reader) || '';
    if (!/^[A-Za-z0-9_-]{8,96}$/.test(id)) {
      id = 'r_' + randomHex(14);
      safeSet(STORE.reader, id);
    }
    readerIdCache = id;
    return id;
  }

  function getSeen() {
    const raw = safeGet(STORE.seen);
    if (!raw) return [];
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.filter((s) => typeof s === 'string').slice(-500) : [];
    } catch (err) { return []; }
  }
  function rememberSeen(id) {
    if (!id) return;
    const list = getSeen().filter((x) => x !== id);
    list.push(id);
    safeSet(STORE.seen, JSON.stringify(list.slice(-500)));
  }
  function clearSeen() {
    safeRemove(STORE.seen);
  }

  /* ----- server-backed read tracking (cookie visitor id stays HttpOnly) */

  const RESUME_ON_LOAD_KEY = 'asd_resume_v1';

  async function fetchCurrentStory(storyId) {
    const q = storyId ? '?story=' + encodeURIComponent(storyId) : '';
    const res = await apiFetch('/api/stories/current' + q);
    if (!res.ok || !res.data || !res.data.story) return null;
    return res.data;
  }

  async function fetchRereadStory() {
    const res = await apiFetch('/api/stories/reread');
    if (!res.ok) return { story: null, reason: 'error' };
    return res.data || { story: null, reason: 'no_old' };
  }

  async function fetchRandomStory() {
    const res = await apiFetch('/api/stories/random');
    if (!res.ok) {
      return { story: null, reason: 'error', message: (res.data && res.data.error) || 'Could not reach the book just now.' };
    }
    return res.data || { story: null, reason: 'empty' };
  }

  function saveReadProgress(page) {
    if (!story || !story.id || readFinishSent) return;
    const p = Math.max(1, Math.round(Number(page) || 1));
    if (p === readSavedPage) return;
    readSavedPage = p;
    apiFetch('/api/stories/' + encodeURIComponent(story.id) + '/progress', {
      method: 'POST',
      body: JSON.stringify({ page: p }),
    });
  }

  function markStoryFinished() {
    if (!story || !story.id || readFinishSent) return;
    readFinishSent = true;
    apiFetch('/api/stories/' + encodeURIComponent(story.id) + '/finish', { method: 'POST' });
  }

  function currentReadPage() {
    const vis = visibleReadPages();
    return vis.length ? vis[0] : 1;
  }

  function restoreReadPage(page) {
    if (!readLayout) return;
    const N = Math.max(1, readLayout.totalPages);
    const p = clamp(Math.round(Number(page) || 1), 1, N);
    const t = p <= 1 ? 0 : Math.min(readLeavesNeeded, Math.floor(p / 2));
    leaves.forEach((leaf, i) => {
      const target = i < t ? 1 : 0;
      leaf.manual = false;
      leaf.target = target;
      leaf.p = target;
      leaf.v = 0;
      leaf.twistTarget = 0;
    });
    updateStacks();
    readSavedPage = p;
  }

  function scrollFlatToPage(page) {
    if (!flatMode || !readLayout || !dom.flatReader) return;
    const N = Math.max(1, readLayout.totalPages);
    if (N <= 1) return;
    const p = clamp(Number(page) || 1, 1, N);
    const ratio = (p - 1) / (N - 1);
    const max = Math.max(0, dom.flatReader.scrollHeight - dom.flatReader.clientHeight);
    dom.flatReader.scrollTop = ratio * max;
  }

  function rememberResumeOnReload() {
    try {
      if (mode === 'read' && story && !readFinishSent) window.sessionStorage.setItem(RESUME_ON_LOAD_KEY, story.id || '1');
      else window.sessionStorage.removeItem(RESUME_ON_LOAD_KEY);
    } catch (err) { /* private mode etc. */ }
  }

  function maybeAutoResume() {
    let flag = '';
    try {
      flag = window.sessionStorage.getItem(RESUME_ON_LOAD_KEY) || '';
      window.sessionStorage.removeItem(RESUME_ON_LOAD_KEY);
    } catch (err) { flag = ''; }
    if (!flag) return;
    window.setTimeout(() => {
      if (mode === 'home' && !busy) startRead({ resume: true, storyId: flag });
    }, 120);
  }

  async function apiFetch(path, opts) {
    const o = opts || {};
    const headers = { Accept: 'application/json', 'X-Reader-Id': getReaderId() };
    if (o.headers) Object.assign(headers, o.headers);
    if (o.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    try {
      const res = await fetch(path, {
        method: o.method || 'GET',
        headers,
        body: o.body || undefined,
        credentials: 'same-origin',
        cache: 'no-store',
      });
      let data = {};
      try { data = await res.json(); } catch (err) { data = {}; }
      return { ok: res.ok, status: res.status, data: data || {} };
    } catch (err) {
      return { ok: false, status: 0, data: { error: 'Could not reach the book. Check your connection and try again.' } };
    }
  }

  function readDraft() {
    const raw = safeGet(STORE.draft);
    if (!raw) return null;
    try {
      const d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return null;
      const story = typeof d.story === 'string' ? d.story.slice(0, STORY_MAX) : '';
      const title = typeof d.title === 'string' ? d.title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) : '';
      const penName = typeof d.penName === 'string' ? (d.penName.trim().slice(0, PEN_MAX) || DEFAULT_PEN) : DEFAULT_PEN;
      const mood = MOOD_MAP[d.mood] ? d.mood : 'ink';
      if (!story.trim() && !title && mood === 'ink' && penName === DEFAULT_PEN) return null;
      return { title, penName, story, mood, savedAt: Number(d.savedAt) || 0 };
    } catch (err) { return null; }
  }

  function draftHasContent() {
    return !!(writeState.title.trim() || writeState.story.trim() || writeState.mood !== 'ink'
      || ((writeState.penName || '').trim() && writeState.penName.trim() !== DEFAULT_PEN));
  }

  function setDraftNote(text) {
    if (dom.draftNote) dom.draftNote.textContent = text || '';
  }

  function saveDraftNow() {
    window.clearTimeout(draftSaveTimer);
    if (mode !== 'write' && mode !== 'leaving') return;
    if (!draftHasContent()) {
      safeRemove(STORE.draft);
      return;
    }
    const payload = {
      title: writeState.title,
      penName: writeState.penName,
      story: writeState.story,
      mood: writeState.mood,
      savedAt: Date.now(),
    };
    if (safeSet(STORE.draft, JSON.stringify(payload))) setDraftNote('Draft saved locally');
  }

  function scheduleDraftSave() {
    window.clearTimeout(draftSaveTimer);
    draftSaveTimer = window.setTimeout(() => {
      if (mode === 'write' || mode === 'leaving') saveDraftNow();
    }, 280);
  }

  function ensureAudio() {
    if (!soundOn) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch (err) { return null; }
  }

  function unlockAudioIfNeeded() {
    if (soundOn) ensureAudio();
  }

  function paperSound(strength) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const s = strength == null ? 1 : strength;
    try {
      const dur = 0.2 + 0.1 * s;
      const sr = ctx.sampleRate;
      const len = Math.max(1, Math.floor(sr * dur));
      const buffer = ctx.createBuffer(1, len, sr);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(Math.sin(Math.PI * t), 1.7);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 0.75;
      const now = ctx.currentTime;
      band.frequency.setValueAtTime(1500 + Math.random() * 500, now);
      band.frequency.exponentialRampToValueAtTime(600, now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.038 * s, now + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(band);
      band.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
    } catch (err) { /* audio is a nicety */ }
  }

  function thumpSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(104, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.22);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.055, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } catch (err) { /* ignore */ }
  }

  function scratchSound(kind, strength) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const s = strength == null ? 0.7 : strength;
    try {
      const dur = kind === 'back' ? 0.055 : 0.07;
      const sr = ctx.sampleRate;
      const len = Math.max(1, Math.floor(sr * dur));
      const buf = ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        data[i] = (Math.random() * 2 - 1) * Math.pow(Math.sin(Math.PI * t), 0.8);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 1.05;
      band.frequency.value = kind === 'back' ? 1500 + Math.random() * 300 : 2800 + Math.random() * 700;
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.011 * s, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(band);
      band.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
    } catch (err) { /* sound is a nicety */ }
  }

  function setSoundUI() {
    if (!dom.muteBtn) return;
    dom.muteBtn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    dom.muteBtn.setAttribute('aria-label', soundOn ? 'Sound on. Click to mute.' : 'Sound off. Click to turn on.');
    dom.muteBtn.title = soundOn ? 'Sound on' : 'Sound off';
  }

  function toggleSound() {
    soundOn = !soundOn;
    safeSet(STORE.sound, soundOn ? 'on' : 'off');
    setSoundUI();
    if (soundOn) { ensureAudio(); paperSound(0.7); }
  }

  function initSound() {
    const saved = safeGet(STORE.sound);
    soundOn = saved !== 'off';
    setSoundUI();
  }

  /* =========================================================================
     TIMELINE HELPERS — cover, leaves, transitions
     ========================================================================= */

  function resetLeavesInstant() {
    for (const l of leaves) {
      l.manual = false;
      l.target = 0;
      l.p = 0;
      l.v = 0;
      l.twistTarget = 0;
    }
    updateStacks();
  }

  function finishInteraction() {
    if (interaction) releaseInteraction(true, { moved: 0, duration: 0 });
    interaction = null;
    pointers.clear();
    pinch = null;
    if (dom.canvas) dom.canvas.style.cursor = '';
  }

  function setLeafTarget(index, target, velocity) {
    const leaf = leaves[index];
    if (!leaf) return;
    leaf.manual = false;
    leaf.target = target;
    leaf.v = reducedMotionNow() ? 0 : (velocity == null ? 0.3 : velocity);
    if (reducedMotionNow()) {
      leaf.p = target;
      updateStacks();
    }
  }

  async function openCoverAnimated() {
    cover.manual = false;
    cover.target = 1;
    thumpSound();
    if (reducedMotionNow()) {
      cover.p = 1; cover.v = 0;
      updateStacks();
      return;
    }
    cover.v = Math.max(cover.v || 0, 0.12);
    await waitUntil(() => coverSettled(), 1900);
  }

  async function closeCoverAnimated() {
    cover.manual = false;
    cover.target = 0;
    if (reducedMotionNow()) {
      cover.p = 0; cover.v = 0;
      updateStacks();
      return;
    }
    await waitUntil(() => Math.abs(cover.p) < 0.008 && Math.abs(cover.v) < 0.03, 1900);
    cover.p = 0; cover.v = 0;
    thumpSound();
  }

  async function turnLeafForward(index) {
    const leaf = leaves[index];
    if (!leaf) return;
    leaf.manual = false;
    leaf.target = 1;
    if (reducedMotionNow()) {
      leaf.p = 1; leaf.v = 0;
      updateStacks();
      return;
    }
    leaf.v = 0.55;
    paperSound(0.9);
    await waitUntil(() => Math.abs(leaf.p - 1) < 0.01 && Math.abs(leaf.v) < 0.04, 1700);
    leaf.p = 1; leaf.v = 0;
    updateStacks();
  }

  async function turnLeafBack(index) {
    const leaf = leaves[index];
    if (!leaf) return;
    leaf.manual = false;
    leaf.target = 0;
    if (reducedMotionNow()) {
      leaf.p = 0; leaf.v = 0;
      updateStacks();
      return;
    }
    leaf.v = -0.35;
    paperSound(0.7);
    await waitUntil(() => Math.abs(leaf.p) < 0.01 && Math.abs(leaf.v) < 0.04, 1700);
    leaf.p = 0; leaf.v = 0;
    updateStacks();
  }

  async function retractAllLeavesAnimated() {
    finishInteraction();
    if (reducedMotionNow()) {
      resetLeavesInstant();
      return;
    }
    const active = leaves.filter((l) => l.p > 0.02 || l.target === 1 || l.manual);
    if (!active.length) {
      resetLeavesInstant();
      return;
    }
    const list = active.sort((a, b) => b.index - a.index);
    for (const l of list) l.manual = true;
    list.forEach((l, i) => {
      window.setTimeout(() => {
        if (cover.target !== 0) return;
        l.manual = false;
        l.target = 0;
        l.v = -0.16;
      }, i * 125);
    });
    await waitUntil(() => list.every((l) => l.target === 0 && Math.abs(l.p) < 0.01), 1500 + list.length * 125);
    for (const l of leaves) {
      if (l.target === 0) { l.p = 0; l.v = 0; l.twistTarget = 0; }
    }
    updateStacks();
  }

  async function closeBookOnly() {
    finishInteraction();
    flatMode = false;
    if (dom.flatReader) dom.flatReader.hidden = true;
    mode = 'leaving';
    writeActive = false;
    blurInputs();
    hideBars();
    updateCrisisPanel(false);
    updateViewTargets(false);
    if (cover.p > 0.04 || leaves.some((l) => l.target === 1 || l.p > 0.02)) {
      await retractAllLeavesAnimated();
      await closeCoverAnimated();
    } else {
      resetLeavesInstant();
      cover.target = 0;
    }
    updateStacks();
    if (binderGroup && binderGroup.visible) {
      await flyBookToShelf();
    }
  }

  async function closeToHome() {
    if (busy || mode === 'home') return;
    busy = true;
    if (mode === 'write') saveDraftNow();
    await closeBookOnly();
    mode = 'home';
    writeActive = false;
    writeInputFocused = false;
    story = null;
    readLayout = null;
    readReported = false;
    busy = false;
    updateViewTargets(false);
    showHomeUI();
  }

  /* =========================================================================
     WRITE FLOW
     ========================================================================= */

  function metaFromWrite() {
    const title = writeState.title.replace(/\s+/g, ' ').trim();
    const pen = (writeState.penName || '').trim() || DEFAULT_PEN;
    return {
      title,
      story: writeState.story,
      penName: pen,
      mood: MOOD_MAP[writeState.mood] ? writeState.mood : 'ink',
      createdAt: new Date().toISOString(),
    };
  }

  function penAllowed() {
    return mode === 'write' && writeActive && !reducedMotionNow() && cover.p > 0.9 && !(flight && flight.active);
  }

  function resetRevealToEnd() {
    const info = layoutRenderedInfo(writeLayout);
    writeReveal.total = info.total;
    writeReveal.visible = info.total;
    writeReveal.wet.clear();
    writeReveal.carry = 0;
    writeReveal.lastInputAt = performance.now();
  }

  function paintWriteFaces() {
    const meta = metaFromWrite();
    const info = layoutRenderedInfo(writeLayout);
    const total = writeLayout ? writeLayout.totalPages : 0;
    const visible = clamp(Math.round(writeReveal.visible), 0, info.total);
    const activeIndex = findRevealPageIndex(info, visible, total);
    const now = performance.now();
    for (let i = 0; i < LEAF_COUNT * 2; i++) {
      if (writeLayout && i < total) {
        const start = info.starts[i];
        const len = info.lens[i];
        const pageReveal = i < activeIndex ? len : (i === activeIndex ? clamp(visible - start, 0, len) : 0);
        const wet = [];
        if (pageReveal > 0 && writeReveal.wet.size) {
          for (const [gi, birth] of writeReveal.wet) {
            if (gi < start || gi >= start + pageReveal) continue;
            const age = now - birth;
            if (age >= REVEAL_DRY_MS) continue;
            wet.push({ i: gi - start, t: clamp(age / REVEAL_DRY_MS, 0, 1) });
          }
          wet.sort((a, b) => a.i - b.i);
        }
        paintFaceFromSpec(i, {
          kind: 'story',
          mode: 'write',
          pageIndex: i,
          totalPages: total,
          layout: writeLayout,
          meta,
          activeIndex,
          focused: writeInputFocused,
          storyEmpty: !writeState.story.trim(),
          titlePlaceholder: !meta.title,
          pageHasReveal: true,
          pageReveal,
          wet,
        });
      } else {
        paintBlankFace(i);
      }
    }
  }

  function syncWriteLeaves() {
    const needed = Math.min(LEAF_COUNT, Math.floor(writePagesCount / 2));
    const reduced = reducedMotionNow();
    let fdelay = 0;
    let bdelay = 0;
    for (let i = 0; i < needed; i++) {
      const l = leaves[i];
      if (!l || l.manual) continue;
      if (l.target === 0) {
        if (reduced) { l.target = 1; l.p = 1; l.v = 0; }
        else {
          const d = fdelay; fdelay += 170;
          window.setTimeout(() => {
            if (mode !== 'write' || l.manual || l.target !== 0) return;
            l.target = 1; l.v = 0.28; paperSound(0.75);
          }, d);
        }
      }
    }
    for (let i = LEAF_COUNT - 1; i >= needed; i--) {
      const l = leaves[i];
      if (!l || l.manual) continue;
      if (l.target === 1) {
        if (reduced) { l.target = 0; l.p = 0; l.v = 0; }
        else {
          const d = bdelay; bdelay += 150;
          window.setTimeout(() => {
            if (mode !== 'write' || l.manual || l.target !== 1) return;
            l.target = 0; l.v = -0.18; paperSound(0.55);
          }, d);
        }
      }
    }
  }

  function refreshWriteLayout(revealMode) {
    const prev = writePagesCount;
    writeLayout = buildStoryLayout(metaFromWrite());
    writePagesCount = writeLayout.totalPages;
    const info = layoutRenderedInfo(writeLayout);
    const now = performance.now();
    const allowed = !reducedMotionNow();
    if (revealMode === 'end' || !allowed) {
      writeReveal.total = info.total;
      writeReveal.visible = info.total;
      writeReveal.wet.clear();
      writeReveal.carry = 0;
    } else if (revealMode === 'burst') {
      const before = clamp(writeReveal.visible, 0, info.total);
      writeReveal.total = info.total;
      writeReveal.visible = info.total;
      writeReveal.carry = 0;
      writeReveal.wet.clear();
      const from = Math.max(before, info.total - 72);
      for (let i = from; i < info.total; i++) writeReveal.wet.set(i, now);
      scratchSound('write', 1);
    } else if (revealMode === 'append') {
      writeReveal.total = info.total;
      writeReveal.visible = Math.min(writeReveal.visible, info.total);
      writeReveal.lastInputAt = now;
    } else {
      writeReveal.total = info.total;
      writeReveal.visible = Math.min(writeReveal.visible, info.total);
    }
    paintWriteFaces();
    updateWriteMetaUI();
    if (writeActive && writePagesCount !== prev) {
      updateViewTargets(false);
      syncWriteLeaves();
    }
  }

  function updateWriteMetaUI() {
    if (dom.charCount) dom.charCount.textContent = writeState.story.length + ' / ' + STORY_MAX;
    const flagged = detectSelfHarmText(writeState.title + '\n' + writeState.story);
    updateCrisisPanel(flagged);
  }

  function initInkChips() {
    if (!dom.inkChips) return;
    dom.inkChips.textContent = '';
    for (const m of MOODS) {
      const b = el('button', 'ink-chip');
      b.type = 'button';
      b.dataset.mood = m.key;
      b.style.background = m.color;
      b.title = m.label;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', m.label + ' ink');
      b.setAttribute('aria-checked', 'false');
      dom.inkChips.appendChild(b);
    }
    updateInkChips();
  }

  function updateInkChips() {
    if (!dom.inkChips) return;
    dom.inkChips.querySelectorAll('.ink-chip').forEach((chip) => {
      chip.setAttribute('aria-checked', chip.dataset.mood === writeState.mood ? 'true' : 'false');
    });
  }

  function setInk(key) {
    if (!MOOD_MAP[key] || writeState.mood === key) return;
    writeState.mood = key;
    updateInkChips();
    refreshWriteLayout();
    scheduleDraftSave();
  }

  function applyWriteStateToInputs() {
    if (dom.titleInput) dom.titleInput.value = writeState.title;
    if (dom.penInput) dom.penInput.value = writeState.penName;
    if (dom.storyInput) dom.storyInput.value = writeState.story;
  }

  function onWriteInput(which) {
    if (mode !== 'write') return;
    let revealMode = 'end';
    if (which === 'title') {
      writeState.title = String(dom.titleInput.value || '').slice(0, TITLE_MAX);
    } else if (which === 'pen') {
      writeState.penName = String(dom.penInput.value || '').slice(0, PEN_MAX);
    } else {
      const old = writeState.story;
      let v = String(dom.storyInput.value || '').replace(/\r\n?/g, '\n');
      if (v.length > STORY_MAX) {
        v = v.slice(0, STORY_MAX);
        dom.storyInput.value = v;
      }
      const delta = v.length - old.length;
      const appended = delta > 0 && v.startsWith(old);
      const deleted = delta < 0;
      if (appended) {
        const newlineAdded = v.indexOf('\n', old.length) !== -1;
        revealMode = (delta >= 18 || newlineAdded) ? 'burst' : 'append';
      } else if (delta >= 18) {
        revealMode = 'burst';
      } else {
        revealMode = 'end';
        if (deleted) noteBackspace();
      }
      writeState.story = v;
    }
    refreshWriteLayout(revealMode);
    scheduleDraftSave();
  }

  function writePageGeometry(pageIndex, layout) {
    const isFirst = pageIndex === 0;
    const page = layout.pages[pageIndex] || { lines: [] };
    return {
      base: isFirst ? layout.firstBaseline : layout.restFirst,
      cap: isFirst ? layout.firstCap : layout.restCap,
      lines: page.lines || [],
    };
  }

  function getPenTargetForReveal() {
    if (!writeLayout) return null;
    const info = layoutRenderedInfo(writeLayout);
    const total = writeLayout.totalPages;
    const visible = clamp(writeReveal.visible, 0, info.total);
    const pageIndex = findRevealPageIndex(info, visible, total);
    const start = info.starts[pageIndex] || 0;
    const len = info.lens[pageIndex] || 0;
    const charsOnPage = clamp(visible - start, 0, len);
    const geo = writePageGeometry(pageIndex, writeLayout);
    const cpos = pageCaretForChars(geo.lines, charsOnPage);
    const lineIdx = Math.min(cpos.line, Math.max(0, geo.cap - 1));
    const lineText = geo.lines[lineIdx] || '';
    measureCtx.save();
    measureCtx.font = `500 ${writeLayout.fontPx}px ${FONT_KALAM}`;
    const wpx = measureCtx.measureText(lineText.slice(0, Math.min(cpos.chars, lineText.length))).width;
    measureCtx.restore();
    const px = PAGE_STYLE.textX + wpx + 16;
    const py = geo.base + lineIdx * writeLayout.lineH - 6;
    let wx, wz;
    if (pageIndex % 2 === 0) {
      wx = (px / PW) * W;
      wz = leafRestZRight(Math.floor(pageIndex / 2));
    } else {
      wx = -W + (px / PW) * W;
      wz = leafRestZLeft(Math.floor(pageIndex / 2));
    }
    const wy = H / 2 - (py / PH) * H;
    // Hover toward the camera along the exact view ray to the page point so the
    // nib stays visually on the writing point instead of drifting from perspective.
    const onPage = new THREE.Vector3(wx, wy, wz + 0.01);
    const toCam = camera.position.clone().sub(onPage).normalize();
    const pos = onPage.clone().addScaledVector(toCam, 0.12);
    return { pos, pageIndex };
  }

  function updatePenForWriteEntry() {
    if (!penGroup || !penState) return;
    if (!penAllowed()) { penGroup.visible = false; return; }
    const t = getPenTargetForReveal();
    if (!t) { penGroup.visible = false; return; }
    penState.target.copy(t.pos);
    penState.pos.copy(t.pos);
    penState.vel.set(0, 0, 0);
    penState.pageIndex = t.pageIndex;
    penState.targetPage = t.pageIndex;
    penState.ready = true;
    penState.nudge = 0;
    penGroup.scale.setScalar(window.innerWidth < 700 ? 0.82 : 0.64);
    penGroup.position.copy(t.pos);
    penGroup.visible = true;
  }

  function updatePen(dt) {
    if (!writeReveal || !penGroup || !penState) return;
    const allowed = penAllowed() && cover.p > 0.9;
    if (!allowed) {
      if (penGroup.visible) penGroup.visible = false;
      if (mode === 'write' && writeReveal.visible < writeReveal.total) {
        writeReveal.visible = writeReveal.total;
        writeReveal.wet.clear();
        writeReveal.carry = 0;
        paintWriteFaces();
      }
      return;
    }
    const now = performance.now();
    let dirty = false;
    const pending = writeReveal.total - writeReveal.visible;

    if (pending > 0) {
      if (pending >= 24) {
        // a burst: write the rest at once and let the fresh ink glow and dry
        const start = writeReveal.visible;
        const end = writeReveal.total;
        for (let i = start; i < end; i++) writeReveal.wet.set(i, now);
        writeReveal.visible = end;
        writeReveal.carry = 0;
        dirty = true;
        if (now - penState.lastScratch > 55) { scratchSound('write', 0.9); penState.lastScratch = now; }
      } else {
        const speed = 18 + pending * 10;
        writeReveal.carry += speed * dt;
        const n = Math.floor(writeReveal.carry);
        if (n > 0) {
          const take = Math.min(n, pending);
          const start = writeReveal.visible;
          writeReveal.carry = Math.min(4, writeReveal.carry - take);
          for (let i = start; i < start + take; i++) writeReveal.wet.set(i, now);
          writeReveal.visible = start + take;
          dirty = true;
          if (now - penState.lastScratch > 55) {
            scratchSound('write', clamp(0.35 + pending * 0.05, 0.35, 1));
            penState.lastScratch = now;
          }
        }
      }
    }

    let hasWet = false;
    if (writeReveal.wet.size) {
      for (const [gi, birth] of writeReveal.wet) {
        if (gi >= writeReveal.visible || now - birth >= REVEAL_DRY_MS) writeReveal.wet.delete(gi);
        else hasWet = true;
      }
    }
    if (dirty || (hasWet && now - lastRevealPaintAt > 55)) {
      paintWriteFaces();
      lastRevealPaintAt = now;
    }

    const tgt = getPenTargetForReveal();
    if (!tgt) { penGroup.visible = false; return; }
    const penLeaf = leaves[Math.floor(tgt.pageIndex / 2)];
    const wantedLeafP = tgt.pageIndex % 2 === 0 ? 0 : 1;
    if (!penLeaf || Math.abs(penLeaf.p - wantedLeafP) > 0.12) {
      // the pen waits until its page has finished turning before it writes there
      penGroup.visible = false;
      penState.ready = false;
      return;
    }
    penGroup.visible = true;
    const dist = penState.pos.distanceTo(tgt.pos);
    if (!penState.ready || penState.targetPage !== tgt.pageIndex) {
      penState.pos.copy(tgt.pos);
      penState.vel.set(0, 0, 0);
      penState.ready = true;
    }
    penState.targetPage = tgt.pageIndex;
    penState.target.copy(tgt.pos);

    let remaining = Math.min(dt, 0.05);
    while (remaining > 0) {
      const h = Math.min(remaining, 0.012);
      const ax = (penState.target.x - penState.pos.x) * 240 - penState.vel.x * 27;
      const ay = (penState.target.y - penState.pos.y) * 240 - penState.vel.y * 27;
      const az = (penState.target.z - penState.pos.z) * 240 - penState.vel.z * 27;
      penState.vel.x += ax * h; penState.vel.y += ay * h; penState.vel.z += az * h;
      penState.pos.x += penState.vel.x * h; penState.pos.y += penState.vel.y * h; penState.pos.z += penState.vel.z * h;
      remaining -= h;
    }

    const writing = pending > 0 || hasWet;
    if (!penState.nudge) penState.nudge = 0;
    penState.nudge *= Math.exp(-dt * 9);
    const penScale = window.innerWidth < 700 ? 0.82 : 0.64;
    if (Math.abs(penGroup.scale.x - penScale) > 0.01) penGroup.scale.setScalar(penScale);
    const bobX = Math.sin(elapsed * 0.9) * 0.012;
    const bobY = Math.sin(elapsed * 1.55) * 0.032 + Math.sin(elapsed * 2.4) * 0.01;
    const bobZ = Math.cos(elapsed * 1.25) * 0.02;
    penGroup.position.set(
      penState.pos.x + bobX - penState.nudge,
      penState.pos.y + bobY,
      penState.pos.z + bobZ
    );
    penGroup.rotation.set(
      -0.12 + Math.sin(elapsed * 1.1) * 0.022 + (writing ? Math.sin(elapsed * 22) * 0.011 : 0),
      0.04 + Math.sin(elapsed * 0.7) * 0.04,
      -1.12 + Math.sin(elapsed * 1.3) * 0.025 + (writing ? Math.sin(elapsed * 18) * 0.015 : 0) - penState.nudge * 0.8
    );
    if (penGlow) {
      penGlow.material.opacity = clamp(0.34 + 0.1 * Math.sin(elapsed * 2.1) + (writing ? 0.1 : 0), 0.16, 0.7);
      const sc = 1.05 + 0.1 * Math.sin(elapsed * 2.4) + (writing ? 0.12 : 0);
      penGlow.scale.set(sc, sc, 1);
    }
  }

  function noteBackspace() {
    const now = performance.now();
    if (!penState) return;
    if (now - (penState.lastBackScratch || 0) < 65) return;
    penState.lastBackScratch = now;
    penState.nudge = Math.max(penState.nudge || 0, 0.12);
    scratchSound('back', 0.85);
  }

  function focusStoryInput(selectAll) {
    if (mode !== 'write' || !dom.storyInput) return;
    try {
      dom.storyInput.focus({ preventScroll: true });
      const len = dom.storyInput.value.length;
      dom.storyInput.setSelectionRange(len, len);
    } catch (err) { /* focus can be refused */ }
  }

  function blurInputs() {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      try { active.blur(); } catch (err) { /* ignore */ }
    }
    writeInputFocused = false;
  }

  async function startWrite() {
    if (busy || mode !== 'home') return;
    busy = true;
    setHomeButtonsLocked(true);
    flatMode = false;
    hideHomeUI();
    hideBars();
    if (dom.flatReader) dom.flatReader.hidden = true;
    dom.hint.textContent = '';
    story = null;
    readLayout = null;
    readReported = false;
    setDraftNote('');

    const draft = readDraft();
    if (draft) {
      writeState = { title: draft.title, penName: draft.penName, story: draft.story, mood: draft.mood };
      setDraftNote('Draft restored');
      toast('Draft restored from this device');
    } else {
      writeState = { title: '', penName: DEFAULT_PEN, story: '', mood: 'ink' };
    }
    applyWriteStateToInputs();
    updateInkChips();
    writeInputFocused = false;
    writeActive = false;
    writePagesCount = 1;
    writeLayout = buildStoryLayout(metaFromWrite());
    writePagesCount = writeLayout.totalPages;
    resetRevealToEnd();
    mode = 'write';
    updateCrisisPanel(detectSelfHarmText(writeState.title + '\n' + writeState.story));
    paintWriteFaces();
    updateWriteMetaUI();
    // try to raise the keyboard while this click still counts as a gesture
    focusStoryInput(true);

    // a clean diary slides out of the shelf and becomes the binder on the table
    await flyBookToTable('write', currentShelfSlot >= 0 ? currentShelfSlot : -1);
    if (mode !== 'write') { busy = false; return; }
    updateViewTargets(false);
    paintWriteFaces();
    await openCoverAnimated();
    if (mode !== 'write') { busy = false; return; }
    writeActive = true;
    writeInputFocused = document.activeElement === dom.storyInput;
    updatePenForWriteEntry();
    paintWriteFaces();
    showWriteUI();
    updateWriteMetaUI();
    busy = false;
  }

  async function clearDraftAction() {
    if (mode !== 'write' || modalOpen) return;
    const choice = await openDialog({
      title: 'Start fresh?',
      paragraphs: ['This clears the title and story saved on this device. Pages already left in the book are not touched.'],
      actions: [{ label: 'Keep my draft', value: null }, { label: 'Start fresh', value: 'clear', primary: true }],
    });
    if (choice !== 'clear') return;
    window.clearTimeout(draftSaveTimer);
    safeRemove(STORE.draft);
    writeState = { title: '', penName: DEFAULT_PEN, story: '', mood: 'ink' };
    applyWriteStateToInputs();
    updateInkChips();
    setDraftNote('');
    resetRevealToEnd();
    refreshWriteLayout('end');
    focusStoryInput(true);
    toast('A fresh page.');
  }

  async function handleSubmitClick() {
    if (mode !== 'write' || busy || modalOpen) return;
    const cleanStory = writeState.story.trim();
    if (cleanStory.length < STORY_MIN) {
      await openDialog({
        title: 'A little more?',
        paragraphs: [`A page needs at least ${STORY_MIN} characters so a stranger has something to read.`],
        actions: [{ label: 'Keep writing', value: null, primary: true }],
      });
      focusStoryInput(true);
      return;
    }
    if (cleanStory.length > STORY_MAX) {
      await openDialog({
        title: 'A little too much',
        paragraphs: [`A page can hold ${STORY_MAX} characters. This one has ${cleanStory.length}.`],
        actions: [{ label: 'Back to the page', value: null, primary: true }],
      });
      return;
    }
    const title = writeState.title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
    const pen = (writeState.penName || '').trim().slice(0, PEN_MAX) || DEFAULT_PEN;
    const flagged = detectSelfHarmText(title + '\n' + writeState.story);
    const flatStory = writeState.story.trim().replace(/\s+/g, ' ');
    const excerpt = flatStory.slice(0, 170) + (flatStory.length > 170 ? '…' : '');
    const preview = '"' + (title || 'Untitled') + '"\nby ' + pen + ' · ' + cleanStory.length + ' characters\n\n' + excerpt;
    blurInputs();
    const choice = await openDialog({
      title: 'Leave this page for a stranger?',
      paragraphs: ['It will be read by a keeper before it appears in the book. Only your pen name is shown.'],
      preview,
      crisis: flagged,
      actions: [{ label: 'Not yet', value: null }, { label: 'Leave it for a stranger', value: 'leave', primary: true }],
    });
    if (choice === 'leave') await submitStory();
    else focusStoryInput(false);
  }

  async function submitStory() {
    if (mode !== 'write' || busy) return;
    busy = true;
    const btn = dom.submitBtn;
    const originalLabel = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Leaving it…'; }
    const payload = {
      title: writeState.title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX),
      penName: ((writeState.penName || '').trim() || DEFAULT_PEN).slice(0, PEN_MAX),
      story: writeState.story,
      mood: MOOD_MAP[writeState.mood] ? writeState.mood : 'ink',
    };
    const res = await apiFetch('/api/stories', { method: 'POST', body: JSON.stringify(payload) });
    if (!res.ok) {
      busy = false;
      if (btn) { btn.disabled = false; btn.textContent = originalLabel || 'Leave it for a stranger'; }
      const message = (res.data && res.data.errors && res.data.errors[0])
        || (res.data && res.data.error)
        || 'The book could not keep that page just now. Please try again.';
      await openDialog({
        title: 'That page didn’t go through',
        paragraphs: [message, res.status === 429 ? 'The ink needs a moment to dry.' : 'Your draft is still saved on this device.'],
        actions: [{ label: 'Back to the page', value: null, primary: true }],
      });
      return;
    }

    // the server has the page: clear the local draft, turn a page, close the book
    window.clearTimeout(draftSaveTimer);
    safeRemove(STORE.draft);
    setDraftNote('');
    updateCrisisPanel(false);
    blurInputs();
    writeActive = false;
    hideWriteUI();
    dom.homeActions.hidden = true;
    dom.backBtn.hidden = true;
    dom.readBar.hidden = true;
    dom.crisisPanel.hidden = true;
    mode = 'leaving';
    updateViewTargets(false);
    const nextLeaf = leaves.find((l) => l.target === 0 && Math.abs(l.p) < 0.03);
    if (nextLeaf) await turnLeafForward(nextLeaf.index);
    await closeCoverAnimated();
    await flyBookToShelf();
    resetLeavesInstant();
    mode = 'home';
    writeActive = false;
    story = null;
    readLayout = null;
    busy = false;
    if (btn) { btn.disabled = false; btn.textContent = originalLabel || 'Leave it for a stranger'; }
    updateViewTargets(false);
    showHomeUI();
    openDialog({
      title: 'Thank you.',
      paragraphs: [
        'Your page is tucked into the book.',
        'New pages are read through by a keeper before they are shared. Thank you for leaving one.',
      ],
      crisis: !!(res.data && res.data.selfHarm),
      actions: [{ label: 'Back to the cover', value: null, primary: true }],
    });
  }

  /* =========================================================================
     READ FLOW
     ========================================================================= */

  function setStoryPages(storyObj) {
    const meta = {
      title: storyObj.title || '',
      story: storyObj.story || '',
      penName: storyObj.penName || DEFAULT_PEN,
      mood: MOOD_MAP[storyObj.mood] ? storyObj.mood : 'ink',
      createdAt: storyObj.createdAt || storyObj.date || '',
    };
    readLayout = buildStoryLayout(meta);
    readLeavesNeeded = Math.min(LEAF_COUNT, Math.floor(readLayout.totalPages / 2));
    readReported = false;
    paintStoryFaces(readLayout, meta, 'read', { activeIndex: -1 });
  }

  function showNoStory(data) {
    const reason = (data && data.reason) || 'empty';
    if (reason === 'error') {
      openDialog({
        title: 'The book is out of reach.',
        paragraphs: [(data && data.message) || 'Could not reach the book just now. Please try again.'],
        actions: [{ label: 'Not now', value: null }, { label: 'Try again', value: 'retry', primary: true }],
      }).then((choice) => { if (choice === 'retry') startRead(); });
      return;
    }
    const message = "You've read every diary on the shelf. New ones arrive when strangers write them.";
    openDialog({
      title: 'Nothing new on the shelf',
      paragraphs: [message],
      actions: [
        { label: 'Not now', value: null },
        { label: 'Write yours', value: 'write' },
        { label: 'Read old ones again', value: 'reread', primary: true },
      ],
    }).then((choice) => {
      if (choice === 'write') startWrite();
      else if (choice === 'reread') startReread();
    });
  }

  async function openStoryData(data, opts) {
    if (!data || !data.story) return false;
    story = data.story;
    rememberSeen(story.id);
    setStoryPages(story);
    readReported = false;
    readFinishSent = false;
    readResumePage = clamp(Math.round(Number(data.page) || 1), 1, Math.max(1, readLayout.totalPages));
    readSavedPage = 0;
    mode = 'read';
    const excludeSlot = opts && Number.isFinite(opts.excludeSlot) ? opts.excludeSlot : -1;
    await flyBookToTable('read', excludeSlot);
    if (mode !== 'read') return false;
    updateViewTargets(false);
    if (readResumePage > 1) restoreReadPage(readResumePage);
    await openCoverAnimated();
    if (mode !== 'read') return false;
    readSavedPage = currentReadPage();
    showReadUI();
    updateReadUI();
    if (prefersFlatReadingNow()) {
      if (!flatMode) toggleFlat(true);
      if (readResumePage > 1) {
        window.requestAnimationFrame(() => scrollFlatToPage(readResumePage));
      }
    }
    return true;
  }

  async function startRead(opts) {
    if (busy || mode !== 'home') return;
    busy = true;
    setHomeButtonsLocked(true);
    flatMode = false;
    hideHomeUI();
    hideBars();
    dom.hint.textContent = '';
    writeActive = false;
    story = null;
    readLayout = null;
    readReported = false;

    // only a reload resumes the unfinished story; a fresh tab/click picks a new one,
    // so two tabs asking at the same time cannot land on the same story
    const current = (opts && opts.resume) ? await fetchCurrentStory(opts.storyId) : null;
    const data = current || await fetchRandomStory();
    if (!data || !data.story) {
      busy = false;
      mode = 'home';
      updateViewTargets(false);
      resetLeavesInstant();
      showHomeUI();
      showNoStory(data);
      return;
    }

    await openStoryData(data, opts);
    busy = false;
    if (mode === 'read') updateReadUI();
  }

  async function startReread() {
    if (busy || mode !== 'home') return;
    busy = true;
    setHomeButtonsLocked(true);
    flatMode = false;
    hideHomeUI();
    hideBars();
    dom.hint.textContent = '';
    writeActive = false;
    story = null;
    readLayout = null;
    readReported = false;

    const data = await fetchRereadStory();
    if (!data || !data.story) {
      busy = false;
      mode = 'home';
      updateViewTargets(false);
      resetLeavesInstant();
      showHomeUI();
      toast(data && data.reason === 'error' ? 'Could not reach the book just now.' : 'There are no old diaries to read again yet.');
      return;
    }

    await openStoryData(data, {});
    busy = false;
    if (mode === 'read') updateReadUI();
  }

  function visibleReadPages() {
    const t = leavesOutCount();
    const N = readLayout ? readLayout.totalPages : 0;
    const left = t > 0 ? 2 * t : null;
    const right = t < LEAF_COUNT ? 2 * t + 1 : null;
    const pagesOut = [];
    if (left && left <= N) pagesOut.push(left);
    if (right && right <= N) pagesOut.push(right);
    if (!pagesOut.length && N) pagesOut.push(N);
    return pagesOut;
  }

  function updateReadUI() {
    if (mode !== 'read' || !story || !readLayout) return;
    const N = readLayout.totalPages;
    const t = leavesOutCount();
    const vis = visibleReadPages();
    if (dom.pageLabel) {
      dom.pageLabel.textContent = vis.length > 1
        ? `Pages ${vis[0]}–${vis[vis.length - 1]} of ${N}`
        : `Page ${vis.length ? vis[0] : 1} of ${N}`;
    }
    if (dom.nextBtn) {
      const finish = t >= readLeavesNeeded;
      const span = dom.nextBtn.querySelector('span');
      if (span) span.textContent = finish ? 'Finish' : 'Next';
      dom.nextBtn.setAttribute('aria-label', finish ? 'Finish this diary' : 'Next page');
      dom.nextBtn.disabled = busy;
    }
    if (dom.prevBtn) dom.prevBtn.disabled = t <= 0 || busy;
    if (dom.reportBtn) dom.reportBtn.disabled = readReported;
    if (dom.flatReportBtn) {
      dom.flatReportBtn.disabled = readReported;
      dom.flatReportBtn.textContent = readReported ? 'Reported' : 'Report';
    }
    const firstVisible = vis.length ? vis[0] : 1;
    if (!readFinishSent) saveReadProgress(firstVisible);
  }

  async function readNext() {
    if (mode !== 'read' || !story || busy || modalOpen || flatMode) return;
    if (!allLeavesSettled()) return;
    const t = leavesOutCount();
    if (t < readLeavesNeeded) {
      const leaf = leaves.find((l) => l.target === 0 && l.index === t) || leaves[t];
      if (!leaf) return;
      await turnLeafForward(leaf.index);
      updateReadUI();
    } else {
      showEnding();
    }
  }

  async function readPrev() {
    if (mode !== 'read' || !story || busy || modalOpen || flatMode) return;
    if (!allLeavesSettled()) return;
    const t = leavesOutCount();
    if (t <= 0) return;
    await turnLeafBack(t - 1);
    updateReadUI();
  }

  function handlePageClick(side) {
    if (mode !== 'read' || !story || busy || modalOpen || flatMode) return;
    if (side === 'left') readPrev();
    else readNext();
  }

  function showEnding() {
    if (mode !== 'read' || !story || modalOpen) return;
    markStoryFinished();
    const name = story.title ? '“' + story.title + '”' : 'this page';
    openDialog({
      title: 'Read another diary?',
      paragraphs: [
        'You’ve reached the end of ' + name + '.',
        'Another stranger has left a page in the book — or you could leave one of your own.',
      ],
      actions: [{ label: 'Write yours', value: 'write' }, { label: 'Yes', value: 'yes', primary: true }],
    }).then((choice) => {
      if (choice === 'yes') readAnother();
      else if (choice === 'write') writeFromEnding();
    });
  }

  async function readAnother() {
    if (busy) return;
    busy = true;
    const prevSlot = currentShelfSlot;
    if (flatMode) { flatMode = false; dom.flatReader.hidden = true; }
    hideBars();
    await closeBookOnly();
    const data = await fetchRandomStory();
    if (!data || !data.story) {
      mode = 'home';
      busy = false;
      updateViewTargets(false);
      showHomeUI();
      showNoStory(data);
      return;
    }
    await openStoryData(data, { excludeSlot: prevSlot });
    busy = false;
    if (mode === 'read') updateReadUI();
  }

  async function writeFromEnding() {
    if (busy) return;
    busy = true;
    if (flatMode) { flatMode = false; dom.flatReader.hidden = true; }
    hideBars();
    await closeBookOnly();
    busy = false;
    mode = 'home';
    resetLeavesInstant();
    updateViewTargets(false);
    await startWrite();
  }

  /* ------------------------------------------------------------- flat mode */

  const FLAT_SIZES = [21, 24, 27, 31, 35];

  function ensureFlatSize() {
    if (flatSizeIndex >= 0) return;
    const raw = safeGet(STORE.flatSize);
    if (raw !== null && raw !== '') {
      const saved = Number(raw);
      if (Number.isFinite(saved) && saved >= 0 && saved < FLAT_SIZES.length) {
        flatSizeIndex = Math.floor(saved);
        return;
      }
    }
    flatSizeIndex = window.innerWidth < 700 ? 1 : 2;
  }

  function applyFlatSize() {
    ensureFlatSize();
    const sheet = dom.flatReader ? dom.flatReader.querySelector('.flat-sheet') : null;
    if (sheet) sheet.style.setProperty('--flat-size', FLAT_SIZES[flatSizeIndex] + 'px');
    if (dom.flatSmaller) dom.flatSmaller.disabled = flatSizeIndex <= 0;
    if (dom.flatLarger) dom.flatLarger.disabled = flatSizeIndex >= FLAT_SIZES.length - 1;
  }

  function adjustFlatSize(delta) {
    ensureFlatSize();
    const next = clamp(flatSizeIndex + delta, 0, FLAT_SIZES.length - 1);
    if (next === flatSizeIndex) return;
    flatSizeIndex = next;
    safeSet(STORE.flatSize, String(flatSizeIndex));
    applyFlatSize();
  }

  function renderFlatReader() {
    if (!story) return;
    ensureFlatSize();
    dom.flatMeta.textContent = '';
    if (story.title) dom.flatMeta.appendChild(el('h2', 'flat-title', story.title));
    const by = el('p', 'flat-byline');
    by.appendChild(el('span', '', 'by ' + (story.penName || DEFAULT_PEN)));
    const date = formatPageDate(story.createdAt || story.date);
    if (date) by.appendChild(el('span', 'flat-date', date));
    dom.flatMeta.appendChild(by);
    dom.flatText.textContent = '';
    const paras = String(story.story || '').replace(/\r\n?/g, '\n').split(/\n+/).map((s) => s.trim()).filter(Boolean);
    for (const para of paras) dom.flatText.appendChild(el('p', '', para));
    dom.flatReportBtn.disabled = readReported;
    dom.flatReportBtn.textContent = readReported ? 'Reported' : 'Report';
    applyFlatSize();
  }

  function prefersFlatReadingNow() {
    return window.innerWidth < 700 && window.innerHeight > window.innerWidth * 1.1;
  }

  function toggleFlat(open) {
    if (mode !== 'read' || !story) return;
    const want = !!open;
    if (want === flatMode) return;
    flatMode = want;
    if (flatMode) {
      renderFlatReader();
      dom.flatReader.hidden = false;
      dom.readBar.hidden = true;
      dom.backBtn.hidden = true;
      dom.homeActions.hidden = true;
      dom.writeBar.hidden = true;
      dom.crisisPanel.hidden = true;
      dom.flatReader.scrollTop = 0;
    } else {
      dom.flatReader.hidden = true;
      showReadUI();
      updateReadUI();
    }
  }

  function openReportDialog() {
    if (!story || modalOpen) return;
    if (readReported) { toast('You already flagged this page. Thank you.'); return; }
    const ta = el('textarea', 'dialog-report-input');
    ta.placeholder = 'What is wrong with this page? (optional)';
    ta.maxLength = 240;
    ta.setAttribute('aria-label', 'Reason for reporting this page');
    const storyId = story.id;
    openDialog({
      title: 'Report this page?',
      paragraphs: ['Reports go to a person who keeps the book. They are not shown to the writer.'],
      small: true,
      buildBody: (body) => { body.appendChild(ta); },
      actions: [{ label: 'Cancel', value: null }, { label: 'Send report', value: 'send', primary: true }],
    }).then(async (choice) => {
      if (choice !== 'send') return;
      const res = await apiFetch('/api/stories/' + encodeURIComponent(storyId) + '/report', {
        method: 'POST',
        body: JSON.stringify({ reason: ta.value || '' }),
      });
      if (res.ok) {
        readReported = true;
        updateReadUI();
        toast((res.data && res.data.message) || 'Thank you. A keeper will look at this page.');
      } else {
        openDialog({
          title: 'That didn’t send',
          paragraphs: [(res.data && res.data.error) || 'Could not send the report just now. Please try again.'],
          actions: [{ label: 'Close', value: null, primary: true }],
        });
      }
    });
  }

  /* =========================================================================
     CHROME / UI VISIBILITY
     ========================================================================= */

  function hideBars() {
    if (dom.homeActions) dom.homeActions.hidden = true;
    if (dom.readBar) dom.readBar.hidden = true;
    if (dom.writeBar) dom.writeBar.hidden = true;
    if (dom.backBtn) dom.backBtn.hidden = true;
    if (dom.crisisPanel) dom.crisisPanel.hidden = true;
  }

  function setHomeButtonsLocked(locked) {
    if (dom.writeBtn) dom.writeBtn.disabled = !!locked;
    if (dom.readBtn) dom.readBtn.disabled = !!locked;
  }

  function showHomeUI() {
    setHomeButtonsLocked(false);
    if (dom.homeActions) dom.homeActions.hidden = false;
    if (dom.readBar) dom.readBar.hidden = true;
    if (dom.writeBar) dom.writeBar.hidden = true;
    if (dom.backBtn) dom.backBtn.hidden = true;
    if (dom.flatReader) dom.flatReader.hidden = true;
    if (dom.crisisPanel) dom.crisisPanel.hidden = true;
    if (dom.hint) dom.hint.textContent = '';
  }

  function hideHomeUI() {
    if (dom.homeActions) dom.homeActions.hidden = true;
  }

  function showReadUI() {
    if (dom.homeActions) dom.homeActions.hidden = true;
    if (dom.writeBar) dom.writeBar.hidden = true;
    if (dom.flatReader) dom.flatReader.hidden = !flatMode;
    if (dom.backBtn) dom.backBtn.hidden = flatMode;
    if (dom.readBar) dom.readBar.hidden = flatMode;
    if (dom.crisisPanel) dom.crisisPanel.hidden = true;
    if (dom.hint) dom.hint.textContent = '';
    updateReadUI();
  }

  function hideReadUI() {
    if (dom.readBar) dom.readBar.hidden = true;
    if (dom.backBtn) dom.backBtn.hidden = true;
  }

  function showWriteUI() {
    if (dom.homeActions) dom.homeActions.hidden = true;
    if (dom.readBar) dom.readBar.hidden = true;
    if (dom.flatReader) dom.flatReader.hidden = true;
    if (dom.backBtn) dom.backBtn.hidden = false;
    if (dom.writeBar) dom.writeBar.hidden = false;
    if (dom.crisisPanel) dom.crisisPanel.hidden = !crisisVisible;
    if (dom.hint) dom.hint.textContent = '';
  }

  function hideWriteUI() {
    if (dom.writeBar) dom.writeBar.hidden = true;
    if (dom.backBtn) dom.backBtn.hidden = true;
    if (dom.crisisPanel) dom.crisisPanel.hidden = true;
  }

  /* =========================================================================
     UI BINDINGS
     ========================================================================= */

  function bindUIEvents() {
    if (dom.writeBtn) dom.writeBtn.addEventListener('click', () => {
      if (soundOn) ensureAudio();
      if (!busy && mode === 'home') startWrite();
    });
    if (dom.readBtn) dom.readBtn.addEventListener('click', () => {
      if (soundOn) ensureAudio();
      if (!busy && mode === 'home') startRead();
    });
    if (dom.backBtn) dom.backBtn.addEventListener('click', () => { closeToHome(); });
    if (dom.muteBtn) dom.muteBtn.addEventListener('click', toggleSound);

    if (dom.prevBtn) dom.prevBtn.addEventListener('click', () => { if (soundOn) ensureAudio(); readPrev(); });
    if (dom.nextBtn) dom.nextBtn.addEventListener('click', () => { if (soundOn) ensureAudio(); readNext(); });
    if (dom.flatBtn) dom.flatBtn.addEventListener('click', () => toggleFlat(true));
    if (dom.reportBtn) dom.reportBtn.addEventListener('click', openReportDialog);

    if (dom.flatBackBtn) dom.flatBackBtn.addEventListener('click', () => toggleFlat(false));
    if (dom.flatSmaller) dom.flatSmaller.addEventListener('click', () => adjustFlatSize(-1));
    if (dom.flatLarger) dom.flatLarger.addEventListener('click', () => adjustFlatSize(1));
    if (dom.flatReportBtn) dom.flatReportBtn.addEventListener('click', openReportDialog);
    if (dom.flatReader) {
      dom.flatReader.addEventListener('scroll', () => {
        if (!flatMode || mode !== 'read' || !story || !readLayout || readFinishSent) return;
        window.clearTimeout(flatProgressTimer);
        flatProgressTimer = window.setTimeout(() => {
          if (!flatMode || mode !== 'read' || !readLayout) return;
          const N = Math.max(1, readLayout.totalPages);
          const max = Math.max(0, dom.flatReader.scrollHeight - dom.flatReader.clientHeight);
          const ratio = max > 0 ? clamp(dom.flatReader.scrollTop / max, 0, 1) : 0;
          const page = clamp(1 + Math.round(ratio * (N - 1)), 1, N);
          saveReadProgress(page);
        }, 260);
      }, { passive: true });
    }
    if (dom.flatNextBtn) dom.flatNextBtn.addEventListener('click', () => {
      if (mode === 'read' && story) showEnding();
    });
    if (dom.flatWriteBtn) dom.flatWriteBtn.addEventListener('click', () => { writeFromEnding(); });

    if (dom.titleInput) {
      dom.titleInput.addEventListener('input', () => onWriteInput('title'));
      dom.titleInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); dom.penInput.focus(); }
      });
    }
    if (dom.penInput) {
      dom.penInput.addEventListener('input', () => onWriteInput('pen'));
      dom.penInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); focusStoryInput(true); }
      });
    }
    if (dom.storyInput) {
      dom.storyInput.addEventListener('input', () => onWriteInput('story'));
      dom.storyInput.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' || e.key === 'Delete') noteBackspace();
      });
      dom.storyInput.addEventListener('focus', () => {
        writeInputFocused = true;
        lastRevealPaintAt = 0;
        if (mode === 'write' && writeActive) paintWriteFaces();
      });
      dom.storyInput.addEventListener('blur', () => {
        writeInputFocused = false;
        if (mode === 'write' && writeActive) paintWriteFaces();
      });
    }
    if (dom.inkChips) {
      dom.inkChips.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.ink-chip')) e.preventDefault();
      });
      dom.inkChips.addEventListener('click', (e) => {
        const chip = e.target.closest('.ink-chip');
        if (chip) setInk(chip.dataset.mood);
      });
    }
    if (dom.submitBtn) dom.submitBtn.addEventListener('click', () => {
      if (soundOn) ensureAudio();
      handleSubmitClick();
    });
    if (dom.clearDraftBtn) dom.clearDraftBtn.addEventListener('click', clearDraftAction);

    window.addEventListener('pagehide', () => {
      if (mode === 'write') saveDraftNow();
      rememberResumeOnReload();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && mode === 'write') saveDraftNow();
    });
  }

  /* =========================================================================
     LOOP
     ========================================================================= */

  function animate(now) {
    requestAnimationFrame(animate);
    const t = now / 1000;
    const dt = Math.min(0.05, Math.max(0.0005, t - lastTime));
    lastTime = t;
    elapsed += dt;
    frameCount++;

    const visualMode = (flight && flight.active) ? 'flying' : mode;
    if (document.body.dataset.mode !== visualMode) document.body.dataset.mode = visualMode;
    if (shelfGroup) shelfGroup.visible = ((visualMode === 'home' || visualMode === 'flying' || visualMode === 'leaving') && shelfFade > 0.01);

    const reduced = reducedMotionNow();
    if (reduced) {
      if (!cover.manual) { cover.p = cover.target; cover.v = 0; }
      for (const l of leaves) {
        if (!l.manual) { l.p = l.target; l.v = 0; l.twistTarget = 0; }
      }
    }

    updateFlight(dt);
    updateDust(dt);
    updateCover(dt);
    updateLeaves(dt);
    updateStacks();
    updateCamera(dt, false);
    if (typeof updatePen === 'function') updatePen(dt);

    if (scene.userData.contactShadow) {
      const s = scene.userData.contactShadow;
      s.position.x += ((0.5 * COVER_W * (1 - smoothstep(0, 1, clamp(cover.p, 0, 1)))) - s.position.x) * Math.min(1, dt * 5);
    }
    renderer.render(scene, camera);
  }

  /* =========================================================================
     BOOT
     ========================================================================= */

  async function loadFonts() {
    if (!document.fonts || !document.fonts.load) return;
    try {
      await Promise.all([
        document.fonts.load('600 86px "Cormorant Garamond"'),
        document.fonts.load('italic 600 52px "Cormorant Garamond"'),
        document.fonts.load('italic 500 40px "Cormorant Garamond"'),
        document.fonts.load('600 36px "Caveat"'),
        document.fonts.load('500 36px "Caveat"'),
        document.fonts.load('500 40px "Kalam"'),
        document.fonts.load('700 40px "Kalam"'),
        document.fonts.load('600 22px "Instrument Sans"'),
      ]);
    } catch (err) { /* fallbacks are fine */ }
  }

  async function boot() {
    try {
      await loadFonts();
      initRenderer();
      initSound();
      renderCrisisList();
      initInkChips();
      bindUIEvents();
      initMutedState();
      mode = 'home';
      document.body.dataset.mode = 'home';
      showHomeUI();
      updateViewTargets(true);
      updateCamera(0, true);
      requestAnimationFrame(animate);
      window.setTimeout(() => {
        showLoader(true);
        window.__bkReady = true;
        maybeAutoResume();
      }, 80);
    } catch (err) {
      console.error(err);
      if (dom.loader) dom.loader.innerHTML = '<p>the book would not open in this browser.</p>';
    }
  }

  function initMutedState() {
    if (dom.flatReportBtn) dom.flatReportBtn.disabled = false;
    setSoundUI();
  }

  window.BK = {
    state() {
      return {
        mode, busy, flatMode, dialogOpen: !!(dom.dialog && dom.dialog.open),
        coverP: cover.p, coverTarget: cover.target,
        leaves: leaves.map((l) => ({ p: l.p, target: l.target, v: l.v })),
        pageFaces: pages.length,
        readPages: readLayout ? readLayout.totalPages : 0,
        readLeavesNeeded,
        readSavedPage,
        readFinishSent,
        readResumePage,
        writePages: writePagesCount,
        writeFont: writeLayout ? writeLayout.fontPx : 0,
        story: story ? { id: story.id, title: story.title, penName: story.penName, mood: story.mood } : null,
        seen: getSeen(),
        activeElement: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : '',
        frames: frameCount,
        env: !!scene.environment,
        writeState: { title: writeState.title, penName: writeState.penName, storyLength: writeState.story.length, mood: writeState.mood },
      };
    },
    faces: () => pages,
    leaves: () => leaves,
    cover: () => cover,
    camera: () => camera,
    sceneObj: () => scene,
    flightInfo: () => {
      if (!flight) return null;
      return { active: !!flight.active, phase: flight.phase, t: flight.t, duration: flight.duration, slot: flight.slot, variant: flight.variant };
    },
    penInfo: () => {
      if (!penGroup || !penState) return null;
      return {
        visible: penGroup.visible,
        x: penState.pos.x, y: penState.pos.y, z: penState.pos.z,
        target: { x: penState.target.x, y: penState.target.y, z: penState.target.z },
        allowed: penAllowed(),
        reveal: { visible: writeReveal.visible, total: writeReveal.total, wet: writeReveal.wet.size },
        page: penState.targetPage,
      };
    },
    shelfBooks: () => shelfBooks.map((b) => ({ index: b.index, row: b.row, clean: b.clean, x: b.x, y: b.baseY + b.height / 2 })),
    currentShelfSlot: () => currentShelfSlot,
    paginate(meta) {
      const l = buildStoryLayout(meta || {});
      return {
        fontPx: l.fontPx, lineH: l.lineH, total: l.totalPages,
        firstCap: l.firstCap, restCap: l.restCap, titleFont: l.titleFont,
        pageLineCounts: l.pages.map((p) => p.lines.length),
        pages: l.pages.map((p) => p.lines),
      };
    },
    startRead: (opts) => startRead(opts || {}),
    startWrite: () => startWrite(),
    closeToHome: () => closeToHome(),
    readNext: () => readNext(),
    readPrev: () => readPrev(),
    toggleFlat,
    openReport: () => openReportDialog(),
    handleSubmit: () => handleSubmitClick(),
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
