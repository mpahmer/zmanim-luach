/* Catalogue helpers: unpacks SKY_DATA into unit vectors and offers lookups by name. */
(function (root) {
  'use strict';
  const D = root.SKY_DATA, A = root.Astro;
  const n = D.stars.length / 4;
  const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
  const MAG = new Float32Array(n), BV = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = A.vec(D.stars[i * 4] / 100, D.stars[i * 4 + 1] / 100);
    X[i] = v[0]; Y[i] = v[1]; Z[i] = v[2]; MAG[i] = D.stars[i * 4 + 2] / 100; BV[i] = D.stars[i * 4 + 3] / 100;
  }
  const byName = {};
  for (const i in D.names) byName[D.names[i]] = +i;

  const cons = D.cons.map(c => ({
    id: c.id, name: c.n, en: c.en, rank: c.r, at: A.vec(c.p[0] / 100, c.p[1] / 100),
    lines: c.l.map(seg => { const o = []; for (let i = 0; i < seg.length; i += 2) o.push(A.vec(seg[i] / 100, seg[i + 1] / 100)); return o; })
  }));
  const conById = {}; cons.forEach(c => conById[c.id] = c);

  const mwN = D.mw.length / 3, MW = new Float32Array(mwN * 4);
  for (let i = 0; i < mwN; i++) {
    const v = A.vec(D.mw[i * 3] / 10, D.mw[i * 3 + 1] / 10);
    MW[i * 4] = v[0]; MW[i * 4 + 1] = v[1]; MW[i * 4 + 2] = v[2]; MW[i * 4 + 3] = D.mw[i * 3 + 2];
  }

  // Showpiece clusters, nebulae and galaxies: [name, catalogue id, type, RA, Dec, magnitude, size in degrees]
  const DSO = [
    ['Andromeda Galaxy', 'M31', 'galaxy', 10.68, 41.27, 3.4, 3.0], ['Triangulum Galaxy', 'M33', 'galaxy', 23.48, 30.65, 5.7, 1.1],
    ['Pleiades', 'M45', 'cluster', 56.75, 24.12, 1.2, 1.8], ['Hyades', '', 'cluster', 66.75, 16.0, 0.5, 5.5],
    ['Orion Nebula', 'M42', 'nebula', 83.82, -5.39, 4.0, 1.0], ['Beehive Cluster', 'M44', 'cluster', 130.03, 19.98, 3.1, 1.6],
    ['Double Cluster', 'NGC 869/884', 'cluster', 34.94, 57.13, 3.8, 1.0], ['Hercules Cluster', 'M13', 'globular', 250.43, 36.47, 5.9, 0.3],
    ['Lagoon Nebula', 'M8', 'nebula', 270.95, -24.38, 5.8, 1.5], ["Ptolemy's Cluster", 'M7', 'cluster', 268.48, -34.82, 3.3, 1.3],
    ['Butterfly Cluster', 'M6', 'cluster', 265.02, -32.22, 4.2, 0.4], ['Sagittarius Cluster', 'M22', 'globular', 279.1, -23.9, 5.1, 0.4],
    ['Wild Duck Cluster', 'M11', 'cluster', 282.77, -6.27, 5.8, 0.25], ['M35', 'M35', 'cluster', 92.22, 24.33, 5.1, 0.5],
    ['M41', 'M41', 'cluster', 101.75, -20.73, 4.5, 0.6], ['Coma Star Cluster', 'Mel 111', 'cluster', 186.27, 26.12, 1.8, 4.5],
    ['Large Magellanic Cloud', 'LMC', 'galaxy', 80.89, -69.75, 0.4, 9.0], ['Small Magellanic Cloud', 'SMC', 'galaxy', 13.15, -72.8, 2.3, 5.0],
    ['Omega Centauri', 'NGC 5139', 'globular', 201.71, -47.48, 3.9, 0.6], ['47 Tucanae', 'NGC 104', 'globular', 6.03, -72.08, 4.0, 0.5],
    ['Carina Nebula', 'NGC 3372', 'nebula', 161.28, -59.87, 1.0, 2.0], ['Centre of the Milky Way', '', 'point', 266.42, -29.01, 99, 0]
  ].map(d => ({ name: d[0], id: d[1], type: d[2], vec: A.vec(d[3], d[4]), mag: d[5], size: d[6] }));
  const dsoByName = {}; DSO.forEach(d => { dsoByName[d.name] = d; if (d.id) dsoByName[d.id] = d; });

  const starVec = name => { const i = byName[name]; return i == null ? null : [X[i], Y[i], Z[i]]; };

  // Nearest named star brighter than maxMag within maxSep degrees of a J2000 direction.
  function nearestBright(v, maxMag, maxSep) {
    let best = null, bc = Math.cos(maxSep * A.RAD);
    for (let i = 0; i < n && MAG[i] <= maxMag; i++) {
      if (!D.names[i]) continue;
      const c = X[i] * v[0] + Y[i] * v[1] + Z[i] * v[2];
      if (c > bc) { bc = c; best = i; }
    }
    return best == null ? null : { name: D.names[best], mag: MAG[best], sep: Math.acos(Math.min(1, bc)) * A.DEG };
  }
  // Constellation of the nearest catalogued star with a Bayer or Flamsteed letter.
  function nearestCon(v) {
    let best = null, bc = Math.cos(12 * A.RAD);
    for (const k in D.bayer) {
      const i = +k, c = X[i] * v[0] + Y[i] * v[1] + Z[i] * v[2];
      if (c > bc) { bc = c; best = i; }
    }
    if (best == null) return null;
    const c = conById[D.bayer[best].split(' ').pop()];
    return c ? c.name : null;
  }

  root.Catalog = { n, X, Y, Z, MAG, BV, names: D.names, bayer: D.bayer, byName, cons, conById, MW, mwN, DSO, dsoByName, starVec, nearestBright, nearestCon };
})(typeof window !== 'undefined' ? window : globalThis);
