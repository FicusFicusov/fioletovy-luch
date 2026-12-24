# Собирает js/glyphs.js из рисунка букв tools/glyphs.txt
import pathlib, sys, json
root = pathlib.Path(__file__).resolve().parent.parent
blocks = (root / 'tools/glyphs.txt').read_text('utf8').strip().split('\n\n')
G = {}
for b in blocks:
    head, *rows = b.split('\n')
    names = head.split(' ')
    rows = [r.split(' ') for r in rows]
    for i, ch in enumerate(names):
        cells = [r[i] for r in rows if len(r) == len(names) or sys.exit(f'строка {r} в блоке {head}')]
        w = {len(c) for c in cells}
        if len(w) != 1: sys.exit(f'разная ширина у {ch}: {cells}')
        w = w.pop(); cells += ['.' * w] * (9 - len(cells)); G[ch] = cells
for lat, cyr in zip('ABCEHKMOPTXaceopxy', 'АВСЕНКМОРТХасеорху'): G[lat] = G[cyr]
G[' '] = ['...'] * 9; G['\u00a0'] = ['...'] * 9; G['\u2009'] = ['.'] * 9; G['\u202f'] = ['.'] * 9
out = '// Собрано из tools/glyphs.txt командой python3 tools/pack-glyphs.py\nexport const GLYPHS = {\n'
out += ''.join(f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v)},\n' for k, v in G.items()) + '};\n'
(root / 'js/glyphs.js').write_text(out, 'utf8'); print(len(G), 'символов')
