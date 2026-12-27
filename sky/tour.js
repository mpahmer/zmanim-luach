/* Guided tour: a pool of sights with their stories, and a builder that picks the
   ones actually visible on a given night from a given place, in viewing order. */
(function (root) {
  'use strict';
  const A = root.Astro, C = root.Catalog;
  const MIN = 60000, HOUR = 3600000;
  const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const dirOf = az => DIRS[Math.round(A.mod(az, 360) / 45) % 8];
  function where(alt, az) {
    const a = Math.round(alt);
    if (alt > 78) return 'almost straight overhead';
    if (alt < 12) return `low in the ${dirOf(az)}, only ${a}° above the horizon`;
    return `${a}° up in the ${dirOf(az)}`;
  }
  function moonPhase(m) {
    const k = m.lit, w = m.waxing ? 'waxing' : 'waning';
    if (k < 0.03) return 'new';
    if (k > 0.97) return 'full';
    if (k > 0.43 && k < 0.57) return m.waxing ? 'first-quarter' : 'last-quarter';
    return w + (k < 0.5 ? ' crescent' : ' gibbous');
  }
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
  function vecOf(at) {
    if (!at) return null;
    if (typeof at === 'string') return C.starVec(at);
    if (Array.isArray(at)) {
      const s = [0, 0, 0];
      for (const nm of at) { const v = C.starVec(nm); if (!v) return null; s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; }
      return norm(s);
    }
    if (at.dso) return C.dsoByName[at.dso] ? C.dsoByName[at.dso].vec : null;
    if (at.pt) return A.vec(at.pt[0], at.pt[1]);
    return null;
  }

  /* pri: 1 = unmissable. minAlt: lowest useful altitude in degrees. lat: [min, max] latitudes where it applies. */
  const POOL = [
    { id: 'summer-triangle', title: 'The Summer Triangle', pri: 2, minAlt: 18, fov: 80, at: ['Vega', 'Deneb', 'Altair'], lat: [-25, 90],
      path: [['Vega', 'Deneb', 'Altair', 'Vega']], labels: ['Vega', 'Deneb', 'Altair'],
      text: () => 'Three bright stars from three different constellations make this giant triangle: Vega, Deneb and Altair. Vega, the brightest, is 25 light-years away. Deneb looks a little fainter only because it is far more distant, well over a thousand light-years. It is one of the most luminous stars you can see without a telescope.' },
    { id: 'pegasus', title: 'The Great Square of Pegasus', pri: 3, minAlt: 25, fov: 65, at: ['Markab', 'Scheat', 'Algenib', 'Alpheratz'],
      path: [['Alpheratz', 'Scheat', 'Markab', 'Algenib', 'Alpheratz']], labels: ['Alpheratz', 'Scheat', 'Markab', 'Algenib'], cons: ['Peg'],
      text: () => 'Four stars of similar brightness mark a large, nearly empty square: the body of Pegasus, the winged horse. It is the landmark of autumn evenings. The corner star Alpheratz is shared with the neighbouring constellation Andromeda and leads the way to the Andromeda Galaxy.' },
    { id: 'm31', title: 'The Andromeda Galaxy', pri: 2, minAlt: 25, fov: 45, at: { dso: 'M31' }, ring: 2.2, cons: ['And'], labels: ['Alpheratz', 'Mirach'],
      text: () => 'This faint smudge is another galaxy: a spiral of hundreds of billions of stars, about 2.5 million light-years away. It is the most distant thing most people can see with their own eyes, and the light reaching you tonight left it long before there were humans. Under a dark sky it looks like a small stretched cloud. Binoculars make it easy.' },
    { id: 'cassiopeia', title: 'Cassiopeia and the North Star', pri: 2, minAlt: 20, fov: 75, at: { pt: [18, 74] }, test: { pt: [15, 60] }, lat: [15, 90],
      cons: ['Cas', 'UMi'], labels: ['Polaris'], ringAt: 'Polaris', ring: 1.5,
      text: c => `Five stars form the W of Cassiopeia. It sits on the opposite side of the North Star from the Big Dipper, so one of the two is always up to help you find north. Polaris, the North Star, is ${Math.round(c.lat)}° above your northern horizon, the same number as your latitude. It hardly moves all night while the rest of the sky turns around it.` },
    { id: 'pleiades', title: 'The Pleiades', pri: 1, minAlt: 18, fov: 24, at: { dso: 'M45' }, ring: 1.7, cons: ['Tau'],
      text: () => 'A tight little cluster of blue-white stars, also called the Seven Sisters. Most people count six with the naked eye, and binoculars show dozens. The stars were born together about 100 million years ago and lie roughly 440 light-years away.' },
    { id: 'taurus', title: 'Aldebaran and the Hyades', pri: 2, minAlt: 20, fov: 42, at: 'Aldebaran', cons: ['Tau'], labels: ['Aldebaran'],
      text: () => 'The orange star is Aldebaran, the eye of Taurus the Bull, 65 light-years away. The V of fainter stars around it is the Hyades, the nearest star cluster to Earth at about 150 light-years. Aldebaran is not part of the cluster. It just happens to lie in front of it.' },
    { id: 'capella', title: 'Capella', pri: 3, minAlt: 20, fov: 50, at: 'Capella', cons: ['Aur'], labels: ['Capella'],
      text: () => 'Capella is the sixth-brightest star in the night sky, golden-yellow and 43 light-years away. What looks like one star is really two giant stars circling each other, closer together than the Earth is to the Sun.' },
    { id: 'orion', title: 'Orion the Hunter', pri: 1, minAlt: 20, fov: 52, at: 'Alnilam', noRing: true, cons: ['Ori'], labels: ['Betelgeuse', 'Rigel', 'Bellatrix', 'Saiph'],
      text: () => 'Orion is the easiest constellation to recognise: three stars in a short straight row make the Belt, framed by four bright stars. Betelgeuse, at one shoulder, is a red supergiant so large that it would swallow the orbit of Mars if it took the place of the Sun. Rigel, at the opposite corner, is a blue-white supergiant about 860 light-years away.' },
    { id: 'orion-nebula', title: 'The Orion Nebula', pri: 2, after: 'orion', minAlt: 15, fov: 18, at: { dso: 'M42' }, ring: 1.0, cons: ['Ori'],
      text: () => "Hanging from the Belt is a short line of fainter stars, Orion's Sword. The middle one looks slightly fuzzy because it is not a star at all. It is a cloud of glowing gas about 1,350 light-years away where new stars are forming right now, and it is the brightest nebula in the sky." },
    { id: 'sirius', title: 'Sirius, the brightest star', pri: 1, minAlt: 12, fov: 58, at: 'Sirius', cons: ['CMa', 'Ori'], path: [['Alnitak', 'Sirius']], labels: ['Sirius'],
      text: () => "Sirius is the brightest star in the night sky and one of the nearest, only 8.6 light-years away. Follow the line of Orion's Belt and it leads straight to it. When Sirius is low it flashes red, blue and green. That is our own atmosphere bending its light, not the star changing." },
    { id: 'winter-circle', title: 'The Winter Circle', finale: true, pri: 1.5, minAlt: 25, fov: 112, at: 'Betelgeuse', noRing: true, need: ['Sirius', 'Capella'],
      path: [['Sirius', 'Procyon', 'Pollux', 'Capella', 'Aldebaran', 'Rigel', 'Sirius']], labels: ['Sirius', 'Procyon', 'Pollux', 'Capella', 'Aldebaran', 'Rigel', 'Betelgeuse'],
      text: () => 'Step back and take in the whole scene. Six of the brightest stars form a huge ring around Orion: Sirius, Procyon, Pollux, Capella, Aldebaran and Rigel, with Betelgeuse near the middle. No other part of the sky has so many bright stars so close together.' },
    { id: 'gemini', title: 'Castor and Pollux', pri: 3, minAlt: 20, fov: 42, at: ['Castor', 'Pollux'], cons: ['Gem'], labels: ['Castor', 'Pollux'],
      text: () => 'These two stars are the heads of Gemini, the Twins. Pollux, slightly brighter and more orange, is 34 light-years away and has at least one planet. Castor, 51 light-years away, looks like a single star but is really six stars orbiting one another.' },
    { id: 'leo', title: 'Leo the Lion', pri: 2, minAlt: 20, fov: 58, at: { pt: [160, 18] }, noRing: true, cons: ['Leo'], labels: ['Regulus', 'Denebola'],
      text: () => "A backwards question mark of stars makes the head and mane of Leo, with bright Regulus at its base. Regulus is 79 light-years away. It sits almost exactly on the path that the Sun, Moon and planets follow across the sky, so they often pass close to it." },
    { id: 'big-dipper', title: 'The Big Dipper', pri: 1, minAlt: 20, fov: 80, at: { pt: [183, 62] }, test: { pt: [183, 56] }, noRing: true, lat: [10, 90],
      cons: ['UMa'], path: [['Merak', 'Dubhe', 'Polaris']], labels: ['Dubhe', 'Merak', 'Mizar', 'Polaris'],
      text: () => 'Seven stars form the Big Dipper, part of Ursa Major, the Great Bear. The two stars at the end of the bowl point to Polaris, the North Star. Look closely at Mizar, the middle star of the handle: sharp eyes can see a fainter companion, Alcor, right beside it.' },
    { id: 'arcturus', title: 'Arcturus', pri: 2, minAlt: 15, fov: 85, at: 'Arcturus', cons: ['Boo'], path: [['Alioth', 'Mizar', 'Alkaid', 'Arcturus']], labels: ['Arcturus'], lat: [-10, 90],
      text: () => "Follow the curve of the Big Dipper's handle away from the bowl and you \"arc to Arcturus\". It is an orange giant 37 light-years away and the fourth-brightest star in the night sky." },
    { id: 'spica', title: 'Spica', pri: 3, minAlt: 15, fov: 70, at: 'Spica', cons: ['Vir'], path: [['Arcturus', 'Spica']], labels: ['Spica', 'Arcturus'],
      text: () => 'Keep following the same curve past Arcturus and you reach Spica, the brightest star of Virgo. It is a blue-white star about 250 light-years away.' },
    { id: 'scorpius', title: 'Scorpius and Antares', pri: 1, minAlt: 12, fov: 52, at: 'Antares', cons: ['Sco'], labels: ['Antares'],
      text: () => 'Scorpius really does look like a scorpion, with a curved tail and a red heart. The heart is Antares, a red supergiant around 550 light-years away. Its name means "rival of Mars", because the two look so alike when Mars passes nearby.' },
    { id: 'sagittarius', title: 'The centre of the Milky Way', pri: 1, minAlt: 12, fov: 58, at: { dso: 'Centre of the Milky Way' }, ring: 1.6, cons: ['Sgr'], labels: ['Kaus Australis', 'Nunki'],
      text: () => 'The brightest stars of Sagittarius form a teapot. Just off its spout lies the centre of our galaxy, 26,000 light-years away and hidden behind clouds of dust. This is the richest part of the Milky Way.' },
    { id: 'cygnus', title: 'Cygnus the Swan', pri: 3, minAlt: 25, fov: 58, at: 'Sadr', noRing: true, cons: ['Cyg'], labels: ['Deneb', 'Albireo'],
      text: () => 'Deneb marks the tail of Cygnus, a swan flying along the Milky Way. The same stars are also called the Northern Cross. On a dark night the pale band of the Milky Way runs right through it: the combined light of millions of distant stars in our own galaxy.' },
    { id: 'm13', title: 'The Hercules Cluster', pri: 3, minAlt: 30, fov: 36, at: { dso: 'M13' }, ring: 1.0, cons: ['Her'],
      text: () => 'On one side of the four-star "Keystone" of Hercules is a faint fuzzy spot. It is a ball of several hundred thousand stars about 22,000 light-years away. You need a dark sky or binoculars to pick it out.' },
    { id: 'beehive', title: 'The Beehive Cluster', pri: 3, minAlt: 30, fov: 36, at: { dso: 'M44' }, ring: 1.5, cons: ['Cnc'],
      text: () => 'Between Gemini and Leo is a faint misty patch. It is the Beehive, a cluster of about a thousand stars some 600 light-years away. Galileo was the first to see that the mist is made of stars.' },
    { id: 'double-cluster', title: 'The Double Cluster', pri: 3, minAlt: 30, fov: 36, at: { dso: 'Double Cluster' }, ring: 1.2, cons: ['Cas', 'Per'],
      text: () => 'Between Cassiopeia and Perseus, a hazy patch in a dark sky turns into two star clusters side by side in binoculars. They are about 7,500 light-years away.' },
    { id: 'fomalhaut', title: 'Fomalhaut, the lonely star', pri: 3, minAlt: 10, fov: 62, at: 'Fomalhaut', cons: ['PsA'], labels: ['Fomalhaut'],
      text: () => 'Fomalhaut is sometimes called the lonely star, because it shines in a part of the sky with no other bright stars around it. It is 25 light-years away.' },
    { id: 'crux', title: 'The Southern Cross', pri: 1, minAlt: 12, fov: 52, at: { pt: [200, -60] }, noRing: true, lat: [-90, 20], cons: ['Cru', 'Cen'], labels: ['Acrux', 'Hadar', 'Rigil Kentaurus'],
      text: () => 'The Southern Cross is the smallest constellation and one of the best known. Its long arm points toward the south pole of the sky. The two bright stars beside it are the Pointers. The brighter one, Alpha Centauri, is the nearest star system to the Sun at 4.4 light-years.' },
    { id: 'canopus', title: 'Canopus', pri: 2, minAlt: 4, fov: 60, at: 'Canopus', cons: ['Car'], labels: ['Canopus'],
      text: c => 'Canopus is the second-brightest star in the night sky, a white supergiant about 310 light-years away.' + (c.lat > 15 ? ` From your latitude it only skims the southern horizon, and from much farther north it never rises at all.` : '') },
    { id: 'magellanic', title: 'The Magellanic Clouds', pri: 2, minAlt: 15, fov: 55, at: { dso: 'LMC' }, ring: 4.5, lat: [-90, 5],
      text: () => 'This detached piece of "Milky Way" is another galaxy: the Large Magellanic Cloud, a small companion of our own about 160,000 light-years away. Its smaller sibling, the Small Magellanic Cloud, is nearby.' },
    { id: 'omega-cen', title: 'Omega Centauri', pri: 3, minAlt: 12, fov: 40, at: { dso: 'Omega Centauri' }, ring: 1.0, cons: ['Cen'],
      text: () => 'Omega Centauri looks like a fuzzy star, but it is the largest globular cluster in our galaxy: millions of stars packed into a ball about 17,000 light-years away.' }
  ];
  const poolByStar = {}; POOL.forEach(p => { if (typeof p.at === 'string') poolByStar[p.at] = p; });

  const km = au => au * 149.5979;            // million km
  const lightMin = au => au * 8.3167;
  function nearLine(v, self) {
    const s = C.nearestBright(v, 1.7, 14), con = C.nearestCon(v);
    let out = con ? ` At the moment it is near the stars of ${con}.` : '';
    if (s && s.sep > 0.8) out += ` The bright star about ${Math.round(s.sep)}° away is ${s.name}.`;
    return { text: out, star: s ? s.name : null };
  }
  const BODY_TEXT = {
    mercury: c => `Mercury never strays far from the Sun, so it is only ever seen low in twilight. Tonight you can catch it ${c.where} for a short while ${c.dawn ? 'before sunrise' : 'after sunset'}. It looks like a fairly bright star that does not twinkle much.`,
    venus: c => `Venus is unmistakable: the brightest thing in the sky after the Sun and Moon. Look ${c.where}. It is wrapped in clouds that reflect most of the sunlight that hits them.` +
      (c.rise ? ` Tonight it is the "morning star", rising at ${c.fmt(c.rise)}.` : c.set ? ` Tonight it is the "evening star", setting at ${c.fmt(c.set)}.` : '') +
      ` In a telescope it shows a phase like a tiny Moon, ${Math.round(c.body.lit * 100)}% lit at the moment.`,
    mars: c => `Mars is the orange-red point of light ${c.where}. The colour comes from rusty, iron-rich dust that covers the planet. Tonight Mars is ${Math.round(km(c.body.dist))} million km away.` + c.near + (c.rise ? ` It rose at ${c.fmt(c.rise)}.` : ''),
    jupiter: c => `Jupiter is the very bright, steady light ${c.where}. It is the largest planet, eleven times the width of Earth, and its light takes ${Math.round(lightMin(c.body.dist))} minutes to reach us tonight.` + c.near + ` Steady binoculars show up to four of its moons as tiny dots in a line beside it.` + (c.rise ? ` Jupiter rose at ${c.fmt(c.rise)}.` : ''),
    saturn: c => `Saturn is the steady, pale-yellow light ${c.where}. Its light takes ${Math.round(lightMin(c.body.dist))} minutes to get here.` +
      (Math.abs(c.body.tilt) < 10 ? ` The rings are tipped only about ${Math.round(Math.abs(c.body.tilt))}° toward us at the moment, so in a small telescope they look like a thin line through the planet.` : ` The rings are tipped about ${Math.round(Math.abs(c.body.tilt))}° toward us, an easy and beautiful sight in a small telescope.`) +
      c.near + (c.set ? ` Saturn sets at ${c.fmt(c.set)}, so see it first.` : ''),
    moon: c => `Tonight the Moon is ${c.phase === 'full' ? 'full' : /quarter/.test(c.phase) ? 'at ' + c.phase.replace('-', ' ') : /crescent/.test(c.phase) ? 'a ' + c.phase : c.phase}, ${Math.round(c.body.lit * 100)}% lit` + (c.rise ? `, and it rose at ${c.fmt(c.rise)}.` : '.') +
      (c.body.lit < 0.95 ? ' Along the line between light and dark, the Sun is rising or setting on the Moon and the shadows are long. That is where binoculars show the craters best.' : ' At full Moon there are no shadows, so the surface looks flat and very bright.') +
      ' The dark patches are plains of ancient lava that early astronomers took for seas.' + (c.body.lit > 0.6 ? ' While it is up, its light hides the fainter stars and the Milky Way.' : '')
  };

  function build(env) {
    const { night, lat, lon, fmt } = env;
    const t1 = (night.dusk || night.sunset + 50 * MIN) + 20 * MIN;
    let t3 = (night.dawn || night.sunrise - 50 * MIN) - 25 * MIN;
    if (t3 < t1) t3 = t1;
    let t2 = Math.min(t1 + 4 * HOUR, night.mid);
    if (t3 - t1 < 6 * HOUR) t2 = (t1 + t3) / 2;
    let acts = [{ t: t1, label: 'Early evening', cap: 4 }, { t: t2, label: t2 >= night.mid - 30 * MIN ? 'Middle of the night' : 'Late evening', cap: 4 }, { t: t3, label: 'Before dawn', cap: 2 }];
    if (t3 - t1 < 2.5 * HOUR) acts = [acts[0], acts[2]];
    if (t3 - t1 < 1 * HOUR) acts = [acts[0]];
    acts.forEach(a => { a.f = A.frame(a.t, lat, lon); a.b = A.bodies(a.f); a.stops = []; });
    const hOf = (v, a) => A.mulV(a.f.star, v);
    const stopBase = (a, h) => ({ t: a.t, label: a.label, east: h[1], alt: A.altOf(h), az: A.azOf(h), where: where(A.altOf(h), A.azOf(h)) });

    // --- Moon and planets
    const seen = {};
    const bodyStop = (key, a, body, extra) => {
      const h = body.h, base = stopBase(a, h);
      const rise = A.crossing(key, lat, lon, night.sunset - 30 * MIN, a.t, -0.57, 1);
      const set = A.crossing(key, lat, lon, a.t, night.sunrise, -0.57, -1);
      const nl = key === 'moon' ? { text: '', star: null } : nearLine(body.j2000);
      const ctx = Object.assign({ body, fmt, rise, set, near: nl.text, phase: key === 'moon' ? moonPhase(body) : '' }, base, extra);
      return Object.assign(base, { id: key, kind: 'body', title: key === 'moon' ? 'The Moon' : body.name, ref: { body: key }, fov: key === 'moon' ? 7 : 50,
        ring: key === 'moon' ? 0 : 1.2, noRing: key === 'moon', labels: nl.star ? [nl.star] : [], cons: [], text: BODY_TEXT[key](ctx) });
    };
    const keys = ['moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'];
    for (const key of keys) {
      for (const a of acts) {
        const body = key === 'moon' ? a.b.moon : a.b.planets.find(p => p.key === key);
        if (key === 'moon' && body.lit < 0.03) break;
        if (body.alt >= (key === 'moon' ? 6 : 8)) { a.stops.push(bodyStop(key, a, body)); seen[key] = a.label; break; }
      }
    }
    // Inner planets (or anything bright) that only show in twilight
    const twilight = [];
    for (const [tt, label, dawn] of [[night.sunset + 40 * MIN, 'Dusk', false], [night.sunrise - 40 * MIN, 'Dawn', true]]) {
      const a = { t: tt, label, f: A.frame(tt, lat, lon) }; a.b = A.bodies(a.f);
      for (const p of a.b.planets) {
        if (seen[p.key] || p.key === 'uranus' || p.key === 'neptune') continue;
        if (p.alt >= 5 && p.mag < 1.0) { const s = bodyStop(p.key, a, p, { dawn }); s.dawn = dawn; twilight.push(s); seen[p.key] = label; }
      }
    }

    // --- Fixed sights: each goes in the first act where it is well placed
    const taken = {}, chosen = {};
    acts.forEach((a, i) => {
      const cands = [];
      for (const p of POOL) {
        if (taken[p.id] || p.after) continue;
        if (p.lat && (lat < p.lat[0] || lat > p.lat[1])) continue;
        const tv = vecOf(p.test || p.at); if (!tv) continue;
        const h = hOf(tv, a), alt = A.altOf(h);
        if (alt < p.minAlt) continue;
        if (p.need && p.need.some(nm => A.altOf(hOf(C.starVec(nm), a)) < 8)) continue;
        const next = acts[i + 1];
        if (next && alt < 25) { const later = A.altOf(hOf(tv, next)); if (later > alt + 8) continue; } // rising: better later
        cands.push({ p, east: h[1] });
      }
      cands.sort((x, y) => x.p.pri - y.p.pri || x.east - y.east);
      let room = a.cap;
      for (const c of cands) {
        if (room <= 0) break;
        const kids = POOL.filter(k => k.after === c.p.id && A.altOf(hOf(vecOf(k.at), a)) >= k.minAlt);
        for (const p of [c.p, ...kids]) {
          const v = vecOf(p.at), h = hOf(v, a), base = stopBase(a, h);
          const ringV = p.ringAt ? vecOf(p.ringAt) : v;
          a.stops.push(Object.assign(base, { id: p.id, kind: 'fixed', title: p.title, ref: { vec: v }, ringRef: { vec: ringV }, fov: p.fov, ring: p.ring || 1.2, noRing: !!p.noRing,
            finale: !!p.finale, cons: p.cons || [], labels: p.labels || [], path: (p.path || []).map(seg => seg.map(C.starVec).filter(Boolean)), parent: p.after || null,
            text: p.text({ lat, alt: base.alt, az: base.az }) }));
          taken[p.id] = true; room--;
        }
        chosen[c.p.id] = true;
      }
      // sweep west to east, keeping follow-up stops right after their parent
      const mains = a.stops.filter(s => !s.parent).sort((x, y) => (x.finale ? 1 : 0) - (y.finale ? 1 : 0) || x.east - y.east);
      a.stops = mains.flatMap(s => [s, ...a.stops.filter(k => k.parent === s.id)]);
    });

    // --- Opening and closing cards
    const moon1 = acts[0].b.moon, phase = moonPhase(moon1);
    const moonrise = A.crossing('moon', lat, lon, acts[0].t, night.sunrise, -0.57, 1);
    let moonLine;
    if (moon1.lit < 0.03) moonLine = 'It is new Moon, so the sky stays dark all night.';
    else if (moon1.alt > 0) moonLine = `The ${phase} Moon is already up, ${Math.round(moon1.lit * 100)}% lit${moon1.lit > 0.5 ? ', so the faintest stars are hard to see' : ''}.`;
    else if (moonrise) moonLine = `The ${phase} Moon does not rise until ${fmt(moonrise)}, so the early evening is the darkest part of the night.`;
    else moonLine = 'The Moon stays below the horizon for the rest of the night.';
    const names = { mercury: 'Mercury', venus: 'Venus', mars: 'Mars', jupiter: 'Jupiter', saturn: 'Saturn' };
    const when = { 'Dusk': 'at dusk', 'Early evening': 'in the early evening', 'Late evening': 'later in the evening', 'Middle of the night': 'in the middle of the night', 'Before dawn': 'before dawn', 'Dawn': 'at dawn' };
    const groups = {};
    for (const k in names) if (seen[k]) (groups[seen[k]] = groups[seen[k]] || []).push(names[k]);
    const list = a => a.length < 2 ? a[0] : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
    const parts = Object.keys(when).filter(k => groups[k]).map(k => `${list(groups[k])} ${when[k]}`);
    const planetLine = parts.length ? `Planets tonight: ${parts.join('; ')}.` : 'No bright planets are well placed tonight.';

    const all = [...twilight.filter(s => !s.dawn), ...acts.flatMap(a => a.stops), ...twilight.filter(s => s.dawn)];
    const facing = lat >= 0 ? 180 : 0;
    const intro = { id: 'intro', kind: 'intro', title: "Tonight's sky", t: all.length ? all[0].t : acts[0].t, label: all.length ? all[0].label : acts[0].label, view: { az: facing, alt: 38, fov: 120 }, cons: [], labels: [], noRing: true,
      where: `facing ${dirOf(facing)}`,
      text: `Sunset is at ${fmt(night.sunset)}` + (night.dark ? `, and the sky is fully dark by ${fmt(night.dark)}. ` : '. ') + moonLine + ' ' + planetLine +
        ` This tour visits ${all.length} sights in the order you can see them` + (acts.length > 1 ? ', from early evening to just before dawn.' : '.') + ' A fist held at arm\'s length covers about 10° of sky.' };
    const outro = { id: 'outro', kind: 'outro', title: 'The sky is yours', t: all.length ? all[all.length - 1].t : acts[0].t, label: all.length ? all[all.length - 1].label : acts[0].label,
      view: { az: facing, alt: 38, fov: 120 }, cons: [], labels: [], noRing: true, where: '',
      text: 'That is tonight\'s sky. Drag with one finger to turn the sky, pinch to zoom in, and tap any star or planet to find out what it is. The slider at the bottom moves through the night, or night by night through the year. Tap the date at the top to choose any night.' };
    return { stops: [intro, ...all, outro], acts: acts.map(a => ({ t: a.t, label: a.label })), start: acts[0].t };
  }

  root.Tour = { build, POOL, poolByStar, where, dirOf, moonPhase };
})(typeof window !== 'undefined' ? window : globalThis);
