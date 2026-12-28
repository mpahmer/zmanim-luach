/* This file and the page that loaded it must be of one version; if not, fetch the page afresh (twice at most). */
(function (build) {
  var w = window;
  if (w.ZL_BUILD === build || w.ZL_HEALING) return;
  w.ZL_HEALING = true;
  try {
    var tries = +(sessionStorage.getItem('zl-heal') || 0);
    if (tries >= 2) return;
    sessionStorage.setItem('zl-heal', String(tries + 1));
    location.replace(location.pathname + '?r=' + Date.now() + location.hash);
  } catch (e) { /* no session storage: carry on with what loaded */ }
})('97d02c8780');
/*
 * The pages: Today, Calendar, Any place, Bar mitzvah and Trends, plus the settings and opinion sheets.
 * Tonight's sky is a separate page (sky/) that this one shows in a frame and keeps told of the place.
 * All the calculating is in engine.js; this file only decides what to show.
 */
(function () {
  'use strict';

  var E = window.ZEngine, OP = window.ZOpinions;
  if (!E) {
    var failed = document.getElementById('boot-note');
    if (failed) failed.textContent = 'The calculation library did not load. Check the connection, then close and reopen this page.';
    return;
  }
  var ZMANIM = OP.ZMANIM, EXTRA = OP.EXTRA;
  var STORE_KEY = 'zmanim-luach.v1';
  // Version 2 moved some defaults (sea-level sunrise and sunset, dawn at 16.1°, mincha 30 minutes after fixed
  // midday, fasts and weekday Chanukah candles at nightfall). Settings saved before then take the new ones once.
  var SETTINGS_VERSION = 4;
  // Settings whose default changed in each version: a save from before that version gets the new default.
  var MOVED_DEFAULTS = {
    2: ['dawn', 'sunrise', 'sunset', 'earliest_mincha', 'fast_after', 'candles_chanukka'],
    3: ['earliest_mincha'],
    4: ['candles']
  };

  // ---------- small helpers ----------

  function h(tag, props) {
    var el = document.createElement(tag), i, child;
    if (props) for (var k in props) {
      if (k === 'class') el.className = props[k];
      else if (k === 'text') el.textContent = props[k];
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), props[k]);
      else if (props[k] === true) el.setAttribute(k, '');
      else if (props[k] !== false && props[k] != null) el.setAttribute(k, props[k]);
    }
    for (i = 2; i < arguments.length; i++) {
      child = arguments[i];
      if (child == null || child === false) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) el.appendChild(c); });
      else el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return el;
  }
  function $(id) { return document.getElementById(id); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Shabbat'];
  var SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Shabbat'];
  var GRID_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Shab'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function longDate(ymd) { return WEEKDAYS[E.weekdayOf(ymd)] + ', ' + MONTHS[ymd.m - 1] + ' ' + ymd.d; }
  function shortDate(ymd) { return SHORT_DAYS[E.weekdayOf(ymd)] + ' ' + ymd.d + ' ' + MONTHS[ymd.m - 1].slice(0, 3); }
  function isoOf(ymd) { return ymd.y + '-' + (ymd.m < 10 ? '0' : '') + ymd.m + '-' + (ymd.d < 10 ? '0' : '') + ymd.d; }
  function parseISO(text) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || '');
    return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
  }

  function timeNode(time, zone) {
    var t = E.formatTime(time, zone, state.settings);
    return [document.createTextNode(t.clock), t.suffix ? h('small', { text: t.suffix }) : null];
  }
  function timeText(time, zone) {
    var t = E.formatTime(time, zone, state.settings);
    return t.clock + (t.suffix ? ' ' + t.suffix : '');
  }

  var regionNames = null;
  try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { /* older browsers show the code */ }
  function countryName(cc) {
    if (!cc || cc === 'PS') return '';
    if (cc === 'US') return 'USA';
    if (cc === 'GB') return 'UK';
    try { return (regionNames && regionNames.of(cc)) || cc; } catch (e) { return cc; }
  }
  function placeSub(p) { return [p.region, countryName(p.cc)].filter(Boolean).join(', '); }
  function samePlace(a, b) { return !!a && !!b && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4; }
  function zoneLabel(zone, time) {
    try {
      var parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' }).formatToParts(new Date(time));
      for (var i = 0; i < parts.length; i++) if (parts[i].type === 'timeZoneName') return parts[i].value;
    } catch (e) { /* fall through */ }
    return zone;
  }
  function deviceZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; }
  }

  // ---------- what is remembered on this phone ----------

  var state = { home: null, chosen: false, saved: [], settings: clone(OP.DEFAULT_SETTINGS) };
  var view = { tab: 'today', back: 'today', date: null, lookup: null, lookupDate: null, month: null, picked: null, query: '' };

  function loadStore() {
    var stored = null;
    try { stored = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { stored = null; }
    if (!stored || typeof stored !== 'object') return;
    if (stored.home && isFinite(stored.home.lat) && isFinite(stored.home.lon) && stored.home.tz) { state.home = stored.home; state.chosen = !!stored.chosen; }
    if (Array.isArray(stored.saved)) state.saved = stored.saved.filter(function (p) { return p && isFinite(p.lat) && isFinite(p.lon) && p.tz; });
    if (stored.settings && typeof stored.settings === 'object') {
      var from = typeof stored.v === 'number' ? stored.v : 1;
      for (var v = from + 1; v <= SETTINGS_VERSION; v++) (MOVED_DEFAULTS[v] || []).forEach(function (key) { delete stored.settings[key]; });
      for (var k in OP.DEFAULT_SETTINGS) {
        if (k === 'shown') continue;
        if (k in stored.settings && typeof stored.settings[k] === typeof OP.DEFAULT_SETTINGS[k]) state.settings[k] = stored.settings[k];
      }
      for (var key in ZMANIM) {
        var offered = ZMANIM[key].choices.some(function (c) { return c[0] === state.settings[key]; });
        if (!offered) state.settings[key] = OP.DEFAULT_SETTINGS[key];
      }
      for (var extra in EXTRA) {
        var allowed = EXTRA[extra].choices.some(function (c) { return c[0] === state.settings[extra]; });
        if (!allowed && extra in OP.DEFAULT_SETTINGS) state.settings[extra] = OP.DEFAULT_SETTINGS[extra];
      }
      var shown = stored.settings.shown;
      if (shown && typeof shown === 'object') {
        for (var g in state.settings.shown) if (typeof shown[g] === 'boolean') state.settings.shown[g] = shown[g];
      }
    }
    if (stored.v !== SETTINGS_VERSION) saveStore();
  }
  function saveStore() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ v: SETTINGS_VERSION, home: state.home, chosen: state.chosen, saved: state.saved, settings: state.settings }));
    } catch (e) { /* private mode: the page still works, it just starts fresh next time */ }
  }

  function placeFromDefault(d) { return { name: d[0], region: d[1], cc: d[2], lat: d[3], lon: d[4], tz: d[5], elev: d[6] }; }
  function guessHome() {
    var zone = deviceZone(), list = window.ZDefaults || [], i;
    for (i = 0; i < list.length; i++) if (list[i][5] === zone) return placeFromDefault(list[i]);
    for (i = 0; i < list.length; i++) if (list[i][0] === 'Jerusalem') return placeFromDefault(list[i]);
    return { name: 'Jerusalem', region: '', cc: 'IL', lat: 31.769, lon: 35.2163, tz: 'Asia/Jerusalem', elev: 786 };
  }

  // ---------- the day list, used on Today and on Any place ----------

  var live = null;   // the day on screen that is "today" somewhere, kept current by tick()
  var slideFrom = 0;  // +1 or -1 after moving to the next or previous day or month: the new one slides in from that side

  function applySlide(el) {
    if (!slideFrom || !el) return;
    var cls = slideFrom > 0 ? 'slide-in-next' : 'slide-in-prev';
    slideFrom = 0;
    el.classList.remove('slide-in-next', 'slide-in-prev');
    void el.offsetWidth;
    el.classList.add(cls);
  }

  var groupOfRow = {};
  OP.SHOWN.forEach(function (entry) { entry[2].forEach(function (id) { groupOfRow[id] = entry[0]; }); });
  function shownItems(items) {
    var shown = state.settings.shown || {};
    return items.filter(function (item) { var g = groupOfRow[item.id]; return !g || shown[g] !== false; });
  }

  function findNext(items, now) {
    for (var i = 0; i < items.length; i++) if (items[i].time > now) return items[i];
    return null;
  }
  function countdown(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return 'in ' + s + ' sec';
    var m = Math.round(s / 60);
    if (m < 60) return 'in ' + m + ' min';
    return 'in ' + Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  }
  function rowClass(item) {
    return 'row' + (item.kind === 'holy' ? ' holy' : item.kind === 'fast' ? ' fast' : '');
  }

  // Which part of the day a moment falls in, for colours: night, dawn, day or dusk.
  function phaseAt(t, sun) {
    if (!E.isTime(t) || !sun) return 'day';
    if (E.isTime(sun.dawn) && t < sun.dawn) return 'night';
    if (E.isTime(sun.sunrise) && t < sun.sunrise) return 'dawn';
    if (E.isTime(sun.sunset) && t < sun.sunset) return 'day';
    if (E.isTime(sun.nightfall) && t < sun.nightfall) return 'dusk';
    return 'night';
  }

  // A title such as "Latest shema (סוף זמן קריאת שמע)": the Hebrew name is kept together on one line.
  function titleNodes(title) {
    var m = /^(.*) \(([^()]*[\u0590-\u05FF][^()]*)\)$/.exec(title || '');
    if (!m) return [document.createTextNode(title || '')];
    return [document.createTextNode(m[1] + ' '), h('span', { class: 'he-name', lang: 'he', text: '(' + m[2] + ')' })];
  }

  function rowFor(item, loc, ymd, extraClass, sun) {
    return h('li', null, h('button', {
      class: rowClass(item) + (extraClass || '') + (hasChoice(item) ? '' : ' row-fixed'), type: 'button', 'data-order': String(item.order),
      onclick: function () {
        if (item.opinion && hasChoice(item)) openOpinions(item.opinion, loc, ymd);
        else openLine(item, loc, ymd);
      }
    },
    h('span', { class: 'row-dot ' + phaseAt(item.time, sun), 'aria-hidden': 'true' }),
    h('span', { class: 'row-title' }, titleNodes(item.title)),
    h('span', { class: 'row-time' }, timeNode(item.time, loc.tz)),
    h('span', { class: 'row-sum', text: item.summary })));
  }

  function marksFor(day, settings) {
    var marks = [];
    day.today.names.forEach(function (name) {
      marks.push(h('li', { class: day.today.fast ? 'fast' : day.today.holy ? 'holy' : null, text: name }));
    });
    if (day.today.fast && !day.today.names.length) marks.push(h('li', { class: 'fast', text: 'Fast day' }));
    var omer = E.omerText(day.today.omer, settings);
    if (omer && day.today.names.indexOf(omer) < 0) marks.push(h('li', { text: omer }));  // Lag BaOmer is already the day's name
    if (settings.parsha && day.upcomingParsha) marks.push(h('li', { text: 'This Shabbat: ' + day.upcomingParsha }));
    return marks;
  }

  // ---------- the sky card ----------

  var SVGNS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs) {
    var el = document.createElementNS(SVGNS, tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) el.appendChild(arguments[i]);
    return el;
  }
  var skyCount = 0;

  // The sun's path through the whole civil day: above the line is daylight, below it the sun is down.
  // Dots mark dawn and nightfall; the glowing disc is the sun now.
  function skyChart(day, loc, isToday) {
    var W = 320, H = 122, TOP = 10, BASE = 92;
    var bounds = E.dayBounds(day.ymd, loc.tz), start = bounds[0], span = bounds[1] - bounds[0];
    var points = [], maxAlt = -90, minAlt = 90, i;
    for (i = 0; i <= 144; i++) {
      var t = start + (span * i) / 144, a = E.solarAltitude(t, loc.lat, loc.lon);
      points.push([t, a]); maxAlt = Math.max(maxAlt, a); minAlt = Math.min(minAlt, a);
    }
    var hi = Math.max(maxAlt, 28) + 8, lo = Math.min(Math.max(minAlt, -45), -22) - 3;
    function x(t) { return 10 + ((W - 20) * (t - start)) / span; }
    function y(a) { return TOP + ((BASE - TOP) * (hi - a)) / (hi - lo); }
    var horizon = y(0), id = 'sky' + (++skyCount), s = day.sun;
    var path = points.map(function (p, n) { return (n ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1); }).join('');
    var area = path + 'L' + x(points[points.length - 1][0]).toFixed(1) + ' ' + horizon.toFixed(1) + 'L' + x(start).toFixed(1) + ' ' + horizon.toFixed(1) + 'Z';

    var svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'sky-chart', role: 'img',
      'aria-label': 'The sun’s path today' + (E.isTime(s.sunrise) ? ', rising at ' + timeText(s.sunrise, loc.tz) : '') + (E.isTime(s.sunset) ? ' and setting at ' + timeText(s.sunset, loc.tz) : '') },
      sv('defs', null,
        sv('linearGradient', { id: id + '-glow', x1: '0', y1: '0', x2: '0', y2: '1' },
          sv('stop', { offset: '0', 'stop-color': '#FFD66E', 'stop-opacity': '.55' }),
          sv('stop', { offset: '1', 'stop-color': '#FFB347', 'stop-opacity': '0' })),
        sv('radialGradient', { id: id + '-sun' },
          sv('stop', { offset: '0', 'stop-color': '#FFE9A8', 'stop-opacity': '.95' }),
          sv('stop', { offset: '.35', 'stop-color': '#FFC54D', 'stop-opacity': '.45' }),
          sv('stop', { offset: '1', 'stop-color': '#FFB020', 'stop-opacity': '0' })),
        sv('clipPath', { id: id + '-up' }, sv('rect', { x: 0, y: 0, width: W, height: horizon.toFixed(1) })),
        sv('clipPath', { id: id + '-down' }, sv('rect', { x: 0, y: horizon.toFixed(1), width: W, height: (H - horizon).toFixed(1) }))));

    // stars, when it is night now
    if (isToday && phaseAt(Date.now(), s) === 'night') {
      var seed = day.ymd.y * 372 + day.ymd.m * 31 + day.ymd.d;
      for (i = 0; i < 18; i++) {
        seed = (seed * 9301 + 49297) % 233280; var sx = 6 + (seed / 233280) * (W - 12);
        seed = (seed * 9301 + 49297) % 233280; var sy = 4 + (seed / 233280) * (horizon - 14);
        seed = (seed * 9301 + 49297) % 233280;
        svg.appendChild(sv('circle', { cx: sx.toFixed(1), cy: sy.toFixed(1), r: (0.5 + (seed / 233280) * 0.8).toFixed(2), class: 'sky-star', style: 'animation-delay:' + (i * 0.37).toFixed(2) + 's' }));
      }
    }
    svg.appendChild(sv('rect', { x: 0, y: horizon.toFixed(1), width: W, height: (BASE - horizon + 2).toFixed(1), class: 'sky-ground' }));
    for (var hr = 3; hr < 24; hr += 3) {
      var tx = x(start + hr * E.HOUR);
      svg.appendChild(sv('line', { x1: tx.toFixed(1), x2: tx.toFixed(1), y1: BASE - 3, y2: BASE + 1, class: hr === 12 ? 'sky-tick noon' : 'sky-tick' }));
    }
    svg.appendChild(sv('path', { d: area, fill: 'url(#' + id + '-glow)', 'clip-path': 'url(#' + id + '-up)' }));
    svg.appendChild(sv('path', { d: path, class: 'sky-path-down', 'clip-path': 'url(#' + id + '-down)' }));
    svg.appendChild(sv('path', { d: path, class: 'sky-path-up', 'clip-path': 'url(#' + id + '-up)' }));
    svg.appendChild(sv('line', { x1: 0, x2: W, y1: horizon.toFixed(1), y2: horizon.toFixed(1), class: 'sky-horizon' }));

    function marker(t, cls, r) {
      if (!E.isTime(t)) return;
      svg.appendChild(sv('circle', { cx: x(t).toFixed(1), cy: y(E.solarAltitude(t, loc.lat, loc.lon)).toFixed(1), r: r, class: cls }));
    }
    marker(s.dawn, 'sky-mark', 2.6);
    marker(s.nightfall, 'sky-mark', 2.6);
    marker(s.sunrise, 'sky-mark sun-edge', 3.4);
    marker(s.sunset, 'sky-mark sun-edge', 3.4);
    function label(t, text) {
      if (!E.isTime(t)) return;
      var lx = Math.max(40, Math.min(W - 40, x(t)));
      svg.appendChild(sv('text', { x: lx.toFixed(1), y: BASE + 17, class: 'sky-label', 'text-anchor': 'middle' }, document.createTextNode(text)));
    }
    label(s.sunrise, '↑ ' + timeText(s.sunrise, loc.tz));
    label(s.sunset, '↓ ' + timeText(s.sunset, loc.tz));

    var now = null;
    if (isToday) {
      var halo = sv('circle', { r: 17, fill: 'url(#' + id + '-sun)' });
      var disc = sv('circle', { r: 5.6, class: 'sky-sun' });
      var stem = sv('line', { y1: TOP - 4, y2: BASE, class: 'sky-now' });
      svg.appendChild(stem); svg.appendChild(halo); svg.appendChild(disc);
      now = function (t) {
        var px = x(Math.max(start, Math.min(start + span, t))), alt = E.solarAltitude(t, loc.lat, loc.lon), py = y(alt);
        stem.setAttribute('x1', px.toFixed(1)); stem.setAttribute('x2', px.toFixed(1));
        [halo, disc].forEach(function (c) { c.setAttribute('cx', px.toFixed(1)); c.setAttribute('cy', py.toFixed(1)); });
        halo.style.opacity = alt > -1 ? '1' : '0';
        disc.setAttribute('class', alt > -1 ? 'sky-sun' : 'sky-sun down');
      };
      now(Date.now());
    }
    return { el: svg, now: now };
  }

  // Draws one day into `host`. o: {id, loc, date (null = today there), onDate(ymd or null), live, redraw}
  function renderDay(host, o) {
    var loc = o.loc, now = Date.now();
    var todayThere = E.todayAt(loc.tz, now);
    var ymd = o.date || todayThere, isToday = E.sameYMD(ymd, todayThere);
    var day = E.computeDay(loc, ymd, state.settings), items = shownItems(day.items);
    if (o.live) live = null;
    host.textContent = '';
    function go(next) { o.onDate(E.sameYMD(next, E.todayAt(loc.tz)) ? null : next); }
    host.swipe = function (dir) { go(E.addDays(ymd, dir)); };

    // The installed app opens the phone's own date picker. Inside another page (Claude's viewer) browsers
    // refuse to open it, and some computers never do, so our own month picker opens instead.
    var picker = h('input', { type: 'date', class: 'date-native', id: o.id + '-date', value: isoOf(ymd), tabindex: '-1', 'aria-hidden': 'true',
      onchange: function () { var picked = parseISO(picker.value); if (picked) go(picked); } });
    function pickDate() {
      var topLevel = false;
      try { topLevel = window.self === window.top; } catch (e) { topLevel = false; }
      // Android's own date picker is used in the installed app; everywhere else (iPhone included) our own one.
      if (topLevel && typeof picker.showPicker === 'function' && /Android/i.test(navigator.userAgent)) {
        try { picker.showPicker(); return; } catch (e) { /* fall back to our own */ }
      }
      openDatePicker(ymd, todayThere, go);
    }
    host.appendChild(h('div', { class: 'day-nav' },
      h('button', { class: 'nav-btn', type: 'button', 'aria-label': 'Previous day', onclick: function () { slideFrom = -1; go(E.addDays(ymd, -1)); } }, chevron(-1)),
      h('h1', null, longDate(ymd), h('small', { text: isToday ? 'Today · ' + ymd.y : String(ymd.y) })),
      h('button', { class: 'nav-btn', type: 'button', 'aria-label': 'Next day', onclick: function () { slideFrom = 1; go(E.addDays(ymd, 1)); } }, chevron(1))));
    host.appendChild(h('div', { class: 'day-tools' },
      isToday ? null : h('button', { class: 'chip-btn primary', type: 'button', text: 'Back to today', onclick: function () { o.onDate(null); } }),
      h('span', { class: 'date-pick' }, h('button', { class: 'chip-btn', type: 'button', id: o.id + '-pick', text: 'Pick a date', onclick: pickDate }), picker)));

    // The sky card: Hebrew date, what the day is, the sun's path and, today, the next zman.
    var phase = isToday ? phaseAt(now, day.sun) : 'other';
    var card = h('section', { class: 'sky sky-' + phase, 'aria-label': 'The day at a glance' },
      h('p', { class: 'hebrew-date' }, h('b', { lang: 'he', text: day.today.hebrew }), h('span', { text: day.today.text })));
    var marks = marksFor(day, state.settings);
    if (marks.length) card.appendChild(h('ul', { class: 'marks' }, marks));
    var chart = skyChart(day, loc, isToday);
    card.appendChild(chart.el);
    var nextBox = null, nextParts = null;
    if (isToday && o.live) {
      nextParts = { title: h('span', { class: 'next-title' }), time: h('span', { class: 'next-time' }), wait: h('span', { class: 'next-in' }) };
      nextBox = h('div', { class: 'next' }, h('span', { class: 'next-label', text: 'Next' }), nextParts.title, nextParts.time, nextParts.wait);
      card.appendChild(nextBox);
    }
    host.appendChild(card);
    var mevarchim = mevarchimCard(ymd);
    if (mevarchim) host.appendChild(mevarchim);

    var upcoming = isToday ? findNext(items, now) : null;
    var list = h('ul', { class: 'rows' });
    if (day.hour && state.settings.shown.hour) {
      var hourItem = { id: 'hour', opinion: 'hour', title: day.hour.title, lengthText: E.formatLength(day.hour.length, state.settings) };
      list.appendChild(h('li', null, h('button', { class: 'row' + (hasChoice(hourItem) ? '' : ' row-fixed'), type: 'button', onclick: function () {
          if (hasChoice(hourItem)) openOpinions('hour', loc, ymd); else openInfo(hourItem, loc, basisOf(hourItem));
        } },
        h('span', { class: 'row-dot hour', 'aria-hidden': 'true' }),
        h('span', { class: 'row-title' }, titleNodes(day.hour.title)),
        h('span', { class: 'row-time', text: E.formatLength(day.hour.length, state.settings) }),
        h('span', { class: 'row-sum', text: day.hour.summary }))));
    }
    host.appendChild(list);
    var turned = false;
    items.forEach(function (item) {
      if (item.next && !turned) {
        turned = true;
        var names = day.tomorrow.names.slice();
        var omer = E.omerText(day.tomorrow.omer, state.settings);
        if (omer) names.push(omer);
        host.appendChild(h('div', { class: 'turn' },
          h('span', { class: 'turn-chip', text: 'After sunset' }),
          h('span', { class: 'he', lang: 'he', text: day.tomorrow.hebrew }),
          h('span', { class: 'turn-text', text: [day.tomorrow.text].concat(names).join(' · ') })));
        list = h('ul', { class: 'rows' });
        host.appendChild(list);
      }
      var extra = '';
      if (isToday && item.time <= now && !state.settings.past) extra += ' past';
      if (upcoming && item === upcoming) extra += ' is-next';
      list.appendChild(rowFor(item, loc, ymd, extra, day.sun));
    });
    if (!list.firstChild) list.remove();

    host.appendChild(h('p', { class: 'note', text: 'Times are on the clock in ' + loc.name + ' (' + zoneLabel(loc.tz, E.dayBounds(ymd, loc.tz)[0] + 12 * E.HOUR) +
      '). Tap a time to see the other opinions for it. Swipe sideways for the next or previous day.' }));

    if (isToday && o.live) {
      live = { loc: loc, ymd: ymd, day: day, items: items, parts: nextParts, box: nextBox, chart: chart, card: card, phase: phase,
        nextOrder: upcoming ? upcoming.order : -1, later: null, redraw: o.redraw };
      updateLive(now);
    }
    host.classList.add('swipe-zone');
    applySlide(host);
  }

  function updateLive(now) {
    if (!live) return;
    var item = findNext(live.items, now), fromTomorrow = false;
    if (!item) {
      if (!live.later) live.later = shownItems(E.computeDay(live.loc, E.addDays(live.ymd, 1), state.settings).items);
      item = findNext(live.later, now);
      fromTomorrow = true;
    }
    if (live.chart.now) live.chart.now(now);
    var phase = phaseAt(now, live.day.sun);
    if (phase !== live.phase) { live.card.className = 'sky sky-' + phase; live.phase = phase; }
    if (!item || !live.parts) { if (live.box) live.box.hidden = true; return; }
    live.box.hidden = false;
    var key = item.id + '|' + item.time;
    if (live.shown !== key) {  // rebuilt only when the next time changes, not every second
      live.shown = key;
      live.parts.title.textContent = '';
      titleNodes(item.title).forEach(function (n) { live.parts.title.appendChild(n); });
      live.parts.time.textContent = '';
      timeNode(item.time, live.loc.tz).forEach(function (n) { if (n) live.parts.time.appendChild(n); });
    }
    var wait = (fromTomorrow ? 'Tomorrow · ' : '') + countdown(item.time - now);
    if (live.parts.wait.textContent !== wait) live.parts.wait.textContent = wait;
  }

  function chevron(dir) {
    return sv('svg', { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
      sv('path', { d: dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7' }));
  }

  function typing() {
    var el = document.activeElement;
    return !!el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && $('main').contains(el);
  }
  // Runs every second, and at once when the app comes back to the front. Only what the clock has overtaken is drawn
  // again, so a half-filled form or a place in a list is never lost by looking at another app.
  function tick() {
    if (document.hidden) return;
    var now = Date.now(), clock = $('lookup-now');
    if (clock && view.tab === 'lookup' && view.lookup) {
      var text = nowThere(view.lookup);
      if (clock.textContent !== text) clock.textContent = text;
    }
    if (!live) {   // a page with no countdown: only a new day changes it
      if (view.tab !== 'lookup' && !typing() && $('sheet').hidden && !E.sameYMD(E.todayAt(state.home.tz, now), shownToday)) render();
      return;
    }
    var item = findNext(live.items, now);
    var stale = !E.sameYMD(E.todayAt(live.loc.tz, now), live.ymd) || (item ? item.order : -1) !== live.nextOrder;
    if (stale && !typing()) { (live.redraw || render)(); return; }
    updateLive(now);
  }

  // "Today" when the page was last drawn. After midnight, a page that was showing today moves on with it.
  var shownToday = null;
  function keepUpWithToday() {
    var today = E.todayAt(state.home.tz), was = shownToday;
    shownToday = today;
    if (view.date && E.sameYMD(view.date, today)) view.date = null;
    if (was && !E.sameYMD(was, today) && view.picked && E.sameYMD(view.picked, was)) {
      view.picked = today;
      view.month = { y: today.y, m: today.m };
    }
  }

  // ---------- Today ----------

  function renderToday() {
    var host = $('view-today');
    live = null;
    host.textContent = '';
    if (!state.chosen && canUsePosition()) {
      // The installed app can ask the phone where it is; the zmanim then follow the phone.
      var status = h('span', { class: 'banner-status', role: 'status' });
      host.appendChild(h('div', { class: 'banner' },
        h('span', { text: 'Showing ' + state.home.name + ' for now. Use this phone’s location instead?' }),
        h('span', { class: 'banner-actions' },
          h('button', { class: 'chip-btn primary', type: 'button', id: 'banner-locate', text: 'Use my location', onclick: function (ev) {
            var button = ev.currentTarget;
            button.disabled = true;
            status.textContent = 'Finding where you are…';
            readPosition(function (place) {
              state.home = place; state.chosen = true; saveStore(); view.date = null; render();
            }, function () {
              button.disabled = false;
              status.textContent = 'The phone didn’t share its location. Allow location for this app in the phone’s settings, or pick a town.';
            });
          } }),
          h('button', { class: 'chip-btn', type: 'button', text: 'Pick a town', onclick: function () { location.hash = '#lookup'; } }),
          h('button', { class: 'chip-btn', type: 'button', text: 'Keep ' + state.home.name, onclick: function () { state.chosen = true; saveStore(); render(); } })),
        status));
    } else if (!state.chosen) {
      host.appendChild(h('div', { class: 'banner' },
        h('span', { text: 'Showing ' + state.home.name + '. Is that where you are?' }),
        h('span', { class: 'banner-actions' },
          h('button', { class: 'chip-btn', type: 'button', text: 'Yes', onclick: function () { state.chosen = true; saveStore(); render(); } }),
          h('button', { class: 'chip-btn primary', type: 'button', text: 'Change place', onclick: function () { location.hash = '#lookup'; } }))));
    }
    var dayHost = h('div');
    host.appendChild(dayHost);
    renderDay(dayHost, { id: 'today', loc: state.home, date: view.date, live: true, redraw: renderToday, onDate: function (ymd) { view.date = ymd; render(); } });
  }

  // ---------- Calendar ----------

  var agendaCache = { key: null, entries: null };

  // The moon as it looks on a day of the Hebrew month (new on the 1st, full on the 15th).
  function moonGlyph(day) {
    var r = 4.5, c = 5, p = ((day - 1) % 29.53) / 29.53, k = Math.cos(2 * Math.PI * p), rx = Math.abs(k) * r;
    var lit = p < 0.5
      ? 'M' + c + ' ' + (c - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + c + ' ' + (c + r) + 'A' + rx.toFixed(2) + ' ' + r + ' 0 0 ' + (k > 0 ? 0 : 1) + ' ' + c + ' ' + (c - r) + 'Z'
      : 'M' + c + ' ' + (c - r) + 'A' + r + ' ' + r + ' 0 0 0 ' + c + ' ' + (c + r) + 'A' + rx.toFixed(2) + ' ' + r + ' 0 0 ' + (k > 0 ? 1 : 0) + ' ' + c + ' ' + (c - r) + 'Z';
    return sv('svg', { class: 'cal-moon', width: 10, height: 10, viewBox: '0 0 10 10', 'aria-hidden': 'true' },
      sv('circle', { cx: c, cy: c, r: r, class: 'moon-dark' }), sv('path', { d: lit, class: 'moon-lit' }));
  }

  function specialRows(day) {
    return shownItems(day.items).filter(function (i) { return i.kind === 'holy' || i.kind === 'fast' || i.kind === 'chametz'; });
  }

  function renderCalendar() {
    var host = $('view-calendar'), loc = state.home, today = E.todayAt(loc.tz);
    if (!view.month) view.month = { y: today.y, m: today.m };
    if (!view.picked) view.picked = today;
    var y = view.month.y, m = view.month.m, count = E.daysInMonth(y, m), inIsrael = E.scheduleFor(loc, state.settings);
    host.textContent = '';
    host.classList.add('swipe-zone');
    host.swipe = function (dir) { shift(dir); };
    function shift(by) {
      slideFrom = by;
      var total = y * 12 + (m - 1) + by;
      view.month = { y: Math.floor(total / 12), m: (total % 12 + 12) % 12 + 1 };
      view.picked = (view.month.y === today.y && view.month.m === today.m) ? today : { y: view.month.y, m: view.month.m, d: 1 };
      render();
    }
    var infos = [];
    for (var d = 1; d <= count; d++) infos.push(E.dayInfo({ y: y, m: m, d: d }, inIsrael));
    var first = infos[0], last = infos[count - 1];
    var hebrewSpan = first.monthName === last.monthName ? first.monthName + ' ' + first.year
      : first.monthName + ' – ' + last.monthName + ' ' + last.year;

    host.appendChild(h('div', { class: 'day-nav' },
      h('button', { class: 'nav-btn', type: 'button', 'aria-label': 'Previous month', onclick: function () { shift(-1); } }, chevron(-1)),
      h('h1', { class: 'month-title' }, MONTHS[m - 1] + ' ' + y, h('small', { text: hebrewSpan })),
      h('button', { class: 'nav-btn', type: 'button', 'aria-label': 'Next month', onclick: function () { shift(1); } }, chevron(1))));
    host.appendChild(h('div', { class: 'day-tools' },
      y === today.y && m === today.m ? null : h('button', { class: 'chip-btn primary', type: 'button', text: 'This month',
        onclick: function () { view.month = { y: today.y, m: today.m }; view.picked = today; render(); } }),
      h('button', { class: 'chip-btn', type: 'button', text: 'Molad times', onclick: function () { openMoladot(null); } })));

    var grid = h('div', { class: 'cal-grid' });
    GRID_DAYS.forEach(function (name) { grid.appendChild(h('div', { class: 'cal-dow', text: name })); });
    for (var blank = E.weekdayOf({ y: y, m: m, d: 1 }); blank > 0; blank--) grid.appendChild(h('div'));
    infos.forEach(function (info, index) {
      var ymd = { y: y, m: m, d: index + 1 };
      var cls = 'cal-cell' + (info.holy ? ' holy' : info.fast ? ' fast' : '') +
        (E.sameYMD(ymd, today) ? ' is-today' : '') + (E.sameYMD(ymd, view.picked) ? ' is-picked' : '');
      var dots = h('span', { class: 'cal-dots' }, moonGlyph(info.day));
      if (info.roshChodesh) dots.appendChild(h('u', { class: 'moon' }));
      if (info.holiday && !info.festival && !info.fast) dots.appendChild(h('u'));
      grid.appendChild(h('button', { class: cls, type: 'button',
        'aria-label': longDate(ymd) + ', ' + info.text + (info.names.length ? ', ' + info.names.join(', ') : ''),
        'aria-pressed': E.sameYMD(ymd, view.picked) ? 'true' : 'false',
        onclick: function () { view.picked = ymd; render(); } },
      h('b', { text: String(ymd.d) }), h('i', { lang: 'he', text: info.hebrewDay }), dots));
    });
    host.appendChild(grid);

    function swatch(style, label) { var u = h('u'); u.setAttribute('style', style); return h('span', null, u, label); }
    host.appendChild(h('div', { class: 'cal-key' },
      swatch('background:var(--holy-fill);box-shadow:inset 0 0 0 1px var(--holy)', 'Shabbat and chag'),
      swatch('background:var(--fast-fill);box-shadow:inset 0 0 0 1px var(--fast)', 'Fast'),
      swatch('border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--ink-2)', 'Rosh Chodesh'),
      swatch('border-radius:50%;background:var(--accent)', 'Other special day')));

    // The picked day.
    var picked = view.picked, pickedDay = E.computeDay(loc, picked, state.settings);
    var card = h('div', { class: 'picked' },
      h('p', { class: 'picked-he', lang: 'he', text: pickedDay.today.hebrew }),
      h('h2', { text: longDate(picked) + ', ' + picked.y }),
      h('p', { text: [pickedDay.today.text].concat(pickedDay.today.names).concat(E.omerText(pickedDay.today.omer, state.settings) || []).join(' · ') }));
    var rows = specialRows(pickedDay);
    if (rows.length) {
      var list = h('ul', { class: 'rows' });
      rows.forEach(function (item) { list.appendChild(rowFor(item, loc, picked, '', pickedDay.sun)); });
      card.appendChild(list);
    }
    var mevarchim = mevarchimCard(picked);
    if (mevarchim) card.appendChild(mevarchim);
    card.appendChild(h('p', { text: 'Sunrise ' + timeText(pickedDay.sun.sunrise, loc.tz) + ' · Sunset ' + timeText(pickedDay.sun.sunset, loc.tz) +
      ' · Nightfall ' + timeText(pickedDay.sun.nightfall, loc.tz) }));
    card.appendChild(h('button', { class: 'chip-btn primary', type: 'button', text: 'All zmanim for this day',
      onclick: function () { view.date = E.sameYMD(picked, today) ? null : picked; location.hash = '#today'; } }));
    host.appendChild(card);

    // Shabbat, chagim and fasts in this month, filled in a moment later so the grid shows first.
    var agenda = h('div', { class: 'agenda' }, h('h2', { text: 'Shabbat, chagim and fasts in ' + MONTHS[m - 1] }),
      h('p', { class: 'note', text: 'Working out the times…' }));
    host.appendChild(agenda);
    var stamp = view.month;
    var cacheKey = [y, m, loc.lat, loc.lon, loc.tz, loc.elev, JSON.stringify(state.settings)].join('|');
    setTimeout(function () {
      if (view.tab !== 'calendar' || view.month !== stamp || !agenda.isConnected) return;
      // Every day of the month is checked, so an erev on the last day still shows its candle lighting.
      var entries = agendaCache.key === cacheKey ? agendaCache.entries : null;
      if (!entries) {
        entries = [];
        for (var dd = 1; dd <= count; dd++) {
          var ymd = { y: y, m: m, d: dd }, day = E.computeDay(loc, ymd, state.settings), special = specialRows(day);
          if (special.length) entries.push({ ymd: ymd, day: day, rows: special });
        }
        agendaCache = { key: cacheKey, entries: entries };
      }
      agenda.removeChild(agenda.lastChild);
      if (!entries.length) agenda.appendChild(h('p', { class: 'note', text: 'Nothing this month.' }));
      entries.forEach(function (entry) {
        var t = entry.day.today, next = entry.day.tomorrow, names = t.names.slice();
        var erev = 'Erev ' + next.names[0];
        // Erev Pesach, Erev Yom Kippur and a few others are already the day's own name.
        if ((next.holy || next.fast) && !(t.holy || t.fast) && next.names.length && names.indexOf(erev) < 0) names.push(erev);
        var kind = t.fast || next.fast && !t.holy ? 'fast' : 'holy';
        var button = h('button', { class: 'agenda-day ' + kind, type: 'button', onclick: function () { view.picked = entry.ymd; render(); $('main').scrollTop = 0; } },
          h('b', { text: shortDate(entry.ymd) + (names.length ? ' · ' + names.join(' · ') : '') }));
        entry.rows.forEach(function (item) {
          button.appendChild(h('span', { class: 'agenda-row' }, h('span', null, titleNodes(item.title)), h('span', { class: 't', text: timeText(item.time, loc.tz) })));
        });
        agenda.appendChild(button);
      });
    }, 30);
    applySlide(grid);
  }

  // ---------- Any place ----------

  var places = { meta: null, tiers: {}, loading: {}, failed: false };

  var FOLD = { 'ł': 'l', 'ø': 'o', 'đ': 'd', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ı': 'i' };
  function keyOf(text) {
    return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u0591-\u05c7]/g, '')
      .replace(/[łøđßæœı]/g, function (c) { return FOLD[c]; }).replace(/[^\p{L}\p{N}]/gu, '');
  }
  // Folds the different ways one Hebrew name gets spelled in English (Petach Tikva, Petah Tiqwa).
  function looseOf(key) {
    var k = key.replace(/q/g, 'k').replace(/kh/g, 'h').replace(/ch/g, 'h').replace(/tz/g, 'z').replace(/ts/g, 'z').replace(/w/g, 'v')
      .replace(/ei/g, 'e').replace(/ey/g, 'e').replace(/iyy/g, 'i').replace(/yy/g, 'y').replace(/(.)\1+/g, '$1');
    return k.length > 3 && k.charAt(k.length - 1) === 'h' ? k.slice(0, -1) : k;
  }

  function fetchText(path) { return fetch(path).then(function (r) { if (!r.ok) throw new Error(path); return r.text(); }); }
  function loadTier(n) {
    if (places.tiers[n]) return Promise.resolve();
    if (places.loading[n]) return places.loading[n];
    var meta = places.meta ? Promise.resolve() : fetchText('data/places-meta.json').then(function (t) { places.meta = JSON.parse(t); });
    places.loading[n] = Promise.all([meta, fetchText('data/places-' + n + '.csv')]).then(function (got) {
      var lines = got[1].split('\n'), rows = [], keys = [], alts = [];
      for (var i = 1; i < lines.length; i++) {
        if (!lines[i]) continue;
        var f = lines[i].split(',');
        rows.push(f);
        keys.push(keyOf(f[0]));
        alts.push(f[7] ? f[7].split(';').map(keyOf).join('|') : '');
      }
      places.tiers[n] = { rows: rows, keys: keys, alts: alts, loose: null };
      places.failed = false;
    }).catch(function () { places.failed = true; places.loading[n] = null; });
    return places.loading[n];
  }
  function placeFromRow(f) {
    return { name: f[0], region: places.meta.regions[+f[1]] || '', cc: f[2], lat: +f[3], lon: +f[4], tz: places.meta.tz[+f[5]], elev: f[6] === '' ? null : +f[6] };
  }
  function searchPlaces(query) {
    var q = keyOf(query), found = [];
    if (q.length < 2) return found;
    // The loose spelling is only trusted when folding left most of the letters ("zzzzqq" folds to "zk", which matches anything).
    var ql = looseOf(q), looseOk = ql.length >= 2 && ql.length * 2 >= q.length;
    [1, 2].forEach(function (n) {
      var tier = places.tiers[n];
      if (!tier) return;
      if (!tier.loose) tier.loose = tier.keys.map(looseOf);
      for (var i = 0; i < tier.rows.length; i++) {
        var k = tier.keys[i], score = -1, alt = null;
        if (k.lastIndexOf(q, 0) === 0) score = k.length === q.length ? 0 : 1;
        else if (looseOk && tier.loose[i].lastIndexOf(ql, 0) === 0) score = 2;
        else if (tier.alts[i] && ('|' + tier.alts[i]).indexOf('|' + q) >= 0) { score = 3; alt = true; }
        else if (q.length >= 3 && k.indexOf(q) > 0) score = 4;
        else if (looseOk && ql.length >= 4 && tier.loose[i].indexOf(ql) > 0) score = 5;
        if (score < 0) continue;
        // Places the Halachic Times app itself lists (they carry an elevation) come first among equals.
        found.push({ row: tier.rows[i], score: score, rank: (tier.rows[i][6] !== '' ? 0 : 1), order: (n - 1) * 1e6 + i, alt: alt });
      }
    });
    found.sort(function (a, b) { return a.score - b.score || a.rank - b.rank || a.order - b.order; });
    return found.slice(0, 40);
  }
  function matchedAlias(row, query) {
    var q = keyOf(query), names = (row[7] || '').split(';');
    for (var i = 0; i < names.length; i++) if (keyOf(names[i]).lastIndexOf(q, 0) === 0) return names[i];
    return null;
  }

  function placeButton(place, note, onPick) {
    return h('li', null, h('button', { class: 'place-btn', type: 'button', onclick: onPick },
      h('b', { text: place.name + (note ? ' (' + note + ')' : '') }),
      h('span', { text: placeSub(place) || place.lat.toFixed(3) + ', ' + place.lon.toFixed(3) })));
  }
  function pickLookup(place) {
    view.lookup = clone(place); view.lookupDate = null; view.query = '';
    render();
    $('main').scrollTop = 0;
  }

  var resultsToken = 0;
  function updateResults() {
    var list = $('lookup-results'), input = $('lookup-q');
    if (!list || !input) return;
    var query = input.value;
    view.query = query;
    var token = ++resultsToken;
    list.textContent = '';
    if (keyOf(query).length < 2) return;
    if (!places.tiers[1]) {
      if (places.failed) {
        list.appendChild(h('li', { class: 'note', text: 'The list of places did not load. Check the connection, then type again.' }));
        return;
      }
      list.appendChild(h('li', { class: 'note', text: 'Loading the list of places…' }));
      loadTier(1).then(function () { if (token === resultsToken) updateResults(); });
      return;
    }
    var found = searchPlaces(query);
    found.forEach(function (hit) {
      var place = placeFromRow(hit.row);
      list.appendChild(placeButton(place, hit.alt ? matchedAlias(hit.row, query) : null, function () { pickLookup(place); }));
    });
    if (!found.length) list.appendChild(h('li', { class: 'note', text: places.tiers[2] ? 'No town by that name. Check the spelling, or enter its coordinates below.' : 'Nothing among the larger towns.' }));
    if (!places.tiers[2]) {
      list.appendChild(h('li', null, h('button', { class: 'chip-btn', type: 'button', id: 'lookup-more', text: 'Search smaller towns too',
        onclick: function (ev) {
          ev.currentTarget.textContent = 'Loading smaller towns…';
          ev.currentTarget.disabled = true;
          loadTier(2).then(function () {
            if (places.tiers[2]) updateResults();
            else { var more = $('lookup-more'); if (more) { more.disabled = false; more.textContent = 'Could not load them. Try again'; } }
          });
        } })));
    }
  }

  function zoneOptions() {
    var zones = [];
    try { zones = Intl.supportedValuesOf('timeZone'); } catch (e) { zones = []; }
    if (!zones.length && places.meta) zones = places.meta.tz.slice().sort();
    if (!zones.length) zones = [deviceZone(), 'UTC'];
    if (zones.indexOf('UTC') < 0) zones.push('UTC');
    return zones;
  }
  // True where the page may ask for the phone's location: the installed app, not the page inside Claude.
  function canUsePosition() {
    try {
      if (!navigator.geolocation || !window.isSecureContext) return false;
      if (document.featurePolicy) return document.featurePolicy.allowsFeature('geolocation');
      return window.self === window.top;
    } catch (e) { return false; }
  }

  function distanceKm(lat1, lon1, lat2, lon2) {
    var rad = Math.PI / 180, x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad), y = (lat2 - lat1) * rad;
    return 6371 * Math.sqrt(x * x + y * y);
  }
  // The nearest larger town, to give a position a name. Needs the first list of places.
  function nearestTown(lat, lon) {
    var tier = places.tiers[1], best = null, bestKm = 1e9;
    if (!tier) return null;
    for (var i = 0; i < tier.rows.length; i++) {
      var f = tier.rows[i];
      if (f[8] === '1') continue;   // a neighbourhood: name the town, not the quarter
      if (Math.abs(f[3] - lat) > 0.5 || Math.abs(f[4] - lon) > 0.8) continue;
      var km = distanceKm(lat, lon, +f[3], +f[4]);
      if (km < bestKm) { bestKm = km; best = f; }
    }
    return best && bestKm <= 40 ? { place: placeFromRow(best), km: bestKm } : null;
  }
  // Where the phone is now, as a place. Height comes from the GPS when it gives one (it is approximate).
  function positionPlace(pos) {
    var lat = +pos.coords.latitude.toFixed(4), lon = +pos.coords.longitude.toFixed(4);
    var place = { name: 'Where I am now', region: '', cc: '', lat: lat, lon: lon, tz: deviceZone(), elev: null, gps: true };
    var height = pos.coords.altitude;
    if (typeof height === 'number' && isFinite(height) && height > 0 && height < 9000) place.elev = Math.round(height);
    var near = nearestTown(lat, lon);
    if (near) {
      place.name = near.km < 3 ? near.place.name : 'Near ' + near.place.name;
      place.region = near.place.region; place.cc = near.place.cc;
      if (place.elev == null && near.km < 5 && near.place.elev != null) place.elev = near.place.elev;
    }
    return place;
  }
  function readPosition(onPlace, onFail) {
    if (!canUsePosition()) { if (onFail) onFail(); return; }
    loadTier(1).then(function () {
      navigator.geolocation.getCurrentPosition(function (pos) { onPlace(positionPlace(pos)); },
        function () { if (onFail) onFail(); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 300000 });
    });
  }
  // When "my place" is the phone's own position, move it along as the phone moves.
  var following = false;
  function followPosition() {
    if (!state.home || !state.home.gps || following) return;
    following = true;
    readPosition(function (place) {
      following = false;
      if (distanceKm(place.lat, place.lon, state.home.lat, state.home.lon) < 0.5 && place.tz === state.home.tz) return;
      state.home = place;
      saveStore();
      if (!typing()) render();
    }, function () { following = false; });
  }

  function nowThere(place) { return 'It is now ' + timeText(Date.now(), place.tz) + ' there.'; }

  function renderLookup() {
    var host = $('view-lookup');
    host.textContent = '';
    host.appendChild(h('h1', { class: 'plain', text: 'Zmanim for any place' }));
    host.appendChild(h('p', { class: 'lead', text: 'Type a town in English or Hebrew, then pick it from the list.' }));
    var input = h('input', { type: 'search', id: 'lookup-q', placeholder: 'Town or city', autocomplete: 'off', autocapitalize: 'words',
      'aria-label': 'Town or city', value: view.query || '' });
    var timer = null;
    input.addEventListener('input', function () { places.failed = false; clearTimeout(timer); timer = setTimeout(updateResults, 140); });
    input.addEventListener('focus', function () { loadTier(1); });
    host.appendChild(h('div', { class: 'search' }, input));
    host.appendChild(h('ul', { class: 'results', id: 'lookup-results' }));

    if (view.lookup) {
      var place = view.lookup, isHome = samePlace(place, state.home);
      var savedIndex = favoriteIndex(place);
      var dayHost = h('div');
      function drawDay() {
        if (view.lookupDate && E.sameYMD(view.lookupDate, E.todayAt(place.tz))) view.lookupDate = null;
        renderDay(dayHost, { id: 'lookup', loc: place, date: view.lookupDate, live: true, redraw: drawDay, onDate: function (ymd) { view.lookupDate = ymd; drawDay(); } });
      }
      var elevation = h('input', { type: 'number', id: 'lookup-elevation', min: '0', max: '9000', step: '1', inputmode: 'numeric',
        value: place.elev == null ? '' : String(place.elev), placeholder: '0' });
      elevation.addEventListener('change', function () {
        var value = elevation.value === '' ? null : Math.max(0, Math.min(9000, Math.round(+elevation.value || 0)));
        elevation.value = value == null ? '' : String(value);
        place.elev = value;
        if (samePlace(place, state.home)) state.home.elev = value;
        state.saved.forEach(function (p) { if (samePlace(p, place)) p.elev = value; });
        saveStore();
        drawDay();
      });
      host.appendChild(h('div', { class: 'place-card' },
        h('h2', { text: place.name }),
        h('p', { text: [placeSub(place), place.lat.toFixed(4) + ', ' + place.lon.toFixed(4)].filter(Boolean).join(' · ') }),
        h('p', { id: 'lookup-now', text: nowThere(place) }),
        h('p', null, h('label', { class: 'inline-field' }, 'Elevation', elevation, 'metres')),
        h('div', { class: 'day-tools' },
          isHome ? h('span', { class: 'note', text: 'This is your place.' })
            : h('button', { class: 'chip-btn primary', type: 'button', text: 'Make this my place',
              onclick: function () { state.home = clone(place); delete state.home.gps; state.chosen = true; saveStore(); view.date = null; location.hash = '#today'; render(); } }),
          h('button', { class: 'chip-btn', type: 'button', id: 'lookup-favorite', text: savedIndex >= 0 ? 'Remove from favorites' : 'Add to favorites',
            onclick: function () {
              if (savedIndex >= 0) state.saved.splice(savedIndex, 1); else state.saved.push(favoriteOf(place));
              saveStore(); render();
            } }),
          h('button', { class: 'chip-btn', type: 'button', text: 'Close', onclick: function () { view.lookup = null; render(); } }))));
      host.appendChild(dayHost);
      drawDay();
      if (view.query) updateResults();
      return;
    }

    host.appendChild(h('h2', { class: 'subhead', text: 'My place' }));
    host.appendChild(h('ul', { class: 'results' }, placeButton(state.home, null, function () { pickLookup(state.home); })));
    if (canUsePosition()) {
      var status = h('span', { class: 'note' });
      host.appendChild(h('div', { class: 'day-tools', style: 'justify-content:flex-start' },
        h('button', { class: 'chip-btn primary', type: 'button', id: 'lookup-here', text: 'Follow this phone’s location', onclick: function () {
          status.textContent = 'Finding where you are…';
          readPosition(function (place) {
            state.home = place; state.chosen = true; saveStore(); view.date = null; view.lookup = null;
            if (location.hash === '#today') render(); else location.hash = '#today';
          }, function () { status.textContent = 'The phone would not share its location. Search for the town instead.'; });
        } }), status));
    }
    if (state.saved.length) {
      host.appendChild(h('h2', { class: 'subhead', text: 'Favorite places' }));
      host.appendChild(h('ul', { class: 'results' }, state.saved.map(function (p) { return placeButton(p, null, function () { pickLookup(p); }); })));
    }

    host.appendChild(h('h2', { class: 'subhead', text: 'By coordinates' }));
    host.appendChild(h('p', { class: 'lead', text: 'For a place that is not in the list. Use decimal degrees: north and east are positive, south and west negative.' }));
    var name = h('input', { type: 'text', id: 'mc-name', autocomplete: 'off', placeholder: 'For example: Bungalow colony' });
    var lat = h('input', { type: 'number', id: 'mc-lat', step: 'any', min: '-90', max: '90', inputmode: 'decimal', placeholder: '41.6556' });
    var lon = h('input', { type: 'number', id: 'mc-lon', step: 'any', min: '-180', max: '180', inputmode: 'decimal', placeholder: '-74.6893' });
    var elev = h('input', { type: 'number', id: 'mc-elev', step: '1', min: '0', max: '9000', inputmode: 'numeric', placeholder: '0' });
    var zone = h('select', { id: 'mc-zone' }, zoneOptions().map(function (z) { return h('option', { value: z, text: z.replace(/_/g, ' '), selected: z === deviceZone() }); }));
    var problem = h('p', { class: 'note', role: 'alert' });
    host.appendChild(h('form', { id: 'mc-form', novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      var la = parseFloat(lat.value), lo = parseFloat(lon.value);
      if (!(la >= -90 && la <= 90) || !(lo >= -180 && lo <= 180)) { problem.textContent = 'Enter a latitude between -90 and 90 and a longitude between -180 and 180.'; return; }
      problem.textContent = '';
      pickLookup({ name: name.value.trim() || la.toFixed(3) + ', ' + lo.toFixed(3), region: '', cc: '', lat: +la.toFixed(5), lon: +lo.toFixed(5),
        tz: zone.value, elev: elev.value === '' ? null : Math.max(0, Math.min(9000, Math.round(+elev.value || 0))) });
    } },
    h('label', { class: 'field' }, 'Name', name),
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, 'Latitude', lat), h('label', { class: 'field' }, 'Longitude', lon)),
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, 'Elevation (metres)', elev), h('label', { class: 'field' }, 'Time zone', zone)),
    problem,
    h('button', { class: 'chip-btn primary', type: 'submit', text: 'Show zmanim' })));
    if (view.query) updateResults();
  }

  // ---------- sheets ----------

  // Android's Back button (or gesture) closes whatever is open on top, where the browser offers a way to do that.
  // Returns a function that gives Back its usual meaning again.
  function onBack(close) {
    var watcher = null;
    try { watcher = window.CloseWatcher ? new CloseWatcher() : null; } catch (e) { watcher = null; }
    if (!watcher) return function () {};
    watcher.onclose = close;
    return function () { watcher.onclose = null; watcher.destroy(); };
  }

  var sheetRefresh = null, sheetBack = null, sheetOpener = null;
  function openSheet(title, build) {
    if ($('sheet').hidden) { sheetOpener = document.activeElement; sheetBack = onBack(closeSheet); }
    $('sheet-title').textContent = '';
    titleNodes(title).forEach(function (n) { $('sheet-title').appendChild(n); });
    sheetRefresh = function () { var body = $('sheet-body'), top = body.scrollTop; body.textContent = ''; build(body); body.scrollTop = top; };
    $('sheet').hidden = false;
    sheetRefresh();
    $('sheet-body').scrollTop = 0;
    $('sheet-close').focus();
  }
  function closeSheet() {
    if ($('sheet').hidden) return;
    $('sheet').hidden = true;
    sheetRefresh = null;
    if (sheetBack) sheetBack();
    focusAgain(sheetOpener);
    sheetBack = sheetOpener = null;
  }
  // Hands the keyboard back to the button that opened something. Never to a box to type in, which would raise the phone's keyboard.
  function focusAgain(el) {
    if (el && el.isConnected && /^(BUTTON|A)$/.test(el.tagName)) el.focus({ preventScroll: true });
  }

  // A month of days to tap, with month and year lists and arrows to move between months.
  function openDatePicker(current, today, onPick) {
    var view = { y: current.y, m: current.m };
    openSheet('Pick a date', function (body) {
      function show(y, m) { while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } view.y = y; view.m = m; if (sheetRefresh) sheetRefresh(); }
      var monthList = h('select', { 'aria-label': 'Month', onchange: function () { show(view.y, Number(monthList.value)); } });
      MONTHS.forEach(function (name, i) { monthList.appendChild(h('option', { value: String(i + 1), text: name })); });
      monthList.value = String(view.m);
      var yearList = h('select', { 'aria-label': 'Year', onchange: function () { show(Number(yearList.value), view.m); } });
      var from = Math.min(today.y - 10, view.y), to = Math.max(today.y + 20, view.y);
      for (var y = from; y <= to; y++) yearList.appendChild(h('option', { value: String(y), text: String(y) }));
      yearList.value = String(view.y);
      body.appendChild(h('div', { class: 'dp-head' },
        h('button', { class: 'nav-btn dp-arrow', type: 'button', 'aria-label': 'Previous month', onclick: function () { show(view.y, view.m - 1); } }, chevron(-1)),
        monthList, yearList,
        h('button', { class: 'nav-btn dp-arrow', type: 'button', 'aria-label': 'Next month', onclick: function () { show(view.y, view.m + 1); } }, chevron(1))));
      var grid = h('div', { class: 'dp-grid' });
      GRID_DAYS.forEach(function (name) { grid.appendChild(h('div', { class: 'dp-dow', text: name })); });
      var first = { y: view.y, m: view.m, d: 1 };
      for (var i = 0; i < E.weekdayOf(first); i++) grid.appendChild(h('span'));
      var count = E.daysInMonth(view.y, view.m);
      for (var d = 1; d <= count; d++) (function (day) {
        var cls = 'dp-day' + (E.sameYMD(day, today) ? ' dp-today' : '') + (E.sameYMD(day, current) ? ' dp-picked' : '') + (E.weekdayOf(day) === 6 ? ' dp-shab' : '');
        grid.appendChild(h('button', { class: cls, type: 'button', text: String(day.d), 'aria-label': longDate(day) + ' ' + day.y,
          'aria-current': E.sameYMD(day, current) ? 'date' : null, onclick: function () { closeSheet(); onPick(day); } }));
      })({ y: view.y, m: view.m, d: d });
      body.appendChild(grid);
      body.appendChild(h('div', { class: 'dp-foot' },
        h('button', { class: 'chip-btn primary', type: 'button', text: 'Today', onclick: function () { closeSheet(); onPick(today); } })));
    });
  }

  // ---------- the molad of every month ----------

  // The molad is on Jerusalem's own solar time, 2 hours 20 minutes 56 seconds ahead of UTC, on no phone's clock.
  var JERUSALEM_AHEAD = (2 * 3600 + 20 * 60 + 56) * 1000;
  function moladInstant(m) { return Date.UTC(m.date.y, m.date.m - 1, m.date.d, m.hours, m.minutes) + m.chalakim * 10000 / 3 - JERUSALEM_AHEAD; }
  function moladClock(m) {
    var h12 = E.uses12Hours(state.settings), hour = h12 ? m.hours % 12 || 12 : two(m.hours);
    return [document.createTextNode(hour + ':' + two(m.minutes)), h12 ? h('small', { text: m.hours < 12 ? 'AM' : 'PM' }) : null];
  }
  function moladChalakim(m) { return m.chalakim ? 'and ' + E.chalakimText(m.chalakim) : 'exactly'; }
  function roshChodeshText(m) {
    var days = m.roshChodesh, a = days[0], b = days[1];
    return (m.monthName === 'Tishrei' ? 'Rosh Hashana ' : 'Rosh Chodesh ') + SHORT_DAYS[E.weekdayOf(a)] + (b ? ' and ' + SHORT_DAYS[E.weekdayOf(b)] : '') +
      ', ' + MONTHS[a.m - 1].slice(0, 3) + ' ' + a.d + (b ? '–' + (b.m === a.m ? '' : MONTHS[b.m - 1].slice(0, 3) + ' ') + b.d : '');
  }

  function civilYears(year) { return (year - 3761) + '–' + (year - 3760); }

  // On Shabbat Mevarchim, and on the Friday before it for whoever looks things up ahead of Shabbat: the molad to announce.
  function mevarchimCard(ymd) {
    var m = state.settings.shown.moon ? E.moladAnnounced(ymd) || E.moladAnnounced(E.addDays(ymd, 1)) : null;
    if (!m) return null;
    return h('button', { class: 'mevarchim', type: 'button', onclick: function () { openMoladot(m.date); } },
      h('span', { text: E.sameYMD(m.announced, ymd) ? 'Shabbat Mevarchim' : 'Tomorrow is Shabbat Mevarchim' }),
      h('b', null, titleNodes('Molad of ' + m.monthName + ' (' + m.monthHebrew + ')')),
      h('span', { class: 'mevarchim-time' }, h('b', null, WEEKDAYS[m.dayOfWeek] + ', ', moladClock(m)), ' ' + moladChalakim(m)),
      h('span', { text: roshChodeshText(m) }));
  }

  // The printable calendar: one page for the year on show, or for five years from it.
  var paper = null, claudeSaves = null;
  function printPanel(year) {
    if (!paper) paper = /^(US|CA|MX|PH|CO|CL|VE|PR)$/.test(state.home.cc || '') ? 'letter' : 'a4';
    // A page inside Claude cannot save a file by itself; Claude offers it to the reader instead.
    if (!claudeSaves && window.claude && window.claude.use) claudeSaves = window.claude.use('downloads').catch(function () { return null; });
    var said = h('p', { class: 'print-said', role: 'status' });
    function make(five) {
      var file;
      said.textContent = '';
      try { file = window.ZMoladPdf({ year: year, five: five, paper: paper, h12: E.uses12Hours(state.settings) }); }
      catch (e) { said.textContent = 'The PDF could not be made.'; return; }
      savePdf(file, function (text) { said.textContent = text; });
    }
    function choice(five) {
      return h('button', { class: 'print-choice', type: 'button', onclick: function () { make(five); } },
        h('b', { text: five ? '5 year calendar' : 'This year only' }),
        h('span', { text: five ? year + '–' + (year + 4) : String(year) }),
        h('span', { text: five ? (year - 3761) + '–' + (year - 3756) : civilYears(year) }));
    }
    var size = h('select', { id: 'print-paper', onchange: function () { paper = size.value; } },
      h('option', { value: 'letter', text: 'US Letter' }), h('option', { value: 'a4', text: 'A4' }));
    size.value = paper;
    return h('div', { class: 'print-panel' }, h('div', { class: 'print-choices' }, choice(false), choice(true)),
      h('label', { class: 'print-paper' }, 'Paper', size),
      h('p', { text: 'Makes a PDF that fits on one side of one page.' }), said);
  }
  function savePdf(file, say) {
    var blob = new Blob([file.bytes], { type: 'application/pdf' });
    function download() {
      var link = h('a', { href: URL.createObjectURL(blob), download: file.name });
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 60000);
      say('Downloading ' + file.name);
    }
    if (claudeSaves) {
      claudeSaves.then(function (saves) {
        if (!saves) { say('Files can’t be saved from this view.'); return; }
        return saves.save({ filename: file.name, data: blob }).then(function () { say('Saved ' + file.name); });
      }).catch(function (e) { say(e && e.code === 'declined' ? '' : 'The PDF could not be saved. Please try again.'); });
      return;
    }
    // The installed app on an iPhone or iPad has no downloads; its share sheet prints, saves to Files and sends.
    var apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform || '') && navigator.maxTouchPoints > 1);
    var shared = apple && window.File ? { files: [new File([blob], file.name, { type: 'application/pdf' })] } : null;
    if (!shared || !navigator.canShare || !navigator.canShare(shared)) { download(); return; }
    navigator.share(shared).catch(function (e) { if (!e || e.name !== 'AbortError') download(); });
  }

  // A Hebrew year of them, opened at the molad on `ymd`, or at the next one to come.
  function openMoladot(ymd) {
    var today = E.todayAt(state.home.tz), thisYear = E.dayInfo(ymd || today, false).year;
    var marked = E.moladot(thisYear).concat(E.moladot(thisYear + 1)).filter(function (m) {
      return ymd ? E.sameYMD(m.date, ymd) : moladInstant(m) > Date.now();
    })[0];
    var year = marked.year, printing = false;
    openSheet('Molad times (מולד)', function (body) {
      function show(y) { year = y; if (sheetRefresh) sheetRefresh(); }
      body.appendChild(h('div', { class: 'sheet-now' },
        h('span', { text: (ymd ? 'Molad of ' : 'Next molad: ') + marked.monthName + ' ' + marked.year }),
        h('b', null, h('span', { text: fullDate(marked.date) }), h('span', { class: 'pick-time' }, moladClock(marked))),
        h('span', { text: moladChalakim(marked) + ' · ' + roshChodeshText(marked) })));
      var yearList = h('select', { 'aria-label': 'Hebrew year', onchange: function () { show(Number(yearList.value)); } });
      for (var y = Math.min(thisYear - 10, year); y <= Math.max(thisYear + 100, year); y++) {
        yearList.appendChild(h('option', { value: String(y), text: y + ' · ' + civilYears(y) + ' · ' + E.hebrewNumber(y) }));
      }
      yearList.value = String(year);
      body.appendChild(h('div', { class: 'dp-head molad-head' },
        h('button', { class: 'nav-btn dp-arrow', type: 'button', 'aria-label': 'Previous year', onclick: function () { show(year - 1); } }, chevron(-1)),
        yearList,
        h('button', { class: 'nav-btn dp-arrow', type: 'button', 'aria-label': 'Next year', onclick: function () { show(year + 1); } }, chevron(1))));
      if (window.ZMoladPdf) {
        body.appendChild(h('button', { class: 'chip-btn print-open', type: 'button', 'aria-expanded': printing ? 'true' : 'false', text: 'Printable calendar of molad times',
          onclick: function () { printing = !printing; sheetRefresh(); } }));
        if (printing) body.appendChild(printPanel(year));
      }
      var list = h('ul', { class: 'rows moladot' });
      E.moladot(year).forEach(function (m) {
        var here = m.year === marked.year && m.month === marked.month;
        list.appendChild(h('li', { class: here ? 'is-here' : null, 'aria-current': here ? 'true' : null },
          h('b', null, titleNodes(m.monthName + ' (' + m.monthHebrew + ')')),
          h('span', { class: 'pick-time' }, moladClock(m)),
          h('span', { text: WEEKDAYS[m.dayOfWeek] + ', ' + monthDay(m.date) }),
          h('span', { class: 'molad-parts', text: moladChalakim(m) }),
          h('span', { class: 'molad-rosh', text: roshChodeshText(m) })));
      });
      body.appendChild(list);
      body.appendChild(h('p', { text: 'The molad is the average new moon as the Hebrew calendar counts it. This is the time announced in shul: Jerusalem’s own solar time, not changed to the local clock or to summer time. AM and PM go by the civil day, which starts at midnight. A chelek is 3⅓ seconds, and 18 chalakim make a minute.' }));
    });
  }
  function changed() { saveStore(); render(); }

  // Every opinion for one zman, with its time on that day; tapping one makes it the setting.
  function openOpinions(key, loc, ymd) {
    openSheet(ZMANIM[key].title, function (body) {
      var current = state.settings[key], list = E.allOpinions(loc, ymd, state.settings, key);
      var known = list.some(function (o) { return o.value === current; });
      body.appendChild(h('p', { text: longDate(ymd) + ' in ' + loc.name + '. Tap an opinion to use it from now on.' }));
      list.forEach(function (o) {
        var chosen = known ? o.value === current : o.value === ZMANIM[key].fallback;
        var shown = !E.isTime(o.time) ? '—' : o.duration ? E.formatLength(o.time, state.settings) : null;
        body.appendChild(pickRow(o.label, chosen, shown || o.time, loc, function () { state.settings[key] = o.value; changedHere(); }));
      });
      if (key === 'dawn' && list.some(function (o) { return !E.isTime(o.time); })) {
        body.appendChild(h('p', { text: 'A dash means the sun does not get that low here on this night, as happens far north in summer. The app then counts dawn as 120 זמניות minutes before sunrise.' }));
      }
      if (key === 'sunrise' || key === 'sunset') {
        body.appendChild(h('p', { text: 'Elevation for ' + loc.name + ': ' + (loc.elev > 0 ? Math.round(loc.elev) + ' metres' : 'none set, so both choices give the same time') +
          '. You can change it on the Any place page.' + (key === 'sunrise'
            ? ' The sunrise choice also decides whether the times counted through the day (shema, prayers, mincha, plag) use the elevation.' : '') }));
      }
    });
  }

  // One choice in a sheet: a round marker, its words and, when given, its time that day.
  function pickRow(label, chosen, time, loc, onPick) {
    var timeEl = h('span', { class: 'pick-time' });
    if (typeof time === 'string') timeEl.textContent = time;
    else if (E.isTime(time)) timeNode(time, loc.tz).forEach(function (n) { if (n) timeEl.appendChild(n); });
    return h('button', { class: 'pick', type: 'button', 'aria-pressed': chosen ? 'true' : 'false', onclick: onPick },
      h('span', { class: 'pick-dot' }), h('span', { class: 'pick-label', text: label }), timeEl);
  }
  function changedHere() { changed(); if (sheetRefresh) sheetRefresh(); }

  // What a line would say on that day if some settings were different: for showing each choice's time.
  function lineWith(id, loc, ymd, overrides) {
    var settings = clone(state.settings);
    for (var k in overrides) settings[k] = overrides[k];
    var items = E.computeDay(loc, ymd, settings).items;
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }
  function currentLine(item, loc, ymd) {
    var line = lineWith(item.id, loc, ymd, {});
    return h('div', { class: 'sheet-now' },
      h('span', { text: longDate(ymd) + ' in ' + loc.name }),
      h('b', null, h('span', null, titleNodes((line || item).title)), h('span', { class: 'pick-time' }, timeNode((line || item).time, loc.tz))));
  }

  // A line that has no opinion list of its own: fast and Shabbat ends and candle lighting have their own settings,
  // the molad opens the list of them all, and everything else (a fast's start, a zman with one calculation) shows a short note on what it is based on.
  function openLine(item, loc, ymd) {
    if (item.id !== 'fast_begins' && item.setting === 'candles') return openCandles(item, loc, ymd);
    if (item.id === 'molad') return openMoladot(ymd);
    openInfo(item, loc, basisOf(item));
  }
  function hasChoice(item) {
    if (item.opinion) return ZMANIM[item.opinion].choices.length > 1;
    return item.id !== 'fast_begins' && item.setting === 'candles';
  }

  function labelOf(key) {
    var z = ZMANIM[key], v = state.settings[key];
    var c = z.choices.filter(function (c) { return c[0] === v; })[0] || z.choices.filter(function (c) { return c[0] === z.fallback; })[0];
    return c ? c[1] : '';
  }
  var DAY_GRA = 'A seasonal hour is one twelfth of the day, counted from sunrise to sunset (GRA).';
  var EXPLAIN = {
    shema: ['3 seasonal hours after sunrise.', DAY_GRA],
    prayers: ['4 seasonal hours after sunrise.', DAY_GRA],
    mincha: ['9½ seasonal hours after sunrise, which is 2½ seasonal hours before sunset.', DAY_GRA],
    plug_hamincha: ['10¾ seasonal hours after sunrise, which is 1¼ seasonal hours before sunset.', DAY_GRA],
    midday: ['The moment the sun is highest in the sky over this place, halfway along its path from east to west.'],
    midnight: ['The moment the sun is lowest below the horizon, halfway through the night: about 12 hours after midday.'],
    hour: ['One twelfth of the day, counted from sunrise to sunset (GRA). Shema, the morning prayers, mincha ketana, plag haMincha and earliest mincha are counted in these hours.']
  };
  function basisOf(item) {
    var s = state.settings;
    if (item.opinion) {
      var lines = (EXPLAIN[item.opinion] || [labelOf(item.opinion)]).slice();
      if (item.opinion === 'shema' || item.opinion === 'prayers' || item.opinion === 'mincha' || item.opinion === 'plug_hamincha' || item.opinion === 'hour') {
        lines.push('Sunrise and sunset follow the Sunrise setting: ' + labelOf('sunrise').toLowerCase() + '.');
      }
      return { based: labelOf(item.opinion), lines: lines };
    }
    if (item.id === 'fast_begins' && item.setting === 'dawn') {
      return { based: 'Dawn (עלות השחר): ' + item.summary.replace(/^At dawn · /, ''),
        lines: ['A fast day begins at dawn, so this is the same time as the Dawn line. Changing Dawn changes it too.'] };
    }
    if (item.id === 'fast_begins' && item.setting === 'sunset') {
      return { based: 'Sunset: ' + labelOf('sunset'),
        lines: ['Tisha B’Av begins at sunset the evening before, so this is the same time as the Sunset line.'] };
    }
    if (item.id === 'fast_begins' && item.setting === 'candles') {
      return { based: 'Candle lighting: ' + s.candles + ' minutes before sunset',
        lines: ['Yom Kippur’s fast begins when the candles are lit. The minutes can be changed on the Candle lighting line.'] };
    }
    if (item.setting === 'nightfall') {
      var why = {
        fast_ends: 'A fast ends at nightfall',
        shabbath_ends: 'Shabbat ends at nightfall (tzeit)',
        festival_ends: /^Yom Kippur/.test(item.title) ? 'Yom Kippur ends at nightfall (tzeit)' : 'The chag ends at nightfall (tzeit)',
        candles: /Chanukah/.test(item.title) ? 'Chanukah candles are lit at nightfall' : 'Candles for the next day of chag are lit once it is night'
      }[item.id] || item.title + ' is at nightfall';
      if (item.id === 'candles' && /after Shabbat/.test(item.summary || '')) why = 'Chanukah candles are lit once Shabbat ends at nightfall';
      return { based: 'Nightfall: ' + labelOf('nightfall'),
        lines: [why + ', so this is the same time as the Nightfall line. Changing Nightfall changes it too.'] };
    }
    return { based: item.summary || '', lines: [] };
  }

  // A small card over the page; a tap anywhere, Escape, or Back closes it.
  var infoLayer = null, infoBack = null, infoOpener = null;
  function openInfo(item, loc, basis) {
    closeInfo();
    var head = h('div', { class: 'info-head' }, h('b', null, titleNodes(item.title)),
      item.lengthText ? h('span', { class: 'pick-time', text: item.lengthText }) : h('span', { class: 'pick-time' }, timeNode(item.time, loc.tz)));
    var card = h('div', { class: 'info-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': item.title, tabindex: '-1' }, head);
    if (basis.based) card.appendChild(h('p', { class: 'info-based' }, h('span', { text: 'Based on' }), document.createTextNode(basis.based)));
    basis.lines.forEach(function (line) { card.appendChild(h('p', { text: line })); });
    card.appendChild(h('p', { class: 'info-close', text: 'Tap anywhere to close' }));
    infoLayer = h('div', { class: 'info-layer', onclick: closeInfo }, card);
    document.body.appendChild(infoLayer);
    infoOpener = document.activeElement;
    infoBack = onBack(closeInfo);
    card.focus();
  }
  function closeInfo() {
    if (!infoLayer) return;
    infoLayer.remove();
    infoBack();
    focusAgain(infoOpener);
    infoLayer = infoBack = infoOpener = null;
  }

  // Candle lighting before Shabbat, chag and Yom Kippur: how many minutes before sunset.
  function openCandles(item, loc, ymd) {
    openSheet(item.title, function (body) {
      var s = state.settings;
      body.appendChild(currentLine(item, loc, ymd));
      body.appendChild(numberField('Minutes before sunset', 'line-candles', s.candles, 60, function (v) { s.candles = v; changedHere(); }));
      body.appendChild(h('p', { text: 'Used before every Shabbat, chag and Yom Kippur, and for Chanukah candles on Friday, which are lit first. On other nights Chanukah candles are lit at nightfall. This is also in Settings.' }));
    });
  }

  function selectField(label, id, options, current, onPick) {
    var select = h('select', { id: id }, options.map(function (o) { return h('option', { value: o[0], text: o[1], selected: o[0] === current }); }));
    select.addEventListener('change', function () { onPick(select.value); });
    return h('label', { class: 'field' }, label, select);
  }
  function numberField(label, id, value, max, onPick) {
    var input = h('input', { type: 'number', id: id, min: '0', max: String(max), step: '1', inputmode: 'numeric', value: String(value) });
    input.addEventListener('change', function () {
      // An emptied box means "not finished", never zero: the last number comes back.
      if (input.value.trim() !== '' && isFinite(+input.value)) value = Math.max(0, Math.min(max, Math.round(+input.value)));
      input.value = String(value);
      onPick(value);
    });
    return h('label', { class: 'field' }, label, input);
  }
  function switchField(label, id, checked, onPick) {
    var input = h('input', { type: 'checkbox', id: id, checked: checked });
    input.addEventListener('change', function () { onPick(input.checked); });
    return h('label', { class: 'switch' }, label, input);
  }
  function setting(key) { return function (value) { state.settings[key] = value; changed(); }; }
  function opinionOptions(key, current) {
    return ZMANIM[key].choices.filter(function (c) { return c[3] !== 'hidden' || c[0] === current; }).map(function (c) { return [c[0], c[1]]; });
  }

  // ---------- favorite places ----------

  // A favourite is a fixed point: a place that followed the GPS stops following once saved.
  function favoriteOf(place) {
    var fav = clone(place);
    delete fav.gps;
    return fav;
  }
  function favoriteIndex(place) {
    for (var i = 0; i < state.saved.length; i++) if (samePlace(state.saved[i], place)) return i;
    return -1;
  }
  function switchTo(place, follow) {
    state.home = favoriteOf(place);
    if (follow) state.home.gps = true;
    state.chosen = true; view.date = null; saveStore();
    closeSheet();
    if (location.hash === '#today' || location.hash === '') render(); else location.hash = '#today';
  }
  // The next shown zman at a place, for a quick look without switching.
  function nextAt(place) {
    try {
      var now = Date.now(), ymd = E.todayAt(place.tz, now);
      var item = findNext(shownItems(E.computeDay(place, ymd, state.settings).items), now);
      if (!item) item = findNext(shownItems(E.computeDay(place, E.addDays(ymd, 1), state.settings).items), now);
      if (!item) return '';
      var other = place.tz !== state.home.tz ? ' ' + zoneLabel(place.tz, item.time) : '';
      return 'Next: ' + item.title.replace(/ \(.*\)$/, '') + ' ' + timeText(item.time, place.tz) + other;
    } catch (e) { return ''; }
  }

  function openPlaces(editing) {
    openSheet('Places', function (body) {
      var home = state.home;

      if (canUsePosition()) {
        var status = h('p', { role: 'status' });
        body.appendChild(h('ul', { class: 'results' }, h('li', { class: 'fav' + (home.gps ? ' is-current' : '') },
          h('button', { class: 'place-btn', type: 'button', id: 'places-follow', onclick: function () {
            status.textContent = 'Finding where you are…';
            readPosition(function (place) { switchTo(place, true); },
              function () { status.textContent = 'The phone didn’t share its location. Allow location for this app in the phone’s settings.'; });
          } },
          h('b', { text: 'Follow this phone’s location' }),
          h('span', { text: home.gps ? 'On now · ' + home.name : 'Zmanim for wherever the phone is' })))));
        body.appendChild(status);
      }

      body.appendChild(h('h3', { text: 'Favorites' }));
      if (!state.saved.length) {
        body.appendChild(h('p', { text: 'No favorites yet. Add the place you’re viewing, or find one on the Any place page and tap Add to favorites.' }));
      } else if (editing) {
        state.saved.forEach(function (place, i) {
          var name = h('input', { type: 'text', id: 'fav-name-' + i, value: place.name, 'aria-label': 'Name for favorite ' + (i + 1), maxlength: '60' });
          name.addEventListener('change', function () {
            var text = name.value.trim();
            if (!text) { name.value = place.name; return; }
            if (samePlace(state.home, place) && !state.home.gps) state.home.name = text;
            place.name = text; changed();
          });
          function move(by) {
            var j = i + by;
            if (j < 0 || j >= state.saved.length) return;
            var item = state.saved.splice(i, 1)[0];
            state.saved.splice(j, 0, item);
            changed(); if (sheetRefresh) sheetRefresh();
          }
          body.appendChild(h('div', { class: 'fav-edit' }, name,
            h('button', { type: 'button', 'aria-label': 'Move up', disabled: i === 0, onclick: function () { move(-1); } }, '↑'),
            h('button', { type: 'button', 'aria-label': 'Move down', disabled: i === state.saved.length - 1, onclick: function () { move(1); } }, '↓'),
            h('button', { type: 'button', class: 'fav-remove', text: 'Remove', onclick: function () {
              state.saved.splice(i, 1); changed(); if (sheetRefresh) sheetRefresh();
            } })));
        });
      } else {
        var list = h('ul', { class: 'results' });
        state.saved.forEach(function (place) {
          var current = !home.gps && samePlace(place, home);
          list.appendChild(h('li', { class: 'fav' + (current ? ' is-current' : '') },
            h('button', { class: 'place-btn', type: 'button', 'aria-label': 'Switch to ' + place.name, onclick: function () { switchTo(place, false); } },
              h('b', { text: place.name }),
              h('span', { text: [current ? 'Showing now' : '', placeSub(place)].filter(Boolean).join(' · ') || place.lat.toFixed(3) + ', ' + place.lon.toFixed(3) }),
              h('span', { class: 'next-up', text: nextAt(place) }))));
        });
        body.appendChild(list);
        body.appendChild(h('p', { text: 'Tap a place to switch to it. To see a place’s zmanim without switching, use the Any place page.' }));
      }

      var actions = h('div', { class: 'sheet-actions' });
      if (favoriteIndex(home) < 0) {
        actions.appendChild(h('button', { class: 'chip-btn primary', type: 'button', id: 'places-add',
          text: 'Add ' + home.name + ' to favorites', onclick: function () {
            state.saved.push(favoriteOf(home)); changed(); if (sheetRefresh) sheetRefresh();
          } }));
      }
      actions.appendChild(h('button', { class: 'chip-btn', type: 'button', id: 'places-find', text: 'Find another place', onclick: function () {
        closeSheet(); view.lookup = null;
        if (location.hash === '#lookup') render(); else location.hash = '#lookup';
        setTimeout(function () { var q = $('lookup-q'); if (q) q.focus(); }, 50);
      } }));
      if (state.saved.length) {
        actions.appendChild(h('button', { class: 'chip-btn', type: 'button', id: 'places-edit', text: editing ? 'Done editing' : 'Rename, reorder or remove',
          onclick: function () { openPlaces(!editing); } }));
      }
      body.appendChild(actions);
    });
  }

  // The starting settings in words, read from the settings themselves so that this list cannot fall behind them.
  function defaultFacts() {
    var d = OP.DEFAULT_SETTINGS;
    var lines = ['dawn', 'tallis', 'sunrise', 'sunset', 'shema', 'prayers', 'earliest_mincha', 'mincha', 'plug_hamincha', 'nightfall',
      'eat_chametz', 'burn_chametz', 'levana_earliest', 'levana_latest'].map(function (key) {
      var choice = ZMANIM[key].choices.filter(function (c) { return c[0] === d[key]; })[0];
      return ZMANIM[key].title.replace(/ \(.*\)$/, '') + ': ' + choice[1];
    });
    lines.push('Candle lighting: ' + d.candles + ' minutes before sunset, everywhere');
    return lines;
  }

  function openSettings(focus) {
    openSheet('Settings', function (body) {
      var s = state.settings;
      function section(id, title) { var el = h('h3', { id: 'set-sec-' + id, text: title }); body.appendChild(el); return el; }
      function extra(key) { return selectField(EXTRA[key].title, 'set-' + key, EXTRA[key].choices, s[key], setting(key)); }

      section('candles', 'Shabbat, chag and fasts');
      body.appendChild(numberField('Candle lighting: minutes before sunset', 'set-candles', s.candles, 60, setting('candles')));
      body.appendChild(switchField('I wear tefillin on Chol HaMoed', 'set-tefillin', s.tefillin_chol_hamoed, setting('tefillin_chol_hamoed')));
      body.appendChild(h('ul', { class: 'set-facts' },
        h('li', { text: 'Shabbat, chag and Yom Kippur end at nightfall.' }),
        h('li', { text: 'Chanukah candles are lit at nightfall: on Friday before the Shabbat candles, after Shabbat once it ends.' }),
        h('li', { text: 'Fasts begin at dawn (Tisha B’Av at sunset, Yom Kippur at candle lighting) and end at nightfall.' }),
        h('li', { text: 'Dawn, sunset and nightfall follow the opinions below.' })));

      section('show', 'How times are shown');
      body.appendChild(extra('clock'));
      body.appendChild(switchField('Show seconds', 'set-seconds', s.seconds, setting('seconds')));
      body.appendChild(switchField('Keep past times in full colour', 'set-past', s.past, setting('past')));
      body.appendChild(switchField('Show the parsha of the week', 'set-parsha', s.parsha, setting('parsha')));
      body.appendChild(extra('omer'));
      body.appendChild(extra('schedule'));

      section('shown', 'Zmanim to show');
      body.appendChild(h('p', { text: 'Turn off any line you don’t want on the Today and Any place pages. Hidden lines are still worked out, so a hidden sunset or nightfall still sets when Shabbat and fasts end.' }));
      OP.SHOWN.forEach(function (entry) {
        body.appendChild(switchField(entry[1], 'set-show-' + entry[0], s.shown[entry[0]] !== false, function (on) {
          s.shown[entry[0]] = on; changed();
        }));
      });

      section('opinions', 'Opinions');
      body.appendChild(h('p', { text: 'The names match the Halachic Times app’s settings. Only the opinions chosen for this app are offered.' }));
      ['dawn', 'tallis', 'sunrise', 'shema', 'prayers', 'midday', 'earliest_mincha', 'mincha', 'plug_hamincha', 'sunset', 'nightfall',
        'midnight', 'hour', 'eat_chametz', 'burn_chametz', 'levana_earliest', 'levana_latest'].forEach(function (key) {
        var options = opinionOptions(key, s[key]);
        if (options.length === 1) {
          body.appendChild(h('div', { class: 'field' }, ZMANIM[key].title, h('span', { class: 'fixed-value', text: options[0][1] })));
        } else {
          body.appendChild(selectField(ZMANIM[key].title, 'set-' + key, options, s[key], setting(key)));
        }
      });

      section('favorites', 'Favorite places');
      body.appendChild(h('p', { text: state.saved.length
        ? state.saved.length + (state.saved.length === 1 ? ' place saved: ' : ' places saved: ') + state.saved.map(function (p) { return p.name; }).join(', ') + '.'
        : 'None yet. Tap the place name at the top of the screen to add the place you’re viewing.' }));
      body.appendChild(h('button', { class: 'chip-btn', type: 'button', id: 'set-favorites', text: state.saved.length ? 'Rename, reorder or remove' : 'Open favorite places',
        onclick: function () { openPlaces(state.saved.length > 0); } }));

      section('copy', 'Passing these settings on');
      var copyNote = h('p', { text: 'Copies your place and every choice above as text, to send to whoever looks after this app.' });
      body.appendChild(copyNote);
      body.appendChild(h('button', { class: 'chip-btn', type: 'button', id: 'set-copy', text: 'Copy my settings', onclick: function () {
        var differs = {};
        for (var k in s) if (JSON.stringify(s[k]) !== JSON.stringify(OP.DEFAULT_SETTINGS[k])) differs[k] = s[k];
        var text = JSON.stringify({ place: state.home, changedFromDefaults: differs });
        var done = function () { copyNote.textContent = 'Copied. Paste it into a message.'; };
        var manual = function () {
          copyNote.textContent = 'Copying is not allowed here. Select this text and copy it:';
          var box = h('textarea', { id: 'set-copy-text', rows: '5', readonly: true, style: 'width:100%;margin-top:8px;font-size:13px' });
          box.value = text;
          copyNote.after(box);
        };
        try { navigator.clipboard.writeText(text).then(done, manual); } catch (e) { manual(); }
      } }));
      body.appendChild(h('button', { class: 'chip-btn', type: 'button', id: 'set-reset', text: 'Put every opinion back to the defaults', onclick: function () {
        var keepShown = state.settings.shown;
        state.settings = clone(OP.DEFAULT_SETTINGS);
        state.settings.shown = keepShown;
        changed();
        if (sheetRefresh) sheetRefresh();
      } }));

      section('about', 'About');
      body.appendChild(h('p', { text: 'Calculations by KosherZmanim, the JavaScript edition of Eliyahu Hershfeld’s KosherJava library. The rows and the wording of the choices follow the Halachic Times app by Moshe Waisberg (Apache License 2.0), with fewer opinions offered. Places and time zones from GeoNames (CC BY 4.0).' }));
      body.appendChild(h('p', { text: 'The defaults are this app’s own, not the Halachic Times app’s. A new install starts with:' }));
      body.appendChild(h('ul', { class: 'set-facts', id: 'set-defaults' }, defaultFacts().map(function (line) { return h('li', { text: line }); })));
      body.appendChild(h('p', { text: 'Computed times are a guide. Close to a deadline, leave a few minutes’ margin and follow your rav.' }));

      if (focus) {
        var target = $('set-sec-' + (focus === 'dawn' || focus === 'sunset' ? 'opinions' : focus));
        if (target) setTimeout(function () { target.scrollIntoView({ block: 'start' }); }, 0);
      }
    });
  }

  // ---------- bar mitzvah ----------

  var BM_KEY = 'zmanim-luach.barmitzvah';
  function loadBM() { try { return JSON.parse(localStorage.getItem(BM_KEY)) || {}; } catch (e) { return {}; } }
  function saveBM() { try { localStorage.setItem(BM_KEY, JSON.stringify(view.bm)); } catch (e) { /* private mode */ } }

  // Saved children: a name and the details of his birth, kept on this phone, with what they worked out to when saved.
  var KIDS_KEY = 'zmanim-luach.children';
  function loadKids() {
    try {
      var list = JSON.parse(localStorage.getItem(KIDS_KEY));
      return Array.isArray(list) ? list.filter(function (k) {
        return k && typeof k.id === 'string' && typeof k.name === 'string' && k.name && parseISO(k.date) && typeof k.night === 'boolean' && typeof k.israel === 'boolean';
      }) : [];
    } catch (e) { return []; }
  }
  function saveKids() { try { localStorage.setItem(KIDS_KEY, JSON.stringify(view.kids)); return true; } catch (e) { return false; } }
  function cleanName(text) { return Array.from(String(text || '').replace(/\s+/g, ' ').trim()).slice(0, 40).join('').trim(); }
  function bmIsrael(bm) { return typeof bm.israel === 'boolean' ? bm.israel : E.isInIsrael(state.home.lat, state.home.lon); }
  function sameBirth(kid, bm) {
    return !!kid && kid.date === bm.date && kid.night === bm.night && kid.israel === bmIsrael(bm) &&
      (kid.place ? samePlace(kid.place, bm.place) : !bm.place);
  }
  // What a child's details work out to: the day he becomes bar mitzvah, his Shabbat and its parsha.
  function kidOutcome(kid) {
    var r = E.barMitzvah(parseISO(kid.date), kid.night), sh = kid.israel ? r.israel : r.diaspora;
    return { r: r, hebrew: r.hebrew.hebrew, hebrewText: r.hebrew.text, date: isoOf(r.date), shabbat: isoOf(r.shabbat),
      parsha: sh.parsha ? 'Parshat ' + sh.parsha : (sh.holiday ? 'Shabbat ' + sh.holiday : 'Shabbat'), parshaHebrew: sh.parshaHebrew || '',
      readAt: kid.israel ? 'In Israel' : 'Outside Israel' };
  }
  function kidSnapshot(kid) {
    var o = kidOutcome(kid);
    return { hebrew: o.hebrew, hebrewText: o.hebrewText, date: o.date, shabbat: o.shabbat, parsha: o.parsha, parshaHebrew: o.parshaHebrew, readAt: o.readAt };
  }
  function kidInitial(name) { return (Array.from(name)[0] || '?').toUpperCase(); }
  function monthDay(ymd) { return MONTHS[ymd.m - 1].slice(0, 3) + ' ' + ymd.d + ', ' + ymd.y; }
  // The largest whole unit to a date, or since it: "In 11 years", "5 months ago", "Today!".
  function countTo(today, date) {
    var now = dayNumber(today), end = dayNumber(date);
    if (now === end) return 'Today!';
    var p = now < end ? between(today, date) : between(date, today);
    var big = p.y ? p.y + (p.y === 1 ? ' year' : ' years') : p.m ? p.m + (p.m === 1 ? ' month' : ' months') : p.d + (p.d === 1 ? ' day' : ' days');
    return now < end ? 'In ' + big : big + ' ago';
  }

  function fullDate(ymd) { return longDate(ymd) + ', ' + ymd.y; }

  // Whole years, months and days from a to b (a <= b), counted on the calendar.
  function between(a, b) {
    var y = b.y - a.y, m = b.m - a.m, d = b.d - a.d;
    if (d < 0) { m--; d += E.daysInMonth(b.m === 1 ? b.y - 1 : b.y, b.m === 1 ? 12 : b.m - 1); }
    if (m < 0) { y--; m += 12; }
    return { y: y, m: m, d: d };
  }
  function spanText(p) {
    var parts = [];
    if (p.y) parts.push(p.y + (p.y === 1 ? ' year' : ' years'));
    if (p.m) parts.push(p.m + (p.m === 1 ? ' month' : ' months'));
    if (p.d || !parts.length) parts.push(p.d + (p.d === 1 ? ' day' : ' days'));
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0];
  }
  function dayNumber(ymd) { return Date.UTC(ymd.y, ymd.m - 1, ymd.d) / 86400000; }

  var BM_RULES = {
    'adar-to-adar2': function (r) { return 'He was born in Adar of a regular year. ' + r.hebrew.year + ' is a leap year with two months of Adar, so the bar mitzvah is in Adar II.'; },
    'adar2-to-adar': function (r) { return 'He was born in Adar II of a leap year. ' + r.hebrew.year + ' has one month of Adar, so the bar mitzvah is in Adar.'; },
    'adar1-to-adar': function (r) { return 'He was born in Adar I of a leap year. ' + r.hebrew.year + ' has one month of Adar, so the bar mitzvah is in Adar.'; },
    'adar1-to-adar1': function (r) { return 'He was born in Adar I, and ' + r.hebrew.year + ' is also a leap year, so the bar mitzvah is in Adar I.'; },
    'cheshvan30': function (r) { return 'He was born on 30 Cheshvan. In ' + r.hebrew.year + ' Cheshvan has only 29 days, so the bar mitzvah is on 1 Kislev.'; },
    'kislev30': function (r) { return 'He was born on 30 Kislev. In ' + r.hebrew.year + ' Kislev has only 29 days, so the bar mitzvah is on 1 Tevet.'; },
    'adar1-30': function (r) { return 'He was born on 30 Adar I. ' + r.hebrew.year + ' has no Adar I and its Adar has 29 days, so the bar mitzvah is on 1 Nisan. This case is rare: it is worth confirming with your rabbi.'; }
  };

  var SUN_SVG = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M5.3 18.7L7 17M17 7l1.7-1.7"/></svg>';
  var MOON_SVG = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 14.6A8 8 0 1 1 9.4 4.5a6.4 6.4 0 0 0 10.1 10.1z"/></svg>';
  var STAR_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .7-4.4 4.1 1.1 5.9L12 16.5l-5.3 2.9 1.1-5.9L3.4 9.4l6-.7z"/></svg>';
  var STAR_FULL = STAR_SVG.replace('fill="none"', 'fill="currentColor"');
  function svgNode(markup) { var box = document.createElement('span'); box.className = 'bm-ico'; box.innerHTML = markup; return box; }

  function renderBarMitzvah() {
    var host = $('view-barmitzvah');
    if (!view.bm) view.bm = loadBM();
    if (!view.kids) view.kids = loadKids();
    host.textContent = '';
    host.appendChild(h('h1', { class: 'plain' }, titleNodes('Bar mitzvah (בר מצוה)')));
    host.appendChild(h('p', { class: 'lead', text: 'Enter when and where he was born to find the Hebrew date he turns 13 and the parsha of his Shabbat.' }));

    // saved children, soonest bar mitzvah first, then those already past
    if (view.kids.length) {
      var todayHere = E.todayAt(state.home.tz, Date.now()), nowDay = dayNumber(todayHere);
      var rows = view.kids.map(function (kid) { var o = kidOutcome(kid); return { kid: kid, o: o, day: dayNumber(o.r.date) }; });
      rows.sort(function (a, b) {
        var ap = a.day < nowDay, bp = b.day < nowDay;
        if (ap !== bp) return ap ? 1 : -1;
        return ap ? b.day - a.day : a.day - b.day;
      });
      var homeIsrael = E.isInIsrael(state.home.lat, state.home.lon);
      var kidList = h('ul', { class: 'bm-kid-list' });
      rows.forEach(function (row) {
        var kid = row.kid, o = row.o, past = row.day < nowDay;
        var current = view.bm.child === kid.id && sameBirth(kid, view.bm);
        kidList.appendChild(h('li', null, h('button', {
          class: 'bm-kid' + (current ? ' is-current' : '') + (past ? ' is-past' : ''), type: 'button', 'data-kid': kid.id, 'aria-current': current ? 'true' : null,
          onclick: function () { openKid(kid); } },
          h('span', { class: 'bm-kid-badge', 'aria-hidden': 'true', text: kidInitial(kid.name) }),
          h('span', { class: 'bm-kid-text' },
            h('span', { class: 'bm-kid-top' }, h('b', { text: kid.name }), h('span', { class: 'bm-kid-count', text: countTo(todayHere, o.r.date) })),
            h('span', { class: 'bm-kid-date' }, h('span', { lang: 'he', dir: 'rtl', text: o.hebrew }), ' · ' + monthDay(o.r.date)),
            h('span', { class: 'bm-kid-parsha', text: o.parsha + (kid.israel !== homeIsrael ? ' (' + o.readAt.toLowerCase() + ')' : '') + ' · Shabbat ' + monthDay(o.r.shabbat) })))));
      });
      host.appendChild(h('section', { class: 'bm-kids', id: 'bm-kids', 'aria-labelledby': 'bm-kids-title' },
        h('div', { class: 'bm-kids-head' },
          h('h2', { id: 'bm-kids-title', text: 'Saved children' }),
          h('button', { class: 'chip-btn', type: 'button', id: 'bm-new', text: '+ New child', onclick: newChild })),
        kidList));
    }
    function openKid(kid) {
      view.bm = { date: kid.date, night: kid.night, place: kid.place ? clone(kid.place) : null, israel: kid.israel, child: kid.id };
      view.bmRemoved = null; view.bmJump = true;
      saveBM(); renderBarMitzvah();
    }
    function newChild() {
      view.bm = { date: '', night: null, place: view.bm.place || null };
      view.bmRemoved = null;
      saveBM(); renderBarMitzvah();
      var input = $('bm-date');
      if (input) { input.scrollIntoView({ block: 'center' }); input.focus(); }
    }

    var date = h('input', { type: 'date', id: 'bm-date', min: '1900-01-01', max: '2200-12-31', value: view.bm.date || '', 'aria-describedby': 'bm-sun' });
    function choose(night) { view.bm.night = night; saveBM(); paintChoice(); update(true); }
    var dayBtn = h('button', { class: 'bm-opt', type: 'button', role: 'radio', id: 'bm-day', onclick: function () { choose(false); } },
      svgNode(SUN_SVG), h('b', { text: 'During the day' }), h('span', { text: 'before sunset' }));
    var nightBtn = h('button', { class: 'bm-opt night', type: 'button', role: 'radio', id: 'bm-night', onclick: function () { choose(true); } },
      svgNode(MOON_SVG), h('b', { text: 'At night' }), h('span', { text: 'after sunset' }));
    function paintChoice() {
      dayBtn.setAttribute('aria-checked', view.bm.night === false ? 'true' : 'false');
      nightBtn.setAttribute('aria-checked', view.bm.night === true ? 'true' : 'false');
    }
    var sun = h('p', { class: 'bm-sun', id: 'bm-sun' });

    // Where he was born: its sunset and nightfall that day, on its own clock, help decide day or night.
    var placeQ = h('input', { type: 'search', id: 'bm-place-q', placeholder: 'Town or city', autocomplete: 'off', autocapitalize: 'words', 'aria-labelledby': 'bm-where-q' });
    var placeList = h('ul', { class: 'results bm-place-results', id: 'bm-place-results' });
    var placeBox = h('div', { class: 'bm-place' });
    var placeToken = 0, placeTimer = null;
    function choosePlace(place) {
      view.bm.place = { name: place.name, lat: place.lat, lon: place.lon, tz: place.tz, elev: place.elev || 0, region: place.region || '', cc: place.cc || '' };
      saveBM(); placeQ.value = ''; placeList.textContent = ''; paintPlace(); update(false);
    }
    function placeResults() {
      var q = placeQ.value, mine = ++placeToken;
      placeList.textContent = '';
      if (keyOf(q).length < 2) return;
      if (!places.tiers[1]) {
        placeList.appendChild(h('li', { class: 'note', text: places.failed ? 'The list of places did not load. Check the connection, then type again.' : 'Loading the list of places…' }));
        if (!places.failed) loadTier(1).then(function () { if (mine === placeToken) placeResults(); });
        return;
      }
      var found = searchPlaces(q).slice(0, 6);
      found.forEach(function (hit) {
        var place = placeFromRow(hit.row);
        placeList.appendChild(placeButton(place, hit.alt ? matchedAlias(hit.row, q) : null, function () { choosePlace(place); }));
      });
      if (!found.length) placeList.appendChild(h('li', { class: 'note', text: places.tiers[2] ? 'No town by that name. Try another spelling, or the nearest larger town.' : 'Nothing among the larger towns.' }));
      if (!places.tiers[2]) {
        placeList.appendChild(h('li', null, h('button', { class: 'chip-btn', type: 'button', text: 'Search smaller towns too', onclick: function (ev) {
          ev.currentTarget.disabled = true; ev.currentTarget.textContent = 'Loading smaller towns…';
          loadTier(2).then(placeResults);
        } })));
      }
    }
    placeQ.addEventListener('input', function () { places.failed = false; clearTimeout(placeTimer); placeTimer = setTimeout(placeResults, 140); });
    placeQ.addEventListener('focus', function () { loadTier(1); });
    function paintPlace() {
      placeBox.textContent = '';
      var chosen = view.bm.place;
      if (chosen) {
        placeBox.appendChild(h('div', { class: 'bm-place-chosen' },
          svgNode('<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/></svg>'),
          h('span', { class: 'bm-place-text' }, h('b', { text: chosen.name }), h('span', { text: placeSub(chosen) || chosen.lat.toFixed(3) + ', ' + chosen.lon.toFixed(3) })),
          h('button', { class: 'chip-btn', type: 'button', id: 'bm-place-change', text: 'Change', onclick: function () {
            view.bm.place = null; saveBM(); paintPlace(); update(false); placeQ.focus();
          } })));
        return;
      }
      placeBox.appendChild(h('div', { class: 'search' }, placeQ));
      placeBox.appendChild(placeList);
      var quick = [state.home].concat(state.saved).filter(function (p, i, all) {
        return all.findIndex(function (q) { return samePlace(p, q); }) === i;
      }).slice(0, 4);
      placeBox.appendChild(h('div', { class: 'bm-quick' }, h('span', { text: 'Or:' }), quick.map(function (p) {
        return h('button', { class: 'chip-btn', type: 'button', text: p.name, onclick: function () { choosePlace(p); } });
      })));
    }
    paintPlace();

    host.appendChild(h('div', { class: 'bm-form' },
      h('label', { class: 'field bm-date' }, 'Date of birth', date),
      h('p', { class: 'bm-q', id: 'bm-where-q', text: 'Where was he born?' }),
      placeBox,
      h('p', { class: 'bm-q', id: 'bm-q', text: 'Was he born during the day or at night?' }),
      h('div', { class: 'bm-seg', role: 'radiogroup', 'aria-labelledby': 'bm-q' }, dayBtn, nightBtn),
      h('p', { class: 'bm-help' }, svgNode('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>'),
        h('span', { text: 'Not sure? The time of birth is on the birth certificate.' })),
      sun));
    paintChoice();

    var results = h('div', { class: 'bm-results', id: 'bm-results', 'aria-live': 'polite' });
    host.appendChild(results);
    host.appendChild(h('p', { class: 'note bm-how', text: 'How it is worked out: a birth after sunset belongs to the next Hebrew day. He becomes bar mitzvah on his 13th Hebrew birthday, ' +
      'from nightfall the evening before, and reads from the Torah on the Shabbat on or after it. Adar in a leap year, and a 30 Cheshvan or 30 Kislev birthday in a year ' +
      'without that day, follow the usual rules, which the result explains when they apply.' }));

    date.addEventListener('change', function () { view.bm.date = date.value; saveBM(); update(true); });
    date.addEventListener('input', function () { if (parseISO(date.value)) { view.bm.date = date.value; saveBM(); update(false); } });
    var jump = !!view.bmJump;
    view.bmJump = false;
    update(jump);

    function findKid(id) { return view.kids.filter(function (k) { return k.id === id; })[0] || null; }
    // The saved child these details belong to: the one opened from the list, or one saved with the same details.
    function currentKid() {
      var kid = view.bm.child ? findKid(view.bm.child) : null;
      if (!kid) kid = view.kids.filter(function (k) { return sameBirth(k, view.bm); })[0] || null;
      view.bm.child = kid ? kid.id : null;
      return kid;
    }
    function draftKid() { return { date: view.bm.date, night: view.bm.night, place: view.bm.place ? clone(view.bm.place) : null, israel: bmIsrael(view.bm) }; }
    // Re-draw the tab, keeping the save bar where it was on the screen (the list above it can grow or shrink).
    function redraw() {
      var main = document.querySelector('main'), bar = $('bm-save'), before = bar ? bar.getBoundingClientRect().top : null;
      renderBarMitzvah();
      var after = $('bm-save');
      if (main && before !== null && after) main.scrollTop += after.getBoundingClientRect().top - before;
    }
    function storeKids(undo) {
      if (saveKids()) return true;
      undo();
      alert('This phone did not let the app save. Check that the browser is not in private mode, then try again.');
      return false;
    }
    function updateKid(kid) {
      var old = clone(kid), d = draftKid();
      kid.date = d.date; kid.night = d.night; kid.place = d.place; kid.israel = d.israel;
      kid.outcome = kidSnapshot(kid); kid.updatedAt = new Date().toISOString();
      if (!storeKids(function () { Object.keys(old).forEach(function (k) { kid[k] = old[k]; }); })) return;
      view.bm.child = kid.id; view.bm.israel = kid.israel; saveBM(); redraw();
    }
    function removeKid(kid) {
      var index = view.kids.indexOf(kid);
      if (index < 0) return;
      view.kids.splice(index, 1);
      if (!storeKids(function () { view.kids.splice(index, 0, kid); })) return;
      view.bmRemoved = { kid: kid, index: index };
      view.bm.child = null; saveBM(); redraw();
    }
    function undoRemove() {
      var gone = view.bmRemoved;
      if (!gone) return;
      view.kids.splice(Math.min(gone.index, view.kids.length), 0, gone.kid);
      if (!storeKids(function () { view.kids.splice(view.kids.indexOf(gone.kid), 1); })) return;
      view.bmRemoved = null; view.bm.child = gone.kid.id; saveBM(); redraw();
    }
    // The sheet that asks for his name: to save a new child, or to rename a saved one.
    function nameSheet(kid) {
      var shown = kid || draftKid(), o = kidOutcome(shown);
      openSheet(kid ? 'Rename' : 'Save child', function (body) {
        var input = h('input', { type: 'text', id: 'bm-kid-name', value: kid ? kid.name : '', maxlength: '40', autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'done', 'aria-describedby': 'bm-kid-err' });
        var err = h('p', { class: 'bm-kid-err', id: 'bm-kid-err', role: 'alert' });
        function submit(ev) {
          ev.preventDefault();
          var name = cleanName(input.value);
          if (!name) { err.textContent = 'Type his name first.'; input.focus(); return; }
          if (kid) {
            var oldName = kid.name;
            kid.name = name; kid.updatedAt = new Date().toISOString();
            if (!storeKids(function () { kid.name = oldName; })) return;
          } else {
            var made = draftKid();
            made.id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
            made.name = name; made.savedAt = new Date().toISOString(); made.outcome = kidSnapshot(made);
            view.kids.push(made);
            if (!storeKids(function () { view.kids.pop(); })) return;
            view.bm.child = made.id; view.bm.israel = made.israel; view.bmRemoved = null; saveBM();
          }
          closeSheet(); redraw();
        }
        body.appendChild(h('form', { class: 'bm-name-form', onsubmit: submit, novalidate: true },
          h('div', { class: 'sheet-now bm-sum' },
            h('span', { text: 'Becomes bar mitzvah' }),
            h('b', { class: 'bm-sum-he', lang: 'he', text: o.hebrew }),
            h('span', { text: o.hebrewText + ' · ' + fullDate(o.r.date) }),
            h('span', { text: o.parsha + ' · ' + o.readAt })),
          h('label', { class: 'field' }, 'His name', input), err,
          h('p', { text: 'Saved on this phone only. Tap him under Saved children to see his date again.' }),
          h('div', { class: 'sheet-actions' }, h('button', { class: 'chip-btn primary', type: 'submit', id: 'bm-kid-save', text: kid ? 'Save name' : 'Save child' }))));
        setTimeout(function () { if (document.activeElement !== input) { input.focus(); if (kid) input.select(); } }, 80);
      });
    }
    function saveBar(kid) {
      var bar = h('section', { class: 'bm-save', id: 'bm-save', style: '--i:1' });
      var gone = view.bmRemoved && sameBirth(view.bmRemoved.kid, view.bm) ? view.bmRemoved.kid : null;
      if (kid && sameBirth(kid, view.bm)) {
        bar.classList.add('is-saved');
        bar.appendChild(svgNode(STAR_FULL));
        bar.appendChild(h('span', { class: 'bm-save-text' }, h('b', { text: 'Saved as ' + kid.name }), h('span', { text: 'Under Saved children at the top' })));
        bar.appendChild(h('span', { class: 'bm-save-acts' },
          h('button', { class: 'chip-btn', type: 'button', id: 'bm-rename', text: 'Rename', onclick: function () { nameSheet(kid); } }),
          h('button', { class: 'chip-btn bm-remove', type: 'button', id: 'bm-remove', text: 'Remove', 'aria-label': 'Remove ' + kid.name, onclick: function () { removeKid(kid); } })));
      } else if (kid) {
        bar.appendChild(svgNode(STAR_SVG));
        bar.appendChild(h('span', { class: 'bm-save-text' }, h('b', { text: 'Changed from ' + kid.name + '’s saved details' }), h('span', { text: 'Update him, or save these as another child' })));
        bar.appendChild(h('span', { class: 'bm-save-acts' },
          h('button', { class: 'chip-btn primary', type: 'button', id: 'bm-update', text: 'Update ' + kid.name, onclick: function () { updateKid(kid); } }),
          h('button', { class: 'chip-btn', type: 'button', id: 'bm-save-new', text: 'Save as new', onclick: function () { nameSheet(null); } })));
      } else if (gone) {
        bar.appendChild(svgNode(STAR_SVG));
        bar.appendChild(h('span', { class: 'bm-save-text' }, h('b', { text: 'Removed ' + gone.name }), h('span', { text: 'No longer under Saved children' })));
        bar.appendChild(h('span', { class: 'bm-save-acts' },
          h('button', { class: 'chip-btn primary', type: 'button', id: 'bm-undo', text: 'Undo', onclick: undoRemove })));
      } else {
        bar.appendChild(svgNode(STAR_SVG));
        bar.appendChild(h('span', { class: 'bm-save-text' }, h('b', { text: 'Save this child' }), h('span', { text: 'Add his name to find this date again' })));
        bar.appendChild(h('span', { class: 'bm-save-acts' },
          h('button', { class: 'chip-btn primary', type: 'button', id: 'bm-save-btn', text: 'Save', onclick: function () { nameSheet(null); } })));
      }
      return bar;
    }

    function update(animate) {
      var birth = parseISO(view.bm.date || '');
      sun.textContent = '';
      results.textContent = '';
      if (!birth) {
        results.appendChild(h('div', { class: 'bm-empty' }, h('span', { class: 'bm-empty-star', 'aria-hidden': 'true' }),
          h('p', { text: 'The Hebrew date he turns 13 and his parsha will appear here.' })));
        return;
      }
      var loc = state.home, bornAt = view.bm.place;
      if (bornAt) {
        var items = E.computeDay(bornAt, birth, state.settings).items;
        var ss = items.filter(function (i) { return i.id === 'sunset'; })[0], nf = items.filter(function (i) { return i.id === 'nightfall'; })[0];
        if (ss && E.isTime(ss.time)) {
          sun.appendChild(document.createTextNode('On ' + fullDate(birth) + ' in ' + bornAt.name + ', sunset was at ' + timeText(ss.time, bornAt.tz) +
            (nf && E.isTime(nf.time) ? ' and nightfall at ' + timeText(nf.time, bornAt.tz) : '') + ', on the local clock. '));
          sun.appendChild(h('span', { class: 'bm-twilight', text: 'Born between the two? Ask your rabbi which day counts.' }));
        } else {
          sun.appendChild(document.createTextNode('The sun did not set in ' + bornAt.name + ' on ' + fullDate(birth) + '. Ask your rabbi which day counts.'));
        }
      } else {
        sun.appendChild(document.createTextNode('Choose where he was born to see that day’s sunset there.'));
      }
      if (view.bm.night !== true && view.bm.night !== false) {
        results.appendChild(h('div', { class: 'bm-empty' }, h('span', { class: 'bm-empty-star', 'aria-hidden': 'true' }),
          h('p', { text: 'Choose day or night above to see the bar mitzvah date.' })));
        return;
      }
      var r = E.barMitzvah(birth, view.bm.night);
      var israelDefault = E.isInIsrael(loc.lat, loc.lon);
      var inIsrael = typeof view.bm.israel === 'boolean' ? view.bm.israel : israelDefault;
      var today = E.todayAt(loc.tz, Date.now());
      results.classList.toggle('bm-animate', !!animate);
      var kid = currentKid(), savedAs = sameBirth(kid, view.bm) ? kid : null;
      Array.prototype.forEach.call(document.querySelectorAll('.bm-kid'), function (row) {
        var on = !!savedAs && row.getAttribute('data-kid') === savedAs.id;
        row.classList.toggle('is-current', on);
        if (on) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
      });

      // when he becomes bar mitzvah, and how far off that is
      var eveDay = E.computeDay(loc, r.eve, state.settings).items.filter(function (i) { return i.id === 'nightfall'; })[0];
      var start = dayNumber(birth), end = dayNumber(r.date), now = dayNumber(today);
      var frac = Math.max(0, Math.min(1, (now - start) / (end - start)));
      var count;
      if (now < end) count = 'In ' + spanText(between(today, r.date));
      else if (now === end) count = 'Today!';
      else count = spanText(between(r.date, today)) + ' ago';
      var timeline = h('div', { class: 'bm-line', style: '--frac:' + frac.toFixed(4) });
      timeline.innerHTML = '<svg viewBox="0 0 320 44" preserveAspectRatio="none" aria-hidden="true">' +
        '<defs><linearGradient id="bm-grad" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="310" y2="0"><stop offset="0" stop-color="#9DB8F0"/><stop offset="1" stop-color="#F3C86A"/></linearGradient></defs>' +
        '<line x1="10" y1="22" x2="310" y2="22" class="bm-track"/>' +
        '<line x1="10" y1="22" x2="310" y2="22" class="bm-fill" pathLength="1"/></svg>' +
        '<span class="bm-dot bm-dot-start"></span><span class="bm-dot bm-dot-now"></span><span class="bm-dot bm-dot-end"></span>';
      var hero = h('section', { class: 'bm-hero', style: '--i:0' },
        h('span', { class: 'bm-glow', 'aria-hidden': 'true' }),
        h('p', { class: 'bm-kicker', text: savedAs ? savedAs.name + ' becomes bar mitzvah' : 'Becomes bar mitzvah' }),
        h('p', { class: 'bm-he', lang: 'he', text: r.hebrew.hebrew }),
        h('p', { class: 'bm-en', text: r.hebrew.text }),
        h('p', { class: 'bm-civil', text: fullDate(r.date) }),
        h('p', { class: 'bm-eve', text: 'From nightfall on ' + (E.weekdayOf(r.eve) === 6 ? 'Motzei Shabbat' : WEEKDAYS[E.weekdayOf(r.eve)] + ' evening') + ', ' + MONTHS[r.eve.m - 1] + ' ' + r.eve.d +
          (eveDay && E.isTime(eveDay.time) ? ' (' + timeText(eveDay.time, loc.tz) + ' in ' + loc.name + ')' : '') }),
        timeline,
        h('div', { class: 'bm-line-labels' }, h('span', { text: 'Born ' + r.born.year }), h('span', { class: 'bm-count', text: count }), h('span', { text: '13' })));
      results.appendChild(hero);
      results.appendChild(saveBar(kid));

      // his Shabbat
      var sh = inIsrael ? r.israel : r.diaspora, other = inIsrael ? r.diaspora : r.israel;
      var shInfo = E.dayInfo(r.shabbat, inIsrael);
      var bigName = sh.parsha ? 'Parshat ' + sh.parsha : (sh.holiday ? 'Shabbat ' + sh.holiday : 'Shabbat');
      var chips = h('ul', { class: 'bm-chips' });
      if (sh.special) chips.appendChild(h('li', { text: sh.special }));
      if (sh.roshChodesh) chips.appendChild(h('li', { text: 'Rosh Chodesh' }));
      if (sh.holiday && sh.parsha) chips.appendChild(h('li', { text: sh.holiday }));
      var place = h('div', { class: 'bm-where', role: 'radiogroup', 'aria-label': 'Where the parsha is read' });
      [[true, 'In Israel'], [false, 'Outside Israel']].forEach(function (pair) {
        place.appendChild(h('button', { type: 'button', role: 'radio', 'aria-checked': inIsrael === pair[0] ? 'true' : 'false', text: pair[1],
          onclick: function () { view.bm.israel = pair[0]; saveBM(); update(false); } }));
      });
      var card = h('section', { class: 'bm-card bm-shabbat', style: '--i:2' },
        h('p', { class: 'bm-label', text: r.onShabbat ? 'His Shabbat: the same day' : 'His Shabbat' }),
        sh.parshaHebrew ? h('p', { class: 'bm-parsha-he', lang: 'he', text: sh.parshaHebrew }) : null,
        h('p', { class: 'bm-parsha', text: bigName }),
        h('p', { class: 'bm-sub', text: fullDate(r.shabbat) + ' · ' + shInfo.text }),
        chips.childNodes.length ? chips : null,
        place,
        (other.parsha || other.holiday) !== (sh.parsha || sh.holiday) ?
          h('p', { class: 'bm-diff', text: (inIsrael ? 'Outside Israel' : 'In Israel') + ' that Shabbat reads ' +
            (other.parsha ? 'Parshat ' + other.parsha : 'the ' + (other.holiday || 'holiday') + ' reading') + '.' }) : null,
        h('button', { class: 'chip-btn bm-go', type: 'button', text: 'See that Shabbat’s zmanim', onclick: function () { view.date = r.shabbat; location.hash = '#today'; } }));
      results.appendChild(card);

      // born
      results.appendChild(h('section', { class: 'bm-card bm-born', style: '--i:3' },
        h('p', { class: 'bm-label', text: 'Born' }),
        h('p', { class: 'bm-born-he', lang: 'he', text: r.born.hebrew }),
        h('p', { class: 'bm-sub', text: r.born.text + ' · ' + fullDate(birth) + (view.bm.night ? ', at night' : ', during the day') + (view.bm.place ? ' · ' + view.bm.place.name : '') })));
      if (r.rule && BM_RULES[r.rule]) results.appendChild(h('p', { class: 'bm-rule', style: '--i:4', text: BM_RULES[r.rule](r) }));
      if (animate && hero.scrollIntoView) {
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        setTimeout(function () { hero.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); }, 120);
      }
    }
  }

  // ---------- Trends ----------

  // A year of days in one table, after the Sun page of LunaSolCal: a row a day (or a Friday a week) with the
  // chosen zmanim, the sun's direction at sunrise and sunset, its height at midday, and the day's length with
  // its change. Above it, the same year as a chart. Every time comes from the engine by the reader's settings,
  // so a cell here and the same line on the Today page are the same number.
  var TRENDS_KEY = 'zmanim-luach.trends';
  // Column heading, and what its second line says.
  // Two times that come once a week, read off the same day lists as the Today page: candle lighting on Friday,
  // and the end of Shabbat on Saturday night. In the week and month tables they fill those days' rows; in the year
  // table, one row a Friday, they stand side by side in the row of that Shabbat.
  var TREND_WEEKLY = { candles: OP.TITLES.candles, shabbat_ends: OP.TITLES.shabbath_ends };
  var TREND_ALL = E.TREND_KEYS.slice(0, E.TREND_KEYS.indexOf('sunset')).concat(['candles'], E.TREND_KEYS.slice(E.TREND_KEYS.indexOf('sunset')), ['shabbat_ends']);
  function trendTitle(key) { return TREND_WEEKLY[key] || ZMANIM[key].title; }
  var TREND_COLS = {
    candles: ['Candles', 'Friday'], shabbat_ends: ['Shabbat', 'ends'],
    dawn: ['Dawn', ''], tallis: ['Tallis', 'earliest'], sunrise: ['Sunrise', 'Azimuth'], shema: ['Shema', 'latest'],
    prayers: ['Tefillah', 'latest'], midday: ['Midday', 'Altitude'], earliest_mincha: ['Mincha', 'earliest'],
    mincha: ['Mincha', 'ketana'], plug_hamincha: ['Plag', ''], sunset: ['Sunset', 'Azimuth'], nightfall: ['Nightfall', '']
  };
  var TREND_DASH = { dawn: '1 3.5', tallis: '5 2.5 1 2.5', shema: '6 3', prayers: '2 2.5', midday: '9 3 2 3', earliest_mincha: '6 2',
    mincha: '3 2.5', plug_hamincha: '1 2.5', nightfall: '5 3', candles: '1.5 2', shabbat_ends: '7 2 2 2' };
  var TREND_EARLY = { dawn: 1, tallis: 1, sunrise: 1 }, TREND_LATE = { mincha: 1, plug_hamincha: 1, candles: 1, sunset: 1, nightfall: 1, shabbat_ends: 1 };
  var TREND_MAX = 4, TREND_DAYS = 366, TREND_MARGIN = 30, TREND_STEP = 91;

  function loadTrendPrefs() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(TRENDS_KEY)); } catch (e) { saved = null; }
    var cols = saved && Array.isArray(saved.cols) ? TREND_ALL.filter(function (k) { return saved.cols.indexOf(k) >= 0; }).slice(0, TREND_MAX) : [];
    if (!cols.length) cols = ['sunrise', 'midday', 'sunset'];
    // how much the table shows; an earlier version kept "daily" or "weekly" instead
    var span = saved && (saved.span === 'week' || saved.span === 'month' || saved.span === 'year') ? saved.span : saved && saved.week ? 'year' : 'month';
    return { cols: cols, length: !saved || saved.length !== false, span: span };
  }
  function saveTrendPrefs() { try { localStorage.setItem(TRENDS_KEY, JSON.stringify(view.trendPrefs)); } catch (e) { /* private mode */ } }

  function two(n) { return (n < 10 ? '0' : '') + n; }
  // The same day of the month, n months on (or the month's last day, where the month is shorter).
  function plusMonths(ymd, n) {
    var first = new Date(Date.UTC(ymd.y, ymd.m - 1 + n, 1)), y = first.getUTCFullYear(), m = first.getUTCMonth() + 1;
    return { y: y, m: m, d: Math.min(ymd.d, new Date(Date.UTC(y, m, 0)).getUTCDate()) };
  }
  function trendName(key) { return trendTitle(key).replace(/ \([^()]*[\u0590-\u05FF][^()]*\)$/, ''); }
  function lengthText(span) {
    var s = Math.round(span / 1000);
    return Math.floor(s / 3600) + 'h ' + two(Math.floor(s % 3600 / 60)) + 'm ' + two(s % 60) + 's';
  }
  function changeText(span) {
    var s = Math.round(span / 1000), a = Math.abs(s);
    if (!s) return '0s';
    return (s > 0 ? '+' : '\u2212') + (a >= 60 ? Math.floor(a / 60) + 'm ' + two(a % 60) + 's' : a + 's');
  }
  function shiftText(minutes) { var a = Math.abs(minutes); return a === 60 ? '1 hour' : a % 60 === 0 ? a / 60 + ' hours' : a + ' minutes'; }
  // Minutes on the wall clock that day. A late zman that falls after midnight carries on past 24:00 (and an
  // early one before midnight goes below 0), so a line on the chart does not jump from top to bottom.
  function clockMinutes(row, key) {
    var time = row.t[key];
    if (time === null || time === undefined) return null;
    var m = (((time + row.offset * 60000) % 86400000) + 86400000) % 86400000 / 60000;
    if (TREND_LATE[key] && m < 240) m += 1440;
    if (TREND_EARLY[key] && m > 1200) m -= 1440;
    return m;
  }
  function trendData(loc, start, keys) {
    var key = JSON.stringify([loc.lat, loc.lon, loc.tz, loc.elev || 0, isoOf(start), keys, state.settings]);
    if (view.trendCache && view.trendCache.key === key) return view.trendCache;
    var all = E.trendDays(loc, E.addDays(start, -TREND_MARGIN), TREND_DAYS + 2 * TREND_MARGIN, state.settings, keys);
    var cache = view.trendCache = { key: key, all: all, weeks: {} };
    var wants = keys.filter(function (k) { return TREND_WEEKLY[k]; });
    if (wants.length) all.forEach(function (row, i) {
      wants.forEach(function (k) { row.t[k] = null; });
      if (row.weekday === 5 && keys.indexOf('candles') >= 0) row.t.candles = shabbatOf(cache, loc, row).candles;
      if (row.weekday === 6 && keys.indexOf('shabbat_ends') >= 0) row.t.shabbat_ends = shabbatOf(cache, loc, i ? all[i - 1] : { ymd: E.addDays(row.ymd, -1) }).ends;
    });
    return cache;
  }
  // A Friday's candle lighting and the end of that Shabbat, read off the same day lists the Today page shows.
  function shabbatOf(cache, loc, row) {
    var iso = isoOf(row.ymd);
    if (!cache.weeks[iso]) {
      var friday = E.computeDay(loc, row.ymd, state.settings), shabbat = E.computeDay(loc, E.addDays(row.ymd, 1), state.settings);
      var pick = function (day, id) { var item = day.items.filter(function (x) { return x.id === id; })[0]; return item ? item.time : null; };
      cache.weeks[iso] = { candles: pick(friday, 'candles'), ends: pick(shabbat, 'shabbath_ends'), names: shabbat.today.names.join(' · ') || 'Shabbat' };
    }
    return cache.weeks[iso];
  }
  // The days on which a time stops moving one way and starts moving the other, the longest and shortest days,
  // and the clock changes. Summer time is taken out first, so only the sun's own turning points are found.
  function turningPoints(all, from, to) {
    var base = Infinity, out = [], reach = 20;
    all.forEach(function (r) { base = Math.min(base, r.offset); });
    function scan(value, onMax, onMin, kind) {
      var v = all.map(value);
      for (var i = from; i <= to; i++) {
        if (v[i] === null) continue;
        var max = true, min = true;
        for (var j = Math.max(0, i - reach); j <= Math.min(all.length - 1, i + reach) && (max || min); j++) {
          if (j === i) continue;
          if (v[j] === null) { max = min = false; break; }
          if (j < i ? v[j] >= v[i] : v[j] > v[i]) max = false;
          if (j < i ? v[j] <= v[i] : v[j] < v[i]) min = false;
        }
        if (i - reach < 0 || i + reach > all.length - 1) continue;
        if (max) out.push({ i: i, text: onMax, kind: kind });
        if (min) out.push({ i: i, text: onMin, kind: kind });
      }
    }
    function standard(key) {
      return function (r) { return r.t[key] === null ? null : (((r.t[key] + base * 60000) % 86400000) + 86400000) % 86400000; };
    }
    scan(standard('sunrise'), 'Sunrise starts getting earlier', 'Sunrise starts getting later', 'sunrise');
    scan(standard('midday'), 'Midday starts getting earlier', 'Midday starts getting later', 'midday');
    scan(standard('sunset'), 'Sunset starts getting earlier', 'Sunset starts getting later', 'sunset');
    scan(function (r) { return r.length; }, 'Longest day', 'Shortest day', 'length');
    for (var i = Math.max(1, from); i <= to; i++) {
      var jump = all[i].offset - all[i - 1].offset;
      if (jump) out.push({ i: i, text: 'Clocks go ' + (jump > 0 ? 'forward ' : 'back ') + shiftText(jump), kind: 'clock' });
    }
    out.sort(function (a, b) { return a.i - b.i; });
    return out;
  }

  // The year as lines: one for each chosen time, by the clock, with daylight shaded when sunrise and sunset
  // are both shown. Returns the drawing and a function that moves its marker to a day.
  function trendChart(win, cols, todayAt, label, onPick) {
    var W = 320, H = 200, L = 38, R = 8, T = 17, B = 19, PW = W - L - R, PH = H - T - B, n = win.length;
    var vals = {}, lo = Infinity, hi = -Infinity, h12 = E.uses12Hours(state.settings);
    cols.forEach(function (key) {
      vals[key] = win.map(function (r) { return clockMinutes(r, key); });
      vals[key].forEach(function (v) { if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
    });
    if (!isFinite(lo)) return { node: h('p', { class: 'note', text: 'None of these times happen here on these dates, so there is nothing to draw.' }), setCursor: function () {}, setWindow: function () {} };
    var pad = Math.max(12, (hi - lo) * 0.06), y0 = lo - pad, y1 = hi + pad, span = y1 - y0;
    var step = span <= 150 ? 30 : span <= 420 ? 60 : span <= 840 ? 120 : 180;
    function X(i) { return L + (n > 1 ? i / (n - 1) : 0) * PW; }
    function Y(v) { return T + PH - (v - y0) / span * PH; }
    function f(x) { return Math.round(x * 10) / 10; }
    function tick(v) {
      var m = ((v % 1440) + 1440) % 1440, hh = Math.floor(m / 60), mm = Math.round(m % 60);
      return h12 ? (hh % 12 || 12) + (mm ? ':' + two(mm) : '') + (hh < 12 ? ' AM' : ' PM') : two(hh) + ':' + two(mm);
    }
    var svg = sv('svg', { class: 'tr-chart', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': label });
    var windowBand = sv('rect', { class: 'win', x: 0, y: T, width: 0, height: PH });
    svg.appendChild(windowBand);
    // a run of days ends where a time is missing or the clocks change
    function runs(ok) {
      var list = [], run = null;
      for (var i = 0; i < n; i++) {
        var open = ok(i) && !(i > 0 && win[i].offset !== win[i - 1].offset);
        if (ok(i) && run && open) run.push(i);
        else if (ok(i)) { run = [i]; list.push(run); }
        else run = null;
      }
      return list;
    }
    if (vals.sunrise && vals.sunset) {
      runs(function (i) { return vals.sunrise[i] !== null && vals.sunset[i] !== null; }).forEach(function (run) {
        var d = run.map(function (i, k) { return (k ? 'L' : 'M') + f(X(i)) + ' ' + f(Y(vals.sunset[i])); }).join('');
        for (var k = run.length - 1; k >= 0; k--) d += 'L' + f(X(run[k])) + ' ' + f(Y(vals.sunrise[run[k]]));
        svg.appendChild(sv('path', { class: 'band', d: d + 'Z' }));
      });
    }
    for (var v = Math.ceil(y0 / step) * step; v <= y1; v += step) {
      svg.appendChild(sv('line', { class: 'g', x1: L, x2: W - R, y1: f(Y(v)), y2: f(Y(v)) }));
      var text = sv('text', { x: L - 5, y: f(Y(v) + 3.3), 'text-anchor': 'end' });
      text.textContent = tick(v);
      svg.appendChild(text);
    }
    // months along the bottom
    var starts = [0];
    for (var i = 1; i < n; i++) if (win[i].ymd.d === 1) starts.push(i);
    starts.forEach(function (at, k) {
      var end = k + 1 < starts.length ? starts[k + 1] : n - 1;
      if (at) svg.appendChild(sv('line', { class: 'g', x1: f(X(at)), x2: f(X(at)), y1: T + PH, y2: T + PH + 4 }));
      if (X(end) - X(at) < 17) return;
      var name = sv('text', { x: f((X(at) + X(end)) / 2), y: H - 5, 'text-anchor': 'middle' });
      name.textContent = MONTHS[win[at].ymd.m - 1].slice(0, 3);
      svg.appendChild(name);
    });
    svg.appendChild(sv('line', { class: 'g', x1: L, x2: W - R, y1: T + PH, y2: T + PH }));
    // clock changes
    for (var c = 1; c < n; c++) {
      var jump = win[c].offset - win[c - 1].offset;
      if (!jump) continue;
      var x = f((X(c) + X(c - 1)) / 2);
      svg.appendChild(sv('line', { class: 'dst', x1: x, x2: x, y1: T, y2: T + PH }));
      var note = sv('text', { x: Math.max(L + 10, Math.min(W - R - 10, x)), y: T - 5, 'text-anchor': 'middle' });
      note.textContent = (jump > 0 ? '+' : '\u2212') + (Math.abs(jump) === 60 ? '1h' : Math.abs(jump) + 'm');
      svg.appendChild(note);
    }
    if (todayAt >= 0 && todayAt < n) svg.appendChild(sv('line', { class: 'now', x1: f(X(todayAt)), x2: f(X(todayAt)), y1: T, y2: T + PH }));
    cols.forEach(function (key) {
      var d = '';
      var spots = TREND_WEEKLY[key] ? [] : runs(function (i) { return vals[key][i] !== null; });
      if (TREND_WEEKLY[key]) for (var w = 0, run = null; w < n; w++) {
        if (vals[key][w] === null) continue;
        if (run && win[run[run.length - 1]].offset === win[w].offset) run.push(w);
        else { run = [w]; spots.push(run); }
      }
      spots.forEach(function (run) {
        if (run.length === 1) d += 'M' + f(X(run[0]) - 0.4) + ' ' + f(Y(vals[key][run[0]])) + 'h0.8';
        else run.forEach(function (i, k) { d += (k ? 'L' : 'M') + f(X(i)) + ' ' + f(Y(vals[key][i])); });
      });
      var line = sv('path', { class: 'ln', d: d, stroke: 'var(--tr-' + key + ')' });
      if (TREND_DASH[key]) line.setAttribute('stroke-dasharray', TREND_DASH[key]);
      svg.appendChild(line);
    });
    var cursor = sv('line', { class: 'cur', y1: T - 2, y2: T + PH, x1: 0, x2: 0 }), dots = {};
    svg.appendChild(cursor);
    cols.forEach(function (key) { dots[key] = sv('circle', { class: 'dot', r: 3.4, fill: 'var(--tr-' + key + ')' }); svg.appendChild(dots[key]); });
    function setCursor(i) {
      var x = f(X(Math.max(0, Math.min(n - 1, i))));
      cursor.setAttribute('x1', x); cursor.setAttribute('x2', x);
      cols.forEach(function (key) {
        var v = vals[key][i];
        if (v === null || v === undefined) dots[key].setAttribute('visibility', 'hidden');
        else { dots[key].removeAttribute('visibility'); dots[key].setAttribute('cx', x); dots[key].setAttribute('cy', f(Y(v))); }
      });
    }
    // a touch or drag across the chart picks the day under the finger; up-and-down moves still scroll the page
    var dragging = null;
    function pick(ev) {
      var box = svg.getBoundingClientRect(), x = (ev.clientX - box.left) / (box.width / W);
      onPick(Math.max(0, Math.min(n - 1, Math.round((x - L) / PW * (n - 1)))));
    }
    svg.addEventListener('pointerdown', function (ev) {
      if (ev.button) return;
      dragging = ev.pointerId;
      try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* older browsers still get the first touch */ }
      pick(ev);
    });
    svg.addEventListener('pointermove', function (ev) { if (dragging === ev.pointerId) pick(ev); });
    ['pointerup', 'pointercancel'].forEach(function (name) { svg.addEventListener(name, function () { dragging = null; }); });
    // the days the table is showing, as a band behind the lines
    function setWindow(a, b) {
      if (a === null || a === undefined) { windowBand.setAttribute('width', 0); return; }
      var half = n > 1 ? PW / (n - 1) / 2 : 0, x0 = Math.max(L, X(a) - half), x1 = Math.min(W - R, X(b) + half);
      if (x1 - x0 < 3) { var mid = (x0 + x1) / 2; x0 = mid - 1.5; x1 = mid + 1.5; }
      windowBand.setAttribute('x', f(x0));
      windowBand.setAttribute('width', f(x1 - x0));
    }
    return { node: svg, setCursor: setCursor, setWindow: setWindow };
  }
  function trendSwatch(key) {
    var line = sv('line', { x1: 1, x2: 21, y1: 4, y2: 4, stroke: 'var(--tr-' + key + ')', 'stroke-width': 2.2, 'stroke-linecap': 'round' });
    if (TREND_DASH[key]) line.setAttribute('stroke-dasharray', TREND_DASH[key]);
    return sv('svg', { width: 22, height: 8, viewBox: '0 0 22 8', 'aria-hidden': 'true' }, line);
  }

  function renderTrends() {
    var host = $('view-trends'), loc = state.home, today = E.todayAt(loc.tz), inIsrael = E.scheduleFor(loc, state.settings);
    if (!view.trendPrefs) view.trendPrefs = loadTrendPrefs();
    if (!view.trends) view.trends = { start: null, sel: null, shown: null, turns: false };
    var prefs = view.trendPrefs, cols = prefs.cols, span = prefs.span, weekly = span === 'year';
    // The chart always shows twelve months from a first day (today, unless the reader has moved). The table shows
    // one stretch of that year: a week or a month of days, or for the yearly view every Friday in it.
    var start = view.trends.start || today;
    var data = trendData(loc, start, cols), all = data.all, zero = dayNumber(all[0].ymd);
    function indexOf(ymd) { return dayNumber(ymd) - zero; }
    var from = TREND_MARGIN, to = indexOf(plusMonths(start, 12)) - 1;
    var todayIndex = indexOf(today), todayShown = todayIndex >= from && todayIndex <= to;
    var showsSeconds = !!state.settings.seconds, h12 = E.uses12Hours(state.settings);
    var chunks = [];
    if (span === 'week') for (var w = from; w <= to; w += 7) chunks.push([w, Math.min(to, w + 6)]);
    else if (span === 'month') for (var m = 0; m < 12; m++) chunks.push([indexOf(plusMonths(start, m)), indexOf(plusMonths(start, m + 1)) - 1]);
    else chunks.push([from, to]);
    function chunkAt(i) { for (var c = 0; c < chunks.length; c++) if (i >= chunks[c][0] && i <= chunks[c][1]) return c; return 0; }
    function isFriday(i) { return i >= from && i <= to && all[i].weekday === 5; }
    // the slider goes a day at a time in every view; only for finding the year table's row is a day taken to its Friday
    function snap(i) { return Math.max(from, Math.min(to, i)); }
    function fridayOf(i) {
      i = snap(i);
      for (var d = 0; d < 7; d++) {
        if (isFriday(i + d)) return i + d;
        if (isFriday(i - d)) return i - d;
      }
      return i;
    }
    var selected = view.trends.sel ? indexOf(view.trends.sel) : todayIndex;
    selected = snap(isFinite(selected) ? selected : from);
    // The table's week or month is its own choice, made with its arrows. The day picked on the chart or its slider
    // does not move the table, and the arrows do not move the slider.
    var shownIndex = view.trends.shown ? indexOf(view.trends.shown) : todayShown ? todayIndex : from;
    var at = chunkAt(isFinite(shownIndex) ? shownIndex : from);
    function degrees(v) { return v === null || v === undefined ? '' : v.toFixed(1).replace('-', '\u2212') + '°'; }
    function changeOf(i, daily) {
      var back = weekly && !daily ? 7 : 1;
      return i - back >= 0 && all[i].length !== null && all[i - back].length !== null ? all[i].length - all[i - back].length : null;
    }
    function rangeText(a, b) {
      var x = all[a].ymd, y = all[b].ymd, mx = MONTHS[x.m - 1].slice(0, 3), my = MONTHS[y.m - 1].slice(0, 3);
      if (x.y !== y.y) return mx + ' ' + x.d + ', ' + x.y + ' – ' + my + ' ' + y.d + ', ' + y.y;
      if (x.m !== y.m) return mx + ' ' + x.d + ' – ' + my + ' ' + y.d + ', ' + y.y;
      return a === b ? mx + ' ' + x.d + ', ' + x.y : mx + ' ' + x.d + ' – ' + y.d + ', ' + y.y;
    }

    host.textContent = '';
    host.appendChild(h('h1', { class: 'plain', text: 'Trends' }));
    var lead = h('p', { class: 'lead tr-lead' }, 'How the times move through the year in ' + loc.name + '.');
    if (todayIndex >= 1 && todayIndex < all.length && all[todayIndex].length !== null && all[todayIndex - 1].length !== null) {
      var grew = Math.round((all[todayIndex].length - all[todayIndex - 1].length) / 1000);
      lead.appendChild(document.createTextNode(' Today has '));
      lead.appendChild(h('b', { text: lengthText(all[todayIndex].length) }));
      lead.appendChild(document.createTextNode(' of daylight, ' + (grew ? changeText(Math.abs(grew) * 1000).slice(1) + (grew > 0 ? ' more' : ' less') + ' than yesterday.' : 'the same as yesterday.')));
    }
    host.appendChild(lead);

    // how long a stretch the table shows, which columns, and the way back to today
    // the toggle sits low on the page, right above the table: keep it under the finger while the page is drawn again
    function setSpan(next) {
      var was = $('tr-' + span) ? $('tr-' + span).getBoundingClientRect().top : null;
      prefs.span = next; saveTrendPrefs(); renderTrends();
      var pressed = $('tr-' + next);
      if (!pressed) return;
      if (was !== null) $('main').scrollTop += pressed.getBoundingClientRect().top - was;
      pressed.focus({ preventScroll: true });
    }
    var todayButton = h('button', { class: 'chip-btn primary', type: 'button', id: 'tr-today', text: 'Today', onclick: function () {
      view.trends.start = null; view.trends.sel = null; view.trends.shown = null; renderTrends();
    } });
    var spanToggle = h('div', { class: 'tr-span-row' }, h('div', { class: 'bm-where tr-span', role: 'radiogroup', 'aria-label': 'How much the table shows' },
      [['week', 'Week'], ['month', 'Month'], ['year', 'Year']].map(function (s) {
        return h('button', { type: 'button', role: 'radio', id: 'tr-' + s[0], 'aria-checked': String(span === s[0]), text: s[1], onclick: function () { if (span !== s[0]) setSpan(s[0]); } });
      })));
    host.appendChild(h('div', { class: 'tr-tools' },
      todayButton,
      h('button', { class: 'chip-btn', type: 'button', id: 'tr-columns', text: 'Zmanim', 'aria-label': 'Choose which zmanim to show', onclick: openColumns })));

    // the chart, its slider and the day it points at
    var win = all.slice(from, to + 1);
    var label = 'Chart of ' + cols.map(trendName).join(', ') + ' in ' + loc.name + ', ' + monthDay(win[0].ymd) + ' to ' + monthDay(win[win.length - 1].ymd) + ', by the clock. ' +
      cols.map(function (key) {
        var best = null, worst = null;
        win.forEach(function (r) {
          var mins = clockMinutes(r, key);
          if (mins === null) return;
          if (!best || mins < best.m) best = { m: mins, r: r };
          if (!worst || mins > worst.m) worst = { m: mins, r: r };
        });
        return best ? trendName(key) + ': earliest ' + timeText(best.r.t[key], loc.tz) + ' on ' + monthDay(best.r.ymd) + ', latest ' + timeText(worst.r.t[key], loc.tz) + ' on ' + monthDay(worst.r.ymd) + '.' : '';
      }).join(' ');
    var chart = trendChart(win, cols, todayShown ? todayIndex - from : -1, label, function (i) { select(snap(from + i)); });
    var slider = h('input', { type: 'range', id: 'tr-slider', min: String(from), max: String(to), step: '1', value: String(selected), 'aria-label': 'Day on the chart' });
    slider.addEventListener('input', function () { select(snap(+slider.value)); });
    var readout = h('div', { class: 'tr-read', id: 'tr-read' });
    function nudge(by) { select(snap(selected + by)); }
    var caption = (cols.indexOf('sunrise') >= 0 && cols.indexOf('sunset') >= 0 ? 'Shaded: daylight. ' : '') + 'Dashed line: the clocks change.' +
      (weekly ? '' : ' Blue band: the ' + span + ' in the table.');
    var card = h('section', { class: 'tr-card', 'aria-label': 'The year as a chart' },
      chart.node,
      h('p', { class: 'tr-caption', text: caption }),
      h('div', { class: 'tr-scrub' },
        h('button', { class: 'tr-step', type: 'button', id: 'tr-prev', 'aria-label': 'Day before', onclick: function () { nudge(-1); } }, chevron(-1)),
        slider,
        h('button', { class: 'tr-step', type: 'button', id: 'tr-next', 'aria-label': 'Day after', onclick: function () { nudge(1); } }, chevron(1))),
      readout);

    // The lines under the slider keep one shape for every day of the year: the same rows in the same order, the date
    // on a line of its own. Only their text changes as the slider moves, so nothing under them shifts. (In the year view
    // candle lighting and Shabbat ends are always there, with a dash on days that are not Fridays; a row that came and
    // went with each Friday made everything below it jump once a week of sliding.)
    // the year table's own Candles / Ends column, unless one of those two was picked as a column of its own
    var builtIn = weekly && cols.indexOf('candles') < 0 && cols.indexOf('shabbat_ends') < 0;
    var readDate = h('b'), readSub = h('span'), readName = weekly ? h('p', { class: 'tr-shabbat' }) : null, readCells = {}, readList = h('dl');
    // A name stays on one line whatever the value beside it: when both do not fit, the Hebrew in brackets drops out
    // (it wraps to a second line that is not shown), and only then is the English name shortened.
    function readLine(id, name, key) {
      var parts = titleNodes(name), label = h('span', { class: 'tr-lab' }, h('span', { class: 'tr-lab-en', text: parts[0].textContent.replace(/ $/, '') }), parts[1] || null);
      readCells[id] = h('dd');
      readList.appendChild(h('div', null, h('dt', null, key ? trendSwatch(key) : null, label), readCells[id]));
    }
    if (builtIn) { readLine('candles', 'Candle lighting'); readLine('ends', 'Shabbat ends'); }
    cols.forEach(function (key) { readLine(key, trendTitle(key), key); });
    readLine('length', 'Day length');
    readout.appendChild(h('div', { class: 'tr-read-head' }, readDate, readSub));
    readout.appendChild(readList);
    if (readName) readout.appendChild(readName);
    readout.appendChild(h('div', { class: 'tr-read-acts' },
      h('button', { class: 'chip-btn', type: 'button', id: 'tr-show', text: 'Show in table', onclick: function () {
        // the one way from the chart to the table: asked for, it brings the picked day's week or month into the table
        var holds = chunkAt(selected);
        if (holds !== at) { at = holds; view.trends.shown = all[chunks[at][0]].ymd; drawTable(); }
        var found = tableHost.querySelector('tr[data-i="' + (weekly ? fridayOf(selected) : selected) + '"]');
        if (found) found.scrollIntoView({ block: 'center', behavior: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      } }),
      h('button', { class: 'chip-btn', type: 'button', id: 'tr-open', text: 'All zmanim that day', onclick: function () {
        var day = all[selected].ymd;
        view.date = E.sameYMD(day, today) ? null : day; location.hash = 'today';
      } })));
    function fill(cell, parts) {
      cell.textContent = '';
      (function add(part) {
        if (part === null || part === undefined || part === false) return;
        if (Array.isArray(part)) part.forEach(add);
        else cell.appendChild(typeof part === 'string' ? document.createTextNode(part) : part);
      })(parts);
    }
    function drawReadout() {
      var row = all[selected], info = E.dayInfo(row.ymd, inIsrael), change = changeOf(selected, true);
      readDate.textContent = fullDate(row.ymd);
      readSub.textContent = info.text + (selected === todayIndex ? ' · Today' : '');
      if (weekly) {
        var shabbat = row.weekday === 5 ? shabbatOf(data, loc, row) : null;
        if (builtIn) {
          fill(readCells.candles, shabbat ? timeNode(shabbat.candles, loc.tz) : '—');
          fill(readCells.ends, shabbat ? timeNode(shabbat.ends, loc.tz) : '—');
        }
        readName.textContent = (shabbat && shabbat.names) || '\u00a0';
      }
      cols.forEach(function (key) {
        var extra = key === 'sunrise' ? degrees(row.azimuthRise) : key === 'sunset' ? degrees(row.azimuthSet) : key === 'midday' ? degrees(row.altitude) : '';
        fill(readCells[key], [timeNode(row.t[key], loc.tz), extra ? h('i', { text: extra }) : null]);
      });
      fill(readCells.length, row.length === null ? '—' : [lengthText(row.length), change === null ? null : h('i', { text: changeText(change) })]);
    }
    // The Today button shows once the table has left today's week or month, or another day is picked on the chart:
    // it puts both back. It keeps its place when hidden, so nothing beside it moves.
    function offerToday() {
      var away = !!view.trends.start || (todayShown && (selected !== snap(todayIndex) || (!weekly && at !== chunkAt(todayIndex))));
      todayButton.disabled = !away;
      todayButton.classList.toggle('is-idle', !away);
    }
    // Picking a day, on the chart, with the slider or by tapping a row, moves the marker and the lines under the chart.
    // It never changes which week or month the table shows; a picked day that is in the table is outlined there.
    // `hold`: the row that was tapped, lower on the page than those lines, which change height from day to day
    // (a Friday adds candle lighting): the page is scrolled by the difference, so the row stays under the finger.
    function select(i, hold) {
      var was = hold && hold.isConnected ? hold.getBoundingClientRect().top : null;
      selected = i;
      view.trends.sel = all[i].ymd;
      var before = tableHost.querySelector('tr.is-sel'), now = tableHost.querySelector('tr[data-i="' + i + '"]');
      if (before) before.classList.remove('is-sel');
      if (now) now.classList.add('is-sel');
      offerToday();
      chart.setCursor(i - from);
      if (+slider.value !== i) slider.value = String(i);
      slider.setAttribute('aria-valuetext', fullDate(all[i].ymd));
      drawReadout();
      if (was !== null && hold.isConnected) {
        var shift = hold.getBoundingClientRect().top - was;
        if (shift) $('main').scrollTop += shift;
      }
    }

    // turning points
    var turns = turningPoints(all, from, to).filter(function (t) { return !todayShown || t.i >= todayIndex; }), box = null;
    if (turns.length) {
      var listing = h('ul');
      turns.forEach(function (t) {
        var row = all[t.i], value = t.kind === 'length' ? lengthText(row.length) : t.kind === 'clock' ? '' : timeText(row.t[t.kind], loc.tz);
        listing.appendChild(h('li', null, h('button', { type: 'button', onclick: function () { select(snap(t.i)); slider.scrollIntoView({ block: 'center' }); } },
          h('span', { class: 'tr-turn-date', text: MONTHS[row.ymd.m - 1].slice(0, 3) + ' ' + row.ymd.d }),
          h('b', { text: t.text }),
          h('span', { class: 'tr-turn-val', text: value }))));
      });
      box = h('details', { class: 'tr-turns', id: 'tr-turns', open: view.trends.turns },
        h('summary', null, 'Turning points', h('span', { text: 'next ' + MONTHS[all[turns[0].i].ymd.m - 1].slice(0, 3) + ' ' + all[turns[0].i].ymd.d })), listing);
      box.addEventListener('toggle', function () { view.trends.turns = box.open; });
    }

    // The table, in LunaSolCal's layout. A week or a month: a row a day, under a heading for each month it touches.
    // The year: one row for each Friday, with a slim line at each new month.
    var count = cols.length + (builtIn ? 1 : 0);
    var head = '<th scope="col">' + (builtIn ? 'Candles<small>Ends</small></th><th scope="col">' : '') +
      cols.map(function (k) { return TREND_COLS[k][0] + '<small>' + (TREND_COLS[k][1] || '&nbsp;') + '</small>'; }).join('</th><th scope="col">') + '</th>' +
      (prefs.length ? '<th scope="col" class="c-len">Length<small>' + (weekly ? 'in a week' : 'Change') + '</small></th>' : '');
    var colgroup = '<colgroup><col class="c-date">' + new Array(count + 1).join('<col>') + (prefs.length ? '<col class="c-len">' : '') + '</colgroup>';
    var across = count + 1 + (prefs.length ? 1 : 0);
    function clockNote(i, k) {
      var jump = all[i].offset - all[k].offset, on = all[i].ymd;
      if (weekly) { for (var d = k + 1; d <= i; d++) if (all[d].offset !== all[k].offset) { on = all[d].ymd; break; } }
      return '<tr class="tr-note"><td colspan="' + across + '">Clocks go ' + (jump > 0 ? 'forward ' : 'back ') + shiftText(jump) +
        (weekly ? ' on ' + shortDate(on) : jump > 0 ? ' · summer time begins' : ' · summer time ends') + '</td></tr>';
    }
    function shownAs(seconds) { return seconds === showsSeconds ? state.settings : Object.assign({}, state.settings, { seconds: seconds }); }
    // The rows from day a to day b. `wide` collects the longest text of each kind, to size the columns by.
    function tableHTML(seconds, a, b, wide) {
      var format = shownAs(seconds);
      function longer(kind, text) { if (wide && text.length > wide[kind].length) wide[kind] = text; return text; }
      function cellTime(time) {
        var t = E.formatTime(time, loc.tz, format);
        longer('clock', t.clock); longer('suffix', t.suffix);
        return '<b>' + t.clock + (t.suffix ? '<small>' + t.suffix + '</small>' : '') + '</b>';
      }
      var html = '', open = null, last = weekly || a < 1 ? -1 : a - 1;
      if (weekly) html = '<table class="tr-table">' + colgroup + '<thead><tr><th scope="col" class="c-date">Fri<small>&nbsp;</small></th>' + head + '</tr></thead><tbody>';
      for (var i = a; i <= b; i++) {
        if (weekly && !isFriday(i)) continue;
        var row = all[i], month = row.ymd.y * 12 + row.ymd.m;
        if (month !== open) {
          if (weekly) html += '<tr class="tr-month"><td colspan="' + across + '">' + MONTHS[row.ymd.m - 1] + ' ' + row.ymd.y + '</td></tr>';
          else {
            if (open !== null) html += '</tbody></table>';
            html += '<table class="tr-table">' + colgroup + '<thead><tr><th scope="col" class="c-date">' + MONTHS[row.ymd.m - 1].slice(0, 3) + '<small>' + row.ymd.y + '</small></th>' + head + '</tr></thead><tbody>';
          }
          open = month;
        }
        if (last >= 0 && all[last].offset !== row.offset) html += clockNote(i, last);
        var change = changeOf(i);
        html += '<tr data-i="' + i + '" class="' + (i === todayIndex ? 'is-today ' : '') + (row.weekday === 6 ? 'is-shabbat ' : '') + (i === selected ? 'is-sel' : '') + '"' + (i === todayIndex ? ' aria-current="date"' : '') + '>' +
          '<th scope="row"><button type="button" class="tr-day" aria-label="' + fullDate(row.ymd) + '"><b>' + row.ymd.d + '</b><small>' + (weekly ? MONTHS[row.ymd.m - 1].slice(0, 3) : SHORT_DAYS[row.weekday]) + '</small></button></th>';
        if (builtIn) { var sh = shabbatOf(data, loc, row); html += '<td>' + cellTime(sh.candles) + '<small>' + longer('under', E.formatTime(sh.ends, loc.tz, format).clock) + '</small></td>'; }
        for (var c = 0; c < cols.length; c++) {
          var key = cols[c], under = key === 'sunrise' ? degrees(row.azimuthRise) : key === 'sunset' ? degrees(row.azimuthSet) : key === 'midday' ? degrees(row.altitude) : '';
          // a Friday row of the year table holds the end of that Shabbat, which falls on the next day
          var cellAt = weekly && key === 'shabbat_ends' ? (all[i + 1] ? all[i + 1].t.shabbat_ends : null) : row.t[key];
          html += '<td>' + cellTime(cellAt) + '<small>' + longer('under', under) + '</small></td>';
        }
        if (prefs.length) {
          html += '<td class="c-len"><b>' + longer('length', row.length === null ? '—' : lengthText(row.length)) + '</b><small' + (change !== null && change > 0 ? ' class="up"' : '') + '>' + longer('change', change === null ? '' : changeText(change)) + '</small></td>';
        }
        html += '</tr>';
        last = i;
      }
      return html + (open !== null ? '</tbody></table>' : '');
    }
    // One made-up row holding the widest date, time and length of the whole year, and the column headings: the
    // type is sized by it, so it stays the same size from one week or month to the next.
    function probeHTML(seconds) {
      var wide = { clock: '', suffix: '', under: '', length: '', change: '' }, headings = builtIn ? ['Candles', 'Ends'] : [];
      tableHTML(seconds, from, to, wide);
      cols.forEach(function (k) { headings.push(TREND_COLS[k][0]); if (TREND_COLS[k][1]) headings.push(TREND_COLS[k][1]); });
      return '<table class="tr-table tr-probe"><tbody><tr><th><button type="button" class="tr-day" tabindex="-1"><b>28</b><small>' + (weekly ? 'Dec' : 'Shabbat') + '</small></button><i>2028</i></th>' +
        '<td><b>' + wide.clock + (wide.suffix ? '<small>' + wide.suffix + '</small>' : '') + '</b><small>' + wide.under + '</small>' + headings.map(function (t) { return '<i>' + t + '</i>'; }).join('') + '</td>' +
        (prefs.length ? '<td class="c-len"><b>' + wide.length + '</b><small>' + wide.change + '</small><i>Length</i><i>' + (weekly ? 'in a week' : 'Change') + '</i></td>' : '<td></td>') + '</tr></tbody></table>';
    }
    var perTime = h12 ? (showsSeconds ? 5.3 : 4.0) : (showsSeconds ? 4.2 : 3.1);
    var tableHost = h('div', { class: 'tr-rows', id: 'tr-rows', style: '--tr-em:' + (3.6 + count * perTime + (prefs.length ? 7 : 0.5) + 0.2).toFixed(1) });
    var trimNote = h('p', { class: 'tr-trim', id: 'tr-trim', hidden: true, text: 'The table leaves out the seconds so its type stays readable. Tap a row to see them above.' });
    tableHost.addEventListener('click', function (ev) {
      var found = ev.target.closest && ev.target.closest('tr[data-i]');
      if (found) select(+found.getAttribute('data-i'), found);
    });
    // earlier and later: the week or month before or after; for the year, three months at a time
    function step(dir) {
      if (weekly) view.trends.start = E.addDays(start, dir * TREND_STEP);
      else if (at + dir >= 0 && at + dir < chunks.length) { at += dir; view.trends.shown = all[chunks[at][0]].ymd; drawTable(); return; }
      else {
        var first = all[chunks[at][0]].ymd;
        view.trends.start = span === 'week' ? E.addDays(start, dir * 7) : plusMonths(start, dir);
        view.trends.shown = span === 'week' ? E.addDays(first, dir * 7) : plusMonths(first, dir);
      }
      // the page is drawn again: keep the arrow that was pressed where it was on the screen, for the next press
      var id = dir < 0 ? 'tr-earlier' : 'tr-later', was = $(id) ? $(id).getBoundingClientRect().top : null;
      renderTrends();
      var pressed = $(id);
      if (!pressed) return;
      if (was !== null) $('main').scrollTop += pressed.getBoundingClientRect().top - was;
      pressed.focus({ preventScroll: true });
    }
    var unit = weekly ? 'Three months' : span === 'week' ? 'The week' : 'The month';
    var rangeTitle = h('b', { id: 'tr-range', 'aria-live': 'polite' }), summary = h('p', { class: 'tr-sum', id: 'tr-sum' });
    var sheet = h('section', { class: 'tr-sheet', id: 'tr-sheet', 'aria-label': weekly ? 'Fridays, through the year' : span === 'week' ? 'A week, day by day' : 'A month, day by day' },
      spanToggle,
      h('div', { class: 'tr-range' },
        h('button', { class: 'tr-step', type: 'button', id: 'tr-earlier', 'aria-label': unit + (weekly ? ' earlier' : ' before'), onclick: function () { step(-1); } }, chevron(-1)),
        rangeTitle,
        h('button', { class: 'tr-step', type: 'button', id: 'tr-later', 'aria-label': unit + (weekly ? ' later' : ' after'), onclick: function () { step(1); } }, chevron(1))),
      summary,
      trimNote,
      tableHost,
      span === 'week' ? null : h('div', { class: 'tr-more' }, h('button', { class: 'chip-btn', type: 'button', id: 'tr-more', text: weekly ? 'Later dates ›' : 'Next month ›', onclick: function () {
        step(1);
        var again = $('tr-sheet');
        if (again) $('main').scrollTop += again.getBoundingClientRect().top - $('main').getBoundingClientRect().top;
      } })));
    // the same order in every view: the year's chart, its turning points, then the table
    [card, box, sheet].forEach(function (part) { if (part) host.appendChild(part); });

    // The table sets its own type size: it lays out the made-up widest row (in whatever font has loaded) and
    // shrinks the type just enough for every column to fit across the screen.
    var seconds = showsSeconds, probe = probeHTML(seconds);
    function size() {
      var room = tableHost.clientWidth, FULL = 15;
      if (!room || !tableHost.isConnected) return FULL;
      var box = h('div', { class: 'tr-probe-box', 'aria-hidden': 'true' });
      box.innerHTML = probe;
      tableHost.appendChild(box);
      var cells = box.querySelectorAll('tr > *');
      var date = cells[0].getBoundingClientRect().width + FULL * 0.3, time = cells[1].getBoundingClientRect().width + FULL * 0.2;
      var len = prefs.length ? cells[2].getBoundingClientRect().width + FULL * 0.25 : FULL * 0.5;
      tableHost.removeChild(box);
      var scale = Math.min(1, room / (date + count * time + len));
      tableHost.style.setProperty('--tr-font', (Math.floor(FULL * scale * 20) / 20) + 'px');
      tableHost.style.setProperty('--tr-date', (date * scale).toFixed(1) + 'px');
      tableHost.style.setProperty('--tr-len', (len * scale).toFixed(1) + 'px');
      return FULL * scale;
    }
    // too small to read with seconds: show the minutes (by the app's usual rounding) and say so
    if (showsSeconds && size() < 11.5) {
      seconds = false;
      probe = probeHTML(false);
      trimNote.hidden = false;
    }
    // How far each time moves from the first day in the table to the last, in a sentence.
    function movement(a, b) {
      var first = all[a], last = all[b], format = shownAs(seconds), parts = [];
      function shownMinutes(time) {
        var t = E.formatTime(time, loc.tz, format), bits = t.clock.split(':'), hour = +bits[0];
        if (t.suffix) hour = hour % 12 + (/p/i.test(t.suffix) ? 12 : 0);
        return hour * 60 + (+bits[1]) + (bits[2] ? +bits[2] / 60 : 0);
      }
      cols.forEach(function (key) {
        var x = a, y = b;
        if (TREND_WEEKLY[key]) {   // once a week: from its first day in the stretch to its last
          while (x <= b && all[x].t[key] === null) x++;
          while (y >= a && all[y].t[key] === null) y--;
          if (y <= x) return;
        }
        if (all[x].t[key] === null || all[y].t[key] === null) return;
        var moved = shownMinutes(all[y].t[key]) - shownMinutes(all[x].t[key]);
        if (moved > 720) moved -= 1440; else if (moved < -720) moved += 1440;
        var gap = Math.abs(moved), whole = Math.floor(gap + 1e-6), secs = Math.round((gap - whole) * 60);
        if (secs === 60) { whole++; secs = 0; }
        var amount = seconds ? (whole ? whole + 'm ' + two(secs) + 's' : secs + 's') : whole + ' min';
        parts.push([trendName(key).toLowerCase().replace(/^shabbat/, 'Shabbat') + ' ', gap < 1 / 120 ? 'unchanged' : amount + (moved > 0 ? ' later' : ' earlier')]);
      });
      if (first.length !== null && last.length !== null) {
        var grown = Math.round((last.length - first.length) / 1000);
        parts.push(['the day ', grown ? changeText(Math.abs(grown) * 1000).slice(1) + (grown > 0 ? ' longer' : ' shorter') : 'the same length']);
      }
      summary.textContent = '';
      if (!parts.length || a === b) { summary.hidden = true; return; }
      summary.hidden = false;
      summary.appendChild(document.createTextNode('From ' + monthDay(first.ymd).replace(/, \d+$/, '') + ' to ' + monthDay(last.ymd).replace(/, \d+$/, '') + ': '));
      parts.forEach(function (p, n) {
        summary.appendChild(document.createTextNode((n ? (n === parts.length - 1 ? '; ' : ', ') : '') + p[0]));
        summary.appendChild(h('b', { text: p[1] }));
      });
      summary.appendChild(document.createTextNode(first.offset !== last.offset ? '. The clocks change in between, and that hour is counted.' : '.'));
    }
    function drawTable() {
      var a = chunks[at][0], b = chunks[at][1];
      tableHost.innerHTML = tableHTML(seconds, a, b, null);
      rangeTitle.textContent = rangeText(a, b);
      if (weekly) { summary.hidden = true; chart.setWindow(null); }
      else { movement(a, b); chart.setWindow(a - from, b - from); }
      offerToday();
    }
    drawTable();
    size();
    trendFit = size;
    select(selected);

    // which times make the columns (and the lines of the chart)
    function openColumns() {
      openSheet('Zmanim to show', function (body) {
        body.appendChild(h('p', { text: 'Choose up to ' + TREND_MAX + ' zmanim. Each one is drawn as a line on the chart and shown as a column in the table, worked out by the same settings as the rest of the app.' }));
        TREND_ALL.forEach(function (key) {
          var on = prefs.cols.indexOf(key) >= 0;
          var field = switchField(h('span', null, titleNodes(trendTitle(key))), 'tr-col-' + key, on, function (checked) {
            prefs.cols = TREND_ALL.filter(function (k) { return k === key ? checked : prefs.cols.indexOf(k) >= 0; });
            saveTrendPrefs(); renderTrends(); if (sheetRefresh) sheetRefresh();
          });
          var input = field.querySelector('input');
          if ((!on && prefs.cols.length >= TREND_MAX) || (on && prefs.cols.length === 1)) { input.disabled = true; field.classList.add('is-off'); }
          body.appendChild(field);
        });
        body.appendChild(switchField('Length of the day, and its change', 'tr-col-length', prefs.length, function (checked) {
          prefs.length = checked; saveTrendPrefs(); renderTrends();
        }));
        body.appendChild(h('p', { text: 'Under sunrise and sunset is the sun’s direction (azimuth, in degrees from north); under midday, its height above the horizon.' }));
      });
    }
  }

  // ---------- Tonight's sky ----------

  // The planetarium is a page of its own, sky/index.html, loaded into a frame the first time the Sky button
  // is pressed. It is handed this app's place in its address (after the #, which never leaves the phone)
  // and again by message whenever the place changes. It stays loaded behind the other pages, so it is also told
  // when it is put away and brought back, to let go of the motion sensors and the screen.
  var skyFrame = null, skySent = '', skyShown = false;
  function skyPlace() { return { name: state.home.name, lat: state.home.lat, lon: state.home.lon, tz: state.home.tz, h12: E.uses12Hours(state.settings) }; }
  function tellSky(always) {
    var key = JSON.stringify(skyPlace());
    if (!skyFrame || !skyFrame.contentWindow || (!always && key === skySent)) return;
    skySent = key;
    skyFrame.contentWindow.postMessage({ zl: 'place', place: skyPlace() }, '*');
  }
  function showSky(shown) {
    if (!skyFrame || shown === skyShown) return;
    skyShown = shown;
    if (skyFrame.contentWindow) skyFrame.contentWindow.postMessage({ zl: shown ? 'show' : 'hide' }, '*');
  }
  function renderSky() {
    if (skyFrame) { tellSky(false); return; }
    skyShown = true;
    skySent = JSON.stringify(skyPlace());
    skyFrame = h('iframe', { title: 'Tonight’s sky', allow: 'accelerometer; gyroscope; magnetometer; screen-wake-lock',
      src: 'sky/index.html' + (window.ZL_BUILD ? '?v=' + window.ZL_BUILD : '') + '#place=' + encodeURIComponent(skySent) });
    $('view-sky').appendChild(skyFrame);
  }
  window.addEventListener('message', function (ev) {
    if (skyFrame && ev.source === skyFrame.contentWindow && ev.data && ev.data.zl === 'sky-ready') tellSky(true);
  });

  // The Trends and Sky buttons in the top bar show their words when there is room. When the words would push
  // the place name or the line under it onto another line, Sky drops to its icon first, then Trends.
  var barFit = '';
  function fitBar() {
    var buttons = [$('bar-sky'), $('bar-trends')].filter(Boolean), text = document.querySelector('.bar-place-text'), bar = document.querySelector('.bar'), share = document.querySelector('claude-share');
    if (!buttons.length || !text || !bar) return;
    var key = bar.clientWidth + '|' + (share ? share.offsetWidth : 0) + '|' + $('bar-place-name').textContent + '|' + $('bar-place-sub').textContent + '|' + fontsIn;
    if (key === barFit) return;
    barFit = key;
    buttons.forEach(function (b) { b.classList.add('is-icon'); });
    var plain = text.offsetHeight;
    buttons.forEach(function (b) { b.classList.remove('is-icon'); });
    for (var i = 0; i < buttons.length && text.offsetHeight > plain; i++) buttons[i].classList.add('is-icon');
  }
  var fontsIn = 0, trendFit = null;
  function refit() { fitBar(); if (view.tab === 'trends' && trendFit) trendFit(); }

  function render() {
    live = null;
    keepUpWithToday();
    ['today', 'calendar', 'lookup', 'barmitzvah', 'trends', 'sky'].forEach(function (tab) {
      var link = $(tab === 'trends' || tab === 'sky' ? 'bar-' + tab : 'tab-' + tab), page = $('view-' + tab);
      if (!link || !page) return;   // a page saved before this tab existed
      page.hidden = tab !== view.tab;
      if (tab === view.tab) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    });
    $('bar-place-name').textContent = state.home.name;
    $('bar-place-sub').textContent = (state.home.gps ? 'Following this phone' : (placeSub(state.home) || 'My place')) +
      (state.home.elev > 0 && state.settings.sunrise !== 'sea' ? ' · ' + (state.home.gps ? 'about ' : '') + Math.round(state.home.elev) + ' m' : '');
    fitBar();
    showSky(view.tab === 'sky');
    if (view.tab === 'today') renderToday();
    else if (view.tab === 'calendar') renderCalendar();
    else if (view.tab === 'barmitzvah') renderBarMitzvah();
    else if (view.tab === 'trends') renderTrends();
    else if (view.tab === 'sky') renderSky();
    else renderLookup();
  }

  function route() {
    var name = (location.hash || '').replace('#', '');
    var tab = name === 'calendar' || name === 'lookup' || name === 'barmitzvah' || (name === 'trends' && $('view-trends') && $('bar-trends')) || (name === 'sky' && $('view-sky') && $('bar-sky')) ? name : 'today';
    if (tab !== view.tab) $('main').scrollTop = 0;
    if (tab !== 'trends' && tab !== 'sky') view.back = tab;
    view.tab = tab;
    render();
  }

  // ---------- swiping ----------

  // Sideways swipes on a day or a month move to the next or previous one. Vertical moves stay with the
  // browser, which scrolls; swipes that start at the very edge are left to the phone's back gesture.
  function setUpSwipes() {
    var main = $('main'), drag = null;
    main.addEventListener('pointerdown', function (ev) {
      if (ev.pointerType === 'mouse' || !ev.isPrimary || !$('sheet').hidden) return;
      var zone = ev.target.closest && ev.target.closest('.swipe-zone');
      if (!zone || !zone.swipe || ev.target.closest('input,select,textarea,label.date-pick')) return;
      if (ev.clientX < 20 || ev.clientX > window.innerWidth - 20) return;
      drag = { zone: zone, x: ev.clientX, y: ev.clientY, t: ev.timeStamp, id: ev.pointerId, moving: false };
    });
    main.addEventListener('pointermove', function (ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (!drag.moving) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.3) { drag.moving = true; drag.zone.classList.add('dragging'); }
        else if (Math.abs(dy) > 10) { drag = null; return; }
        else return;
      }
      drag.zone.style.transform = 'translateX(' + (dx * 0.85).toFixed(1) + 'px)';
      drag.zone.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / 500));
    });
    function finish(ev, cancelled) {
      if (!drag || ev.pointerId !== drag.id) return;
      var d = drag, dx = ev.clientX - d.x, quick = Math.abs(dx) / Math.max(1, ev.timeStamp - d.t) > 0.45;
      drag = null;
      if (!d.moving) return;
      d.zone.classList.remove('dragging');
      swallowClick();
      if (!cancelled && (Math.abs(dx) > 70 || (quick && Math.abs(dx) > 30))) {
        var dir = dx < 0 ? 1 : -1;
        d.zone.classList.add('leaving');
        d.zone.style.transform = 'translateX(' + (dir > 0 ? -40 : 40) + '%)';
        d.zone.style.opacity = '0';
        setTimeout(function () {
          d.zone.classList.remove('leaving');
          d.zone.style.transform = ''; d.zone.style.opacity = '';
          slideFrom = dir;
          d.zone.swipe(dir);
        }, 140);
      } else {
        d.zone.classList.add('settling');
        d.zone.style.transform = ''; d.zone.style.opacity = '';
        setTimeout(function () { d.zone.classList.remove('settling'); }, 200);
      }
    }
    main.addEventListener('pointerup', function (ev) { finish(ev, false); });
    main.addEventListener('pointercancel', function (ev) { finish(ev, true); });

    // Arrow keys do the same on a computer.
    document.addEventListener('keydown', function (ev) {
      if ((ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      if (!$('sheet').hidden || /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '')) return;
      var zone = document.querySelector('.view:not([hidden]) .swipe-zone, .view.swipe-zone:not([hidden])');
      if (!zone || !zone.swipe) return;
      ev.preventDefault();
      var dir = ev.key === 'ArrowRight' ? 1 : -1;
      slideFrom = dir;
      zone.swipe(dir);
    });
  }
  // A drag must not also count as a tap on whatever row it started on.
  function swallowClick() {
    function stop(ev) { ev.stopPropagation(); ev.preventDefault(); }
    window.addEventListener('click', stop, true);
    setTimeout(function () { window.removeEventListener('click', stop, true); }, 350);
  }

  // The sheet can be pulled down by its top bar to close it.
  function setUpSheetDrag() {
    var head = document.querySelector('.sheet-grab'), box = document.querySelector('.sheet-box'), pull = null;
    head.addEventListener('pointerdown', function (ev) {
      if (ev.target.closest('button')) return;
      pull = { y: ev.clientY, id: ev.pointerId };
      try { head.setPointerCapture(ev.pointerId); } catch (e) { /* fine without */ }
    });
    head.addEventListener('pointermove', function (ev) {
      if (!pull || ev.pointerId !== pull.id) return;
      var dy = Math.max(0, ev.clientY - pull.y);
      box.style.transform = 'translateY(' + dy + 'px)';
    });
    function end(ev) {
      if (!pull || ev.pointerId !== pull.id) return;
      var dy = ev.clientY - pull.y;
      pull = null;
      box.style.transition = 'transform .18s ease-out';
      if (dy > 90) { box.style.transform = 'translateY(100%)'; setTimeout(function () { closeSheet(); box.style.transition = ''; box.style.transform = ''; }, 180); }
      else { box.style.transform = ''; setTimeout(function () { box.style.transition = ''; }, 200); }
    }
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  }

  // The web fonts were requested without holding up the first screen; switch them on once they arrive.
  (function () {
    var link = document.getElementById('web-fonts');
    if (!link) return;
    if (link.sheet) link.media = 'all';
    else link.addEventListener('load', function () { link.media = 'all'; });
  })();

  function start(kept) {
    loadStore();
    if (!state.home) { state.home = guessHome(); state.chosen = false; }
    if (kept && typeof kept === 'object') {
      ['date', 'lookup', 'lookupDate', 'month', 'picked', 'query'].forEach(function (k) { if (kept[k] !== undefined) view[k] = kept[k]; });
    }
    $('bar-place').addEventListener('click', function () { openPlaces(false); });
    $('bar-settings').addEventListener('click', function () { openSettings(null); });
    // Trends and Sky open from the top bar; pressing one again goes back to the page it was opened from.
    ['trends', 'sky'].forEach(function (page) {
      if ($('bar-' + page)) $('bar-' + page).addEventListener('click', function (ev) {
        if (view.tab !== page) return;
        ev.preventDefault();
        location.hash = view.back || 'today';
      });
    });
    window.addEventListener('resize', refit);
    if (document.fonts) {
      if (document.fonts.ready) document.fonts.ready.then(function () { fontsIn++; refit(); });
      if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () { fontsIn++; refit(); });
    }
    if (window.ResizeObserver) {
      var watch = new ResizeObserver(fitBar), share = document.querySelector('claude-share');
      watch.observe(document.querySelector('.bar'));
      if (share) watch.observe(share);
    }
    $('sheet-close').addEventListener('click', closeSheet);
    $('sheet').addEventListener('click', function (ev) { if (ev.target === $('sheet')) closeSheet(); });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (infoLayer) closeInfo(); else if (!$('sheet').hidden) closeSheet(); else return;
      ev.preventDefault();   // one press closes one thing
    });
    window.addEventListener('hashchange', route);
    setUpSwipes();
    setUpSheetDrag();
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { tick(); followPosition(); } });
    setInterval(tick, 1000);
    route();
    followPosition();
  }

  // A new version of the page reloads it; this hands back where the reader was.
  var hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(function () { return { date: view.date, lookup: view.lookup, lookupDate: view.lookupDate, month: view.month, picked: view.picked, query: view.query }; });
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data ? hot.data : {});
})();
