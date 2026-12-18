"""Compile the "DN Color Type" plugin's PNG lettering into image fonts.

ToonieBet's DN Gold and DN Silver exist only as the Figma / After Effects
plugin: one PNG per character plus metrics in 1000 units per em (adv, x =
left edge of the picture from the pen, top = its top above the baseline, w/h =
its size) and kerning pairs, all inline in "DN Color Type.jsx". This writes
each set as a TrueType font with empty outlines, the advances, a legacy `kern`
table and the PNGs in one `sbix` strike (about 434 px per em, unscaled), which
the renderer draws itself (src/render/image-font.ts).

    python3 -m pip install fonttools pillow
    python3 scripts/build-image-font.py "<path>/DN Color Type" <out dir>
"""

import io
import json
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.ttLib.tables._k_e_r_n import KernTable_format_0
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import newTable
from fontTools.ttLib.tables import sbixGlyph, sbixStrike
from PIL import Image

src, out_dir = sys.argv[1], sys.argv[2]
script = open(f"{src}/DN Color Type.jsx", encoding="utf-8").read()
start = script.index("var DN_FONTS = ") + len("var DN_FONTS = ")
data = json.loads(script[start : script.index(";\n", start)])

# Characters copy is typed with that the set lacks, drawn with a glyph it has.
ALIASES = {
    0x2019: 0x27,  # right single quote (DON’T)
    0x2018: 0x27,
    0x22: 0x201D,  # straight double quote
    0x2013: 0x2D,  # en dash
    0x2014: 0x2D,
    0x2212: 0x2D,  # minus
    0xA0: 0x20,  # no-break space
    0x202F: 0x20,  # narrow no-break space (French thousands)
    0x2009: 0x20,
}

FAMILY = {"DN-Gold_2": ("DN Gold", "DNGold"), "DN-Silver_2": ("DN Silver", "DNSilver")}

for key, font in data.items():
    family, ps = FAMILY[key]
    glyphs = font["glyphs"]
    def same(a, b):
        return {k: v for k, v in a.items() if k != "file"} == {
            k: v for k, v in b.items() if k != "file"
        }

    # Lower case is drawn with the capitals (same images, same metrics).
    canon = {}
    for ch, g in glyphs.items():
        up = ch.upper()
        if len(up) == 1 and up != ch and up in glyphs and same(glyphs[up], g):
            canon[ch] = up
        else:
            canon[ch] = ch
    names = {}
    order = [".notdef"]
    for ch in glyphs:
        if canon[ch] != ch:
            continue
        name = "space" if ch == " " else f"uni{ord(ch):04X}"
        names[ch] = name
        order.append(name)
    for ch in glyphs:
        names.setdefault(ch, names[canon[ch]])

    cmap = {ord(ch): names[ch] for ch in glyphs}
    for a, b in ALIASES.items():
        if chr(b) in names and a not in cmap:
            cmap[a] = names[chr(b)]

    # Pixel scale of the PNGs (ppem of the strike): the median of w px / w units.
    scales = []
    images = {}
    for ch, g in glyphs.items():
        if "file" not in g or canon[ch] != ch:
            continue
        raw = open(f"{src}/fonts/{key}/{g['file']}", "rb").read()
        im = Image.open(io.BytesIO(raw))
        images[names[ch]] = (raw, im.size, g)
        scales.append(im.size[0] / g["w"])
    scales.sort()
    s = scales[len(scales) // 2]
    ppem = round(1000 * s)

    upem = font["upem"]
    ascender = font["ascender"]
    descender = -250
    fb = FontBuilder(upem, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    metrics = {".notdef": (500, 0)}
    pen = TTGlyphPen(None)
    empty = pen.glyph()
    glyf = {".notdef": empty}
    for ch, name in names.items():
        if canon[ch] != ch:
            continue
        g = glyphs[ch]
        metrics[name] = (g["adv"], 0)
        glyf[name] = TTGlyphPen(None).glyph()
    fb.setupGlyf(glyf)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=ascender, descent=descender)
    fb.setupNameTable(
        {
            "familyName": family,
            "styleName": "Regular",
            "uniqueFontIdentifier": f"{ps}-Regular",
            "fullName": family,
            "psName": f"{ps}-Regular",
            "version": "Version 1.000",
        }
    )
    fb.setupOS2(
        sTypoAscender=ascender,
        sTypoDescender=descender,
        sTypoLineGap=0,
        usWinAscent=1000,
        usWinDescent=300,
        sxHeight=677,
        sCapHeight=677,
        fsSelection=0x40 | 0x80,  # REGULAR, USE_TYPO_METRICS
        achVendID="BDLM",
        version=4,
    )
    fb.setupPost()
    fb.setupHead(unitsPerEm=upem)

    # Kerning: pairs of characters, as the plugin applies them.
    pairs = {}
    for pair, v in font["kern"].items():
        a, b = pair[0], pair[1]
        for x in {a, a.upper()} | ({a.lower()} if a.lower() in glyphs else set()):
            for y in {b, b.upper()} | ({b.lower()} if b.lower() in glyphs else set()):
                if x in names and y in names:
                    pairs[(names[x], names[y])] = v
    # A legacy kern table (format 0): browsers apply it when there is no GPOS,
    # and the renderer reads the same pairs to place the glyph images.
    kern = newTable("kern")
    kern.version = 0
    sub = KernTable_format_0()
    sub.version = 0
    sub.coverage = 1
    sub.format = 0
    sub.kernTable = dict(pairs)
    kern.kernTables = [sub]
    fb.font["kern"] = kern

    sbix = newTable("sbix")
    sbix.version = 1
    sbix.flags = 1
    strike = sbixStrike.Strike(ppem=ppem, resolution=72)
    for name in order:
        if name not in images:
            strike.glyphs[name] = sbixGlyph.Glyph(glyphName=name)
            continue
        raw, (pw, ph), g = images[name]
        strike.glyphs[name] = sbixGlyph.Glyph(
            glyphName=name,
            graphicType="png ",
            imageData=raw,
            # Left and bottom edges of the image from the glyph origin, in pixels.
            originOffsetX=round(g["x"] * s),
            originOffsetY=round((g["top"] - g["h"]) * s),
        )
    sbix.strikes[ppem] = strike
    fb.font["sbix"] = sbix

    path = f"{out_dir}/{family.replace(' ', '')}.ttf"
    fb.save(path)
    print(path, "ppem", ppem, "glyphs", len(order), "pairs", len(pairs))
