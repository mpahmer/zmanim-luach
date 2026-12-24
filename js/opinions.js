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
 * The choices offered for every zman, and the settings the app starts with.
 *
 * Values and wording follow the Halachic Times Android app (net.sf.times, © Moshe Waisberg,
 * Apache License 2.0). The lists are cut down to the opinions chosen for this app, and the
 * defaults below are this app's own.
 * Each choice names the KosherZmanim method that computes it; a few need the small
 * functions in engine.js instead and are marked with an "@" name.
 *
 * To change what a fresh install uses, edit DEFAULT_SETTINGS at the bottom.
 */
(function (root) {
  'use strict';

  // Wording shared by many choices.
  var W = {
    d120: 'Day is 120 minutes before sunrise / after sunset',
    d120z: 'Day is 120 זמניות minutes before sunrise / after sunset',
    d16: 'Day is 16.1° below sunrise / sunset',
    d16sunset: 'Day is from dawn 16.1° to sea level sunset',
    d16night: 'Day is from dawn 16.1° to nightfall',
    d26: 'Day is 26° below sunrise / sunset',
    d19: 'Day is 19° below sunrise / sunset',
    d19_8: 'Day is 19.8° below sunrise / sunset',
    d18: 'Day is 18° below sunrise / sunset',
    d60: 'Day is 60 minutes before sunrise / after sunset',
    d72: 'Day is 72 minutes before sunrise / after sunset',
    d72z: 'Day is 72 זמניות minutes before sunrise / after sunset',
    d90: 'Day is 90 minutes before sunrise / after sunset',
    d90z: 'Day is 90 זמניות minutes before sunrise / after sunset',
    d96: 'Day is 96 minutes before sunrise / after sunset',
    d96z: 'Day is 96 זמניות minutes before sunrise / after sunset',
    ateret: 'According to Yeshivat Ateret Torah',
    tanya: 'According to Baal haTanya',
    gra: 'According to GRA',
    mga: 'According to Magen Avraham',
    tam: 'According to Rabbeinu Tam'
  };

  function below(deg) { return 'Sun is ' + deg + '° below horizon'; }

  // Each zman: title, then choices as [value, wording, method]. The first choice whose
  // value matches the setting is used; `fallback` names the value used for anything else.
  var ZMANIM = {
    hour: {
      title: 'Seasonal hour (שעה זמנית)', fallback: 'GRA', duration: true,
      choices: [
        ['GRA', W.gra, 'getShaahZmanisGra']
      ]
    },
    dawn: {
      title: 'Dawn (עלות השחר)', fallback: '16.1',
      choices: [
        ['16.1', W.d16, 'getAlos16Point1Degrees'],
        ['18', W.d18, 'getAlos18Degrees']
      ]
    },
    tallis: {
      title: 'Earliest tallis and tefillin (משיכיר)', titleShabbat: 'Earliest tallis (משיכיר)', fallback: '11.5',
      choices: [
        ['baal_hatanya', W.tanya, 'getMisheyakir10Point2Degrees'],
        ['7.65', below('7.65'), 'getMisheyakir7Point65Degrees'],
        ['9.5', below('9.5'), 'getMisheyakir9Point5Degrees'],
        ['10.2', below('10.2'), 'getMisheyakir10Point2Degrees'],
        ['11', below('11'), 'getMisheyakir11Degrees'],
        ['11.5', below('11.5'), 'getMisheyakir11Point5Degrees']
      ]
    },
    sunrise: {
      title: 'Sunrise (הנץ החמה)', fallback: 'sea',
      choices: [
        ['sea', 'At sea level', '@sunrise'],
        ['elevation', 'Adjusted for elevation', '@sunrise']
      ]
    },
    shema: {
      title: 'Latest shema (סוף זמן קריאת שמע)', fallback: 'GRA',
      choices: [
        ['GRA', W.gra, 'getSofZmanShmaGRA']
      ]
    },
    prayers: {
      title: 'Latest morning prayers (סוף זמן תפילה)', fallback: 'GRA',
      choices: [
        ['GRA', W.gra, 'getSofZmanTfilaGRA']
      ]
    },
    midday: {
      title: 'Midday (חצות היום)', fallback: '',
      choices: [
        ['', 'Solar noon', 'getChatzos']
      ]
    },
    earliest_mincha: {
      title: 'Earliest afternoon prayers (מנחה גדולה)', fallback: 'later',
      choices: [
        ['later', 'Whichever is later', '@afterMidday'],
        ['half_hour', 'Half a seasonal hour after midday', '@afterMidday'],
        ['30', '30 minutes after midday', '@afterMidday']
      ]
    },
    mincha: {
      title: 'Afternoon prayers (מנחה קטנה)', fallback: '',
      choices: [
        ['AT', W.ateret, 'getMinchaKetanaAteretTorah'],
        ['baal_hatanya', W.tanya, 'getMinchaKetanaBaalHatanya'],
        ['', 'Lesser mincha', 'getMinchaKetana'],
        ['16.1', W.d16, 'getMinchaKetana16Point1Degrees'],
        ['72', W.d72, 'getMinchaKetana72Minutes'],
        ['GRA', W.gra, 'getMinchaKetana', 'hidden'],
        ['MGA', W.mga, 'getMinchaKetana72Minutes', 'hidden']
      ]
    },
    plug_hamincha: {
      title: 'Plag haMincha (פלג המנחה)', fallback: 'GRA',
      choices: [
        ['GRA', W.gra, 'getPlagHamincha']
      ]
    },
    sunset: {
      title: 'Sunset (שקיעת החמה)', fallback: 'sea',
      choices: [
        ['sea', 'At sea level', '@sunset'],
        ['elevation', 'Adjusted for elevation', '@sunset']
      ]
    },
    nightfall: {
      title: 'Nightfall (צאת הכוכבים)', fallback: '4.42',
      choices: [
        ['4.37', below('4.37'), '@degreesAfterSunset'],
        ['4.42', below('4.42'), '@degreesAfterSunset']
      ]
    },
    midnight: {
      title: 'Midnight (חצות הלילה)', fallback: '',
      choices: [
        ['', 'Solar midnight', '@midnight']
      ]
    },
    eat_chametz: {
      title: 'Latest time to eat chametz (סוף זמן אכילת חמץ)', fallback: 'GRA',
      choices: [
        ['baal_hatanya', W.tanya, 'getSofZmanAchilasChametzBaalHatanya'],
        ['GRA', W.gra, 'getSofZmanAchilasChametzGRA'],
        ['16.1', W.d16, 'getSofZmanAchilasChametzMGA16Point1Degrees'],
        ['72', W.d72, 'getSofZmanAchilasChametzMGA72Minutes'],
        ['MGA', W.mga, 'getSofZmanAchilasChametzMGA72Minutes', 'hidden']
      ]
    },
    burn_chametz: {
      title: 'Latest time to burn chametz (סוף זמן ביעור חמץ)', titleShabbat: 'Latest time to destroy chametz (סוף זמן ביעור חמץ)', fallback: 'GRA',
      choices: [
        ['baal_hatanya', W.tanya, 'getSofZmanBiurChametzBaalHatanya'],
        ['GRA', W.gra, 'getSofZmanBiurChametzGRA'],
        ['16.1', W.d16, 'getSofZmanBiurChametzMGA16Point1Degrees'],
        ['72', W.d72, 'getSofZmanBiurChametzMGA72Minutes'],
        ['MGA', W.mga, 'getSofZmanBiurChametzMGA72Minutes', 'hidden']
      ]
    },
    levana_earliest: {
      title: 'Earliest kiddush levana (תחילת זמן קידוש לבנה)', fallback: '',
      choices: [
        ['', '3 days after the new moon', 'getTchilasZmanKidushLevana3Days'],
        ['7', '7 days after the new moon', 'getTchilasZmanKidushLevana7Days'],
        ['168', '7 days after the new moon', 'getTchilasZmanKidushLevana7Days', 'hidden']
      ]
    },
    levana_latest: {
      title: 'Latest kiddush levana (סוף זמן קידוש לבנה)', fallback: 'half',
      choices: [
        ['half', 'Halfway between new moons', 'getSofZmanKidushLevanaBetweenMoldos'],
        ['15', '15 days after the new moon', 'getSofZmanKidushLevana15Days'],
        ['15_alos', '15 days after the new moon', 'getSofZmanKidushLevana15Days', 'hidden']
      ]
    }
  };

  // Titles of the rows that have no choice list of their own.
  var TITLES = {
    candles: 'Candle lighting (הדלקת נרות)',
    chanukah: 'Chanukah candle lighting (הדלקת נרות חנוכה)',
    shabbath_ends: 'Shabbat ends (צאת השבת)',
    festival_ends: 'Chag ends (צאת החג)',
    shabbath_festival_ends: 'Shabbat and chag end (צאת שבת ויום טוב)',
    yom_kippur_ends: 'Yom Kippur ends (צאת יום הכיפורים)',
    fast_begins: 'Fast begins (תחילת הצום)',
    fast_ends: 'Fast ends (סוף הצום)',
    molad: 'Molad, birth of the new moon (מולד)'
  };

  // Simple pick-one settings that are not a zman of their own.
  var EXTRA = {
    omer: { title: 'Omer count', choices: [['', 'Off'], ['b', 'BaOmer']] },
    schedule: { title: 'Chag schedule', choices: [['auto', 'Follow the location'], ['israel', 'Israel (one day)'], ['diaspora', 'Outside Israel (two days)']] },
    clock: { title: 'Clock', choices: [['auto', 'Follow this phone'], ['12', '12-hour (4:20 PM)'], ['24', '24-hour (16:20)']] }
  };

  // What a fresh install uses.
  var DEFAULT_SETTINGS = {
    hour: 'GRA',
    dawn: '16.1',
    tallis: '11.5',
    sunrise: 'sea',
    shema: 'GRA',
    prayers: 'GRA',
    midday: '',
    earliest_mincha: 'later',
    mincha: '',
    plug_hamincha: 'GRA',
    candles: 18,                    // minutes before sunset
    sunset: 'sea',
    nightfall: '4.42',
    midnight: '',
    eat_chametz: 'GRA', burn_chametz: 'GRA',
    levana_earliest: '', levana_latest: 'half',
    omer: 'b',
    seconds: false,                 // show seconds
    past: false,                    // false: times that have passed are greyed out
    parsha: true,
    schedule: 'auto',
    clock: 'auto',
    // Which rows the day lists show (Settings › Zmanim to show). Keys are the groups in SHOWN below.
    shown: { hour: false, dawn: true, tallis: true, sunrise: true, shema: true, prayers: true, midday: true,
      earliest_mincha: true, mincha: true, plug_hamincha: true, sunset: true, nightfall: true, midnight: true,
      candles: true, ends: true, fast: true, chametz: true, moon: true }
  };

  // The show/hide switches: [group, label, the row ids it covers].
  var SHOWN = [
    ['hour', 'Seasonal hour', []],
    ['dawn', ZMANIM.dawn.title, ['dawn']],
    ['tallis', ZMANIM.tallis.title, ['tallis']],
    ['sunrise', ZMANIM.sunrise.title, ['sunrise']],
    ['shema', ZMANIM.shema.title, ['shema']],
    ['prayers', ZMANIM.prayers.title, ['prayers']],
    ['midday', ZMANIM.midday.title, ['midday']],
    ['earliest_mincha', ZMANIM.earliest_mincha.title, ['earliest_mincha']],
    ['mincha', ZMANIM.mincha.title, ['mincha']],
    ['plug_hamincha', ZMANIM.plug_hamincha.title, ['plug_hamincha']],
    ['sunset', ZMANIM.sunset.title, ['sunset']],
    ['nightfall', ZMANIM.nightfall.title, ['nightfall']],
    ['midnight', ZMANIM.midnight.title, ['midnight']],
    ['candles', 'Candle lighting (Shabbat, chag and Chanukah)', ['candles']],
    ['ends', 'Shabbat and chag end', ['shabbath_ends', 'festival_ends']],
    ['fast', 'Fast begins and ends', ['fast_begins', 'fast_ends']],
    ['chametz', 'Chametz times on Erev Pesach', ['eat_chametz', 'burn_chametz']],
    ['moon', 'Molad and kiddush levana', ['molad', 'levana_earliest', 'levana_latest']]
  ];

  root.ZOpinions = { ZMANIM: ZMANIM, TITLES: TITLES, EXTRA: EXTRA, DEFAULT_SETTINGS: DEFAULT_SETTINGS, SHOWN: SHOWN };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ZOpinions;
})(typeof window !== 'undefined' ? window : globalThis);
