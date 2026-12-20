/**
 * Vynk — Monochrome LED Dot-Matrix Hands Canvas Engine (Zero Dependencies)
 *
 * Real-time scanline LED halftone renderer:
 * - Loads local `/assets/hands-sheet.webp` (100% offline, CSP `'self'` safe)
 * - Pre-downscales 4 hand pose tiles (LA, RA pointing; LB, RB open) at 420px width
 * - Counter-phase 20s drift, breathing scale & gentle roll across two offscreen luminance fields
 * - Row-streaked glitch-dissolve front with sparkle flicker + 7Hz random LED scanline shifts
 * - 5-level quantized dot radii (`[0, .26, .52, .78, 1]`, pinpoint `.38R` highlights)
 * - Automatic theme ink switching (`#0d0d0d` on `#f7f7f5` light; `#ecece8` on `#0b0b0a` dark)
 * - Automatically pauses `requestAnimationFrame` while the vault is unlocked (zero idle CPU)
 */
(function (root) {
  const SHEET_URL = 'assets/hands-sheet.webp';
  const SHEET_ORIG_W = 2688;
  const SHEET_ORIG_H = 1520;
  const TILE_WIDTH = 420;
  const LOOP_SECONDS = 20;
  const TAU = Math.PI * 2;
  const LEVELS = [0, 0.26, 0.52, 0.78, 1];

  const SRC_RECTS = {
    LA: [0.00, 0.06, 0.47, 0.40],
    RA: [0.53, 0.06, 0.47, 0.40],
    LB: [0.00, 0.55, 0.47, 0.40],
    RB: [0.53, 0.55, 0.47, 0.40]
  };

  function clamp(x, lo, hi) {
    return x < lo ? lo : (x > hi ? hi : x);
  }

  function fract(x) {
    return x - Math.floor(x);
  }

  function hash(a, b) {
    return fract(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);
  }

  function smooth(a, b, x) {
    const u = clamp((x - a) / (b - a), 0, 1);
    return u * u * (3 - 2 * u);
  }

  function mixAt(t, on, off, dur) {
    return smooth(on, on + dur, t) * (1 - smooth(off, off + dur, t));
  }

  function quantizeLevel(v) {
    for (let k = LEVELS.length - 1; k >= 1; k--) {
      if (v >= LEVELS[k] - 0.13) return LEVELS[k];
    }
    return 0;
  }

  // Fallback procedural silhouette tiles if opened via `file://` without the local server
  function buildFallbackTiles() {
    const th = Math.round(TILE_WIDTH * (0.40 * SHEET_ORIG_H) / (0.47 * SHEET_ORIG_W));
    const makeTile = (isLeft, isOpen) => {
      const c = document.createElement('canvas');
      c.width = TILE_WIDTH;
      c.height = th;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, TILE_WIDTH, th);
      g.save();
      if (!isLeft) {
        g.translate(TILE_WIDTH, 0);
        g.scale(-1, 1);
      }
      const grad = g.createLinearGradient(0, th * 0.25, TILE_WIDTH * 0.92, th * 0.72);
      grad.addColorStop(0, '#3a3a3a');
      grad.addColorStop(0.65, '#525252');
      grad.addColorStop(1, '#787878');
      g.fillStyle = grad;
      // Forearm + palm
      g.beginPath();
      g.moveTo(0, th * 0.34);
      g.quadraticCurveTo(TILE_WIDTH * 0.42, th * 0.36, TILE_WIDTH * 0.64, th * 0.33);
      g.quadraticCurveTo(TILE_WIDTH * 0.76, th * 0.48, TILE_WIDTH * 0.62, th * 0.67);
      g.quadraticCurveTo(TILE_WIDTH * 0.36, th * 0.64, 0, th * 0.62);
      g.closePath();
      g.fill();
      // Reaching fingers
      const angles = isOpen ? [-0.28, -0.1, 0.06, 0.22] : [-0.04, 0.14, 0.26, 0.36];
      const lengths = isOpen ? [0.30, 0.33, 0.30, 0.23] : [0.34, 0.16, 0.14, 0.12];
      angles.forEach((ang, idx) => {
        g.save();
        g.translate(TILE_WIDTH * 0.60, th * (0.38 + idx * 0.07));
        g.rotate(ang);
        g.beginPath();
        g.roundRect(0, -th * 0.042, TILE_WIDTH * lengths[idx], th * 0.084, th * 0.04);
        g.fill();
        g.restore();
      });
      g.restore();
      return c;
    };
    return {
      LA: makeTile(true, false),
      RA: makeTile(false, false),
      LB: makeTile(true, true),
      RB: makeTile(false, true)
    };
  }

  function sliceSheetIntoTiles(img) {
    const tiles = {};
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    Object.entries(SRC_RECTS).forEach(([name, [rx, ry, rw, rh]]) => {
      const sx = rx * sw;
      const sy = ry * sh;
      const sWidth = rw * sw;
      const sHeight = rh * sh;
      const tw = TILE_WIDTH;
      const th = Math.max(1, Math.round(tw * (sHeight / sWidth)));
      const c = document.createElement('canvas');
      c.width = tw;
      c.height = th;
      const tctx = c.getContext('2d');
      tctx.fillStyle = '#ffffff';
      tctx.fillRect(0, 0, tw, th);
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, tw, th);

      // Feather top & bottom tile edges to white so rotated/drifting tiles never show hard crop lines
      const topFade = tctx.createLinearGradient(0, 0, 0, th * 0.11);
      topFade.addColorStop(0, 'rgba(255,255,255,1)');
      topFade.addColorStop(1, 'rgba(255,255,255,0)');
      tctx.fillStyle = topFade;
      tctx.fillRect(0, 0, tw, th * 0.11);

      const btmFade = tctx.createLinearGradient(0, th * 0.78, 0, th);
      btmFade.addColorStop(0, 'rgba(255,255,255,0)');
      btmFade.addColorStop(1, 'rgba(255,255,255,1)');
      tctx.fillStyle = btmFade;
      tctx.fillRect(0, th * 0.78, tw, th * 0.22);

      tiles[name] = c;
    });
    return tiles;
  }

  function initDotMatrixHero() {
    const canvas = document.getElementById('dots');
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');

    const fA = document.createElement('canvas');
    const fB = document.createElement('canvas');
    const ctxA = fA.getContext('2d', { willReadFrequently: true });
    const ctxB = fB.getContext('2d', { willReadFrequently: true });

    let tiles = null;
    let W = 0;
    let H = 0;
    let DPR = 1;
    let step = 7;
    let rowStep = 14.35;
    let cols = 1;
    let rows = 1;
    let R = 3.2;
    let seeds = new Float32Array(1);
    let rowShifts = new Int8Array(1);

    let rafId = null;
    let running = false;
    let t0 = performance.now();
    let dotColor = '#0d0d0d';

    function syncDotColorFromTheme() {
      const theme = document.documentElement.getAttribute('data-theme');
      dotColor = theme === 'dark' ? '#ecece8' : '#0d0d0d';
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      W = Math.max(320, rect.width || window.innerWidth || 1280);
      H = Math.max(320, rect.height || window.innerHeight || 800);
      DPR = Math.min(2, window.devicePixelRatio || 1);

      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);

      step = Math.max(5, W / 205);
      rowStep = step * 2.05;
      cols = Math.max(2, Math.ceil(W / step));
      rows = Math.max(2, Math.ceil(H / rowStep));
      R = step * 0.46;

      fA.width = cols;
      fA.height = rows;
      fB.width = cols;
      fB.height = rows;

      seeds = new Float32Array(cols * rows);
      for (let j = 0; j < rows; j++) {
        const rowBias = 0.45 * hash(j * 3.1, 7.7);
        const base = j * cols;
        for (let i = 0; i < cols; i++) {
          seeds[base + i] = 0.55 * hash(i, j) + rowBias;
        }
      }
      rowShifts = new Int8Array(rows);
    }

    function drawHandIntoField(fCtx, tile, isLeft, a, hw, hh, cy) {
      const ph = isLeft ? 0 : Math.PI;
      const reach = (0.035 * Math.sin(a + ph) + 0.012 * Math.sin(2 * a + 1.3 + ph)) * W;
      const scale = 1 + 0.07 * Math.sin(a + 0.9 + ph);
      const rot = (isLeft ? 1 : -1) * 0.045 * Math.sin(a + 2.1 + ph);
      const x = isLeft ? (reach - W * 0.045) : (W - hw + W * 0.045 - reach);
      const pivotX = isLeft ? 0 : W;

      fCtx.save();
      fCtx.setTransform(cols / W, 0, 0, rows / H, 0, 0);
      fCtx.translate(pivotX, cy);
      fCtx.rotate(rot);
      fCtx.scale(scale, scale);
      fCtx.translate(-pivotX, -cy);
      fCtx.drawImage(tile, x, cy - hh / 2, hw, hh);
      fCtx.restore();
    }

    function render(rawTimeSec) {
      if (!W || !H) resize();
      if (!tiles) return;

      const t = ((rawTimeSec % LOOP_SECONDS) + LOOP_SECONDS) % LOOP_SECONDS;
      const a = (TAU * t) / LOOP_SECONDS;
      const portrait = H > W;
      const hw = W * (portrait ? 0.66 : 0.53);
      const hh = hw * (0.40 * SHEET_ORIG_H) / (0.47 * SHEET_ORIG_W);
      const cy = H * (portrait ? 0.66 : 0.54);

      // Clear both offscreen luminance fields to pure white
      ctxA.setTransform(1, 0, 0, 1, 0, 0);
      ctxA.fillStyle = '#ffffff';
      ctxA.fillRect(0, 0, cols, rows);
      ctxA.imageSmoothingEnabled = true;
      ctxA.imageSmoothingQuality = 'high';

      ctxB.setTransform(1, 0, 0, 1, 0, 0);
      ctxB.fillStyle = '#ffffff';
      ctxB.fillRect(0, 0, cols, rows);
      ctxB.imageSmoothingEnabled = true;
      ctxB.imageSmoothingQuality = 'high';

      // Draw Pose A (pointing) and Pose B (open)
      drawHandIntoField(ctxA, tiles.LA, true, a, hw, hh, cy);
      drawHandIntoField(ctxA, tiles.RA, false, a, hw, hh, cy);
      drawHandIntoField(ctxB, tiles.LB, true, a, hw, hh, cy);
      drawHandIntoField(ctxB, tiles.RB, false, a, hw, hh, cy);

      const dataA = ctxA.getImageData(0, 0, cols, rows).data;
      const dataB = ctxB.getImageData(0, 0, cols, rows).data;

      const mL = mixAt(t, 6.2, 14.6, 1.6);
      const mR = mixAt(t, 2.4, 10.4, 1.6);
      const switchActiveL = mL > 0.001 && mL < 0.999;
      const switchActiveR = mR > 0.001 && mR < 0.999;
      const halfCols = cols * 0.5;
      const tick = Math.floor(t * 7);

      for (let j = 0; j < rows; j++) {
        rowShifts[j] = hash(j, tick) > 0.965
          ? Math.round((hash(tick, j) - 0.5) * 8)
          : 0;
      }

      const quietHalfW = portrait ? 0.44 : 0.20;
      const quietCenterY = portrait ? 0.33 : 0.385;
      const quietHalfH = 0.085;

      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = dotColor;
      ctx.beginPath();

      for (let j = 0; j < rows; j++) {
        const py = (j + 0.5) * rowStep;
        const normY = py / H;
        // Downward atmospheric dot dissolve + subtle top margin fade
        const verticalEnvelope = smooth(0.06, 0.16, normY) * (1 - smooth(0.55, 0.85, normY));
        if (verticalEnvelope <= 0.01) continue;

        const ey = (normY - quietCenterY) / quietHalfH;
        const shift = rowShifts[j];
        const rowBase = j * cols;

        for (let i = 0; i < cols; i++) {
          const isLeftHalf = i < halfCols;
          const m = isLeftHalf ? mL : mR;
          const switchActive = isLeftHalf ? switchActiveL : switchActiveR;

          const si = clamp(i - shift, 0, cols - 1);
          const k = rowBase + si;
          const seed = seeds[k];
          const pixIdx = k * 4;
          const lum = (seed < m ? dataB[pixIdx] : dataA[pixIdx]) / 255;
          if (lum >= 0.84) continue; // fast skip on pure white background

          let v = clamp((1 - lum - 0.16) / 0.42, 0, 1) * verticalEnvelope;

          if (switchActive) {
            const dist = Math.abs(seed - m);
            if (dist < 0.12) {
              v *= dist / 0.12;
              if (hash(i + tick, j) <= 0.4) v *= 0.3;
            }
          }

          // Shimmer, centre fingertip gap & copy/form quiet zone
          v *= 0.86 + 0.14 * Math.sin(t * 3.2 + seed * 40);
          const cx = Math.abs((i + 0.5) / cols - 0.5);
          v *= smooth(0.035, 0.11, cx);

          const ex = cx / quietHalfW;
          v *= smooth(0.85, 1.25, Math.hypot(ex, ey));

          const level = quantizeLevel(v);
          if (level === 0) continue;

          const rad = level === 0.26 ? R * 0.38 : R * level;
          const px = (i + 0.5) * step;
          ctx.moveTo(px + rad, py);
          ctx.arc(px, py, rad, 0, TAU);
        }
      }

      ctx.fill();
    }

    function frame(now) {
      if (!running) return;
      render((now - t0) / 1000);
      rafId = requestAnimationFrame(frame);
    }

    function start() {
      syncDotColorFromTheme();
      if (running) return;
      running = true;
      t0 = performance.now();
      rafId = requestAnimationFrame(frame);
    }

    function stop() {
      running = false;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function setTheme() {
      syncDotColorFromTheme();
      if (tiles && !running) {
        render(0);
      }
    }

    window.addEventListener('resize', () => {
      resize();
      if (tiles && running) render((performance.now() - t0) / 1000);
    }, { passive: true });

    const img = new Image();
    img.onload = () => {
      tiles = sliceSheetIntoTiles(img);
      resize();
      if (running) render((performance.now() - t0) / 1000);
    };
    img.onerror = () => {
      tiles = buildFallbackTiles();
      resize();
      if (running) render((performance.now() - t0) / 1000);
    };
    img.src = SHEET_URL;

    // Deterministic time hook from prompt Section 4.7
    root.__render = (sec) => {
      syncDotColorFromTheme();
      if (!tiles) tiles = buildFallbackTiles();
      render(sec);
    };

    const overlay = document.getElementById('authOverlay');
    if (!overlay || !overlay.classList.contains('hidden')) {
      start();
    }

    return { start, stop, setTheme, render: root.__render };
  }

  root.addEventListener('DOMContentLoaded', () => {
    root.vynkDotMatrix = initDotMatrixHero();
  });
})(typeof window !== 'undefined' ? window : globalThis);
