/* Planetarium: drawing, camera, time, and the tour and info panels. */
(function () {
  'use strict';
  const A = Astro, C = Catalog, T = Tour, RAD = A.RAD, DEG = A.DEG;
  const $ = id => document.getElementById(id);
  const MIN = 60000, HOUR = 3600000;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const Q = new URLSearchParams(location.search);            // ?at=2026-12-27T20:00:00Z pins "now" (for testing)
  const nowMs = () => Q.get('at') ? Date.parse(Q.get('at')) : Date.now();
  /* #embed (or ?embed=1): shown inside another app (the Zmanim luach), which supplies the place: first in the address
     after #place=, then by message whenever its own place changes. The place button is hidden. */
  let EMBED = Q.get('embed') === '1' || /(^#|&)embed(&|$)/.test(location.hash);     // also switched on by the first place message from the app around it
  function cleanPlace(p) { return p && isFinite(p.lat) && isFinite(p.lon) && Math.abs(p.lat) <= 90 ? { name: String(p.name || 'My place').slice(0, 80), lat: +p.lat, lon: +p.lon, tz: typeof p.tz === 'string' ? p.tz : null, h12: typeof p.h12 === 'boolean' ? p.h12 : undefined } : null; }
  function placeFromHash() { try { const m = /[#&]place=([^&]+)/.exec(location.hash); return m ? cleanPlace(JSON.parse(decodeURIComponent(m[1]))) : null; } catch (e) { return null; } }
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const PLACES = [
    ['Israel', [['Jerusalem', 31.778, 35.235], ['Tel Aviv', 32.085, 34.782], ['Haifa', 32.794, 34.990], ["Be'er Sheva", 31.252, 34.791],
      ['Beit Shemesh', 31.747, 34.988], ["Ra'anana", 32.184, 34.871], ['Tzfat', 32.965, 35.496], ['Eilat', 29.558, 34.952]], 'Asia/Jerusalem'],
    ['Elsewhere', [['New York', 40.713, -74.006, 'America/New_York'], ['Miami', 25.762, -80.192, 'America/New_York'], ['Chicago', 41.878, -87.630, 'America/Chicago'],
      ['Los Angeles', 34.052, -118.244, 'America/Los_Angeles'], ['Toronto', 43.653, -79.383, 'America/Toronto'], ['London', 51.507, -0.128, 'Europe/London'],
      ['Paris', 48.857, 2.352, 'Europe/Paris'], ['Johannesburg', -26.204, 28.047, 'Africa/Johannesburg'], ['Melbourne', -37.814, 144.963, 'Australia/Melbourne'],
      ['Sydney', -33.869, 151.209, 'Australia/Sydney'], ['Buenos Aires', -34.604, -58.382, 'America/Argentina/Buenos_Aires'], ['Tokyo', 35.677, 139.650, 'Asia/Tokyo']]]
  ];
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  };

  const state = {
    loc: { name: 'Jerusalem', lat: 31.778, lon: 35.235, tz: 'Asia/Jerusalem' },
    day: null, night: null, plan: null, t: 0, live: false, playing: false, mode: 'night', anchor: null,
    cam: { az: 180, alt: 38, fov: 110, roll: 0 },
    layers: { lines: true, names: true, mw: true, red: false },
    tour: false, stop: -1, sel: null, compass: false, h12: false
  };

  /* ---------- time in the chosen place ---------- */
  let fHM, fParts, fDay, fDayY, fShort;
  function setTz() {
    const mk = tz => {
      fHM = state.h12 ? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: tz })
        : new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz });
      fParts = new Intl.DateTimeFormat('en-US', { hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', timeZone: tz });
      fDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz });
      fDayY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz });
      fShort = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: tz });
    };
    try { mk(state.loc.tz || undefined); } catch (e) { mk(undefined); }
  }
  const hm = ms => fHM.format(ms);
  function parts(ms) { const o = {}; for (const p of fParts.formatToParts(ms)) if (p.type !== 'literal') o[p.type] = +p.value; return o; }
  function tzOffset(ms) { const p = parts(ms); return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(ms / 1000) * 1000; }
  function localNoon(d) { const g = Date.UTC(d.y, d.m - 1, d.d, 12); return g - tzOffset(g); }
  function dayOf(ms) { const p = parts(ms); return { y: p.year, m: p.month, d: p.day }; }
  function shiftDay(d, n) { const x = new Date(Date.UTC(d.y, d.m - 1, d.d + n)); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; }
  const sameDay = (a, b) => a && b && a.y === b.y && a.m === b.m && a.d === b.d;
  function tonightDay() { // before sunrise, "tonight" is still the night that began yesterday evening
    const now = nowMs(), today = dayOf(now), y = shiftDay(today, -1);
    return now < A.night(localNoon(y), state.loc.lat, state.loc.lon).sunrise ? y : today;
  }

  /* ---------- canvas and projection ---------- */
  const canvas = $('sky'), ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1, S = 1, cx = 0, cy = 0, sz = 1, insetB = 0, insetL = 0, insetBT = 0, insetLT = 0;
  const V = new Float64Array(9);
  let px = 0, py = 0, pk = 0, cur = null, scheduled = false, anim = null, lastTick = 0, glide = null, chaseT = null;
  let picks = [], labels = [], boxes = [], hits = [];

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    sz = clamp(Math.sqrt(W * H) / 820, 0.85, 1.35);
    measureInsets(true); request();
  }
  function measureInsets(snap) {
    const sheet = $('sheet'), dock = $('dock'), wide = W >= 760;
    if (!sheet.hidden) { insetLT = wide ? 440 : 0; insetBT = wide ? 0 : sheet.offsetHeight; }
    else { insetLT = 0; insetBT = dock.hidden ? 0 : dock.offsetHeight * 0.7; }
    if (snap || reduceMotion) { insetB = insetBT; insetL = insetLT; }
  }
  function setView() {
    const az = state.cam.az * RAD, alt = state.cam.alt * RAD, sa = Math.sin(az), ca = Math.cos(az), sl = Math.sin(alt), cl = Math.cos(alt);
    V[0] = -sa; V[1] = ca; V[2] = 0;                 // right
    V[3] = -sl * ca; V[4] = -sl * sa; V[5] = cl;     // up
    V[6] = cl * ca; V[7] = cl * sa; V[8] = sl;       // forward
    S = (Math.sqrt(W * H) / 2) / Math.tan(state.cam.fov * RAD / 4);
    cx = insetL + (W - insetL) / 2; cy = (H - insetB) / 2 + (W < 760 ? 18 : 0);
  }
  function projH(hx, hy, hz, far) { // (north, east, up) -> screen; false when behind the viewer
    const z = V[6] * hx + V[7] * hy + V[8] * hz;
    if (z < (far ? -0.99995 : -0.94)) return false;
    pk = S / (1 + z); px = cx + (V[0] * hx + V[1] * hy + V[2] * hz) * pk; py = cy - (V[3] * hx + V[4] * hy + V[5] * hz) * pk;
    return true;
  }
  const toH = v => A.mulV(cur.f.star, v);
  function projJ(v) { const h = toH(v); return h[2] > -0.02 && projH(h[0], h[1], h[2]); }
  const dirH = (az, alt) => [Math.cos(alt * RAD) * Math.cos(az * RAD), Math.cos(alt * RAD) * Math.sin(az * RAD), Math.sin(alt * RAD)];
  function screenDir(h, toward) { // angle on screen from h toward another direction
    const d = h[0] * toward[0] + h[1] * toward[1] + h[2] * toward[2];
    const w = [h[0] + 0.02 * (toward[0] - d * h[0]), h[1] + 0.02 * (toward[1] - d * h[1]), h[2] + 0.02 * (toward[2] - d * h[2])];
    if (!projH(h[0], h[1], h[2])) return 0;
    const x0 = px, y0 = py; projH(w[0], w[1], w[2], true);
    return Math.atan2(py - y0, px - x0);
  }
  function capCircle(rho) { // screen circle of the points `rho` degrees from the zenith
    const d = 90 - state.cam.alt, a = Math.tan((d - rho) / 2 * RAD), b = Math.tan((d + rho) / 2 * RAD);
    return { y: cy - S * (a + b) / 2, r: S * Math.abs(b - a) / 2 };
  }

  /* ---------- colours and sprites ---------- */
  const rgb = (c, a) => a == null ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  function ramp(keys, x) {
    if (x <= keys[0][0]) return keys[0].slice(1);
    for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) {
      const t = (x - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]);
      return keys[i].slice(1).map((v, j) => Array.isArray(v) ? mix(keys[i - 1][j + 1], v, t) : lerp(keys[i - 1][j + 1], v, t));
    }
    return keys[keys.length - 1].slice(1);
  }
  const SKY = [[-18, [3, 5, 12], [8, 13, 28]], [-12, [5, 9, 24], [18, 28, 60]], [-6, [13, 26, 62], [72, 78, 116]], [-1, [36, 70, 132], [214, 150, 110]], [6, [52, 112, 196], [170, 204, 236]], [25, [46, 112, 210], [150, 196, 240]]];
  const BVK = [[-0.3, [162, 190, 255]], [0, [202, 216, 255]], [0.3, [240, 240, 255]], [0.6, [255, 246, 228]], [0.9, [255, 226, 186]], [1.3, [255, 200, 140]], [1.7, [255, 172, 110]], [2.2, [255, 150, 90]]];
  const NB = 14, starCol = [], starGlow = [];
  function sprite(color) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, rgb(color, 0.9)); gr.addColorStop(0.18, rgb(color, 0.35)); gr.addColorStop(0.5, rgb(color, 0.08)); gr.addColorStop(1, rgb(color, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c;
  }
  for (let i = 0; i < NB; i++) { const col = ramp(BVK, -0.3 + 2.3 * i / (NB - 1))[0]; starCol.push(rgb(col)); starGlow.push(sprite(col)); }
  const bucket = new Uint8Array(C.n);
  for (let i = 0; i < C.n; i++) bucket[i] = clamp(Math.round((C.BV[i] + 0.3) / 2.3 * (NB - 1)), 0, NB - 1);
  const mwSprite = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(176,196,255,1)'); gr.addColorStop(0.5, 'rgba(176,196,255,.42)'); gr.addColorStop(1, 'rgba(176,196,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c;
  })();
  const planetGlow = {};
  A.PLANETS.forEach(p => { const m = /#(..)(..)(..)/.exec(p.color); planetGlow[p.key] = sprite([parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]); });
  const extinction = up => { const X = 1 / (up + 0.025 * Math.exp(-11 * up)); return Math.min(8, 0.2 * (X - 1)); };
  const hill = az => 0.25 + 0.5 * Math.pow(Math.sin((az * 2 + 20) * RAD), 2) + 0.3 * (Math.sin(az * 5 * RAD) + 1) / 2 + 0.15 * (Math.sin((az * 13 + 50) * RAD) + 1) / 2;
  const cssVars = getComputedStyle(document.documentElement);          // the canvas uses the page's own two typefaces
  const F_BODY = cssVars.getPropertyValue('--body').trim() || 'sans-serif', F_DISP = cssVars.getPropertyValue('--display').trim() || 'serif';

  /* ---------- drawing ---------- */
  function draw() {
    const { lat, lon } = state.loc;
    const gf = glide ? glideFrame() : null;
    const key = `${gf ? gf.t + '/' + gf.lst : state.t}/${lat}/${lon}`;       // where things are changes with the time and place, not with the view
    if (!cur || cur.key !== key) { const f = gf ? A.frame(gf.t, lat, lon, gf.lst) : A.frame(state.t, lat, lon); cur = { f, b: A.bodies(f), key }; }
    const { f, b } = cur;
    insetB = lerp(insetB, insetBT, 0.22); insetL = lerp(insetL, insetLT, 0.22);
    if (Math.abs(insetB - insetBT) < 0.5) insetB = insetBT; else request();
    if (Math.abs(insetL - insetLT) < 0.5) insetL = insetLT; else request();
    setView();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    picks = []; labels = []; boxes = []; hits = [];
    const roll = state.compass ? state.cam.roll : 0, far = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy));
    const X0 = roll ? cx - far : 0, X1 = roll ? cx + far : W, Y0 = roll ? cy - far : 0, Y1 = roll ? cy + far : H;   // what may be on screen once turned
    if (roll) { ctx.translate(cx, cy); ctx.rotate(roll); ctx.translate(-cx, -cy); }
    const stop = state.tour ? plan().stops[state.stop] : null;
    const forced = new Set(stop ? stop.labels : []), hiCons = new Set(stop ? stop.cons : state.sel && state.sel.con ? [state.sel.con] : []);

    const sunAlt = b.sun.alt, moonUp = b.moon.alt > 0 ? clamp(b.moon.alt / 15, 0, 1) * b.moon.lit : 0;
    const dark = clamp((-sunAlt - 5) / 9, 0, 1);                       // 0 in daylight .. 1 at night
    const [zen, hor] = ramp(SKY, sunAlt);
    const hc = capCircle(90), ic = capCircle(52);
    const sky = ctx.createRadialGradient(cx, hc.y, hc.r, cx, ic.y, ic.r);
    sky.addColorStop(0, rgb(mix(hor, [70, 86, 130], moonUp * dark * 0.25))); sky.addColorStop(0.3, rgb(mix(hor, zen, 0.6))); sky.addColorStop(1, rgb(mix(zen, [20, 28, 52], moonUp * dark * 0.5)));
    ctx.fillStyle = sky; ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
    if (sunAlt > -16 && sunAlt < 14 && projH(b.sun.h[0], b.sun.h[1], b.sun.h[2])) {     // twilight glow around the Sun
      const a = sunAlt < 0 ? clamp((sunAlt + 16) / 13, 0, 1) * 0.62 : 0.62 * clamp(1 - sunAlt / 14, 0, 1);
      const R = pk * 0.95, g = ctx.createRadialGradient(px, py, 0, px, py, R);
      g.addColorStop(0, `rgba(255,170,90,${a})`); g.addColorStop(0.4, `rgba(240,120,90,${a * 0.4})`); g.addColorStop(1, 'rgba(200,100,120,0)');
      ctx.fillStyle = g; ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
    }

    // limiting magnitude: fainter stars appear as you zoom in, fewer in twilight and moonlight
    const tw = clamp((sunAlt + 18) / 18, 0, 1);
    const lim = 5.6 + clamp((100 - state.cam.fov) / 80, 0, 1) * 0.7 - 9 * Math.pow(tw, 1.5) - (sunAlt > 0 ? 3 : 0) - 0.9 * moonUp;
    const corner = far;
    const zmin = Math.cos(Math.min(2 * Math.atan(corner / S) + 0.08, 2.75));
    const m = A.mulM(Array.from(V), f.star), U0 = f.star[6], U1 = f.star[7], U2 = f.star[8];

    // Milky Way
    if (state.layers.mw && dark > 0.4) {
      const k0 = 0.0046 * (dark - 0.4) / 0.6 * (1 - 0.65 * moonUp);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < C.mwN; i++) {
        const x = C.MW[i * 4], y = C.MW[i * 4 + 1], z = C.MW[i * 4 + 2];
        const up = U0 * x + U1 * y + U2 * z; if (up < -0.06) continue;
        const vz = m[6] * x + m[7] * y + m[8] * z; if (vz < zmin - 0.1) continue;
        const k = S / (1 + vz), R = 0.105 * k, sx = cx + (m[0] * x + m[1] * y + m[2] * z) * k, sy = cy - (m[3] * x + m[4] * y + m[5] * z) * k;
        if (sx < X0 - R || sx > X1 + R || sy < Y0 - R || sy > Y1 + R) continue;
        ctx.globalAlpha = C.MW[i * 4 + 3] * k0 * clamp(up * 6 + 0.3, 0.3, 1);
        ctx.drawImage(mwSprite, sx - R, sy - R, 2 * R, 2 * R);
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }

    // constellation figures
    if ((state.layers.lines || hiCons.size) && dark > 0.15) {
      const stroke = (list, style, width) => {
        ctx.beginPath();
        for (const c of list) for (const seg of c.lines) {
          let pen = false;
          for (const v of seg) {
            const vz = m[6] * v[0] + m[7] * v[1] + m[8] * v[2];
            if (vz < -0.35) { pen = false; continue; }
            const k = S / (1 + vz), sx = cx + (m[0] * v[0] + m[1] * v[1] + m[2] * v[2]) * k, sy = cy - (m[3] * v[0] + m[4] * v[1] + m[5] * v[2]) * k;
            if (pen) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
            pen = true;
          }
        }
        ctx.strokeStyle = style; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.stroke();
      };
      if (state.layers.lines) stroke(C.cons.filter(c => !hiCons.has(c.id)), `rgba(132,160,232,${0.26 * dark})`, 1);
      if (hiCons.size) stroke(C.cons.filter(c => hiCons.has(c.id)), `rgba(240,196,106,${0.7 * dark})`, 1.4);
    }
    if (stop && stop.path) {       // pointer lines of the current tour stop
      ctx.beginPath();
      for (const seg of stop.path) { let pen = false; for (const v of seg) { if (!projJ(v)) { pen = false; continue; } if (pen) ctx.lineTo(px, py); else ctx.moveTo(px, py); pen = true; } }
      ctx.strokeStyle = 'rgba(240,196,106,.85)'; ctx.lineWidth = 1.6; ctx.setLineDash([7, 6]); ctx.stroke(); ctx.setLineDash([]);
    }

    // stars
    const nameLim = state.cam.fov >= 95 ? 1.3 : state.cam.fov >= 60 ? 2.0 : state.cam.fov >= 35 ? 2.7 : 4.6;
    for (let i = 0; i < C.n; i++) {
      const mag = C.MAG[i]; if (mag > lim) break;
      const x = C.X[i], y = C.Y[i], z = C.Z[i];
      const up = U0 * x + U1 * y + U2 * z; if (up < 0.004) continue;
      const vz = m[6] * x + m[7] * y + m[8] * z; if (vz < zmin) continue;
      const k = S / (1 + vz), sx = cx + (m[0] * x + m[1] * y + m[2] * z) * k; if (sx < X0 - 12 || sx > X1 + 12) continue;
      const sy = cy - (m[3] * x + m[4] * y + m[5] * z) * k; if (sy < Y0 - 12 || sy > Y1 + 12) continue;
      const d = lim - mag - extinction(up); if (d <= 0) continue;
      const r = 0.55 + 0.74 * Math.pow(d, 0.92) * sz, bk = bucket[i];
      ctx.globalAlpha = Math.min(1, 0.4 + d * 0.6); ctx.fillStyle = starCol[bk];
      if (r < 1.05) ctx.fillRect(sx - r, sy - r, 2 * r, 2 * r);
      else { ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.2832); ctx.fill(); }
      if (d > 2.4) { const g = r * 4.8; ctx.globalAlpha = 0.55; ctx.drawImage(starGlow[bk], sx - g, sy - g, 2 * g, 2 * g); }
      const nm = C.names[i];
      const pick = nm || C.bayer[i] ? { x: sx, y: sy, r: r + 4, kind: 'star', i } : null;
      if (pick) picks.push(pick);
      if (nm && (forced.has(nm) || (state.layers.names && mag <= nameLim)))
        labels.push({ pick, text: nm, x: sx + r + 5, y: sy, font: `400 13px ${F_BODY}`, color: forced.has(nm) ? '#f0c46a' : `rgba(214,224,246,${0.55 + 0.4 * clamp(d / 5, 0, 1)})`, pri: forced.has(nm) ? 0 : 2 + mag / 10, force: forced.has(nm) });
    }
    ctx.globalAlpha = 1;

    // clusters, nebulae and galaxies, drawn with the classic atlas symbols
    if (dark > 0.5) for (const o of C.DSO) {
      const isT = stop && stop.ref && stop.ref.vec === o.vec;
      if (o.type === 'point' || !(o.mag < 4.4 || state.cam.fov < 75 || isT)) continue;
      if (!projJ(o.vec)) continue;
      const r = Math.max(5, o.size / 2 * RAD * pk);
      ctx.strokeStyle = `rgba(160,190,255,${isT ? 0.9 : 0.5})`; ctx.lineWidth = 1; ctx.beginPath();
      if (o.type === 'galaxy') ctx.ellipse(px, py, r, r * 0.5, -0.6, 0, 6.2832);
      else if (o.type === 'nebula') ctx.rect(px - r * 0.8, py - r * 0.8, r * 1.6, r * 1.6);
      else ctx.arc(px, py, r, 0, 6.2832);
      if (o.type === 'cluster') ctx.setLineDash([3, 3]);
      ctx.stroke(); ctx.setLineDash([]);
      if (o.type === 'globular') { ctx.beginPath(); ctx.moveTo(px - r, py); ctx.lineTo(px + r, py); ctx.moveTo(px, py - r); ctx.lineTo(px, py + r); ctx.stroke(); }
      const pick = { x: px, y: py, r: r + 4, kind: 'dso', o }; picks.push(pick);
      if (state.layers.names && (state.cam.fov < 70 || o.mag < 3.6 || isT)) labels.push({ pick, text: o.name, x: px + r + 5, y: py, font: `italic 400 13px ${F_BODY}`, color: 'rgba(170,196,255,.85)', pri: isT ? 0 : 4 });
    }

    // planets
    for (const p of b.planets) {
      if (p.h[2] < 0.004 || !projH(p.h[0], p.h[1], p.h[2])) continue;
      const me = p.mag + extinction(p.h[2]);
      if (me > lim + 1.8 || (p.mag > 5 && state.cam.fov > 60)) continue;
      const r = clamp(1.0 + 0.74 * Math.pow(Math.max(0.3, 5.8 - me), 0.92) * sz, 2.6, 8.5), g = r * 5;
      ctx.globalAlpha = 0.6; ctx.drawImage(planetGlow[p.key], px - g, py - g, 2 * g, 2 * g); ctx.globalAlpha = 1;
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(px, py, r, 0, 6.2832); ctx.fill();
      if (p.key === 'saturn' && r > 2.4) { ctx.strokeStyle = 'rgba(243,223,166,.8)'; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.ellipse(px, py, r * 2.1, r * 0.55, -0.4, 0, 6.2832); ctx.stroke(); }
      const pick = { x: px, y: py, r: r + 8, kind: 'planet', key: p.key }; picks.push(pick);
      labels.push({ pick, text: p.name, x: px + r + 7, y: py, font: `700 14px ${F_BODY}`, color: '#ffffff', pri: 1, force: true });
    }

    // Moon and Sun
    const pole = [Math.cos(lat * RAD), 0, Math.sin(lat * RAD)];
    if (b.moon.h[2] > -0.02 && projH(b.moon.h[0], b.moon.h[1], b.moon.h[2])) {
      const mx = px, my = py, R = Math.max(10 * sz, 0.259 * RAD * pk), lit = b.moon.lit;
      const chi = screenDir(b.moon.h, b.sun.h), north = screenDir(b.moon.h, pole);
      const GR = R * (3 + 6 * lit), gl = ctx.createRadialGradient(mx, my, R * 0.9, mx, my, GR);
      gl.addColorStop(0, `rgba(206,220,255,${0.30 * lit * (0.3 + 0.7 * dark)})`); gl.addColorStop(1, 'rgba(206,220,255,0)');
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(mx, my, GR, 0, 6.2832); ctx.fill();
      ctx.save(); ctx.translate(mx, my);
      ctx.fillStyle = rgb(mix([20, 25, 37], zen, 1 - dark)); ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.2832); ctx.fill();
      ctx.rotate(chi); ctx.beginPath(); ctx.arc(0, 0, R, -Math.PI / 2, Math.PI / 2);
      ctx.ellipse(0, 0, Math.max(0.01, Math.abs(R * (1 - 2 * lit))), R, 0, Math.PI / 2, lit < 0.5 ? -Math.PI / 2 : 1.5 * Math.PI, lit < 0.5);
      ctx.closePath(); ctx.clip();
      ctx.fillStyle = '#ece8dc'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      if (R > 12) { // the "seas", placed with lunar north toward celestial north
        ctx.rotate(-chi + north + Math.PI / 2); ctx.fillStyle = 'rgba(70,78,100,.38)';
        for (const s of [[-0.30, -0.45, 0.30, 0.26], [0.22, -0.38, 0.19, 0.19], [0.42, -0.10, 0.22, 0.2], [0.72, -0.28, 0.10, 0.13], [0.66, 0.12, 0.13, 0.17], [0.45, 0.30, 0.09, 0.1], [-0.60, -0.08, 0.26, 0.38], [-0.18, 0.40, 0.21, 0.17], [-0.52, 0.42, 0.10, 0.11], [0.0, -0.78, 0.42, 0.06]]) {
          ctx.beginPath(); ctx.ellipse(s[0] * R, s[1] * R, s[2] * R, s[3] * R, 0, 0, 6.2832); ctx.fill();
        }
      }
      ctx.restore();
      const pick = { x: mx, y: my, r: R + 8, kind: 'moon' }; picks.push(pick);
      labels.push({ pick, text: 'Moon', x: mx + R + 7, y: my, font: `700 14px ${F_BODY}`, color: '#ffffff', pri: 1, force: true });
    }
    if (b.sun.h[2] > -0.02 && projH(b.sun.h[0], b.sun.h[1], b.sun.h[2])) {
      const R = Math.max(11 * sz, 0.266 * RAD * pk), g = ctx.createRadialGradient(px, py, R * 0.5, px, py, R * 7);
      g.addColorStop(0, 'rgba(255,250,225,1)'); g.addColorStop(0.14, 'rgba(255,238,180,.9)'); g.addColorStop(0.2, 'rgba(255,220,150,.35)'); g.addColorStop(1, 'rgba(255,220,150,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, R * 7, 0, 6.2832); ctx.fill();
      const pick = { x: px, y: py, r: R + 8, kind: 'sun' }; picks.push(pick);
      labels.push({ pick, text: 'Sun', x: px + R + 8, y: py, font: `700 14px ${F_BODY}`, color: '#ffffff', pri: 1, force: true });
    }

    // constellation names in spaced capitals
    if (state.layers.names && dark > 0.3) {
      const maxRank = state.cam.fov > 100 ? 1 : state.cam.fov > 62 ? 2 : 3;
      for (const c of C.cons) {
        const hi = hiCons.has(c.id);
        if ((c.rank > maxRank && !hi) || !projJ(c.at)) continue;
        labels.push({ pick: { x: px, y: py, r: 0, kind: 'con', c }, text: c.name.toUpperCase(), x: px, y: py, font: `400 ${hi ? 13 : 11.5}px ${F_DISP}`, color: hi ? 'rgba(240,196,106,.95)' : 'rgba(150,176,236,.62)', pri: hi ? 0.5 : 5 + c.rank, center: true, spacing: '0.2em' });
      }
    }

    // ground with a low line of hills, then compass points
    ctx.beginPath(); ctx.rect(X0 - 4, Y0 - 4, X1 - X0 + 8, Y1 - Y0 + 8);
    for (let az = 0; az < 360; az += 2) { const h = dirH(az, hill(az)); projH(h[0], h[1], h[2], true); if (az) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
    ctx.closePath();
    ctx.fillStyle = rgb(ramp([[-12, [5, 7, 11]], [-2, [14, 18, 24]], [10, [34, 44, 40]]], sunAlt)[0]); ctx.fill('evenodd');
    ctx.strokeStyle = `rgba(140,165,230,${0.16 + 0.1 * (1 - dark)})`; ctx.lineWidth = 1; ctx.stroke();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].forEach((t, i) => {
      const h = dirH(i * 45, 0); if (!projH(h[0], h[1], h[2])) return;
      const x = px, y = py, main = i % 2 === 0; const d = dirH(i * 45, -4); projH(d[0], d[1], d[2], true);
      const L = Math.hypot(px - x, py - y) || 1, off = main ? 22 : 18, tx = x + (px - x) / L * off, ty = y + (py - y) / L * off;
      if (tx < X0 + 10 || tx > X1 - 10 || ty > Y1 - 6) return;
      setSpacing('0px'); ctx.font = main ? `400 18px ${F_DISP}` : `400 12px ${F_DISP}`;
      ctx.fillStyle = main ? '#f0c46a' : 'rgba(169,178,200,.8)'; ctx.fillText(t, tx, ty);
      boxes.push([tx - 14, ty - 11, 28, 22]);
    });

    // labels, most important first, skipping any that would collide
    labels.sort((a, c) => a.pri - c.pri);
    for (const l of labels) {
      ctx.font = l.font; setSpacing(l.spacing || '0px');
      const w = ctx.measureText(l.text).width, x = l.center ? l.x - w / 2 : l.x; let y = l.y;
      if (x > X1 || x + w < X0 || y < Y0 - 12 || y > Y1 + 12) continue;          // nowhere near the screen
      if (x + w > X1 - 2 && !l.force) continue;
      let hit = false;
      // a constellation's name may slide a little down or up to find room, so it stays there to be tapped
      for (const dy of l.center ? [0, 20, -20, 40] : [0]) {
        hit = false; y = l.y + dy;
        if (!l.force) for (const bx of boxes) if (x < bx[0] + bx[2] && x + w > bx[0] && y - 8 < bx[1] + bx[3] && y + 8 > bx[1]) { hit = true; break; }
        if (!hit) break;
      }
      if (hit) continue;
      boxes.push([x - 4, y - 9, w + 8, 18]);
      if (l.pick) hits.push([x - 8, y - 15, w + 16, 30, l.pick]);
      ctx.textAlign = 'left'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(4,6,12,.7)'; ctx.strokeText(l.text, x, y);
      ctx.fillStyle = l.color; ctx.fillText(l.text, x, y);
    }

    // gold reticle on the tour target, or a ring on whatever was tapped
    const mark = stop ? (stop.noRing ? null : stop.ringRef || stop.ref) : state.sel && state.sel.ref;
    const aim = stop ? stop.ref : mark;
    if (mark) {
      const h = refH(mark);
      if (h && projH(h[0], h[1], h[2])) {
        const r = Math.max(stop ? 22 : 16, (stop ? stop.ring : 0.6) * RAD * pk);
        ctx.strokeStyle = stop ? '#f0c46a' : 'rgba(255,255,255,.85)'; ctx.lineWidth = stop ? 2 : 1.5;
        for (let q = 0; q < 4; q++) { ctx.beginPath(); ctx.arc(px, py, r, q * Math.PI / 2 + 0.3, (q + 1) * Math.PI / 2 - 0.3); ctx.stroke(); }
        if (stop) for (let q = 0; q < 4; q++) { const a = q * Math.PI / 2; ctx.beginPath(); ctx.moveTo(px + Math.cos(a) * (r + 3), py + Math.sin(a) * (r + 3)); ctx.lineTo(px + Math.cos(a) * (r + 11), py + Math.sin(a) * (r + 11)); ctx.stroke(); }
      }
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    if (aim && (state.compass || !anim)) { // arrow at the screen edge when the target is out of view
      const h = refH(aim);
      if (h) {
        const vx = V[0] * h[0] + V[1] * h[1] + V[2] * h[2], vy = V[3] * h[0] + V[4] * h[1] + V[5] * h[2];
        let on = projH(h[0], h[1], h[2]);
        if (on) { const tx = cx + (px - cx) * cr - (py - cy) * sr, ty = cy + (px - cx) * sr + (py - cy) * cr; on = tx > 24 && tx < W - 24 && ty > 70 && ty < H - insetB - 16; }
        if (!on) {
          const ang = Math.atan2(-vy, vx) + roll, top = 96, bot = H - insetB - 34, mx = (insetL + W) / 2, my = (top + bot) / 2;
          const sc = Math.min((W - 30 - mx) / Math.abs(Math.cos(ang) || 1e-6), (bot - my) / Math.abs(Math.sin(ang) || 1e-6));
          const ax = mx + Math.cos(ang) * sc, ay = my + Math.sin(ang) * sc;
          ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang); ctx.fillStyle = '#f0c46a';
          ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-3, 0); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill(); ctx.restore();
        }
      }
    }
    if (state.compass) {           // crosshair on the centre of the view
      ctx.strokeStyle = '#f0c46a'; ctx.lineWidth = 1.5; ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(cx + dx * 9, cy + dy * 9); ctx.lineTo(cx + dx * 26, cy + dy * 26); }
      ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, 2, 0, 6.2832); ctx.fillStyle = '#f0c46a'; ctx.fill();
      updateAim();
    }
    ctx.textAlign = 'left';
    const word = state.mode === 'year' ? `${hm(state.t)} · ${skyWord()}` : skyWord();
    if ($('phase').textContent !== word) $('phase').textContent = word;
  }
  const setSpacing = v => { if ('letterSpacing' in ctx) ctx.letterSpacing = v; };
  function refH(ref) { // current (north, east, up) direction of a tour target or a tapped object
    if (!ref || !cur) return null;
    if (ref.vec) return toH(ref.vec);
    if (ref.body === 'moon') return cur.b.moon.h;
    if (ref.body === 'sun') return cur.b.sun.h;
    const p = cur.b.planets.find(q => q.key === ref.body); return p ? p.h : null;
  }

  /* ---------- animation loop ---------- */
  function request() { if (!scheduled) { scheduled = true; requestAnimationFrame(tick); } }
  function tick(now) {
    scheduled = false;
    const dt = Math.min(100, now - (lastTick || now)); lastTick = now;
    if (anim) {
      const u = clamp((now - anim.t0) / anim.dur, 0, 1), e = ease(u), c = state.cam;
      if (!state.compass) { c.az = A.mod(anim.from.az + anim.daz * e, 360); c.alt = lerp(anim.from.alt, anim.to.alt, e); c.fov = lerp(anim.from.fov, anim.to.fov, e); }
      if (anim.to.t != null) state.t = lerp(anim.from.t, anim.to.t, e);
      if (u >= 1) anim = null;
      syncClock(); request();
    } else if (glide) {
      stepGlide(dt);
    } else if (chaseT != null) {                               // the sky eases after the time slider instead of snapping
      state.t += (chaseT - state.t) * (1 - Math.exp(-dt / 150));
      if (Math.abs(chaseT - state.t) < 20000) { state.t = chaseT; chaseT = null; } else request();
    } else if (state.playing) {
      const max = sliderMax();
      state.t += dt * 720;
      if (state.t >= max) { state.t = max; state.playing = false; }
      syncClock(); request();
    }
    if (state.compass) stepAim(dt);
    draw();
    if (!anim && !state.playing && !glide && chaseT == null && !aimMoving) lastTick = 0;
  }
  function homeAlt(bottom) { // camera altitude that rests the horizon just above the bottom panel
    const c = (H - bottom) / 2 + (W < 760 ? 18 : 0);
    return clamp(2 * Math.atan((H - bottom - 44 - c) / S) * DEG, 22, 62);
  }
  function flyTo(to, dur) {
    const c = state.cam;
    if (reduceMotion || dur === 0) { if (!state.compass) { c.az = to.az; c.alt = to.alt; c.fov = to.fov; } if (to.t != null) state.t = to.t; anim = null; syncClock(); request(); return; }
    anim = { t0: performance.now(), dur, from: { az: c.az, alt: c.alt, fov: c.fov, t: state.t }, to, daz: A.mod(to.az - c.az + 180, 360) - 180 };
    request();
  }

  /* ---------- time controls: through one night, or night by night through a year ---------- */
  const sliderMin = () => state.night.sunset - 40 * MIN, sliderMax = () => state.night.sunrise + 40 * MIN;
  const nightStart = n => (n.dusk || n.sunset + 50 * MIN) + 20 * MIN;            // same moment the tour opens at
  const dayDiff = (a, b) => Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86400000);
  const YEAR = 364;
  function plan() {
    if (!state.plan) state.plan = T.build({ night: state.night, lat: state.loc.lat, lon: state.loc.lon, fmt: hm });
    return state.plan;
  }
  let planTimer = 0;
  function schedulePlan() { // the tour is rebuilt a moment after the date settles, so sliding through the year stays smooth
    clearTimeout(planTimer);
    planTimer = setTimeout(() => { const st = plan().stops; $('tourMeta').textContent = `${st.length - 2} sights, from ${hm(st[0].t)} to ${hm(st[st.length - 1].t)}`; }, 240);
  }
  function dateText(day) { return (day.y === tonightDay().y ? fDay : fDayY).format(localNoon(day)); }
  function skyWord() {
    if (!cur) return '';
    const s = cur.b.sun.alt;
    if (s > -0.8) return 'Daylight';
    if (s > -12) return state.t < state.night.mid ? 'Dusk' : 'Dawn';
    return cur.b.moon.alt > 2 && cur.b.moon.lit > 0.25 ? 'Moonlit night' : 'Dark sky';
  }
  function syncClock() {
    const s = $('time'), year = state.mode === 'year';
    $('clock').textContent = year ? fShort.format(localNoon(state.day)) : hm(chaseT != null ? chaseT : state.t);
    if (!(glide && glide.drag) && chaseT == null) s.value = year ? dayDiff(state.day, state.anchor) : Math.round((clamp(state.t, sliderMin(), sliderMax()) - sliderMin()) / MIN);
    $('nowBtn').setAttribute('aria-pressed', !year && state.live);
    $('playBtn').setAttribute('aria-pressed', state.playing);
    $('playIcon').setAttribute('d', state.playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z');
  }
  function renderSlider() {
    const s = $('time'), ticks = $('ticks'), year = state.mode === 'year'; ticks.textContent = '';
    const tick = (frac, text) => { const el = document.createElement('span'); el.style.left = (frac * 100).toFixed(2) + '%'; el.textContent = text; ticks.append(el); };
    if (year) {
      s.max = YEAR; const stops = []; let band = 0, from = 0;
      for (let i = 0; i <= YEAR; i++) {
        const d = shiftDay(state.anchor, i);
        if (d.d === 1 || i === YEAR) {
          const col = band++ % 2 ? '#1c2850' : '#0e1530'; stops.push(`${col} ${(from / YEAR * 100).toFixed(2)}%`, `${col} ${(i / YEAR * 100).toFixed(2)}%`); from = i;
          if (d.d === 1 && i < YEAR - 6) tick(i / YEAR, 'JFMAMJJASOND'[d.m - 1]);
        }
      }
      s.style.setProperty('--track', `linear-gradient(90deg,${stops.join(',')})`);
      s.setAttribute('aria-label', 'Night of the year'); $('playBtn').setAttribute('aria-label', 'Play through the year');
    } else {
      const n = state.night, span = sliderMax() - sliderMin(); s.max = Math.round(span / MIN);
      const pct = t => (clamp((t - sliderMin()) / span, 0, 1) * 100).toFixed(1) + '%';
      const dusk = n.dusk || n.sunset + 60 * MIN, dawn = n.dawn || n.sunrise - 60 * MIN, dk = n.dark || dusk, lt = n.light || dawn;
      s.style.setProperty('--track', `linear-gradient(90deg,#7fb0e6 0%,#f2a35e ${pct(n.sunset)},#3a4f93 ${pct(dusk)},#0b1026 ${pct(dk)},#0b1026 ${pct(lt)},#3a4f93 ${pct(dawn)},#f2a35e ${pct(n.sunrise)},#7fb0e6 100%)`);
      const p0 = parts(sliderMin()); let t = sliderMin() + (60 - p0.minute) % 60 * MIN - p0.second * 1000;
      for (; t <= sliderMax(); t += HOUR) { const h = parts(t).hour % 24; if (h % 3 === 0) tick((t - sliderMin()) / span, state.h12 ? (h % 12 || 12) + (h < 12 ? 'a' : 'p') : String(h).padStart(2, '0')); }
      s.setAttribute('aria-label', 'Time of night'); $('playBtn').setAttribute('aria-label', 'Play through the night');
    }
    $('modeNight').setAttribute('aria-pressed', !year); $('modeYear').setAttribute('aria-pressed', year);
    $('nowBtn').textContent = year ? 'Tonight' : 'Now';
  }
  /* keep: falsy = open on this evening (or right now, if it is tonight and already dark);
     'offset' = the same length of time after sunset as before; true = leave the clock alone. */
  function setDay(day, keep) {
    const { lat, lon } = state.loc, off = state.night ? state.t - state.night.sunset : 0, anchor0 = state.anchor;
    glide = null; chaseT = null;
    state.day = day; state.night = A.night(localNoon(day), lat, lon); state.plan = null;
    const n = state.night, tonight = tonightDay(), isTonight = sameDay(day, tonight), fromTonight = dayDiff(day, tonight);
    if (keep === 'offset') { state.t = clamp(n.sunset + off, sliderMin(), sliderMax()); state.live = false; }
    else if (!keep) {
      const now = nowMs();
      if (isTonight && now >= n.sunset + 25 * MIN && now <= n.sunrise - 25 * MIN) { state.t = now; state.live = true; }
      else { state.t = nightStart(n); state.live = false; }
    }
    if (fromTonight >= 0 && fromTonight <= YEAR) state.anchor = tonight;                       // the year slider runs from tonight...
    else if (!state.anchor || dayDiff(day, state.anchor) < 0 || dayDiff(day, state.anchor) > YEAR) state.anchor = day; // ...or from a far-off date you picked
    if (!sameDay(anchor0, state.anchor)) nightCache.clear();
    renderSlider(); labelDay(); syncClock(); request();
  }
  function labelDay() {
    const day = state.day, isTonight = sameDay(day, tonightDay());
    $('dateLabel').textContent = dateText(day);
    $('datePick').value = `${day.y}-${String(day.m).padStart(2, '0')}-${String(day.d).padStart(2, '0')}`;
    $('heading').textContent = isTonight ? "Tonight's sky" : 'Sky on ' + dateText(day);
    $('tourLabel').textContent = isTonight ? "Start tonight's tour" : "Start this night's tour";
    schedulePlan();
  }

  /* Gliding from night to night. Each night is shown the same length of time after its sunset. Between two
     nights the positions of the Moon and planets follow the real time in between, while the turn of the sky
     is blended from one evening to the next, so the stars drift about a degree a day instead of wheeling
     through a whole rotation. */
  const nightCache = new Map();
  function nightAt(i) {
    let n = nightCache.get(i);
    if (!n) { n = A.night(localNoon(shiftDay(state.anchor, i)), state.loc.lat, state.loc.lon); nightCache.set(i, n); }
    return n;
  }
  const timeAt = (i, off) => { const n = nightAt(i); return clamp(n.sunset + off, n.sunset - 40 * MIN, n.sunrise + 40 * MIN); };
  function glideFrame() {
    const i = Math.floor(glide.pos), f = glide.pos - i;
    if (f < 1e-6 || i >= YEAR) return null;
    const ta = timeAt(i, glide.off), tb = timeAt(i + 1, glide.off), la = A.lstAt(ta, state.loc.lon), lb = A.lstAt(tb, state.loc.lon);
    return { t: lerp(ta, tb, f), lst: A.mod(la + (A.mod(lb - la + 180, 360) - 180) * f, 360) };
  }
  function glideTo(target, drag) {
    const idx = dayDiff(state.day, state.anchor); chaseT = null; anim = null;
    if (!glide) glide = { pos: idx, target: idx, off: state.t - state.night.sunset };
    glide.target = clamp(target, 0, YEAR); glide.drag = !!drag; request();
  }
  function stepGlide(dt) {
    const g = glide, playing = state.playing && state.mode === 'year';
    if (playing) { g.target = Math.min(YEAR, g.target + dt * 0.008); g.pos = g.target; if (g.target >= YEAR) state.playing = false; }   // eight nights a second
    else { g.pos += (g.target - g.pos) * (reduceMotion ? 1 : 1 - Math.exp(-dt / 150)); if (Math.abs(g.target - g.pos) < 0.003) g.pos = g.target; }
    const idx = clamp(Math.round(g.pos), 0, YEAR);
    if (idx !== dayDiff(state.day, state.anchor)) {            // crossed into another night: move the labels along
      state.day = shiftDay(state.anchor, idx); state.night = nightAt(idx); state.t = timeAt(idx, g.off); state.plan = null; state.live = false;
      if (state.mode === 'night') renderSlider();
      labelDay();
    }
    if (!state.playing && g.pos === g.target && g.pos === Math.round(g.pos)) glide = null; else request();
    syncClock();
  }
  function setMode(mode) { state.mode = mode; state.playing = false; glide = null; chaseT = null; renderSlider(); syncClock(); requestAnimationFrame(() => { measureInsets(); request(); }); }
  function setLoc(loc, keep) {
    if (typeof loc.h12 === 'boolean') state.h12 = loc.h12;
    state.loc = loc; setTz(); document.body.classList.toggle('h12', state.h12); if (!EMBED) store.set('sky.loc', loc);
    $('locName').textContent = loc.name;
    if (state.tour) endTour();
    state.night = null; state.anchor = null; state.playing = false; nightCache.clear();
    setDay(keep && state.day ? state.day : tonightDay(), keep);
    if (!keep) { setView(); flyTo({ az: loc.lat >= 0 ? 180 : 0, alt: homeAlt($('dock').offsetHeight), fov: state.cam.fov }, 0); }
  }
  $('time').addEventListener('input', e => {
    state.playing = false; anim = null; state.live = false;
    if (state.mode === 'year') glideTo(+e.target.value, true);
    else { glide = null; chaseT = sliderMin() + e.target.value * MIN; if (reduceMotion) { state.t = chaseT; chaseT = null; } syncClock(); request(); }
  });
  $('time').addEventListener('change', () => { if (glide) glide.drag = false; });
  $('playBtn').addEventListener('click', () => {
    state.playing = !state.playing; state.live = false;
    chaseT = null;
    if (state.mode === 'year') {
      if (state.playing) { glideTo(dayDiff(state.day, state.anchor)); if (glide.target >= YEAR) setDay(state.anchor, 'offset'), state.playing = true, glideTo(0); glide.pos = glide.target; }
      else if (glide) glide.target = Math.round(glide.pos);                  // settle on a whole night
    } else if (state.playing) { glide = null; if (state.t >= sliderMax() - MIN) state.t = sliderMin(); }
    syncClock(); request();
  });
  $('nowBtn').addEventListener('click', () => {
    state.playing = false;
    if (state.mode === 'year') { state.night = null; setDay(tonightDay()); return; }
    if (!sameDay(state.day, tonightDay())) setDay(tonightDay(), true);
    state.t = nowMs(); state.live = true; syncClock(); request();
  });
  $('modeNight').addEventListener('click', () => setMode('night'));
  $('modeYear').addEventListener('click', () => setMode('year'));
  const stepDay = n => {
    if (state.tour) endTour(); state.playing = false;
    const to = (glide ? glide.target : dayDiff(state.day, state.anchor)) + n;
    if (to >= 0 && to <= YEAR) glideTo(to); else setDay(shiftDay(state.day, n), 'offset');
  };
  $('prevDay').addEventListener('click', () => stepDay(-1));
  $('nextDay').addEventListener('click', () => stepDay(1));
  $('datePick').addEventListener('change', e => {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(e.target.value); if (!m) return;
    if (state.tour) endTour(); state.playing = false; setDay({ y: +m[1], m: +m[2], d: +m[3] }, 'offset');
  });
  setInterval(() => { if (state.live && !anim && !state.playing) { state.t = nowMs(); syncClock(); request(); } }, 20000);

  /* ---------- tour ---------- */
  const sheet = $('sheet'), dock = $('dock');
  function showSheet(on) { sheet.hidden = !on; dock.hidden = on; requestAnimationFrame(() => { measureInsets(); request(); }); }
  function startTour(at) { glide = null; chaseT = null; state.tour = true; state.sel = null; state.live = false; state.playing = false; goStop(at || 0); }
  function endTour() { anim = null; state.tour = false; state.stop = -1; showSheet(false); syncClock(); request(); }
  function goStop(i) {
    const stops = plan().stops; i = clamp(i, 0, stops.length - 1);
    state.stop = i; const s = stops[i];
    $('sheetStep').style.textTransform = ''; $('sheetStep').textContent = s.kind === 'intro' ? 'Welcome' : s.kind === 'outro' ? 'The end' : `Stop ${i} of ${stops.length - 2}`;
    $('sheetWhen').textContent = `${hm(s.t)} · ${s.label}`;
    $('sheetTitle').textContent = s.title;
    $('sheetWhere').textContent = s.where ? (s.kind === 'intro' ? 'You are ' + s.where : 'Look ' + s.where) : '';
    $('sheetWhere').hidden = !s.where;
    $('sheetFacts').hidden = true; $('sheetKind').hidden = true; $('sheetText').hidden = false; $('sheetText').textContent = s.text;
    $('aimBtn2').hidden = $('aimBtn').hidden;
    $('progress').hidden = false; $('sheetActions').hidden = false;
    $('progress').innerHTML = stops.map((x, j) => (j && x.label !== stops[j - 1].label ? '<i class="gap"></i>' : '') + `<i class="${j <= i ? 'done' : ''}"></i>`).join('');
    $('backBtn').disabled = i === 0;
    $('nextBtn').textContent = i === 0 ? 'Begin the tour' : i === stops.length - 1 ? 'Explore on your own' : i === stops.length - 2 ? 'Finish' : 'Next: ' + stops[i + 1].title;
    $('sheetBody').scrollTop = 0;
    showSheet(true);
    measureInsets();
    const v = s.view ? { az: s.view.az, fov: s.view.fov, alt: (S = (Math.sqrt(W * H) / 2) / Math.tan(s.view.fov * RAD / 4), homeAlt(insetBT)) } : { az: s.az, alt: clamp(s.alt, Math.max(8, s.fov * 0.2), 84), fov: s.fov };
    const jump = Math.abs(s.t - state.t);
    flyTo({ az: v.az, alt: v.alt, fov: v.fov, t: s.t }, jump > 20 * MIN ? 3600 : 1900);
  }
  $('tourBtn').addEventListener('click', () => startTour(0));
  $('nextBtn').addEventListener('click', () => { if (state.stop >= plan().stops.length - 1) endTour(); else goStop(state.stop + 1); });
  $('backBtn').addEventListener('click', () => goStop(state.stop - 1));
  $('sheetClose').addEventListener('click', () => { if (state.tour) endTour(); else { state.sel = null; showSheet(false); request(); } });

  /* ---------- tapping an object: its entry from the library in guide.js ---------- */
  const G = window.SKY_GUIDE || { kinds: {}, dso: {}, con: {}, star: {}, body: {} };
  const brightWords = m => m < -3 ? 'brilliant, far brighter than any star' : m < 0 ? 'among the brightest lights in the sky' : m < 1.6 ? 'one of the brightest stars' :
    m < 3 ? 'easy to see, even from a town' : m < 4.6 ? 'visible on a clear night away from bright lights' : m < 6.1 ? 'faint: needs a dark sky' : 'too faint for the eye alone: needs binoculars';
  const colourWords = bv => bv < 0 ? 'blue-white, much hotter than the Sun' : bv < 0.3 ? 'white, hotter than the Sun' : bv < 0.55 ? 'yellow-white, a little hotter than the Sun' :
    bv < 0.8 ? 'yellow, about as hot as the Sun' : bv < 1.2 ? 'orange, cooler than the Sun' : 'orange-red, much cooler than the Sun';
  function select(p) {
    const { lat, lon } = state.loc; let title, kind, kindKey, target = null, ref = null, h, note = '', facts = [], conId = null;
    if (p.kind === 'star') {
      const nm = C.names[p.i], by = C.bayer[p.i], v = [C.X[p.i], C.Y[p.i], C.Z[p.i]], con = by && C.conById[by.split(' ').pop()];
      title = nm || by; kind = 'Star' + (con ? ' in ' + con.name : ''); kindKey = 'star'; target = v; ref = { vec: v }; h = toH(v);
      facts.push(['Brightness', `${brightWords(C.MAG[p.i])} (magnitude ${C.MAG[p.i].toFixed(1)})`], ['Colour', colourWords(C.BV[p.i])]);
      if (nm && by) facts.push(['Catalogue name', by]);
      note = (nm && G.star[nm]) || ((nm ? `${nm} is a star` : 'This star has no name of its own. It is') + (con ? ` in the constellation ${con.name}` : '') + (nm ? '.' : `, known only by its catalogue label, ${by}.`) +
        (by ? (/^\d/.test(by) ? ' Numbered labels come from an old catalogue that counted the stars of each constellation from west to east.' : ' Greek letters label the stars of each constellation roughly in order of brightness, starting with α, alpha.') : ''));
    } else if (p.kind === 'dso') {
      const o = p.o, label = { galaxy: 'Galaxy', cluster: 'Star cluster', globular: 'Globular cluster', nebula: 'Nebula' }[o.type];
      title = o.name; kind = label + (o.id && o.id !== o.name ? ' · ' + o.id : ''); kindKey = o.type; target = o.vec; ref = { vec: o.vec }; h = toH(o.vec);
      facts.push(['To the eye', o.mag < 2.5 ? 'easy to see on a dark night' : o.mag < 4.6 ? 'a faint misty patch on a dark night' : 'at the limit of the eye: binoculars help']);
      facts.push(['Size on the sky', o.size >= 0.75 ? `about ${Math.round(o.size / 0.5)} Moon-widths across` : 'about as wide as the Moon, or less']);
      note = G.dso[o.name] || '';
    } else if (p.kind === 'con') {
      const c = p.c; title = c.name; kind = 'Constellation' + (c.en && c.en !== c.name ? ' · the ' + c.en : ''); kindKey = 'constellation'; h = toH(c.at); conId = c.id; note = G.con[c.id] || '';
    } else if (p.kind === 'planet') {
      const b = cur.b.planets.find(q => q.key === p.key);
      title = b.name; kind = 'Planet'; kindKey = 'planet'; target = p.key; ref = { body: p.key }; h = b.h; note = G.body[p.key] || '';
      facts.push(['Brightness', `${brightWords(b.mag)} (magnitude ${b.mag.toFixed(1)})`], ['Distance now', Math.round(b.dist * 149.5979).toLocaleString('en-GB') + ' million km']);
      const con = C.nearestCon(b.j2000); if (con) facts.push(['Near the stars of', con]);
    } else if (p.kind === 'moon') {
      const b = cur.b.moon, ph = T.moonPhase(b); title = 'The Moon'; kind = ph.replace(/^./, c => c.toUpperCase()).replace('-', ' ') + (/(new|full|quarter)/.test(ph) ? ' Moon' : '');
      kindKey = 'moon'; target = 'moon'; ref = { body: 'moon' }; h = b.h; note = G.body.moon || '';
      facts.push(['Lit', Math.round(b.lit * 100) + '%'], ['Distance now', Math.round(b.dist).toLocaleString('en-GB') + ' km']);
    } else { title = 'The Sun'; kind = 'Our star'; kindKey = 'sun'; target = 'sun'; ref = { body: 'sun' }; h = cur.b.sun.h; note = G.body.sun || ''; }
    const alt = A.altOf(h), az = A.azOf(h), level = target === 'sun' || target === 'moon' ? -0.83 : -0.57;
    if (target) {
      if (alt > 0) { const t = A.crossing(target, lat, lon, state.t, state.t + 24 * HOUR, level, -1); facts.push(['Sets', t ? hm(t) : 'never from here']); }
      else { const t = A.crossing(target, lat, lon, state.t, state.t + 24 * HOUR, level, 1); facts.push(['Rises', t ? hm(t) : 'never from here']); }
    }
    state.sel = { ref, con: conId };
    $('sheetStep').textContent = kind; $('sheetStep').style.textTransform = 'none'; $('sheetWhen').textContent = ''; $('sheetTitle').textContent = title;
    $('sheetWhere').hidden = false; $('sheetWhere').textContent = alt > 0 ? `At ${hm(state.t)} it is ${T.where(alt, az)}` : `Below the horizon at ${hm(state.t)}`;
    const dl = $('sheetFacts'); dl.hidden = !facts.length; dl.textContent = '';
    for (const [k, v] of facts) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; dl.append(dt, dd); }
    $('sheetText').textContent = note; $('sheetText').hidden = !note;
    const kn = $('sheetKind'), ke = G.kinds[kindKey]; kn.textContent = ''; kn.hidden = !ke;
    if (ke) { const st = document.createElement('strong'); st.textContent = ke[0] + ' '; kn.append(st, ke[1] + (kindKey === 'star' && G.kinds.magnitude ? ' ' + G.kinds.magnitude : '')); }
    $('progress').hidden = true; $('sheetActions').hidden = true; $('aimBtn2').hidden = true;
    $('sheetBody').scrollTop = 0;
    showSheet(true);
  }

  /* ---------- pointer, wheel and keyboard ---------- */
  const ptrs = new Map(); let moved = 0, downAt = 0, grip = null;   // grip: the middle of two fingers and how far apart they are
  const degPerPx = () => 2 / S * DEG;
  function pan(dx, dy) {
    const c = state.cam, k = degPerPx();
    if (state.compass) { aimOff.az -= dx * k / Math.max(0.35, Math.cos(c.alt * RAD)); aimOff.alt = clamp(aimOff.alt + dy * k, -20, 20); request(); return; }
    c.az = A.mod(c.az - dx * k / Math.max(0.35, Math.cos(c.alt * RAD)), 360); c.alt = clamp(c.alt + dy * k, 3, 89.5);
    anim = null; request();
  }
  function zoom(f) { state.cam.fov = clamp(state.cam.fov * f, 4, 150); anim = null; request(); }
  function twoFingers() {
    if (ptrs.size < 2) return null;
    const [a, b] = [...ptrs.values()], r = canvas.getBoundingClientRect();
    return { x: (a[0] + b[0]) / 2 - r.left, y: (a[1] + b[1]) / 2 - r.top, d: Math.max(30, Math.hypot(a[0] - b[0], a[1] - b[1])) };
  }
  function pinchTo(g) { // zoom about the fingers and turn the sky with them, so what is under them stays under them
    const s0 = S; zoom(grip.d / g.d); setView();
    const k = S / s0;
    if (!state.compass) pan(g.x - cx - (grip.x - cx) * k, g.y - cy - (grip.y - cy) * k);
    grip = g;
  }
  /* A phone does not always report a finger being lifted (a system gesture or a notification can swallow it).
     A finger wrongly kept here would turn every later one-finger drag into a pinch, so forget it at the first chance. */
  function forget(keepId) {
    for (const id of [...ptrs.keys()]) if (id !== keepId) ptrs.delete(id);
    grip = null; if (!ptrs.size) canvas.classList.remove('dragging');
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.isPrimary) forget();                               // the first finger down: no other can still be on the screen
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* already lifted */ }
    if (ptrs.size === 1) { moved = 0; downAt = performance.now(); } else moved = 99;
    grip = twoFingers();
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('touchstart', e => { if (e.touches.length === 1 && ptrs.size > 1) forget([...ptrs.keys()].pop()); }, { passive: true });
  for (const type of ['touchmove', 'gesturestart', 'gesturechange']) canvas.addEventListener(type, e => { if (e.cancelable) e.preventDefault(); }, { passive: false });   // iPhone: never zoom the page itself
  window.addEventListener('blur', () => forget());
  document.addEventListener('visibilitychange', () => { if (document.hidden) forget(); });
  canvas.addEventListener('pointermove', e => {
    const prev = ptrs.get(e.pointerId); if (!prev) return;
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 1) { const dx = e.clientX - prev[0], dy = e.clientY - prev[1]; moved += Math.abs(dx) + Math.abs(dy); if (moved > 6) pan(dx, dy); }
    else if (grip) pinchTo(twoFingers());
  });
  const up = e => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId); grip = twoFingers(); if (!ptrs.size) canvas.classList.remove('dragging');
    if (e.type === 'pointerup' && moved <= 6 && performance.now() - downAt < 500 && !state.tour) {
      const r = canvas.getBoundingClientRect(), ro = state.compass ? state.cam.roll : 0, ux = e.clientX - r.left - cx, uy = e.clientY - r.top - cy;
      const x = cx + ux * Math.cos(ro) + uy * Math.sin(ro), y = cy - ux * Math.sin(ro) + uy * Math.cos(ro);   // undo the turn of the picture
      let best = null, bd = 1e9;
      for (const p of picks) {           // a dot is hit near its centre; a cluster's circle anywhere inside it or on its rim
        const dist = Math.hypot(p.x - x, p.y - y), d = p.kind === 'dso' ? (dist <= p.r ? 10 : dist - p.r) : dist - p.r * 0.5;
        if (d < bd && d < 24) { bd = d; best = p; }
      }
      for (const b of hits) if (x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3]) { best = b[4]; break; }   // a tapped name wins
      if (best) select(best); else if (state.sel) { state.sel = null; showSheet(false); }
      request();
    }
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('lostpointercapture', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  document.addEventListener('keydown', e => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || !$('locModal').hidden || !$('layersModal').hidden || !$('helpModal').hidden) { if (e.key === 'Escape') closeModals(); return; }
    const step = state.cam.fov / 12 / degPerPx();
    if (state.tour && e.key === 'ArrowRight') $('nextBtn').click();
    else if (state.tour && e.key === 'ArrowLeft') goStop(state.stop - 1);
    else if (e.key === 'ArrowLeft') pan(step, 0); else if (e.key === 'ArrowRight') pan(-step, 0);
    else if (e.key === 'ArrowUp') pan(0, step); else if (e.key === 'ArrowDown') pan(0, -step);
    else if (e.key === '+' || e.key === '=') zoom(0.85); else if (e.key === '-') zoom(1.18);
    else if (e.key === 'Escape') $('sheetClose').click();
    else return;
    e.preventDefault();
  });

  /* ---------- pointing the phone at the sky ----------
     The phone reports how it is turned as three angles. From them come three directions in the world: where
     the back of the phone points (the centre of the view), and which way the screen's "up" and "right" lie.
     The view looks along the first; the roll is how far the screen's up leans from straight up, and the whole
     picture is turned by that much so the horizon on screen stays level with the real one. */
  let compassOn = false, orientSeen = 0, aimed = null, wake = null, hintTimer = 0;
  let aimTo = null, aimNow = null, aimMoving = false;       // how the phone is held, and how the picture stands: each { f, u }, the forward and up directions
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  const aimOff = { az: 0, alt: 0 };                         // set by dragging, to line the picture up with the real sky
  const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  /* An iPhone gives two things: angles from its gyroscope, which are steady in every position but count from an
     arbitrary direction, and a compass heading, which knows north but swings wildly once the phone points high up.
     So the movement comes from the gyroscope alone, and the compass only sets, slowly, where north is (`north.turn`),
     and only while the phone is held in a position where its heading can be trusted. */
  const north = { turn: null, n: 0, off: 0 };
  function findNorth(heading, accuracy, X, Z) {
    const turn = heading * RAD - (Math.atan2(X[0], X[1]) - Math.PI / 2);        // the phone's right-hand side, less a quarter turn, is where it faces, even straight up
    const trusted = -Z[2] < 0.7 && -Z[2] > -0.8 && Math.abs(X[2]) < 0.4 && !(accuracy < 0);
    if (north.turn == null) north.turn = turn;                                  // better than nothing until a trusted one comes
    if (!trusted) return;
    const d = Math.atan2(Math.sin(turn - north.turn), Math.cos(turn - north.turn));
    north.off = Math.abs(d) > 0.44 ? north.off + 1 : 0;
    if (north.off > 60) north.n = north.off = 0;                                // far off for a whole second: the gyroscope's zero has moved, start over
    north.n++; north.turn += d * Math.max(1 / north.n, 0.01);
  }
  function onOrient(e) {
    const alpha = e.alpha, beta = e.beta, gamma = e.gamma, iphone = e.webkitCompassHeading != null;
    if (!iphone && !e.absolute && e.type !== 'deviceorientationabsolute') return;
    if (alpha == null || beta == null || gamma == null) return;
    if (++orientSeen > 2 && coarse) showAimButtons();
    if (!state.compass) return;
    const sa = Math.sin(alpha * RAD), ca = Math.cos(alpha * RAD), sb = Math.sin(beta * RAD), cb = Math.cos(beta * RAD), sg = Math.sin(gamma * RAD), cg = Math.cos(gamma * RAD);
    // the phone's own right, top and face directions, each as (east, north, up)
    const X = [ca * cg - sa * sb * sg, cg * sa + ca * sb * sg, -cb * sg], Y = [-cb * sa, ca * cb, sb], Z = [cg * sa * sb + ca * sg, sa * sg - ca * cg * sb, cb * cg];
    if (iphone) findNorth(e.webkitCompassHeading, e.webkitCompassAccuracy, X, Z);
    const turn = ((screen.orientation && screen.orientation.angle) || +window.orientation || 0) * RAD, st = Math.sin(turn), ct = Math.cos(turn);   // screen turned to landscape
    const cn = Math.cos(iphone ? north.turn : 0), sn = Math.sin(iphone ? north.turn : 0), world = v => [v[1] * cn - v[0] * sn, v[0] * cn + v[1] * sn, v[2]];   // to true (north, east, up)
    aimTo = { f: world([-Z[0], -Z[1], -Z[2]]), u: world([X[0] * st + Y[0] * ct, X[1] * st + Y[1] * ct, X[2] * st + Y[2] * ct]) };
    request();
  }
  /* Runs with every drawn frame, so the picture moves evenly however unevenly the readings arrive. Small tremors
     are smoothed strongly and real movements followed closely. Whole directions are eased, never the compass
     direction by itself: that has no meaning straight overhead, where it can jump half a circle in an instant. */
  function stepAim(dt) {
    aimMoving = false; if (!aimTo) return;
    if (!aimNow || dot(aimNow.f, aimTo.f) < 0) aimNow = { f: aimTo.f, u: aimTo.u };
    const gap = Math.max(Math.acos(clamp(dot(aimNow.f, aimTo.f), -1, 1)), Math.acos(clamp(dot(aimNow.u, aimTo.u), -1, 1)));
    const k = gap < 0.0002 ? 1 : 1 - Math.exp(-(dt || 16) / lerp(170, 45, clamp(gap / 0.1, 0, 1)));
    const f = unit(aimNow.f.map((x, i) => lerp(x, aimTo.f[i], k))), u1 = aimNow.u.map((x, i) => lerp(x, aimTo.u[i], k)), d = dot(u1, f);
    const u = unit(u1.map((x, i) => x - d * f[i]));
    aimNow = { f, u }; aimMoving = k < 1;
    const so = Math.sin(aimOff.alt * RAD), co = Math.cos(aimOff.alt * RAD), F = f.map((x, i) => x * co + u[i] * so), U = u.map((x, i) => x * co - f[i] * so);
    const az = Math.atan2(F[1], F[0]), alt = Math.asin(clamp(F[2], -1, 1));
    const r0 = [-Math.sin(az), Math.cos(az), 0], u0 = [-Math.sin(alt) * Math.cos(az), -Math.sin(alt) * Math.sin(az), Math.cos(alt)];
    state.cam.roll = Math.atan2(-dot(U, r0), dot(U, u0));
    state.cam.az = A.mod(az * DEG + aimOff.az, 360); state.cam.alt = clamp(alt * DEG, 3, 90);
    if (aimMoving) request();
  }
  document.addEventListener('visibilitychange', () => { north.turn = null; north.n = north.off = 0; });   // the gyroscope may count from elsewhere afterwards
  function listenOrient() { if (compassOn) return; compassOn = true; window.addEventListener('deviceorientationabsolute', onOrient); window.addEventListener('deviceorientation', onOrient); }
  function showAimButtons() { $('aimBtn').hidden = false; $('aimBtn2').hidden = false; }
  function setAimButtons() { for (const id of ['aimBtn', 'aimBtn2']) $(id).setAttribute('aria-pressed', state.compass); $('aimLabel').textContent = state.compass ? 'Stop pointing' : 'Point at sky'; }
  function stopCompass() {
    if (!state.compass) return;
    state.compass = false; state.cam.roll = 0; aimOff.az = aimOff.alt = 0; aimed = null; aimTo = aimNow = null; aimMoving = false; north.turn = null; north.n = north.off = 0;
    $('aim').hidden = true; $('aimHint').hidden = true; setAimButtons();
    try { if (wake) wake.release(); } catch (e) { /* already released */ } wake = null;
    request();
  }
  async function startCompass() {
    try { if (DOE && typeof DOE.requestPermission === 'function' && (await DOE.requestPermission()) !== 'granted') return; } catch (e) { return; }
    listenOrient(); aimTo = aimNow = null; anim = null; state.compass = true; setAimButtons();
    if (state.cam.fov > 75 || state.cam.fov < 40) state.cam.fov = 70;
    $('aimHint').hidden = false; clearTimeout(hintTimer); hintTimer = setTimeout(() => { $('aimHint').hidden = true; }, 9000);
    try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* the screen may dim; nothing else changes */ }
    request();
  }
  const DOE = window.DeviceOrientationEvent;
  if (DOE && typeof DOE.requestPermission === 'function') showAimButtons(); else if (DOE) listenOrient();
  for (const id of ['aimBtn', 'aimBtn2']) $(id).addEventListener('click', () => { if (state.compass) stopCompass(); else startCompass(); });
  $('aim').addEventListener('click', () => { if (aimed && !state.tour) select(aimed); });
  // what the crosshair is on: the nearest thing to the centre, with planets, the Moon and bright stars winning ties
  function updateAim() {
    const reach = Math.max(46, 5 * RAD * S / 2); let best = null, score = 1e9;
    for (const p of picks) {
      const d = Math.hypot(p.x - cx, p.y - cy); if (d > reach) continue;
      const sc = d - (p.kind === 'planet' || p.kind === 'moon' || p.kind === 'sun' ? 30 : p.kind === 'star' ? Math.max(0, 3.5 - C.MAG[p.i]) * 7 : 6);
      if (sc < score) { score = sc; best = p; }
    }
    aimed = best;
    const name = !best ? '' : best.kind === 'star' ? (C.names[best.i] || C.bayer[best.i]) : best.kind === 'dso' ? best.o.name : best.kind === 'planet' ? A.PLANETS.find(q => q.key === best.key).name : best.kind === 'moon' ? 'The Moon' : 'The Sun';
    const where = `${Math.round(state.cam.alt)}° up · ${T.dirOf(state.cam.az)}`, el = $('aim');
    if ($('aimName').textContent !== name) $('aimName').textContent = name;
    if ($('aimWhere').textContent !== where) $('aimWhere').textContent = where;
    el.style.top = Math.round(cy + 40) + 'px'; el.style.left = Math.round(cx) + 'px'; el.hidden = false;
  }

  /* ---------- dialogs ---------- */
  function closeModals() { $('locModal').hidden = true; $('layersModal').hidden = true; $('helpModal').hidden = true; }
  document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) closeModals(); }));
  // search over the built-in list of places; spellings are loosened so "Beit", "Bet", "Kiryat", "Qiryat" all match
  const loosen = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/beit/g, 'bet').replace(/q/g, 'k').replace(/tz/g, 'ts').replace(/[^a-z ]/g, '').replace(/(.)\1/g, '$1').replace(/\s+/g, ' ').trim();
  let PL = null;
  function places() {
    if (PL) return PL; PL = [];
    const P = window.SKY_PLACES; if (!P) return PL;
    let dn = null; try { dn = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { /* codes will do */ }
    const cn = {};
    for (const line of P.list.split('\n')) {
      const [nm, cc, prov, lat, lon, tz] = line.split('|'), names = nm.split('=');
      if (cc && !(cc in cn)) { try { cn[cc] = dn ? dn.of(cc) : cc; } catch (e) { cn[cc] = cc; } }
      PL.push({ name: names[0], keys: names.map(loosen), region: [prov, cn[cc]].filter(Boolean).join(', '), lat: +lat, lon: +lon, tz: P.tz[+tz] });
    }
    return PL;
  }
  function searchPlaces() {
    const q = loosen($('placeSearch').value), box = $('placeResults'), qs = q.replace(/ /g, '');
    box.textContent = ''; $('placeNone').hidden = true; $('placeList').hidden = q.length >= 2;
    if (q.length < 2) { box.hidden = true; return; }
    const found = [];
    places().forEach((p, i) => {
      let rank = 9;
      for (const k of p.keys) rank = Math.min(rank, k.startsWith(q) || k.replace(/ /g, '').startsWith(qs) ? 0 : k.includes(' ' + q) ? 1 : q.length >= 3 && k.includes(q) ? 2 : 9);
      if (rank < 9) found.push([rank, p.tz === state.loc.tz ? 0 : 1, i, p]);
    });
    found.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    for (const [, , , p] of found.slice(0, 12)) {
      const bt = document.createElement('button'), sm = document.createElement('small'); bt.type = 'button'; bt.textContent = p.name; sm.textContent = p.region; bt.append(sm);
      bt.addEventListener('click', () => { setLoc({ name: p.name, lat: p.lat, lon: p.lon, tz: p.tz }); closeModals(); });
      box.append(bt);
    }
    box.hidden = !found.length; $('placeNone').hidden = !!found.length;
  }
  $('placeSearch').addEventListener('input', searchPlaces);
  function renderPlaces() {
    const box = $('placeList'); box.textContent = '';
    for (const [group, list, gtz] of PLACES) {
      const hd = document.createElement('p'); hd.className = 'group'; hd.textContent = group;
      const grid = document.createElement('div'); grid.className = 'places'; grid.style.marginTop = '12px';
      for (const [name, lat, lon, tz] of list) {
        const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = name; bt.setAttribute('aria-pressed', state.loc.name === name);
        bt.addEventListener('click', () => { setLoc({ name, lat, lon, tz: tz || gtz }); closeModals(); });
        grid.append(bt);
      }
      box.append(hd, grid);
    }
  }
  $('locBtn').addEventListener('click', () => { renderPlaces(); $('placeSearch').parentElement.hidden = !window.SKY_PLACES; $('placeSearch').value = ''; searchPlaces(); $('geoNote').hidden = true; $('locModal').hidden = false; });
  $('layersBtn').addEventListener('click', () => { $('layersModal').hidden = false; });
  $('helpBtn').addEventListener('click', () => { $('helpModal').hidden = false; });
  $('coordForm').addEventListener('submit', e => {
    e.preventDefault();
    const lat = parseFloat($('latIn').value), lon = parseFloat($('lonIn').value);
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return;
    setLoc({ name: `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`, lat, lon, tz: null }); closeModals();
  });
  let geoOK = 'geolocation' in navigator;
  try { const fp = document.featurePolicy || document.permissionsPolicy; if (fp && fp.allowsFeature && !fp.allowsFeature('geolocation')) geoOK = false; } catch (e) { /* older browser */ }
  $('geoBtn').hidden = !geoOK;
  $('geoBtn').addEventListener('click', () => {
    const note = $('geoNote'); note.hidden = false; note.textContent = 'Finding your location…';
    navigator.geolocation.getCurrentPosition(
      p => { setLoc({ name: 'My location', lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3), tz: null }); closeModals(); },
      () => { note.textContent = 'Could not get your location. Allow location access for this page, or choose a city below.'; },
      { timeout: 15000, maximumAge: 600000 });
  });
  const OPTS = { optLines: 'lines', optNames: 'names', optMw: 'mw', optRed: 'red' };
  function applyLayers() { for (const id in OPTS) $(id).checked = state.layers[OPTS[id]]; $('red').hidden = !state.layers.red; request(); }
  for (const id in OPTS) $(id).addEventListener('change', e => { state.layers[OPTS[id]] = e.target.checked; store.set('sky.layers', state.layers); applyLayers(); });

  /* ---------- start ---------- */
  function start(saved) {
    saved = saved || {};
    const loc = (EMBED && placeFromHash()) || saved.loc || (!EMBED && store.get('sky.loc'));
    if (EMBED) document.body.classList.add('embed');
    try { state.h12 = !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; } catch (e) { /* 24-hour */ }
    if (loc && typeof loc.h12 === 'boolean') state.h12 = loc.h12;
    document.body.classList.toggle('h12', state.h12);
    if (loc && typeof loc.lat === 'number') state.loc = loc;
    else { // first visit: start at the largest listed place in this device's time zone
      let dtz = ''; try { dtz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* keep the default */ }
      const p = dtz && dtz !== state.loc.tz && places().find(x => x.tz === dtz);
      if (p) state.loc = { name: p.name, lat: p.lat, lon: p.lon, tz: p.tz };
    }
    Object.assign(state.layers, store.get('sky.layers') || {}, saved.layers || {});
    setTz(); $('locName').textContent = state.loc.name;
    resize(); applyLayers();
    if (saved.mode === 'year') state.mode = 'year';
    if (saved.day) { state.t = saved.t; state.live = !!saved.live; setDay(saved.day, true); } else setDay(tonightDay());
    if (Q.get('mode') === 'year') setMode('year');
    state.cam.az = state.loc.lat >= 0 ? 180 : 0; setView(); state.cam.alt = homeAlt($('dock').offsetHeight);
    if (saved.cam) Object.assign(state.cam, saved.cam);
    if (Q.get('fov')) state.cam.fov = +Q.get('fov');
    if (Q.get('az')) { state.cam.az = +Q.get('az'); state.cam.alt = +(Q.get('alt') || 38); }
    const st = saved.stop >= 0 ? saved.stop : Q.get('stop') != null ? +Q.get('stop') : -1;
    if (st >= 0) { startTour(st); if (anim) { anim.t0 = -1e9; } }
    syncClock(); request();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(request);
  }
  if (window.parent !== window) {
    window.addEventListener('message', e => {
      if (e.source !== window.parent || !e.data || e.data.zl !== 'place') return;
      const p = cleanPlace(e.data.place), c = state.loc; if (!p) return;
      if (!EMBED) { EMBED = true; document.body.classList.add('embed'); }
      // a phone that follows its own position reports small moves all the time: those do not restart the sky
      if (Math.abs(c.lat - p.lat) < 0.02 && Math.abs(c.lon - p.lon) < 0.02 && p.tz === c.tz && (p.h12 === undefined || p.h12 === state.h12)) { c.name = p.name; $('locName').textContent = p.name; return; }
      setLoc(p);
    });
    try { window.parent.postMessage({ zl: 'sky-ready' }, '*'); } catch (e) { /* not framed after all */ }
  }
  window.addEventListener('resize', resize);
  if (window.ResizeObserver) new ResizeObserver(() => { measureInsets(); request(); }).observe(sheet);
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ loc: state.loc, day: state.day, t: state.t, live: state.live, mode: state.mode, cam: state.cam, layers: state.layers, stop: state.tour ? state.stop : -1 }));
  if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
  try { if ('serviceWorker' in navigator && location.protocol === 'https:' && window.top === window.self && document.querySelector('link[rel="manifest"]')) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) { /* framed or unsupported */ }
})();
