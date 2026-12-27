/* Astronomy engine: positions of the Sun, Moon and planets, and the rotation
   from catalogue coordinates (J2000) to the local sky (north, east, up).
   Sun and Moon follow Meeus, "Astronomical Algorithms"; planets use JPL's
   approximate Keplerian elements (good to a few arcminutes, 1800-2050). */
(function (root) {
  'use strict';
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  const sin = d => Math.sin(d * RAD), cos = d => Math.cos(d * RAD);
  const mod = (x, m) => ((x % m) + m) % m;
  const DELTA_T = 69.2 / 86400; // TT - UT in days, mid-2020s

  const julian = ms => ms / 86400000 + 2440587.5;
  const century = jd => (jd - 2451545.0) / 36525;

  function gmst(jd) { // Greenwich mean sidereal time, degrees
    const d = jd - 2451545.0, t = d / 36525;
    return mod(280.46061837 + 360.98564736629 * d + 0.000387933 * t * t - t * t * t / 38710000, 360);
  }
  const obliquity = T => 23.439291 - 0.0130042 * T;

  const vec = (ra, dec) => [cos(dec) * cos(ra), cos(dec) * sin(ra), sin(dec)];
  const mulV = (m, v) => [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  function mulM(a, b) {
    const o = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
      o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    return o;
  }
  const eclToEq = (lon, lat, eps) => {
    const x = cos(lat) * cos(lon), y = cos(lat) * sin(lon), z = sin(lat);
    return [x, y * cos(eps) - z * sin(eps), y * sin(eps) + z * cos(eps)];
  };

  // Precession matrix, J2000 -> mean equator and equinox of date.
  function precession(T) {
    const a = 1 / 3600;
    const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T) * a;
    const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T) * a;
    const th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T) * a;
    const cz = cos(z), sz = sin(z), ct = cos(th), st = sin(th), cq = cos(zeta), sq = sin(zeta);
    return [
      cz * ct * cq - sz * sq, -cz * ct * sq - sz * cq, -cz * st,
      sz * ct * cq + cz * sq, -sz * ct * sq + cz * cq, -sz * st,
      st * cq, -st * sq, ct];
  }

  // Equatorial of date -> horizontal (north, east, up).
  function horizonMatrix(lst, lat) {
    const sl = sin(lst), cl = cos(lst), sp = sin(lat), cp = cos(lat);
    return [-sp * cl, -sp * sl, cp, -sl, cl, 0, cp * cl, cp * sl, sp];
  }

  function sunEq(T) { // geocentric, of date; returns unit vector, distance (AU), ecliptic longitude
    const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
    const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
    const e = 0.016708634 - 0.000042037 * T;
    const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * sin(M) + (0.019993 - 0.000101 * T) * sin(2 * M) + 0.000289 * sin(3 * M);
    const om = 125.04 - 1934.136 * T;
    const lon = L0 + C - 0.00569 - 0.00478 * sin(om);
    const R = 1.000001018 * (1 - e * e) / (1 + e * cos(M + C));
    return { v: eclToEq(lon, 0, obliquity(T) + 0.00256 * cos(om)), dist: R, lon: mod(lon, 360) };
  }

  // Moon: [D, M, M', F, longitude coeff (1e-6 deg), distance coeff (1e-3 km)]
  const ML = [
    [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968],
    [0, 0, 2, 0, 213618, -569925], [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149],
    [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138], [2, 0, 1, 0, 53322, -170733],
    [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
    [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0],
    [0, 0, 1, -2, 10980, 79661], [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210],
    [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208], [2, 1, 0, 0, -6766, 30824],
    [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
    [2, 0, 2, 0, 3994, -10445], [4, 0, 0, 0, 3861, -11650], [2, 0, -3, 0, 3665, 14403],
    [0, 1, -2, 0, -2689, -7003], [2, 0, -1, 2, -2602, 0], [2, -1, -2, 0, 2390, 10056],
    [1, 0, 1, 0, -2348, 6322], [2, -2, 0, 0, 2236, -9884]];
  const MB = [
    [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237],
    [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271], [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198],
    [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324],
    [2, 0, 1, 1, 4200], [2, 1, 0, -1, -3359], [2, -1, -1, 1, 2463], [2, -1, 0, 1, 2211],
    [2, -1, -1, -1, 2065], [0, 1, -1, -1, -1870], [4, 0, -1, -1, 1828], [0, 1, 0, 1, -1794],
    [0, 0, 0, 3, -1749], [0, 1, -1, 1, -1565], [1, 0, 0, 1, -1491], [0, 1, 1, 1, -1475],
    [0, 1, 1, -1, -1410], [0, 1, 0, -1, -1344], [1, 0, 0, -1, -1335]];

  function moonEq(T) { // geocentric, of date; distance in km
    const Lp = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T + T * T * T / 538841;
    const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T * T + T * T * T / 545868;
    const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T * T;
    const Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T * T + T * T * T / 69699;
    const F = 93.2720950 + 483202.0175233 * T - 0.0036539 * T * T - T * T * T / 3526000;
    const E = 1 - 0.002516 * T - 0.0000074 * T * T;
    let sl = 0, sr = 0, sb = 0;
    for (const t of ML) {
      const arg = t[0] * D + t[1] * M + t[2] * Mp + t[3] * F, e = Math.abs(t[1]) === 1 ? E : Math.abs(t[1]) === 2 ? E * E : 1;
      sl += t[4] * e * sin(arg); sr += t[5] * e * cos(arg);
    }
    for (const t of MB) {
      const arg = t[0] * D + t[1] * M + t[2] * Mp + t[3] * F, e = Math.abs(t[1]) === 1 ? E : Math.abs(t[1]) === 2 ? E * E : 1;
      sb += t[4] * e * sin(arg);
    }
    const A1 = 119.75 + 131.849 * T, A2 = 53.09 + 479264.290 * T, A3 = 313.45 + 481266.484 * T;
    sl += 3958 * sin(A1) + 1962 * sin(Lp - F) + 318 * sin(A2);
    sb += -2235 * sin(Lp) + 382 * sin(A3) + 175 * sin(A1 - F) + 175 * sin(A1 + F) + 127 * sin(Lp - Mp) - 115 * sin(Lp + Mp);
    const lon = Lp + sl / 1e6, lat = sb / 1e6;
    return { v: eclToEq(lon, lat, obliquity(T)), dist: 385000.56 + sr / 1000, lon: mod(lon, 360), lat };
  }

  // JPL approximate elements: a, e, I, L, long. of perihelion, long. of node, each with a rate per century.
  const PLANETS = [
    { key: 'mercury', name: 'Mercury', el: [0.38709927, 0.00000037, 0.20563593, 0.00001906, 7.00497902, -0.00594749, 252.25032350, 149472.67411175, 77.45779628, 0.16047689, 48.33076593, -0.12534081], mag0: -0.42, color: '#d9cdbf' },
    { key: 'venus', name: 'Venus', el: [0.72333566, 0.00000390, 0.00677672, -0.00004107, 3.39467605, -0.00078890, 181.97909950, 58517.81538729, 131.60246718, 0.00268329, 76.67984255, -0.27769418], mag0: -4.40, color: '#fff6dc' },
    { key: 'mars', name: 'Mars', el: [1.52371034, 0.00001847, 0.09339410, 0.00007882, 1.84969142, -0.00813131, -4.55343205, 19140.30268499, -23.94362959, 0.44441088, 49.55953891, -0.29257343], mag0: -1.52, color: '#ff9c6b' },
    { key: 'jupiter', name: 'Jupiter', el: [5.20288700, -0.00011607, 0.04838624, -0.00013253, 1.30439695, -0.00183714, 34.39644051, 3034.74612775, 14.72847983, 0.21252668, 100.47390909, 0.20469106], mag0: -9.40, color: '#ffe9c4' },
    { key: 'saturn', name: 'Saturn', el: [9.53667594, -0.00125060, 0.05386179, -0.00050991, 2.48599187, 0.00193609, 49.95424423, 1222.49362201, 92.59887831, -0.41897216, 113.66242448, -0.28867794], mag0: -8.88, color: '#f3dfa6' },
    { key: 'uranus', name: 'Uranus', el: [19.18916464, -0.00196176, 0.04725744, -0.00004397, 0.77263783, -0.00242939, 313.23810451, 428.48202785, 170.95427630, 0.40805281, 74.01692503, 0.04240589], mag0: -7.19, color: '#b9f0ec' },
    { key: 'neptune', name: 'Neptune', el: [30.06992276, 0.00026291, 0.00859048, 0.00005105, 1.77004347, 0.00035372, -55.12002969, 218.45945325, 44.96476227, -0.32241464, 131.78422574, -0.00508664], mag0: -6.87, color: '#9db8ff' }];
  const EARTH = [1.00000261, 0.00000562, 0.01671123, -0.00004392, -0.00001531, -0.01294668, 100.46457166, 35999.37244981, 102.93768193, 0.32327364, 0, 0];

  function helio(el, T) { // heliocentric ecliptic J2000 rectangular coordinates (AU)
    const a = el[0] + el[1] * T, e = el[2] + el[3] * T, I = el[4] + el[5] * T;
    const L = el[6] + el[7] * T, wb = el[8] + el[9] * T, O = el[10] + el[11] * T;
    const w = wb - O, M = mod(L - wb + 180, 360) - 180;
    let E = M + e * DEG * sin(M);
    for (let i = 0; i < 6; i++) E += (M - (E - e * DEG * sin(E))) / (1 - e * cos(E));
    const xp = a * (cos(E) - e), yp = a * Math.sqrt(1 - e * e) * sin(E);
    const cw = cos(w), sw = sin(w), cO = cos(O), sO = sin(O), cI = cos(I), sI = sin(I);
    return [
      (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp,
      (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp,
      (sw * sI) * xp + (cw * sI) * yp];
  }

  const EPS0 = 23.43928;
  function planetJ2000(p, T) { // geocentric equatorial J2000 unit vector plus distances and magnitude
    const h = helio(p.el, T), e = helio(EARTH, T);
    const g = [h[0] - e[0], h[1] - e[1], h[2] - e[2]];
    const dist = Math.hypot(g[0], g[1], g[2]), r = Math.hypot(h[0], h[1], h[2]), R = Math.hypot(e[0], e[1], e[2]);
    const phase = Math.acos(Math.max(-1, Math.min(1, (r * r + dist * dist - R * R) / (2 * r * dist)))) * DEG;
    const base = 5 * Math.log10(r * dist);
    let mag, tilt = null;
    switch (p.key) {
      case 'mercury': mag = -0.42 + base + 0.0380 * phase - 0.000273 * phase * phase + 0.000002 * phase ** 3; break;
      case 'venus': mag = -4.40 + base + 0.0009 * phase + 0.000239 * phase * phase - 0.00000065 * phase ** 3; break;
      case 'mars': mag = -1.52 + base + 0.016 * phase; break;
      case 'jupiter': mag = -9.40 + base + 0.005 * phase; break;
      case 'saturn': {
        const lon = Math.atan2(g[1], g[0]) * DEG, lat = Math.asin(g[2] / dist) * DEG;
        const ir = 28.06, Nr = 169.51 + 1.394 * T; // ring plane: inclination and node on the ecliptic
        tilt = Math.asin(sin(lat) * cos(ir) - cos(lat) * sin(ir) * sin(lon - Nr)) * DEG;
        mag = -8.88 + base + 0.044 * phase - 2.60 * Math.abs(sin(tilt)) + 1.25 * sin(tilt) ** 2; break;
      }
      case 'uranus': mag = -7.19 + base; break;
      default: mag = -6.87 + base;
    }
    const v = [g[0] / dist, (g[1] * cos(EPS0) - g[2] * sin(EPS0)) / dist, (g[1] * sin(EPS0) + g[2] * cos(EPS0)) / dist];
    return { v, dist, sunDist: r, phase, lit: (1 + cos(phase)) / 2, mag, tilt };
  }

  const altOf = h => Math.asin(Math.max(-1, Math.min(1, h[2]))) * DEG;
  const azOf = h => mod(Math.atan2(h[1], h[0]) * DEG, 360);
  const sep = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * DEG;

  /* Everything needed to draw the sky at one instant.
     frame.star : matrix taking J2000 unit vectors to (north, east, up)
     frame.date : matrix taking of-date equatorial vectors to (north, east, up) */
  const lstAt = (ms, lon) => mod(gmst(julian(ms)) + lon, 360);   // local sidereal time, degrees
  /* `lst` may be given to turn the sky to an angle other than the true one for `ms`; the app uses
     that to glide from one night to the next without spinning the sky through a whole day. */
  function frame(ms, lat, lon, lst) {
    const jd = julian(ms), T = century(jd + DELTA_T);
    if (lst == null) lst = lstAt(ms, lon);
    const date = horizonMatrix(lst, lat), P = precession(T);
    return { ms, lat, lon, jd, T, lst, date, P, star: mulM(date, P) };
  }

  function bodies(f) {
    const T = f.T, out = {};
    const s = sunEq(T), sh = mulV(f.date, s.v);
    out.sun = { key: 'sun', name: 'Sun', h: sh, alt: altOf(sh), az: azOf(sh), mag: -26.7, dist: s.dist, eq: s.v };
    const m = moonEq(T);
    let mh = mulV(f.date, m.v);
    const er = m.dist / 6378.14; // topocentric: shift by one Earth radius along "up"
    const tp = [mh[0] * er, mh[1] * er, mh[2] * er - 1], tl = Math.hypot(tp[0], tp[1], tp[2]);
    mh = [tp[0] / tl, tp[1] / tl, tp[2] / tl];
    const elong = sep(m.v, s.v);
    const ph = Math.atan2(s.dist * 149597870.7 * sin(elong), m.dist - s.dist * 149597870.7 * cos(elong)) * DEG;
    const lit = (1 + cos(ph)) / 2;
    const waxing = mod(m.lon - s.lon, 360) < 180;
    out.moon = { key: 'moon', name: 'Moon', h: mh, alt: altOf(mh), az: azOf(mh), dist: m.dist, lit, waxing, elong,
      age: mod(m.lon - s.lon, 360) / 360 * 29.53, mag: -12.7 + 0.026 * Math.abs(ph) + 4e-9 * ph ** 4, eq: m.v };
    out.planets = PLANETS.map(p => {
      const q = planetJ2000(p, T), h = mulV(f.star, q.v);
      return { key: p.key, name: p.name, color: p.color, h, alt: altOf(h), az: azOf(h), mag: q.mag, dist: q.dist, lit: q.lit, tilt: q.tilt, j2000: q.v, elong: sep(mulV(f.P, q.v), s.v) };
    });
    return out;
  }

  // Altitude (degrees) of one thing at one instant. target: 'sun' | 'moon' | planet key | J2000 unit vector.
  function altitude(target, ms, lat, lon) { return horizontal(target, ms, lat, lon).alt; }
  function horizontal(target, ms, lat, lon) {
    const f = frame(ms, lat, lon);
    let h;
    if (Array.isArray(target)) h = mulV(f.star, target);
    else if (target === 'sun') h = mulV(f.date, sunEq(f.T).v);
    else if (target === 'moon') h = bodies(f).moon.h;
    else h = mulV(f.star, planetJ2000(PLANETS.find(p => p.key === target), f.T).v);
    return { h, alt: altOf(h), az: azOf(h) };
  }

  // First time in [t0, t1] the altitude crosses `level` going up (dir=+1) or down (dir=-1); null if never.
  function crossing(target, lat, lon, t0, t1, level, dir) {
    const step = 4 * 60000;
    let pa = altitude(target, t0, lat, lon) - level;
    for (let t = t0 + step; t <= t1 + step; t += step) {
      const a = altitude(target, t, lat, lon) - level;
      if ((dir > 0 && pa < 0 && a >= 0) || (dir < 0 && pa >= 0 && a < 0)) {
        let lo = t - step, hi = t;
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2, am = altitude(target, mid, lat, lon) - level;
          if ((am < 0) === (pa < 0)) lo = mid; else hi = mid;
        }
        return (lo + hi) / 2;
      }
      pa = a;
    }
    return null;
  }

  /* The night that starts on the evening after `noon` (epoch ms near local midday). */
  function night(noon, lat, lon) {
    const H = 3600000, end = noon + 26 * H;
    const set = crossing('sun', lat, lon, noon - 2 * H, noon + 13 * H, -0.833, -1);
    const n = { sunset: set, sunrise: null, dusk: null, dark: null, dawn: null, light: null };
    if (set == null) { // midnight sun or polar night: fall back to a nominal evening
      n.sunset = noon + 6 * H; n.sunrise = noon + 18 * H; n.polar = altitude('sun', noon + 12 * H, lat, lon) > 0 ? 'day' : 'night';
      n.dusk = n.dark = n.sunset; n.dawn = n.light = n.sunrise; n.mid = noon + 12 * H; return n;
    }
    n.sunrise = crossing('sun', lat, lon, set, end, -0.833, 1) || set + 12 * H;
    n.dusk = crossing('sun', lat, lon, set, n.sunrise, -12, -1);   // nautical dusk
    n.dark = crossing('sun', lat, lon, set, n.sunrise, -18, -1);   // astronomical darkness
    n.light = n.dark ? crossing('sun', lat, lon, n.dark, n.sunrise, -18, 1) : null;
    n.dawn = n.dusk ? crossing('sun', lat, lon, n.dusk, n.sunrise, -12, 1) : null;
    n.mid = (n.sunset + n.sunrise) / 2;
    return n;
  }

  root.Astro = { RAD, DEG, mod, vec, mulV, mulM, frame, lstAt, bodies, altitude, horizontal, crossing, night, sep, altOf, azOf, PLANETS, gmst, julian };
})(typeof window !== 'undefined' ? window : globalThis);
