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
})('f7829a7667');
/*
 * Zmanim for one day at one place. No page code here, so it also runs under Node for checks.
 *
 * The day is assembled the way the Halachic Times Android app does it (net.sf.times,
 * © Moshe Waisberg, Apache License 2.0): same rows, same order of decisions for candles,
 * Shabbat, fasts, chametz and the moon, same rounding. The astronomy and the Jewish
 * calendar come from KosherZmanim, the JavaScript edition of the KosherJava library
 * that app is built on.
 */
(function (root) {
  'use strict';

  var KZ = root.KosherZmanim || (typeof require === 'function' ? require('kosher-zmanim') : null);
  var OP = root.ZOpinions || (typeof require === 'function' ? require('./opinions.js') : null);
  if (!KZ || !OP) { root.ZEngine = null; return; }   // the page says so and offers a reload
  var DateTime = KZ.DateTime, JC = KZ.JewishCalendar;

  // KosherZmanim 0.9.0 gets the sign of a time zone's standard offset wrong wherever clocks change for summer
  // (it reports Sydney as UTC-10, New York as UTC+4). It then took eastern Australia and New Zealand to lie
  // across the date line and showed the next day's zmanim there. The standard offset is the smaller of the
  // January and July offsets, in either hemisphere.
  if (KZ.TimeZone && typeof KZ.TimeZone.getRawOffset === 'function') {
    var rawOffsets = {}, thisYear = new Date().getFullYear();
    KZ.TimeZone.getRawOffset = function (zone) {
      if (!(zone in rawOffsets)) {
        var jan = DateTime.fromObject({ year: thisYear, month: 1, day: 1, zone: zone }), jul = jan.set({ month: 7 });
        rawOffsets[zone] = Math.min(jan.offset, jul.offset) * 60000;
      }
      return rawOffsets[zone];
    };
  }
  var ZMANIM = OP.ZMANIM, TITLES = OP.TITLES;

  var MINUTE = 60000, HOUR = 3600000;
  var SATURDAY = 7, FRIDAY = 6;
  var SHABBATH = 100;            // stands in the holiday slot on an ordinary Shabbat
  var NO_HOLIDAY = -1;

  var FESTIVALS = [JC.PESACH, JC.SHAVUOS, JC.ROSH_HASHANA, JC.SUCCOS, JC.SHEMINI_ATZERES, JC.SIMCHAS_TORAH];
  var MINOR_FASTS = [JC.SEVENTEEN_OF_TAMMUZ, JC.FAST_OF_GEDALYAH, JC.TENTH_OF_TEVES, JC.FAST_OF_ESTHER];
  function isFestival(h) { return FESTIVALS.indexOf(h) >= 0; }

  // ---------- dates ----------

  function ymdOf(dt) { return { y: dt.year, m: dt.month, d: dt.day }; }
  // KosherZmanim carries Luxon 1, where the zone is passed as one of the fields.
  function zoned(fields, zone) { return DateTime.fromObject(Object.assign({ zone: zone || 'UTC' }, fields)); }
  function toDT(ymd, zone) { return zoned({ year: ymd.y, month: ymd.m, day: ymd.d, hour: 12 }, zone); }
  function addDays(ymd, n) { return ymdOf(toDT(ymd).plus({ days: n })); }
  function sameYMD(a, b) { return a.y === b.y && a.m === b.m && a.d === b.d; }
  function todayAt(zone, nowMs) { return ymdOf(DateTime.fromMillis(nowMs == null ? Date.now() : nowMs, { zone: zone })); }
  function civilOf(ms, zone) { return ymdOf(DateTime.fromMillis(ms, { zone: zone })); }
  // First and last instant of a civil day at a place (23 or 25 hours apart when the clocks change).
  function dayBounds(ymd, zone) {
    var start = toDT(ymd, zone).startOf('day');
    return [start.toMillis(), start.plus({ days: 1 }).toMillis()];
  }
  function weekdayOf(ymd) { return toDT(ymd).weekday % 7; }   // 0 = Sunday
  function daysInMonth(y, m) { return zoned({ year: y, month: m, day: 1 }).daysInMonth; }
  function isTime(t) { return typeof t === 'number' && isFinite(t); }
  function ms(dt) {
    if (!dt || typeof dt.toMillis !== 'function') return null;
    var t = dt.toMillis();
    return isFinite(t) ? t : null;
  }

  // The app treats a box around the Land of Israel as "in Israel" for one-day festivals.
  function isInIsrael(lat, lon) {
    return lat >= 29.489218 && lat <= 33.289212 && lon >= 34.215317 && lon <= 35.891876;
  }
  function scheduleFor(loc, settings) {
    if (settings.schedule === 'israel') return true;
    if (settings.schedule === 'diaspora') return false;
    return isInIsrael(loc.lat, loc.lon);
  }

  // ---------- the calendar for a place and day ----------

  // KosherZmanim's calendar plus the two things the app's own fork of KosherJava adds:
  // a choice of seasonal hour for the "זמניות minutes" times, and Baal haTanya's midday.
  class HTCalendar extends KZ.ComplexZmanimCalendar {
    constructor(geo) {
      super(geo);
      this.hourType = 'GRA';
    }
    getShaahZmanisOfType() {
      switch (this.hourType) {
        case 'AT': {
          // Ateret Torah's own hour is built on the GRA "72 זמניות minutes" dawn.
          var previous = this.hourType;
          this.hourType = 'GRA';
          var result = this.getShaahZmanisAteretTorah();
          this.hourType = previous;
          return result;
        }
        case 'baal_hatanya': return this.getShaahZmanisBaalHatanya();
        case '16.1': return this.getShaahZmanis16Point1Degrees();
        case '18': return this.getShaahZmanis18Degrees();
        case '19.8': return this.getShaahZmanis19Point8Degrees();
        case '26': return this.getShaahZmanis26Degrees();
        case '60': return this.getShaahZmanis60Minutes();
        case '72': case '72_zmanis': case 'MGA': return this.getShaahZmanis72Minutes();
        case '90': case '90_zmanis': return this.getShaahZmanis90Minutes();
        case '96': case '96_zmanis': return this.getShaahZmanis96Minutes();
        case '120': case '120_zmanis': return this.getShaahZmanis120Minutes();
        default: return this.getShaahZmanisGra();
      }
    }
    getZmanisBasedOffset(hours) {
      var shaahZmanis = this.getShaahZmanisOfType();
      if (shaahZmanis === KZ.Long_MIN_VALUE || !isFinite(shaahZmanis) || hours === 0) return null;
      return hours > 0
        ? KZ.ComplexZmanimCalendar.getTimeOffset(this.getElevationAdjustedSunset(), shaahZmanis * hours)
        : KZ.ComplexZmanimCalendar.getTimeOffset(this.getElevationAdjustedSunrise(), shaahZmanis * hours);
    }
    getChatzosBaalHatanya() {
      return this.getSunTransit(this.getSunriseBaalHatanya(), this.getSunsetBaalHatanya());
    }
  }

  function elevationOf(loc) { return isTime(loc.elev) && loc.elev > 0 ? loc.elev : 0; }

  function makeCal(loc, ymd, settings) {
    var geo = new KZ.GeoLocation(loc.name || '', loc.lat, loc.lon, elevationOf(loc), loc.tz);
    var cal = new HTCalendar(geo);
    cal.setDate(toDT(ymd, loc.tz));
    cal.setUseElevation(settings.sunrise !== 'sea');
    cal.hourType = settings.hour || 'GRA';
    cal.ymd = ymd;
    return cal;
  }

  function makeJewish(ymd, inIsrael) {
    var j = new JC(toDT(ymd));
    j.setInIsrael(!!inIsrael);
    j.setUseModernHolidays(!!inIsrael);
    return j;
  }

  // ---------- one opinion ----------

  function choiceOf(key, value) {
    var z = ZMANIM[key], i;
    for (i = 0; i < z.choices.length; i++) if (z.choices[i][0] === value) return z.choices[i];
    for (i = 0; i < z.choices.length; i++) if (z.choices[i][0] === z.fallback) return z.choices[i];
    return z.choices[0];
  }

  function elevationNote(loc) {
    return elevationOf(loc) > 0
      ? 'Adjusted for elevation (' + Math.round(elevationOf(loc)) + ' m)'
      : 'Adjusted for elevation (none set here, so sea level)';
  }

  // Returns {time, summary, value} for one zman under one opinion. `ctx` carries the
  // already computed midday and nightfall that the midnight opinions lean on.
  function compute(cal, loc, key, value, ctx) {
    var c = choiceOf(key, value), method = c[2], time, summary = c[1], label = null;
    if (method === '@sunrise') {
      if (c[0] === 'baal_hatanya' || c[0] === 'sea') time = ms(cal.getSeaLevelSunrise());
      else {
        // An elevation choice applies the place's elevation to this line whatever the other settings say.
        // (KosherZmanim's getSunrise always uses the elevation; getSeaLevelSunrise never does.)
        time = ms(elevationOf(loc) > 0 ? cal.getSunrise() : cal.getSeaLevelSunrise());
        if (c[0] === 'elevation') summary = elevationNote(loc);
      }
    } else if (method === '@sunset') {
      if (c[0] === 'baal_hatanya' || c[0] === 'sea') time = ms(cal.getSeaLevelSunset());
      else {
        time = ms(elevationOf(loc) > 0 ? cal.getSunset() : cal.getSeaLevelSunset());
        if (c[0] === 'elevation') summary = elevationNote(loc);
      }
    } else if (method === '@afterMidday') {
      // Counted from the Midday line (solar noon). A seasonal hour is a twelfth of sunrise to sunset (GRA),
      // using the same sunrise and sunset as the other seasonal-hour zmanim.
      // 'later' takes whichever of the two is later on this day: 30 minutes when the day is shorter than
      // 12 hours (a seasonal hour under 60 minutes), half a seasonal hour when it is longer.
      var noon = ctx && isTime(ctx.midday) ? ctx.midday : null;
      var hour = cal.getShaahZmanisGra();
      var half = (hour === KZ.Long_MIN_VALUE || !isFinite(hour) || hour <= 0) ? null : hour / 2;
      var halfText = half === null ? '' : ' (' + Math.round(half / MINUTE) + ' min)';
      if (noon === null) time = null;
      else if (c[0] === 'half_hour') {
        time = half === null ? null : noon + half;
        if (half !== null) summary = c[1] + halfText;
      } else if (c[0] === '30') time = noon + 30 * MINUTE;
      else if (half !== null && half > 30 * MINUTE) {
        time = noon + half;
        summary = 'Later of the two: half a seasonal hour' + halfText;
        label = 'Whichever is later (today: half a seasonal hour, ' + Math.round(half / MINUTE) + ' min)';
      } else {
        time = noon + 30 * MINUTE;
        summary = 'Later of the two: 30 minutes after midday';
        label = 'Whichever is later (today: 30 minutes' + (half === null ? '' : '; half a seasonal hour is ' + Math.round(half / MINUTE) + ' min') + ')';
      }
    } else if (method === '@degreesAfterSunset') {
      // The moment the sun's centre is this many degrees below a flat horizon after sunset
      // (no refraction and no elevation, as with every degree-based zman).
      time = ms(cal.getSunsetOffsetByDegrees(90 + parseFloat(c[0])));
    } else if (method === '@chatzosBaalHatanya') {
      time = ms(cal.getChatzosBaalHatanya());
    } else if (method === '@midnight') {
      if (c[0] === '12') time = ctx && isTime(ctx.midday) ? ctx.midday + 12 * HOUR : null;
      else if (c[0] === '6') time = ctx && isTime(ctx.nightfall) ? ctx.nightfall + 6 * HOUR : null;
      else time = ms(cal.getSolarMidnight());
    } else if (ZMANIM[key].duration) {
      var len = cal[method]();
      time = (len === KZ.Long_MIN_VALUE || !isFinite(len)) ? null : len;
    } else {
      time = ms(cal[method]());
    }
    // Midday always falls inside its own date. Near the date line KosherZmanim (and plain longitude
    // arithmetic) can land on the neighbouring day; a day's move changes the time by seconds at most.
    if (key === 'midday' && isTime(time)) time = intoDay(time, cal.ymd, loc.tz);
    return { time: time, summary: summary, value: c[0], label: label };
  }
  function intoDay(time, ymd, zone) {
    var bounds = dayBounds(ymd, zone);
    while (time < bounds[0]) time += 24 * HOUR;
    while (time >= bounds[1]) time -= 24 * HOUR;
    return time;
  }

  // ---------- candles ----------

  var CANDLES = { NONE: 0, SHABBATH: 2, FESTIVAL: 2, YOM_KIPPUR: 1 };
  var WHEN = { BEFORE_SUNSET: 0, AT_SUNSET: 1, AT_NIGHT: 3, MOTZE_SHABBATH: 4 };

  function calculateCandles(jToday, jTomorrow, settings) {
    var dayOfWeek = jToday.getDayOfWeek();
    var holidayToday = jToday.getYomTovIndex();
    var holidayTomorrow = jTomorrow.getYomTovIndex();
    var countToday = CANDLES.NONE, countTomorrow = CANDLES.NONE;
    var when = WHEN.BEFORE_SUNSET;

    if (isFestival(holidayToday)) countToday = CANDLES.FESTIVAL;
    else if (holidayToday === JC.YOM_KIPPUR) countToday = CANDLES.YOM_KIPPUR;
    else if (holidayToday === JC.CHANUKAH) countToday = jToday.getDayOfChanukah();
    else if (jToday.isRoshChodesh()) holidayToday = JC.ROSH_CHODESH;
    else if (dayOfWeek === SATURDAY) {
      if (holidayToday === NO_HOLIDAY) holidayToday = SHABBATH;
      countToday = CANDLES.SHABBATH;
    }

    if (isFestival(holidayTomorrow)) countTomorrow = CANDLES.FESTIVAL;
    else if (holidayTomorrow === JC.YOM_KIPPUR) countTomorrow = CANDLES.YOM_KIPPUR;
    else if (holidayTomorrow === JC.CHANUKAH) {
      countTomorrow = jTomorrow.getDayOfChanukah();
      if (dayOfWeek !== FRIDAY && dayOfWeek !== SATURDAY) {
        when = WHEN.AT_NIGHT; // weekday Chanukah candles are lit at nightfall
      }
    } else if (dayOfWeek === FRIDAY) {
      if (holidayTomorrow < 0) holidayTomorrow = SHABBATH;
      countTomorrow = CANDLES.SHABBATH;
    }

    if (dayOfWeek === FRIDAY) when = WHEN.BEFORE_SUNSET;
    else if (dayOfWeek === SATURDAY) when = WHEN.MOTZE_SHABBATH;
    else if (isFestival(holidayToday)) when = WHEN.MOTZE_SHABBATH;

    return {
      holidayToday: holidayToday, countToday: countToday,
      holidayTomorrow: holidayTomorrow, countTomorrow: countTomorrow,
      when: when, offset: Number(settings.candles) || 0,
      omerToday: jToday.getDayOfOmer(), omerTomorrow: jTomorrow.getDayOfOmer()
    };
  }

  // ---------- helpers for the "ends" rows ----------

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // ---------- the whole day ----------

  function computeDay(loc, ymd, settings) {
    var inIsrael = scheduleFor(loc, settings);
    var cal = makeCal(loc, ymd, settings);
    var calYesterday = makeCal(loc, addDays(ymd, -1), settings);
    var jToday = makeJewish(ymd, inIsrael), jTomorrow = makeJewish(addDays(ymd, 1), inIsrael);
    var dayOfWeek = jToday.getDayOfWeek();
    var dayOfMonth = jToday.getJewishDayOfMonth();
    var candles = calculateCandles(jToday, jTomorrow, settings);
    var holidayToday = candles.holidayToday, holidayTomorrow = candles.holidayTomorrow;
    var items = [];

    function add(id, title, summary, time, next, extra) {
      if (!isTime(time)) return;
      var item = { id: id, title: title, summary: summary || '', time: time, next: next ? 1 : 0, kind: 'zman' };
      if (extra) for (var k in extra) item[k] = extra[k];
      items.push(item);
    }
    function addZman(key, result, next, title) {
      add(key, title || ZMANIM[key].title, result.summary, result.time, next, { opinion: key, value: result.value });
    }

    // Seasonal hour (a length, not a time of day).
    var hour = null;
    {
      var h = compute(cal, loc, 'hour', settings.hour);
      if (isTime(h.time)) hour = { title: ZMANIM.hour.title, summary: h.summary, length: h.time };
    }

    var dawn = compute(cal, loc, 'dawn', settings.dawn);
    if (!isTime(dawn.time)) dawn = compute(cal, loc, 'dawn', '120_zmanis');
    addZman('dawn', dawn, 0);

    var tallisOnly = dayOfWeek === SATURDAY || [SHABBATH, JC.PESACH, JC.CHOL_HAMOED_PESACH, JC.SHAVUOS, JC.ROSH_HASHANA,
      JC.YOM_KIPPUR, JC.SUCCOS, JC.CHOL_HAMOED_SUCCOS, JC.HOSHANA_RABBA, JC.SHEMINI_ATZERES, JC.SIMCHAS_TORAH,
      JC.TISHA_BEAV].indexOf(holidayToday) >= 0;
    addZman('tallis', compute(cal, loc, 'tallis', settings.tallis), 0, tallisOnly ? ZMANIM.tallis.titleShabbat : null);

    var sunrise = compute(cal, loc, 'sunrise', settings.sunrise);
    addZman('sunrise', sunrise, 0);

    addZman('shema', compute(cal, loc, 'shema', settings.shema), 0);
    addZman('prayers', compute(cal, loc, 'prayers', settings.prayers), 0);

    var midday = compute(cal, loc, 'midday', settings.midday);
    addZman('midday', midday, 0);
    var middayYesterday = compute(calYesterday, loc, 'midday', settings.midday).time;

    addZman('earliest_mincha', compute(cal, loc, 'earliest_mincha', settings.earliest_mincha, { ymd: ymd, midday: midday.time }), 0);
    addZman('mincha', compute(cal, loc, 'mincha', settings.mincha), 0);
    addZman('plug_hamincha', compute(cal, loc, 'plug_hamincha', settings.plug_hamincha), 0);

    var sunset = compute(cal, loc, 'sunset', settings.sunset);
    addZman('sunset', sunset, 0);


    var nightfall = compute(cal, loc, 'nightfall', settings.nightfall);
    addZman('nightfall', nightfall, 1);
    var nightfallYesterday = compute(calYesterday, loc, 'nightfall', settings.nightfall).time;

    var ctx = { midday: midday.time, nightfall: nightfall.time, ymd: ymd };
    var base = { sunset: sunset, nightfall: nightfall, ctx: ctx };

    // Is tomorrow also a day on which work is forbidden? Then nothing "ends" tonight.
    var tomorrowHoly = jTomorrow.getDayOfWeek() === SATURDAY || isFestival(jTomorrow.getYomTovIndex()) ||
      jTomorrow.getYomTovIndex() === JC.YOM_KIPPUR;
    var todayFestival = isFestival(jToday.getYomTovIndex()) || jToday.getYomTovIndex() === JC.YOM_KIPPUR;

    // Shabbat, chag and Yom Kippur end at nightfall (tzeit), the same time as the Nightfall line.
    var shabbathEnds = { time: isTime(nightfall.time) ? nightfall.time + 1 : null, summary: 'At nightfall · ' + nightfall.summary };
    if (isTime(shabbathEnds.time)) {
      if (dayOfWeek === SATURDAY) {
        add('shabbath_ends', todayFestival && !tomorrowHoly ? TITLES.shabbath_festival_ends : TITLES.shabbath_ends,
          shabbathEnds.summary, shabbathEnds.time, 1, { kind: 'holy', setting: 'nightfall' });
      } else if (todayFestival && !tomorrowHoly) {
        add('festival_ends', jToday.getYomTovIndex() === JC.YOM_KIPPUR ? TITLES.yom_kippur_ends : TITLES.festival_ends,
          shabbathEnds.summary, shabbathEnds.time, 1, { kind: 'holy', setting: 'nightfall' });
      }
    }

    // Candle lighting for tonight.
    if (candles.countTomorrow > 0) {
      var chanukah = holidayTomorrow === JC.CHANUKAH;
      var chanukahText = chanukah ? plural(candles.countTomorrow, 'Chanukah candle', 'Chanukah candles') : null;
      if (candles.when === WHEN.BEFORE_SUNSET && isTime(sunset.time)) {
        var beforeText = plural(candles.offset, 'minute', 'minutes') + ' before sunset';
        add('candles', TITLES.candles, chanukah ? beforeText + ' · ' + chanukahText + ' first' : beforeText,
          sunset.time - candles.offset * MINUTE, 0, { kind: 'holy', setting: 'candles' });
      } else if (candles.when === WHEN.AT_SUNSET && isTime(sunset.time)) {
        add('candles', chanukah ? TITLES.chanukah : TITLES.candles, chanukah ? chanukahText + ' · at sunset' : sunset.summary,
          sunset.time - 1, 0, { kind: 'holy', setting: 'candles' });
      } else if (candles.when === WHEN.AT_NIGHT && isTime(nightfall.time)) {
        add('candles', chanukah ? TITLES.chanukah : TITLES.candles, chanukah ? chanukahText + ' · at nightfall' : nightfall.summary,
          nightfall.time + 1, 1, { kind: 'holy', setting: 'nightfall' });
      } else if (candles.when === WHEN.MOTZE_SHABBATH && isTime(shabbathEnds.time)) {
        var afterWhat = dayOfWeek === SATURDAY ? 'after Shabbat ends' : 'not before nightfall';
        add('candles', chanukah ? TITLES.chanukah : TITLES.candles,
          chanukah ? chanukahText + ' · ' + afterWhat : 'For the next day of chag · ' + afterWhat,
          shabbathEnds.time + 1, 1, { kind: 'holy', setting: 'nightfall' });
      }
    }

    // Midnight: the one that falls on this civil day.
    var midnightTonight = compute(cal, loc, 'midnight', settings.midnight, ctx);
    var midnightLast = compute(calYesterday, loc, 'midnight', settings.midnight, { midday: middayYesterday, nightfall: nightfallYesterday });
    if (isTime(midnightLast.time) && isTime(sunset.time) && midnightLast.time < sunset.time && sameYMD(civilOf(midnightLast.time, loc.tz), ymd)) {
      addZman('midnight', midnightLast, 0);
    } else {
      addZman('midnight', midnightTonight, 1);
    }

    // Erev Pesach and the fasts.
    var fastEnds;
    if (holidayToday === JC.EREV_PESACH) {
      addZman('eat_chametz', compute(cal, loc, 'eat_chametz', settings.eat_chametz), 0);
      items[items.length - 1].kind = 'chametz';
    } else if (MINOR_FASTS.indexOf(holidayToday) >= 0) {
      add('fast_begins', TITLES.fast_begins, 'At dawn · ' + dawn.summary, dawn.time + 1, 0, { kind: 'fast', setting: 'dawn' });
      fastEnds = true;
    } else if (holidayToday === JC.TISHA_BEAV) {
      fastEnds = true;
    } else if (holidayToday === JC.YOM_KIPPUR && isTime(shabbathEnds.time)) {
      add('fast_ends', TITLES.fast_ends, shabbathEnds.summary, shabbathEnds.time + 1, 1, { kind: 'fast', setting: 'nightfall' });
    }
    if (fastEnds === true) {
      add('fast_ends', TITLES.fast_ends, 'At nightfall · ' + nightfall.summary, isTime(nightfall.time) ? nightfall.time + 1 : null, 1,
        { kind: 'fast', setting: 'nightfall' });
    }
    if (holidayTomorrow === JC.TISHA_BEAV && isTime(sunset.time)) {
      add('fast_begins', TITLES.fast_begins, 'At sunset', sunset.time + 1, 0, { kind: 'fast', setting: 'sunset' });
    } else if (holidayTomorrow === JC.YOM_KIPPUR && isTime(sunset.time)) {
      add('fast_begins', TITLES.fast_begins, plural(candles.offset, 'minute', 'minutes') + ' before sunset',
        sunset.time - candles.offset * MINUTE, 0, { kind: 'fast', setting: 'candles' });
    }

    if (holidayToday === JC.EREV_PESACH || (holidayTomorrow === JC.EREV_PESACH && dayOfWeek === FRIDAY)) {
      // Chametz is not burned on Shabbat, only nullified.
      addZman('burn_chametz', compute(cal, loc, 'burn_chametz', settings.burn_chametz), 0,
        dayOfWeek === SATURDAY ? ZMANIM.burn_chametz.titleShabbat : null);
      items[items.length - 1].kind = 'chametz';
    }

    // The moon.
    if (dayOfMonth < 2 || dayOfMonth >= 25) {
      var jm = makeJewish(ymd, inIsrael), lastDay = jm.getDaysInJewishMonth();
      if (dayOfMonth >= 2 && dayOfMonth < lastDay) jm.setJewishDate(jm.getJewishYear(), jm.getJewishMonth(), lastDay);
      var molad = jm.getMolad();
      if (!sameYMD(gregorianOf(molad), ymd)) { jm.forward(KZ.Calendar.DATE, 1); molad = jm.getMolad(); }
      if (sameYMD(gregorianOf(molad), ymd)) {
        var seconds = (molad.getMoladChalakim() * 10) / 3, whole = Math.floor(seconds);
        var moladTime = zoned({ year: ymd.y, month: ymd.m, day: ymd.d, hour: molad.getMoladHours(),
          minute: molad.getMoladMinutes(), second: whole, millisecond: Math.floor(1000 * (seconds - whole)) }, loc.tz).toMillis();
        add('molad', TITLES.molad, 'Average new moon', moladTime, isTime(sunset.time) && sunset.time < moladTime, { kind: 'moon' });
      }
    } else if (dayOfMonth >= 2 && dayOfMonth <= 8) {
      var earliest = compute(cal, loc, 'levana_earliest', settings.levana_earliest);
      if (isTime(earliest.time) && sameYMD(civilOf(earliest.time, loc.tz), ymd)) {
        addZman('levana_earliest', earliest, isTime(sunset.time) && sunset.time < earliest.time);
        items[items.length - 1].kind = 'moon';
      }
    } else if (dayOfMonth >= 11 && dayOfMonth <= 19) {
      var latest = compute(cal, loc, 'levana_latest', settings.levana_latest);
      if (isTime(latest.time) && sameYMD(civilOf(latest.time, loc.tz), ymd)) {
        addZman('levana_latest', latest, isTime(sunset.time) && sunset.time < latest.time);
        items[items.length - 1].kind = 'moon';
      }
    }

    items.forEach(function (item, i) { item.order = i; });
    items.sort(function (a, b) { return a.time - b.time || a.order - b.order; });

    return {
      ymd: ymd, tz: loc.tz, inIsrael: inIsrael, dayOfWeek: dayOfWeek,
      today: describe(jToday, inIsrael), tomorrow: describe(jTomorrow, inIsrael),
      upcomingParsha: dayOfWeek === SATURDAY ? null : parshaName(upcomingParsha(ymd, dayOfWeek, inIsrael)),
      hour: hour, items: items,
      sun: { dawn: dawn.time, sunrise: sunrise.time, midday: midday.time, sunset: sunset.time, nightfall: nightfall.time }
    };
  }

  // The parsha of the coming Shabbat, skipping any Shabbat that has a festival reading instead.
  function upcomingParsha(ymd, dayOfWeek, inIsrael) {
    var day = addDays(ymd, dayOfWeek === SATURDAY ? 7 : SATURDAY - dayOfWeek);
    for (var week = 0; week < 6; week++) {
      var parsha = makeJewish(day, inIsrael).getParsha();
      if (parsha !== KZ.Parsha.NONE) return parsha;
      day = addDays(day, 7);
    }
    return KZ.Parsha.NONE;
  }

  // Every opinion for one zman on one day, for the "all opinions" list.
  function allOpinions(loc, ymd, settings, key) {
    var cal = makeCal(loc, ymd, settings);
    var ctx = {
      midday: compute(cal, loc, 'midday', settings.midday).time,
      nightfall: compute(cal, loc, 'nightfall', settings.nightfall).time,
      ymd: ymd
    };
    return ZMANIM[key].choices.filter(function (c) { return c[3] !== 'hidden'; }).map(function (c) {
      var r = compute(cal, loc, key, c[0], ctx);
      return { value: c[0], label: r.label || r.summary, time: r.time, duration: !!ZMANIM[key].duration };
    });
  }

  // ---------- names ----------

  var MONTHS = ['Nisan', 'Iyar', 'Sivan', 'Tammuz', 'Av', 'Elul', 'Tishrei', 'Cheshvan', 'Kislev', 'Tevet', 'Shevat', 'Adar', 'Adar II'];
  var PARSHIOT = {
    BERESHIS: 'Bereshit', NOACH: 'Noach', LECH_LECHA: 'Lech Lecha', VAYERA: 'Vayera', CHAYEI_SARA: 'Chayei Sarah', TOLDOS: 'Toldot',
    VAYETZEI: 'Vayetze', VAYISHLACH: 'Vayishlach', VAYESHEV: 'Vayeshev', MIKETZ: 'Miketz', VAYIGASH: 'Vayigash', VAYECHI: 'Vayechi',
    SHEMOS: 'Shemot', VAERA: 'Va’era', BO: 'Bo', BESHALACH: 'Beshalach', YISRO: 'Yitro', MISHPATIM: 'Mishpatim', TERUMAH: 'Terumah',
    TETZAVEH: 'Tetzaveh', KI_SISA: 'Ki Tisa', VAYAKHEL: 'Vayakhel', PEKUDEI: 'Pekudei', VAYIKRA: 'Vayikra', TZAV: 'Tzav', SHMINI: 'Shemini',
    TAZRIA: 'Tazria', METZORA: 'Metzora', ACHREI_MOS: 'Acharei Mot', KEDOSHIM: 'Kedoshim', EMOR: 'Emor', BEHAR: 'Behar',
    BECHUKOSAI: 'Bechukotai', BAMIDBAR: 'Bamidbar', NASSO: 'Naso', BEHAALOSCHA: 'Beha’alotcha', SHLACH: 'Shelach', KORACH: 'Korach',
    CHUKAS: 'Chukat', BALAK: 'Balak', PINCHAS: 'Pinchas', MATOS: 'Matot', MASEI: 'Masei', DEVARIM: 'Devarim', VAESCHANAN: 'Va’etchanan',
    EIKEV: 'Ekev', REEH: 'Re’eh', SHOFTIM: 'Shoftim', KI_SEITZEI: 'Ki Tetze', KI_SAVO: 'Ki Tavo', NITZAVIM: 'Nitzavim', VAYEILECH: 'Vayelech',
    HAAZINU: 'Ha’azinu', VZOS_HABERACHA: 'Vezot Haberachah', VAYAKHEL_PEKUDEI: 'Vayakhel-Pekudei', TAZRIA_METZORA: 'Tazria-Metzora',
    ACHREI_MOS_KEDOSHIM: 'Acharei Mot-Kedoshim', BEHAR_BECHUKOSAI: 'Behar-Bechukotai', CHUKAS_BALAK: 'Chukat-Balak',
    MATOS_MASEI: 'Matot-Masei', NITZAVIM_VAYEILECH: 'Nitzavim-Vayelech',
    SHKALIM: 'Shabbat Shekalim', ZACHOR: 'Shabbat Zachor', PARA: 'Shabbat Parah', HACHODESH: 'Shabbat HaChodesh', SHUVA: 'Shabbat Shuva',
    SHIRA: 'Shabbat Shira', HAGADOL: 'Shabbat HaGadol', CHAZON: 'Shabbat Chazon', NACHAMU: 'Shabbat Nachamu'
  };
  var HOLIDAYS = {};
  [['EREV_PESACH', 'Erev Pesach'], ['PESACH', 'Pesach'], ['CHOL_HAMOED_PESACH', 'Chol HaMoed Pesach'], ['PESACH_SHENI', 'Pesach Sheni'],
    ['EREV_SHAVUOS', 'Erev Shavuot'], ['SHAVUOS', 'Shavuot'], ['SEVENTEEN_OF_TAMMUZ', 'Fast of 17 Tammuz'], ['TISHA_BEAV', 'Tisha B’Av'],
    ['TU_BEAV', 'Tu B’Av'], ['EREV_ROSH_HASHANA', 'Erev Rosh Hashana'], ['ROSH_HASHANA', 'Rosh Hashana'], ['FAST_OF_GEDALYAH', 'Tzom Gedaliah'],
    ['EREV_YOM_KIPPUR', 'Erev Yom Kippur'], ['YOM_KIPPUR', 'Yom Kippur'], ['EREV_SUCCOS', 'Erev Sukkot'], ['SUCCOS', 'Sukkot'],
    ['CHOL_HAMOED_SUCCOS', 'Chol HaMoed Sukkot'], ['HOSHANA_RABBA', 'Hoshana Rabba'], ['SHEMINI_ATZERES', 'Shemini Atzeret'],
    ['SIMCHAS_TORAH', 'Simchat Torah'], ['CHANUKAH', 'Chanukah'], ['TENTH_OF_TEVES', 'Asara B’Tevet'], ['TU_BESHVAT', 'Tu B’Shvat'],
    ['FAST_OF_ESTHER', 'Ta’anit Esther'], ['PURIM', 'Purim'], ['SHUSHAN_PURIM', 'Shushan Purim'], ['PURIM_KATAN', 'Purim Katan'],
    ['ROSH_CHODESH', 'Rosh Chodesh'], ['YOM_HASHOAH', 'Yom HaShoah'], ['YOM_HAZIKARON', 'Yom HaZikaron'], ['YOM_HAATZMAUT', 'Yom HaAtzmaut'],
    ['YOM_YERUSHALAYIM', 'Yom Yerushalayim'], ['LAG_BAOMER', 'Lag BaOmer'], ['SHUSHAN_PURIM_KATAN', 'Shushan Purim Katan'],
    ['ISRU_CHAG', 'Isru Chag'], ['YOM_KIPPUR_KATAN', 'Yom Kippur Katan'], ['BEHAB', 'BeHaB']
  ].forEach(function (pair) { if (typeof JC[pair[0]] === 'number') HOLIDAYS[JC[pair[0]]] = pair[1]; });
  var FASTS = [JC.SEVENTEEN_OF_TAMMUZ, JC.TISHA_BEAV, JC.FAST_OF_GEDALYAH, JC.YOM_KIPPUR, JC.TENTH_OF_TEVES, JC.FAST_OF_ESTHER];

  var hebrewFormatter = new KZ.HebrewDateFormatter();
  hebrewFormatter.setHebrewFormat(true);

  function gregorianOf(jd) { return { y: jd.getGregorianYear(), m: jd.getGregorianMonth() + 1, d: jd.getGregorianDayOfMonth() }; }
  function parshaName(p) { var key = KZ.Parsha[p]; return key && key !== 'NONE' ? PARSHIOT[key] || null : null; }
  function monthName(j) {
    var m = j.getJewishMonth();
    if (m === KZ.JewishDate.ADAR && j.isJewishLeapYear()) return 'Adar I';
    return MONTHS[m - 1];
  }
  function hebrewNumber(n) { return hebrewFormatter.formatHebrewNumber(n); }

  // What a Hebrew day is: its date, and everything that makes it special.
  function describe(j, inIsrael) {
    var index = j.getYomTovIndex(), dayOfWeek = j.getDayOfWeek(), names = [];
    var chanukah = index === JC.CHANUKAH ? j.getDayOfChanukah() : 0;
    var holiday = null;
    if (index >= 0 && index !== JC.ROSH_CHODESH && HOLIDAYS[index]) {
      holiday = HOLIDAYS[index];
      if (chanukah) holiday = 'Chanukah, day ' + chanukah;
      if (index === JC.SHEMINI_ATZERES && inIsrael) holiday = 'Shemini Atzeret and Simchat Torah';
    }
    var parsha = null, special = null;
    if (dayOfWeek === SATURDAY) {
      parsha = parshaName(j.getParsha());
      special = parshaName(j.getSpecialShabbos());
      names.push(parsha ? 'Shabbat ' + parsha : 'Shabbat');
      if (special) names.push(special);
    }
    if (holiday) names.push(holiday);
    var roshChodesh = j.isRoshChodesh();
    if (roshChodesh) names.push('Rosh Chodesh ' + (j.getJewishDayOfMonth() === 30 ? nextMonthName(j) : monthName(j)));
    var omer = j.getDayOfOmer();
    return {
      year: j.getJewishYear(), month: j.getJewishMonth(), day: j.getJewishDayOfMonth(),
      monthName: monthName(j), text: j.getJewishDayOfMonth() + ' ' + monthName(j) + ' ' + j.getJewishYear(),
      hebrew: hebrewFormatter.format(j), hebrewDay: hebrewNumber(j.getJewishDayOfMonth()),
      index: index, holiday: holiday, chanukah: chanukah, roshChodesh: roshChodesh,
      parsha: parsha, special: special, names: names, omer: omer > 0 ? omer : 0,
      holy: dayOfWeek === SATURDAY || isFestival(index) || index === JC.YOM_KIPPUR,
      fast: FASTS.indexOf(index) >= 0, dayOfWeek: dayOfWeek
    };
  }
  function nextMonthName(j) {
    var next = j.clone();
    next.forward(KZ.Calendar.DATE, 1);
    return monthName(next);
  }

  // ---------- bar mitzvah ----------
  // The Hebrew date a boy born on `birth` turns 13, and the parsha of the Shabbat on or after it.
  // A birth after sunset belongs to the next Hebrew day. The usual rules for dates a year may not have
  // (the same as hebcal's getBirthdayOrAnniversary):
  //   born in Adar of a regular year, or in Adar II  -> Adar II in a leap year, Adar in a regular one;
  //   born in Adar I                                -> Adar I in a leap year, Adar in a regular one;
  //   30 Cheshvan or 30 Kislev, in a year without it -> 1 Kislev / 1 Tevet;
  //   30 Adar I, in a regular year                   -> 1 Nisan.
  function barMitzvah(birth, afterSunset) {
    var JD = KZ.JewishDate;
    var born = makeJewish(birth, false);
    if (afterSunset) born.forward(KZ.Calendar.DATE, 1);
    var year = born.getJewishYear(), month = born.getJewishMonth(), day = born.getJewishDayOfMonth();
    var bornLeap = JD.isJewishLeapYear(year), ty = year + 13, toLeap = JD.isJewishLeapYear(ty);
    var tm = month, td = day, rule = null;
    if ((month === JD.ADAR && !bornLeap) || (month === JD.ADAR_II && bornLeap)) {
      tm = toLeap ? JD.ADAR_II : JD.ADAR;
      if (toLeap && !bornLeap) rule = 'adar-to-adar2';
      else if (!toLeap && bornLeap) rule = 'adar2-to-adar';
    } else if (month === JD.CHESHVAN && day === 30 && !JD.isCheshvanLong(ty)) { tm = JD.KISLEV; td = 1; rule = 'cheshvan30'; }
    else if (month === JD.KISLEV && day === 30 && JD.isKislevShort(ty)) { tm = JD.TEVES; td = 1; rule = 'kislev30'; }
    else if (month === JD.ADAR && day === 30 && bornLeap && !toLeap) { tm = JD.NISSAN; td = 1; rule = 'adar1-30'; }
    else if (month === JD.ADAR && bornLeap && !toLeap) rule = 'adar1-to-adar';
    else if (month === JD.ADAR && bornLeap && toLeap) rule = 'adar1-to-adar1';
    var target = new JD(ty, tm, td);
    var date = gregorianOf(target), dow = target.getDayOfWeek();
    var shabbat = addDays(date, SATURDAY - dow);
    function shabbatIn(inIsrael) {
      var j = makeJewish(shabbat, inIsrael), info = describe(j, inIsrael);
      var p = j.getParsha(), sp = j.getSpecialShabbos();
      return { parsha: info.parsha, parshaHebrew: parshaName(p) ? hebrewFormatter.formatParsha(j) : null,
               special: info.special, holiday: info.holiday, roshChodesh: info.roshChodesh,
               names: info.names, hebrew: info.hebrew, text: info.text, specialHebrew: parshaName(sp) ? hebrewFormatter.formatSpecialParsha(j) : null };
    }
    var bornInfo = describe(born, false), targetInfo = describe(makeJewish(date, false), false);
    return {
      birth: birth, afterSunset: !!afterSunset,
      born: { text: bornInfo.text, hebrew: bornInfo.hebrew, year: year, month: month, day: day, monthName: bornInfo.monthName, leap: bornLeap },
      date: date, eve: addDays(date, -1), dayOfWeek: dow, onShabbat: dow === SATURDAY,
      hebrew: { text: targetInfo.text, hebrew: targetInfo.hebrew, year: ty, month: tm, day: td, monthName: targetInfo.monthName, leap: toLeap },
      rule: rule, shabbat: shabbat, israel: shabbatIn(true), diaspora: shabbatIn(false)
    };
  }

  // The light version of a day for the month grid: no astronomy.
  function dayInfo(ymd, inIsrael) { return describe(makeJewish(ymd, inIsrael), inIsrael); }

  function omerText(n, settings) {
    if (!n || !settings.omer) return null;
    return n === 33 ? 'Lag BaOmer' : 'Day ' + n + ' of the Omer';
  }

  // ---------- where the sun is ----------

  // Where the sun is at a moment and place: its height above the horizon and its compass direction
  // (azimuth, clockwise from north), in degrees, by NOAA's formulas without refraction. Used to draw the
  // sky and for the Trends table; the zmanim themselves come from KosherZmanim.
  function solarPosition(time, lat, lon) {
    var rad = Math.PI / 180, T = (time / 86400000 + 2440587.5 - 2451545) / 36525;
    var L0 = (280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360;
    var M = (357.52911 + T * (35999.05029 - 0.0001537 * T)) * rad;
    var e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    var C = Math.sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M) * (0.019993 - 0.000101 * T) + Math.sin(3 * M) * 0.000289;
    var omega = (125.04 - 1934.136 * T) * rad;
    var lambda = (L0 + C - 0.00569 - 0.00478 * Math.sin(omega)) * rad;
    var eps = (23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega)) * rad;
    var decl = Math.asin(Math.sin(eps) * Math.sin(lambda));
    var y = Math.pow(Math.tan(eps / 2), 2), L = L0 * rad;
    var eqTime = 4 / rad * (y * Math.sin(2 * L) - 2 * e * Math.sin(M) + 4 * e * y * Math.sin(M) * Math.cos(2 * L) - 0.5 * y * y * Math.sin(4 * L) - 1.25 * e * e * Math.sin(2 * M));
    var minutes = (((time % 86400000) + 86400000) % 86400000) / 60000;
    var solarMinutes = (((minutes + eqTime + 4 * lon) % 1440) + 1440) % 1440;
    var hourAngle = (solarMinutes / 4 - 180) * rad, phi = lat * rad;
    var cosZenith = Math.max(-1, Math.min(1, Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle)));
    var zenith = Math.acos(cosZenith), azimuth = null, below = Math.cos(phi) * Math.sin(zenith);
    if (Math.abs(below) > 1e-9) {
      var turn = Math.acos(Math.max(-1, Math.min(1, (Math.sin(phi) * cosZenith - Math.sin(decl)) / below))) / rad;
      azimuth = hourAngle > 0 ? (turn + 180) % 360 : (540 - turn) % 360;
    }
    return { altitude: 90 - zenith / rad, azimuth: azimuth };
  }
  function solarAltitude(time, lat, lon) { return solarPosition(time, lat, lon).altitude; }

  // ---------- a run of days, for the Trends page ----------

  // One line a day: sunrise, midday and sunset by the reader's settings, any other zmanim asked for, the
  // length of the day, the sun's direction at sunrise and sunset and its height at midday, and the clock's
  // offset from UTC (so a change to or from summer time can be marked).
  var TREND_KEYS = ['dawn', 'tallis', 'sunrise', 'shema', 'prayers', 'midday', 'earliest_mincha', 'mincha', 'plug_hamincha', 'sunset', 'nightfall'];
  function trendDays(loc, start, count, settings, keys) {
    var rows = [], first = toDT(start, loc.tz), extra = (keys || []).filter(function (k) {
      return TREND_KEYS.indexOf(k) >= 0 && k !== 'sunrise' && k !== 'midday' && k !== 'sunset';
    });
    var cal = makeCal(loc, start, settings);   // one calendar, moved a day at a time
    for (var i = 0; i < count; i++) {
      var noon = first.plus({ days: i }), ymd = ymdOf(noon);
      cal.setDate(noon);
      cal.ymd = ymd;
      var t = {
        sunrise: compute(cal, loc, 'sunrise', settings.sunrise).time,
        midday: compute(cal, loc, 'midday', settings.midday).time,
        sunset: compute(cal, loc, 'sunset', settings.sunset).time
      };
      for (var k = 0; k < extra.length; k++) {
        var key = extra[k], found = compute(cal, loc, key, settings[key], { ymd: ymd, midday: t.midday });
        if (key === 'dawn' && !isTime(found.time)) found = compute(cal, loc, 'dawn', '120_zmanis');
        t[key] = found.time;
      }
      for (var name in t) if (!isTime(t[name])) t[name] = null;
      var up = t.sunrise !== null ? solarPosition(t.sunrise, loc.lat, loc.lon) : null;
      var down = t.sunset !== null ? solarPosition(t.sunset, loc.lat, loc.lon) : null;
      rows.push({
        ymd: ymd, weekday: noon.weekday % 7, offset: noon.offset, t: t,
        length: t.sunrise !== null && t.sunset !== null && t.sunset > t.sunrise ? t.sunset - t.sunrise : null,
        azimuthRise: up ? up.azimuth : null, azimuthSet: down ? down.azimuth : null,
        altitude: t.midday !== null ? solarPosition(t.midday, loc.lat, loc.lon).altitude : null
      });
    }
    return rows;
  }

  // ---------- showing a time ----------

  // The app's rounding: a quarter of a minute (or of a second) is added before the
  // rest is dropped, so 6:41:45 already reads 6:42.
  function roundUp(time, granularity) {
    return Math.floor((time + granularity / 4) / granularity) * granularity;
  }

  var formatters = {};
  function formatter(zone, seconds, hour12) {
    var key = zone + '|' + seconds + '|' + hour12;
    if (!formatters[key]) {
      var options = { timeZone: zone, hour: 'numeric', minute: '2-digit' };
      if (seconds) options.second = '2-digit';
      if (hour12 === true) options.hour12 = true;
      if (hour12 === false) { options.hourCycle = 'h23'; options.hour = '2-digit'; }
      formatters[key] = new Intl.DateTimeFormat(hour12 === false ? 'en-GB' : 'en-US', options);
    }
    return formatters[key];
  }
  // Whether this phone's own clock is a 12-hour one: asked once, since asking is slow and a table of a year asks a thousand times.
  var phoneUses12 = null;
  function uses12Hours(settings) {
    if (settings.clock === '12') return true;
    if (settings.clock === '24') return false;
    if (phoneUses12 === null) {
      try { phoneUses12 = !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; } catch (e) { phoneUses12 = true; }
    }
    return phoneUses12;
  }
  // Returns {clock: '4:20', suffix: 'PM'} so the page can set the suffix smaller.
  function formatTime(time, zone, settings) {
    if (!isTime(time)) return { clock: '—', suffix: '' };
    var rounded = roundUp(time, settings.seconds ? 1000 : MINUTE);
    var hour12 = uses12Hours(settings);
    var parts = formatter(zone, !!settings.seconds, hour12).formatToParts(new Date(rounded));
    var clock = '', suffix = '';
    parts.forEach(function (p) {
      if (p.type === 'dayPeriod') suffix = p.value.toUpperCase();
      else if (p.type !== 'literal' || p.value.trim() === ':' || p.value === '.') clock += p.value;
    });
    return { clock: clock, suffix: suffix };
  }
  function formatLength(msLength, settings) {
    var total = Math.floor(roundUp(msLength, 1000) / 1000), h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    return settings.seconds ? h + ':' + two(m) + ':' + two(s) : h + ':' + two(m);
  }

  root.ZEngine = {
    computeDay: computeDay, allOpinions: allOpinions, dayInfo: dayInfo, calculateCandles: calculateCandles,
    isInIsrael: isInIsrael, scheduleFor: scheduleFor, addDays: addDays, sameYMD: sameYMD, todayAt: todayAt, toDT: toDT,
    solarAltitude: solarAltitude, solarPosition: solarPosition, trendDays: trendDays, TREND_KEYS: TREND_KEYS, civilOf: civilOf, dayBounds: dayBounds, weekdayOf: weekdayOf, daysInMonth: daysInMonth, isTime: isTime, roundUp: roundUp, formatTime: formatTime, formatLength: formatLength,
    uses12Hours: uses12Hours, omerText: omerText, barMitzvah: barMitzvah, hebrewNumber: hebrewNumber, monthName: monthName,
    MINUTE: MINUTE, HOUR: HOUR
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ZEngine;
})(typeof window !== 'undefined' ? window : globalThis);
