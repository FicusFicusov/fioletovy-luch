"""Сборка: uv run --with fonttools --with brotli python tools/build-font.py"""

import ast
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "js/glyphs.js"
TARGET = ROOT / "assets/luch.woff2"
PX = 100
ASCENT, DESCENT = 7 * PX, -2 * PX


def read_glyphs(path):
    # В файле только литерал объекта. Не выполняем JS при сборке.
    source = path.read_text(encoding="utf-8")
    match = re.search(r"export\s+const\s+GLYPHS\s*=\s*(\{.*\})\s*;?\s*$", source, re.S)
    if not match:
        raise ValueError(f"{path}: не найден объект GLYPHS")
    glyphs = ast.literal_eval(match.group(1))
    for char, rows in glyphs.items():
        if len(char) != 1 or len(rows) != 9 or not all(
            re.fullmatch(r"[.#]+", row) and len(row) == len(rows[0]) for row in rows
        ):
            raise ValueError(f"{char!r}: нужны 9 строк одной ширины из точек и решёток")
    return glyphs


def draw_glyph(pen, rows):
    # Один замкнутый контур по часовой стрелке на непрерывный ряд пикселей.
    left = len(rows[0]) * PX
    for index, row in enumerate(rows):
        top = ASCENT - index * PX
        for run in re.finditer(r"#+", row):
            x1, x2 = run.start() * PX, run.end() * PX
            left = min(left, x1)
            pen.moveTo((x1, top))
            pen.lineTo((x2, top))
            pen.lineTo((x2, top - PX))
            pen.lineTo((x1, top - PX))
            pen.closePath()
    width = len(rows[0]) * PX
    return width + PX, left if left < width else 0


def build():
    glyphs = read_glyphs(SOURCE)
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.ttGlyphPen import TTGlyphPen

    cmap = {ord(ch): f"uni{ord(ch):04X}" for ch in glyphs}
    missing = ["#####", *(["#...#"] * 5), "#####", ".....", "....."]
    outlines, metrics = {}, {}
    for name, rows in [(".notdef", missing), *zip(cmap.values(), glyphs.values())]:
        pen = TTGlyphPen(None)
        metrics[name] = draw_glyph(pen, rows)
        outlines[name] = pen.glyph()

    builder = FontBuilder(ASCENT - DESCENT, isTTF=True)
    builder.setupGlyphOrder(list(outlines))
    builder.setupCharacterMap(cmap)
    builder.setupGlyf(outlines)
    builder.setupHorizontalMetrics(metrics)
    builder.setupHorizontalHeader(ascent=ASCENT, descent=DESCENT, lineGap=0)
    builder.setupNameTable({
        "familyName": "Luch", "styleName": "Regular", "fullName": "Luch Regular",
        "uniqueFontIdentifier": "Luch-Regular-1.0", "psName": "Luch-Regular",
        "version": "Version 1.0",
    })
    builder.setupOS2(
        version=4,
        sTypoAscender=ASCENT, sTypoDescender=DESCENT, sTypoLineGap=0,
        usWinAscent=ASCENT, usWinDescent=-DESCENT,
        sxHeight=5 * PX, sCapHeight=ASCENT, fsSelection=0xC0,
    )
    builder.setupPost()
    builder.font.flavor = "woff2"
    builder.save(TARGET)


if __name__ == "__main__":
    build()
