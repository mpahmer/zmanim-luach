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
})('6ef81571aa');
/*
 * The printable molad calendar: one side of one page, for one Hebrew year (upright) or five (sideways).
 * It writes the PDF itself, with the lettering from pdf-fonts.js inside it, so it works offline and prints sharply.
 */
(function (root) {
  'use strict';

  var E = root.ZEngine, FONTS = root.ZPdfFonts;
  if (!E || !FONTS) return;   // the page leaves the button out

  var PAPER = { letter: [612, 792], a4: [595.28, 841.89] };   // in points, 72 to the inch
  var INK = '141B33', SOFT = '545E7C', BLUE = '2B5BA9', LINE = 'CDD3DF', TINT = 'F3F5FA', GOLD = 'D9A62B', SHADE = 'D9DEE9';
  var ROUND = 0.5523;   // how far a curve's handles reach to draw a quarter circle

  // ---------- drawing ----------

  function n(x) { return String(Math.round(x * 100) / 100); }
  function rgb(hex) { return [0, 2, 4].map(function (i) { return n(parseInt(hex.substr(i, 2), 16) / 255); }).join(' '); }

  // A page to draw on, measured from the top left corner.
  function sheet(width, height) {
    var out = [];
    function at(x, y) { return n(x) + ' ' + n(height - y); }
    function widthOf(text, font, size) {
      return Array.from(text).reduce(function (sum, c) { return sum + glyph(font, c)[1]; }, 0) * size / 1000;
    }
    function glyph(font, c) {
      var g = FONTS[font].glyphs[c];
      if (!g) throw new Error('pdf-fonts.js has no ' + c);
      return g;
    }
    return {
      width: width, height: height, widthOf: widthOf,
      content: function () { return out.join('\n'); },
      // `align` says which end of the text is at x: 'left' (as when left out), 'right' or 'center'. Returns the width.
      text: function (x, y, text, font, size, color, align) {
        var chars = Array.from(text), w = widthOf(text, font, size);
        if (/[\u0590-\u05FF]/.test(text)) chars.reverse();   // a PDF is written left to right, so Hebrew goes in backwards
        if (align === 'right') x -= w; else if (align === 'center') x -= w / 2;
        out.push('BT /' + font + ' ' + n(size) + ' Tf ' + rgb(color) + ' rg ' + at(x, y) + ' Td <' +
          chars.map(function (c) { return ('000' + glyph(font, c)[0].toString(16)).slice(-4); }).join('') + '> Tj ET');
        return w;
      },
      box: function (x, y, w, h, color) { out.push(rgb(color) + ' rg ' + n(x) + ' ' + n(height - y - h) + ' ' + n(w) + ' ' + n(h) + ' re f'); },
      line: function (x1, y1, x2, y2, color, thick) { out.push(rgb(color) + ' RG ' + n(thick) + ' w ' + at(x1, y1) + ' m ' + at(x2, y2) + ' l S'); },
      // The moon at a point of its month: 0 is new, 0.5 full. It grows from the right, as seen from the north.
      moon: function (x, y, r, phase) {
        function half(side, from) {   // half an ellipse from the top (from = -1) or the bottom, bulging `side` to the right
          var k = ROUND;
          return at(x + side * k, y + from * r) + ' ' + at(x + side, y + from * r * k) + ' ' + at(x + side, y) + ' c ' +
            at(x + side, y - from * r * k) + ' ' + at(x + side * k, y - from * r) + ' ' + at(x, y - from * r) + ' c ';
        }
        var top = at(x, y - r) + ' m ', edge = phase < 0.5 ? r : -r;
        out.push(rgb(SHADE) + ' rg ' + top + half(r, -1) + half(-r, 1) + 'f');
        if (phase > 0 && phase < 1) out.push(rgb(GOLD) + ' rg ' + top + half(edge, -1) + half(edge * Math.cos(2 * Math.PI * phase), 1) + 'f');
      }
    };
  }

  // ---------- the file ----------

  function toFile(page, title) {
    var objects = [], names = Object.keys(FONTS);
    function add(body) { objects.push(body); return objects.length + ' 0 R'; }
    function stream(dict, data) { return '<< ' + dict + ' /Length ' + data.length + ' >>\nstream\n' + data + '\nendstream'; }
    function utf16(text) { return '<FEFF' + Array.from(text).map(function (c) { return ('000' + c.charCodeAt(0).toString(16)).slice(-4); }).join('') + '>'; }

    add('<< /Type /Catalog /Pages 2 0 R /Lang (en) /ViewerPreferences << /DisplayDocTitle true >> >>');
    add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    objects.push(null);   // the page itself, once its parts have numbers
    var info = add('<< /Title ' + utf16(title) + ' /Creator (Zmanim luach) >>');
    var fonts = names.map(function (key) {
      var f = FONTS[key], data = atob(f.data), chars = Object.keys(f.glyphs);
      var file = add(stream('/Length1 ' + data.length, data));
      var about = add('<< /Type /FontDescriptor /FontName /' + f.name + ' /Flags 4 /FontBBox [' + f.box.join(' ') + '] /ItalicAngle 0 /Ascent ' + f.ascent +
        ' /Descent ' + f.descent + ' /CapHeight 700 /StemV 80 /FontFile2 ' + file + ' >>');
      var glyphs = add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /' + f.name + ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>' +
        ' /CIDToGIDMap /Identity /FontDescriptor ' + about + ' /W [' + chars.map(function (c) { return f.glyphs[c][0] + ' [' + f.glyphs[c][1] + ']'; }).join(' ') + '] >>');
      // Which letter each drawing stands for, so the text can be searched and copied.
      var pairs = chars.map(function (c) { return '<' + ('000' + f.glyphs[c][0].toString(16)).slice(-4) + '> <' + ('000' + c.charCodeAt(0).toString(16)).slice(-4) + '>'; });
      var blocks = '';
      for (var i = 0; i < pairs.length; i += 100) blocks += Math.min(100, pairs.length - i) + ' beginbfchar\n' + pairs.slice(i, i + 100).join('\n') + '\nendbfchar\n';
      var letters = add(stream('', '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /ZL def /CMapType 2 def\n' +
        '1 begincodespacerange <0000> <FFFF> endcodespacerange\n' + blocks + 'endcmap end end'));
      return '/' + key + ' ' + add('<< /Type /Font /Subtype /Type0 /BaseFont /' + f.name + ' /Encoding /Identity-H /DescendantFonts [' + glyphs + '] /ToUnicode ' + letters + ' >>');
    });
    var content = add(stream('', page.content()));
    objects[2] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + n(page.width) + ' ' + n(page.height) + '] /Contents ' + content +
      ' /Resources << /Font << ' + fonts.join(' ') + ' >> >> >>';

    var file = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', starts = objects.map(function (body, i) {
      var start = file.length;
      file += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
      return ('000000000' + start).slice(-10) + ' 00000 n \n';
    }), table = file.length;
    file += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' + starts.join('') +
      'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R /Info ' + info + ' >>\nstartxref\n' + table + '\n%%EOF\n';
    var bytes = new Uint8Array(file.length);
    for (var i = 0; i < file.length; i++) bytes[i] = file.charCodeAt(i);
    return bytes;
  }

  // ---------- the calendar ----------

  var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Shabbat'];
  var SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Shabbat'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function clock(m, h12) {
    return (h12 ? m.hours % 12 || 12 : (m.hours < 10 ? '0' : '') + m.hours) + ':' + (m.minutes < 10 ? '0' : '') + m.minutes + (h12 ? (m.hours < 12 ? ' AM' : ' PM') : '');
  }
  function shortMonth(d) { return MONTHS[d.m - 1].slice(0, 3); }
  function dayNames(days) { return days.map(function (d) { return SHORT_DAYS[E.weekdayOf(d)]; }).join(' and '); }
  function shortDays(days) { return days.length > 1 ? dayNames(days).replace('Shabbat', 'Shab').replace(' and ', '–') : dayNames(days); }
  function dates(days) {
    var a = days[0], b = days[1];
    return shortMonth(a) + ' ' + a.d + (b ? '–' + (b.m === a.m ? '' : shortMonth(b) + ' ') + b.d : '');
  }

  // The title in both languages over a row of moons, from one new moon to the next. Returns where the table can start.
  function heading(page, edge, title, hebrew, under) {
    var right = page.width - edge, y = edge + 24, moons = 29;
    page.text(edge, y, title, 'display', 32, INK);
    page.text(right, y, hebrew, 'display', 32, INK, 'right');
    page.text(edge, y + 18, under, 'text', 12, SOFT);
    page.text(right, y + 18, 'שעות המולד כפי שמכריזים בבית הכנסת', 'text', 12, SOFT, 'right');
    var r = 4.6, step = (right - edge - 2 * r) / (moons - 1);
    for (var i = 0; i < moons; i++) page.moon(edge + r + i * step, y + 37, r, i / (moons - 1));
    return y + 53;
  }
  function footing(page, edge, lines) {
    var y = page.height - edge - (lines.length - 1) * 11;
    lines.forEach(function (line, i) { page.text(edge, y + i * 11, line, 'text', 8.5, SOFT); });
    page.text(page.width - edge, page.height - edge, 'Zmanim luach', 'bold', 8.5, SOFT, 'right');
    return y - 18;
  }

  function oneYear(size, year, h12) {
    var page = sheet(size[0], size[1]), edge = 40, right = page.width - edge, list = E.moladot(year);
    var top = heading(page, edge, 'Molad times ' + year, 'מולדות ' + E.hebrewNumber(year),
      'Tishrei to Elul, ' + (year - 3761) + '–' + (year - 3760));
    var bottom = footing(page, edge, ['The molad is given in Jerusalem’s own solar time, as it is announced, not in local or summer time.',
      (h12 ? 'AM and PM go by the civil day, from midnight. ' : '') + '18 chalakim make a minute.']);
    var x = [edge + 10, edge + 104, edge + 298, edge + 320, right - 10], head = 22;
    page.box(edge, top, right - edge, head, INK);
    [['Month', 0], ['Molad', 1], ['Rosh Chodesh', 3], ['Shabbat Mevarchim', 4]].forEach(function (h) { page.text(x[h[1]], top + 15, h[0], 'bold', 10.5, 'FFFFFF', h[1] === 4 ? 'right' : 'left'); });
    var step = (bottom - top - head) / list.length;
    list.forEach(function (m, i) {
      var y = top + head + i * step, a = y + step / 2 - 2.5, b = a + 13;
      if (i % 2) page.box(edge, y, right - edge, step, TINT);
      page.text(x[0], a, m.monthName, 'bold', 13, INK);
      page.text(x[0], b + 1, m.monthHebrew, 'display', 13, BLUE);
      page.text(x[1], a, WEEKDAYS[m.dayOfWeek], 'bold', 13, INK);
      page.text(x[1], b, MONTHS[m.date.m - 1] + ' ' + m.date.d + ', ' + m.date.y, 'text', 10.5, SOFT);
      page.text(x[2], a, clock(m, h12), 'bold', 15, BLUE, 'right');
      page.text(x[2], b, m.chalakim ? 'and ' + E.chalakimText(m.chalakim) : 'exactly', 'text', 10.5, INK, 'right');
      page.text(x[3], a, m.roshChodesh.length > 1 ? dayNames(m.roshChodesh) : WEEKDAYS[E.weekdayOf(m.roshChodesh[0])], 'bold', 11, INK);
      page.text(x[3], b, (m.announced ? '' : 'Rosh Hashana, ') + dates(m.roshChodesh), 'text', 10.5, SOFT);
      page.text(x[4], a, m.announced ? dates([m.announced]) : '—', 'bold', 11, INK, 'right');
    });
    page.line(edge, bottom, right, bottom, INK, 1);
    return page;
  }

  function fiveYears(size, year, h12) {
    var page = sheet(size[1], size[0]), edge = 30, right = page.width - edge, years = [0, 1, 2, 3, 4].map(function (i) { return year + i; });
    var top = heading(page, edge, 'Molad times ' + year + '–' + years[4], 'מולדות ' + E.hebrewNumber(year) + '–' + E.hebrewNumber(years[4]),
      'Five years, ' + (year - 3761) + '–' + (years[4] - 3760));
    var bottom = footing(page, edge, ['The molad is given in Jerusalem’s own solar time, as it is announced, not in local or summer time.' + (h12 ? ' AM and PM go by the civil day, from midnight.' : ''),
      'ch. = chalakim, 18 to a minute.  RC = Rosh Chodesh.  RH = Rosh Hashana.  Adar (II) is Adar in a regular year and Adar II in a leap year.']);
    // Tishrei to Elul, with a row for the extra Adar that only a leap year has.
    var rows = [7, 8, 9, 10, 11, 'extra', 'adar', 1, 2, 3, 4, 5, 6], side = 62, wide = (right - edge - side) / 5, head = 30;
    var step = (bottom - top - head) / rows.length;
    page.box(edge, top, right - edge, head, INK);
    rows.forEach(function (row, i) { if (i % 2) page.box(edge, top + head + i * step, right - edge, step, TINT); });
    years.forEach(function (y, column) {
      var x = edge + side + column * wide, list = E.moladot(y), leap = list.length === 13;
      page.text(x + 6, top + 19.5, String(y), 'bold', 14, 'FFFFFF');
      page.text(x + 41, top + 19.5, E.hebrewNumber(y), 'display', 13, 'FFFFFF');
      page.text(x + wide - 6, top + 19.5, (y - 3761) + '–' + (y - 3760), 'text', 10, 'FFFFFF', 'right');
      page.line(x, top + head, x, bottom, LINE, 0.6);
      rows.forEach(function (row, i) {
        var a = top + head + i * step + step / 2 - 2, b = a + 10.5;
        var m = list.filter(function (m) { return m.month === (row === 'extra' ? (leap ? 12 : 0) : row === 'adar' ? (leap ? 13 : 12) : row); })[0];
        if (!m) { page.text(x + wide / 2, a + 5, '—', 'text', 9, LINE, 'center'); return; }
        page.text(x + 6, a, SHORT_DAYS[m.dayOfWeek] + ', ' + shortMonth(m.date) + ' ' + m.date.d, 'bold', 10, INK);
        page.text(x + wide - 6, a, clock(m, h12), 'bold', 10, BLUE, 'right');
        page.text(x + 6, b, (m.announced ? 'RC ' : 'RH ') + shortDays(m.roshChodesh) + ', ' + dates(m.roshChodesh), 'text', 8, SOFT);
        page.text(x + wide - 6, b, m.chalakim ? '+ ' + m.chalakim + ' ch.' : 'exactly', 'text', 8, INK, 'right');
      });
    });
    var named = E.moladot(year).filter(function (m) { return m.month !== 12 && m.month !== 13; });
    rows.forEach(function (row, i) {
      var a = top + head + i * step + step / 2 - 2, m = named.filter(function (m) { return m.month === row; })[0];
      var name = row === 'extra' ? 'Adar I' : row === 'adar' ? 'Adar (II)' : m.monthName, hebrew = row === 'extra' ? 'אדר א׳' : row === 'adar' ? 'אדר' : m.monthHebrew;
      page.text(edge + 7, a, name, 'bold', 10.5, INK);
      page.text(edge + 7, a + 11.5, hebrew, 'display', 11, BLUE);
    });
    page.line(edge, bottom, right, bottom, INK, 1);
    return page;
  }

  // o: { year: the Hebrew year it starts with, five: false for that year alone, paper: 'letter' or 'a4', h12: a 12-hour clock }
  root.ZMoladPdf = function (o) {
    var title = 'Molad times ' + o.year + (o.five ? '–' + (o.year + 4) : '');
    return { name: title.replace('–', '-') + '.pdf', bytes: toFile((o.five ? fiveYears : oneYear)(PAPER[o.paper], o.year, o.h12), title) };
  };
})(window);
