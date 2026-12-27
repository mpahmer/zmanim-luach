#!/usr/bin/env python3
"""Makes js/pdf-fonts.js, the lettering of the printable molad calendar. Needs `pip install fonttools`.

  python3 tools/pdf_fonts.py Assistant[wght].ttf FrankRuhlLibre[wght].ttf

Both files come from https://github.com/google/fonts (ofl/assistant and ofl/frankruhllibre). Only the characters in
CHARS are kept, so add a character here before using it in js/molad-pdf.js. Run "build.py stamp" afterwards.
"""
import base64
import io
import json
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

OUT = Path(__file__).resolve().parent.parent / 'js/pdf-fonts.js'
CHARS = ''.join(map(chr, range(0x20, 0x7F))) + '·–—’' + ''.join(map(chr, range(0x5D0, 0x5EB))) + '׳״'


def cut(path, weight, name):
    font = instantiateVariableFont(TTFont(path), {'wght': weight})
    options = subset.Options(layout_features=[], hinting=False, notdef_outline=True, name_IDs=[0, 13, 14], drop_tables=['GSUB', 'GPOS', 'GDEF', 'STAT', 'DSIG', 'gasp', 'HVAR', 'MVAR', 'avar'])
    cutter = subset.Subsetter(options)
    cutter.populate(text=CHARS)
    cutter.subset(font)
    file = io.BytesIO()
    font.save(file)
    scale, cmap, order = 1000 / font['head'].unitsPerEm, font.getBestCmap(), font.getGlyphOrder()
    head = font['head']
    return {
        'name': name,
        # character -> [number of its drawing in the font file, width in thousandths of the type size]
        'glyphs': {c: [order.index(cmap[ord(c)]), round(font['hmtx'][cmap[ord(c)]][0] * scale)] for c in CHARS},
        'box': [round(v * scale) for v in (head.xMin, head.yMin, head.xMax, head.yMax)],
        'ascent': round(font['hhea'].ascent * scale), 'descent': round(font['hhea'].descent * scale),
        'data': base64.b64encode(file.getvalue()).decode(),
    }


if len(sys.argv) != 3:
    sys.exit(__doc__)
fonts = {'text': cut(sys.argv[1], 400, 'ZLAssistant-Regular'), 'bold': cut(sys.argv[1], 700, 'ZLAssistant-Bold'),
         'display': cut(sys.argv[2], 500, 'ZLFrankRuhlLibre-Medium')}
old = OUT.read_text('utf-8') if OUT.exists() else (OUT.parent / 'opinions.js').read_text('utf-8')
guard = re.match(r"/\* This file and the page.*?\n\}\)\('[0-9a-f]{10}'\);\n", old, re.S).group(0)
OUT.write_text(guard + """/*
 * The lettering of the printable molad calendar, made by tools/pdf_fonts.py: do not edit by hand.
 * Cut down from Assistant and Frank Ruhl Libre, SIL Open Font License 1.1 (see NOTICE.txt).
 */
window.ZPdfFonts = {
""" + ',\n'.join(f'  {k}: ' + json.dumps(v, ensure_ascii=False, separators=(',', ':')) for k, v in fonts.items()) + '\n};\n', 'utf-8')
print(OUT, OUT.stat().st_size)
