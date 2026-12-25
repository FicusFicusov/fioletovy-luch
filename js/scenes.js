// Фоны: четыре Петербурга. Всё рисуется кодом один раз в холсты, оживает в animBack/animFront.
import { PAL, buildArt } from './art.js';
import { context2d } from './gfx.js';

const LOOK = {
  fortress: { sky: ['#0B0420', '#160A3A', '#2A1470', '#4A22A8', '#7A3BC8'], far: '#2C1674', mid: '#1C0D4C', dark: '#130838', lit: '#5B2BD0', win: '#F2B33D', stars: 1, water: '#1B0C4E' },
  bridge:   { sky: ['#0A041E', '#120734', '#20105A', '#33208A', '#4C38B8'], far: '#261772', mid: '#180C46', dark: '#100632', lit: '#4A34C0', win: '#F2B33D', stars: 1, water: '#150A44' },
  isaac:    { sky: ['#12041F', '#240A3E', '#451260', '#6E1C80', '#A03A98'], far: '#40145E', mid: '#260C44', dark: '#180730', lit: '#8A2C9C', win: '#FFE59A', stars: .6, water: '#260B48' },
  dawn:     { sky: ['#2A1470', '#5B2BB0', '#A048B8', '#E8709C', '#FFC48A'], far: '#7A3A9A', mid: '#4A2282', dark: '#2C1460', lit: '#E8709C', win: '#FFE59A', stars: 0, water: '#5A2C94' },
};
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + .5) / 16);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rng = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

function skyCanvas(W, H, hz, stops) {
  const c = mk(W, H), x = context2d(c), im = x.createImageData(W, H), col = stops.map(rgb), n = col.length - 1;
  for (let j = 0; j < H; j++) {
    const k = Math.min(.9999, Math.pow(Math.min(1, j / hz), 1.35)) * n, a = Math.floor(k), f = k - a;
    for (let i = 0; i < W; i++) { const p = col[a + (f > BAYER[(j & 3) * 4 + (i & 3)] ? 1 : 0)], o = (j * W + i) * 4; im.data[o] = p[0]; im.data[o + 1] = p[1]; im.data[o + 2] = p[2]; im.data[o + 3] = 255; }
  }
  x.putImageData(im, 0, 0);
  return c;
}

class Pen { // рисует сразу в город и в слой света
  constructor(W, H) { this.c = mk(W, H); this.x = context2d(this.c); this.g = mk(W, H); this.gx = context2d(this.g); }
  r(x, y, w, h, col) { this.x.fillStyle = col; this.x.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  e(x, y, w, h, col, a = 1) { this.gx.globalAlpha = a; this.gx.fillStyle = col; this.gx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); this.gx.globalAlpha = 1; }
  l(x, y, w, h, col, a = 1) { this.r(x, y, w, h, col); this.e(x, y, w, h, col, a); }
  dome(cx, y, r, h, col, lit, a = 0) { // купол: основание на y, вверх на h
    for (let j = 0; j < h; j++) { const w = Math.round(r * Math.sqrt(1 - Math.pow(j / h, 2.2))); this.r(cx - w, y - j - 1, w * 2 + 1, 1, col); if (lit) { this.r(cx - w, y - j - 1, Math.max(1, w * .35), 1, lit); if (a) this.e(cx - w, y - j - 1, Math.max(1, w * .5), 1, lit, a); } }
  }
  spire(cx, y, w, h, col, lit, a = .5) { for (let j = 0; j < h; j++) { const k = w * (1 - j / h) * .5; this.r(cx - k, y - j - 1, Math.max(1, k * 2), 1, col); this.r(cx - k, y - j - 1, Math.max(1, k * .9), 1, lit); this.e(cx - k, y - j - 1, Math.max(1, k * 1.2), 1, lit, a); } }
  windows(x, y, w, h, sx, sy, col, rand, p = .4, ww = 1, hh = 2) { for (let j = y; j < y + h; j += sy) for (let i = x; i < x + w; i += sx) if (rand() < p) this.l(i, j, ww, hh, col, .7); }
}

// Дальний берег: ряд домов
function row(p, W, hz, L, rand, h0, h1, col, winP) {
  let x = -4;
  while (x < W) {
    const w = 16 + rand() * 22 | 0, h = h0 + rand() * (h1 - h0) | 0;
    p.r(x, hz - h, w, h, col); p.r(x, hz - h, w, 1, L.lit); p.r(x + 2, hz - h - 2, w - 4, 2, col);
    if (rand() < .6) p.r(x + 3 + rand() * (w - 7), hz - h - 5, 2, 4, col); // труба
    p.windows(x + 3, hz - h + 4, w - 5, h - 6, 4, 5, L.win, rand, winP);
    x += w;
  }
}
function angel(p, cx, y, col, lit) { // ангел с крестом на шпиле
  p.l(cx, y - 11, 1, 11, lit, .9); p.l(cx - 2, y - 9, 5, 1, lit, .9);
  p.r(cx - 1, y - 6, 3, 5, col); p.l(cx + 2, y - 7, 4, 1, lit); p.l(cx + 3, y - 6, 3, 1, lit); p.l(cx - 3, y - 5, 2, 1, lit); p.l(cx, y - 7, 2, 2, lit);
}
function fortress(p, cx, hz, k, L, rand, W, small) {
  const g = PAL.gold, gl = PAL.goldL, gd = PAL.goldD, s = (v) => Math.max(1, Math.round(v * k));
  const wall = s(15), y0 = hz - wall, spireH = s(74);
  if (!small) { // деревья и дома за стеной
    for (let i = 0; i < W; i += 5) { const h = 4 + rand() * 7; p.r(i, y0 - h, 6, h + 2, L.mid); }
    p.r(cx - s(98), y0 - s(12), s(34), s(12), L.mid); p.r(cx - s(98), y0 - s(12), s(34), 1, L.lit); p.windows(cx - s(94), y0 - s(8), s(26), 5, 5, 4, L.win, rand, .5);
    p.r(cx + s(50), y0 - s(10), s(44), s(10), L.mid); p.r(cx + s(50), y0 - s(10), s(44), 1, L.lit); p.windows(cx + s(54), y0 - s(6), s(36), 4, 5, 4, L.win, rand, .5);
  }
  // собор: неф и восточный барабан
  p.r(cx - s(48), y0 - s(20), s(50), s(20), '#8A5A7A'); p.r(cx - s(50), y0 - s(23), s(54), s(3), L.dark); p.r(cx - s(48), y0 - s(20), s(50), 1, '#D79A8A');
  for (let i = 0; i < 6; i++) { p.l(cx - s(44) + s(7.6) * i, y0 - s(15), Math.max(1, s(2.4)), s(9), L.win, .8); p.r(cx - s(47) + s(7.6) * i, y0 - s(20), 1, s(20), '#D79A8A'); }
  p.r(cx - s(38), y0 - s(33), s(12), s(11), '#8A5A7A'); p.r(cx - s(38), y0 - s(33), 2, s(11), '#D79A8A'); p.l(cx - s(33), y0 - s(31), s(2), s(6), L.win, .7);
  p.dome(cx - s(32), y0 - s(33), s(6.5), s(8), L.dark, L.lit); p.r(cx - s(33), y0 - s(45), s(2.5), s(5), '#8A5A7A'); p.spire(cx - s(32), y0 - s(45), 3, s(9), gd, g);
  // колокольня: три яруса, купол, барабанчик, шпиль
  const tier = (w, y, h) => { p.r(cx - s(w / 2), y0 - s(y + h), s(w), s(h), '#9A6480'); p.r(cx - s(w / 2), y0 - s(y + h), Math.max(1, s(2)), s(h), '#F0B49A'); p.r(cx + s(w / 2) - s(3), y0 - s(y + h), s(3), s(h), '#5A3466'); p.r(cx - s(w / 2) - 1, y0 - s(y + h), s(w) + 2, Math.max(1, s(1.4)), '#F0B49A'); };
  tier(26, 0, 24); tier(21, 24, 16); tier(16, 40, 14);
  p.l(cx - s(2), y0 - s(18), s(4), s(12), L.win, .9); p.l(cx - s(1.5), y0 - s(37), s(3.4), s(8), L.win, .9); p.dome(cx, y0 - s(43), s(4), s(8), PAL.ink, null);
  p.l(cx - s(2.6), y0 - s(52), s(5), s(5), gl, .9); p.r(cx, y0 - s(51), 1, s(3), PAL.ink); // часы
  p.dome(cx, y0 - s(54), s(8), s(8), '#7A4A20', g, .5); p.r(cx - s(3), y0 - s(68), s(6), s(7), '#9A6480'); p.l(cx - 1, y0 - s(67), Math.max(1, s(2)), s(4), L.win, .9);
  p.dome(cx, y0 - s(68), s(4), s(4), gd, g, .5); p.spire(cx, y0 - s(71), Math.max(3, s(6)), spireH, gd, g, .75);
  const tip = y0 - s(71) - spireH; if (k > .55) angel(p, cx, tip + 1, g, gl); else p.l(cx, tip - 3, 1, 4, gl);
  // бастионы
  if (!small) {
    p.r(0, y0, W, wall, '#4A2368'); p.r(0, y0, W, 1, '#B0688A'); p.r(0, y0 + 1, W, 1, '#7A3E74');
    for (let i = 0; i < W; i += 11) for (let j = 0; j < 3; j++) p.r(i + (j & 1) * 5, y0 + 4 + j * 4, 6, 1, '#3A1A58');
    for (const bx of [cx - s(120), cx - s(12), cx + s(78), cx + s(170)]) { p.r(bx, y0 - 3, s(34), wall + 3, '#5C2E76'); p.r(bx, y0 - 3, s(34), 1, '#D08A94'); p.r(bx, y0 - 3, 1, wall + 3, '#D08A94'); p.r(bx + s(34) - 3, y0 - 2, 3, wall + 2, '#3A1A58'); p.r(bx + s(15), y0 + 4, 4, 5, PAL.ink); p.e(bx + 2, y0 - 2, s(30), 2, '#D08A94', .25); }
    p.r(cx + s(94), y0 - 9, 6, 7, '#5C2E76'); p.dome(cx + s(97), y0 - 9, 4, 4, L.dark, L.lit); // караульная башенка
    p.r(cx - s(118), y0 - 24, 1, 21, PAL.grey); p.l(cx - s(118) + 1, y0 - 24, 9, 5, PAL.pink, .3); // флагшток
    p.r(0, hz - 2, W, 2, L.dark);
  }
  return { x: cx, y: tip };
}

function lamp(p, x, G) {
  p.r(x, G - 44, 2, 40, PAL.ink); p.r(x + 1, G - 44, 1, 40, PAL.violet); p.r(x - 2, G - 6, 6, 6, PAL.ink); p.r(x - 1, G - 8, 4, 2, PAL.violet); p.r(x - 1, G - 30, 4, 1, PAL.violet);
  p.r(x - 6, G - 45, 14, 1, PAL.ink); p.r(x - 6, G - 44, 1, 2, PAL.ink); p.r(x + 7, G - 44, 1, 2, PAL.ink);
  for (const dx of [-8, 5]) { p.l(x + dx, G - 50, 5, 5, PAL.goldL); p.l(x + dx + 1, G - 51, 3, 7, PAL.goldL); p.r(x + dx + 1, G - 49, 2, 2, '#FFFFFF'); }
}
function groundLayer(W, H, G, look) {
  const p = new Pen(W, H), warm = look === 'dawn';
  const a = warm ? '#8A4A9A' : '#4A2E8E', b = warm ? '#6A3486' : '#33206E', d = warm ? '#4A2270' : '#22124E', hi = warm ? '#F0A0B8' : '#8A66DC';
  // чугунная ограда за спиной героя
  for (let i = -4; i < W; i += 26) {
    p.r(i, G - 14, 4, 14, b); p.r(i, G - 14, 1, 14, a); p.r(i - 1, G - 15, 6, 1, a);
    p.r(i + 4, G - 12, 22, 1, PAL.ink); p.r(i + 4, G - 3, 22, 1, PAL.ink);
    for (let k = 6; k < 24; k += 4) p.r(i + k, G - 11, 1, 8, PAL.ink);
    p.r(i + 12, G - 9, 5, 1, PAL.ink); p.r(i + 12, G - 6, 5, 1, PAL.ink); p.r(i + 14, G - 8, 1, 3, PAL.purple);
  }
  p.r(0, G, W, H - G, b); p.r(0, G, W, 1, hi); p.r(0, G + 1, W, 3, a); p.r(0, G + 4, W, 1, d);
  for (let j = 0, y = G + 5; y < H; j++, y += 9) { p.r(0, y + 8, W, 1, d); for (let i = (j & 1) * 16 - 8; i < W; i += 32) { p.r(i, y, 1, 8, d); p.r(i + 1, y, 30, 1, a); } }
  const rand = rng(7); for (let i = 0; i < W * .8; i++) p.r(rand() * W, G + 1 + rand() * (H - G), 1, 1, rand() < .5 ? d : hi);
  const step = W < 260 ? W * .78 : 150; for (let x = W < 260 ? W * .11 : 46; x < W - 6; x += step) lamp(p, Math.round(x), G);
  return p;
}

let art = null;
export function buildScene(id, W, H, GROUND) {
  art = art || buildArt();
  const L = LOOK[id] || LOOK.fortress, hz = GROUND - 30, wide = W >= 260, rand = rng(id.length * 977 + 13);
  const k = Math.max(.72, Math.min(1.5, (hz - 40) / 215)) * (wide ? 1.12 : 1), p = new Pen(W, H);
  const sky = skyCanvas(W, H, hz, L.sky), sx = context2d(sky);
  const stars = [];
  for (let i = 0; i < W * H / 900 * L.stars; i++) stars.push([rand() * W | 0, rand() * hz * .75 | 0, rand() * 6.28, rand() < .15]);
  // длинные плоские облака
  for (let i = 0; i < (id === 'dawn' ? 11 : 6); i++) { const y = hz * (.25 + rand() * .55) | 0, x = rand() * W | 0, w = 30 + rand() * 80 | 0; for (let j = 0; j < 4; j++) { sx.globalAlpha = id === 'dawn' ? .5 : .28; sx.fillStyle = id === 'dawn' ? ['#FFD9A8', '#FF9FB0', '#D86AB0', '#A048B8'][j] : L.lit; sx.fillRect(x + j * 5 - (rand() * 10 | 0), y + j, w - j * 9, 1); } }
  sx.globalAlpha = 1;
  let spire = { x: W * .5, y: hz * .3 }, extra = {};

  if (id === 'fortress' || id === 'dawn') {
    if (id === 'dawn') { // Лахта-центр и солнце
      const lx = Math.round(W * .12); for (let j = 0; j < 86 * k; j++) { const w = 7 * k * Math.pow(1 - j / (88 * k), .7); p.r(lx - w / 2, hz - 14 - j, Math.max(1, w), 1, L.far); p.r(lx - w / 2, hz - 14 - j, 1, 1, '#FFC48A'); }
      const X = Math.round(W * .84), R = Math.round(15 * k); for (let j = -R; j <= R; j++) { const w = Math.sqrt(R * R - j * j) | 0; if ((j + R) % 6 < 5 || j < 0) { sx.fillStyle = j < 0 ? '#FFF0B8' : '#FFC48A'; sx.fillRect(X - w, hz - 34 + j, w * 2 + 1, 1); p.e(X - w, hz - 34 + j, w * 2 + 1, 1, '#FFC48A', .5); } }
    }
    row(p, W, hz - 12, L, rand, 5, 14, L.far, .12);
    spire = fortress(p, Math.round(W * (wide ? .6 : .52)), hz, k, L, rand, W, false);
  } else if (id === 'bridge') {
    row(p, W, hz, L, rand, 10, 22, L.far, .3);
    const cx = Math.round(W * .5); spire = fortress(p, cx, hz - 4, k * .5, L, rand, W, true); p.r(0, hz - 6, W, 6, L.far); p.r(0, hz - 6, W, 1, L.lit);
    // Ростральная колонна
    const rx = Math.round(W * (wide ? .11 : .1)), top = hz - Math.round(96 * k), c0 = '#A03A5A', c1 = '#E0708A', c2 = '#5E1E48';
    p.r(rx - 10, hz - 12, 21, 14, '#5A3A8A'); p.r(rx - 10, hz - 12, 21, 1, L.lit); p.r(rx - 5, top + 10, 11, hz - 12 - top - 10, c0); p.r(rx - 5, top + 10, 2, hz - 22 - top, c1); p.r(rx + 3, top + 10, 3, hz - 22 - top, c2);
    p.r(rx - 7, top + 7, 15, 3, c1); p.r(rx - 4, top + 1, 9, 6, c0); p.r(rx - 6, top - 1, 13, 2, c1);
    for (let i = 0; i < 4; i++) { const y = top + 22 + i * Math.round(17 * k); for (const d of [-1, 1]) { p.r(rx + (d < 0 ? -12 : 6), y, 7, 3, '#8E7AC8'); p.r(rx + (d < 0 ? -14 : 12), y - 2, 3, 2, '#8E7AC8'); p.r(rx + (d < 0 ? -10 : 6), y + 3, 4, 2, '#4A3A8A'); } }
    extra.flame = { x: rx, y: top - 1 };
    extra.bridge = { gap: Math.round(W * (wide ? .17 : .2)), cx };
  } else {
    row(p, W, hz, L, rand, 14, 26, L.far, .35);
    // Исаакиевский собор
    const cx = Math.round(W * (wide ? .36 : .38)), s = (v) => (v < 0 ? -1 : 1) * Math.max(1, Math.round(Math.abs(v) * k)), st = '#6A3A7E', sl = '#C07AA8', sd = '#3E1A56', y = hz;
    p.r(cx - s(46), y - s(34), s(92), s(34), st); p.r(cx - s(48), y - s(36), s(96), s(3), sl); p.r(cx + s(30), y - s(33), s(16), s(33), sd);
    for (let i = 0; i < 8; i++) { const X = cx - s(26) + i * s(7); p.r(X, y - s(28), s(3), s(26), sl); p.r(X + s(2), y - s(28), 1, s(26), st); p.e(X, y - s(28), 1, s(26), sl, .25); } // портик
    for (let j = 0; j < s(10); j++) { const w = s(31) * (1 - j / s(10)); p.r(cx - w, y - s(36) - j, w * 2, 1, j ? st : sl); } p.l(cx - s(3), y - s(42), s(6), s(3), PAL.gold, .5);
    p.windows(cx - s(42), y - s(24), s(14), s(18), 6, 8, L.win, rand, .8, 2, 4); p.windows(cx + s(32), y - s(24), s(12), s(18), 6, 8, L.win, rand, .8, 2, 4);
    for (const d of [-38, 38]) { p.r(cx + s(d) - s(5), y - s(50), s(10), s(14), st); p.r(cx + s(d) - s(5), y - s(50), 1, s(14), sl); p.l(cx + s(d) - 1, y - s(47), s(3), s(8), L.win, .7); p.dome(cx + s(d), y - s(50), s(6), s(7), PAL.goldD, PAL.gold, .5); p.spire(cx + s(d), y - s(57), 2, s(6), PAL.gold, PAL.goldL); }
    p.r(cx - s(20), y - s(70), s(40), s(26), st); p.r(cx - s(22), y - s(48), s(44), s(3), sl); p.r(cx - s(22), y - s(72), s(44), s(3), sl);
    for (let i = 0; i < 9; i++) { p.r(cx - s(19) + s(4.6) * i, y - s(69), Math.max(1, s(1.6)), s(21), sl); if (i < 8) p.r(cx - s(17) + s(4.6) * i, y - s(66), Math.max(1, s(1.6)), s(16), sd); }
    p.r(cx - s(18), y - s(80), s(36), s(9), st); p.windows(cx - s(15), y - s(78), s(31), 5, 5, 6, L.win, rand, 1, 2, 4);
    p.dome(cx, y - s(80), s(19), s(26), PAL.goldD, PAL.gold, .6); for (let j = 0; j < s(22); j += 1) { const w = s(19) * Math.sqrt(1 - Math.pow(j / s(26), 2.2)); for (const q of [-.35, .15, .6]) p.r(cx + w * q, y - s(80) - j, 1, 1, j % 2 ? PAL.gold : '#6A3A20'); }
    p.r(cx - s(4), y - s(116), s(8), s(11), PAL.goldD); p.r(cx - s(4), y - s(116), s(3), s(11), PAL.gold); p.l(cx - 1, y - s(113), s(2), s(6), PAL.goldL); p.dome(cx, y - s(116), s(5), s(5), PAL.goldD, PAL.gold, .6); p.l(cx, y - s(132), 1, s(11), PAL.goldL); p.l(cx - 2, y - s(128), 5, 1, PAL.goldL);
    spire = { x: cx, y: y - s(132) };
    // Адмиралтейство со шпилем и корабликом
    const ax = Math.round(W * (wide ? .78 : .86)); p.r(ax - s(44), y - s(20), s(90), s(20), '#7A3E74'); p.r(ax - s(44), y - s(20), s(90), 1, '#E0A088'); p.windows(ax - s(41), y - s(15), s(84), s(12), 6, 7, L.win, rand, .6, 2, 3);
    p.r(ax - s(12), y - s(38), s(24), s(38), '#8A4A7E'); p.r(ax - s(12), y - s(38), 2, s(38), '#E0A088'); p.r(ax - s(13), y - s(39), s(26), 2, '#E0A088'); p.dome(ax, y, s(5), s(16), PAL.ink, null);
    p.r(ax - s(8), y - s(54), s(16), s(15), '#8A4A7E'); for (let i = 0; i < 5; i++) p.r(ax - s(8) + i * s(3.7), y - s(54), 1, s(15), '#E0A088'); p.r(ax - s(9), y - s(56), s(18), 2, '#E0A088');
    p.dome(ax, y - s(56), s(7), s(8), PAL.goldD, PAL.gold, .5); p.r(ax - s(2), y - s(68), s(4), s(5), '#8A4A7E'); p.spire(ax, y - s(67), Math.max(3, s(5)), s(52), PAL.goldD, PAL.gold, .7); const ty = y - s(119); p.l(ax - 3, ty - 2, 7, 1, PAL.goldL); p.l(ax - 1, ty - 5, 1, 3, PAL.goldL); p.l(ax + 1, ty - 6, 1, 4, PAL.goldL); p.l(ax - 2, ty - 4, 4, 1, PAL.goldL);
    if (wide) { // Медный всадник
      const m = Math.round(W * .1), v = '#1A0A34', e = L.lit; for (let j = 0; j < 12; j++) p.r(m - 16 + j * .6, hz - j, 34 - j * 1.6, 1, j > 10 ? e : v);
      p.r(m - 7, hz - 22, 14, 5, v); p.r(m - 7, hz - 18, 2, 7, v); p.r(m - 3, hz - 18, 2, 7, v); p.r(m + 5, hz - 26, 4, 7, v); p.r(m + 8, hz - 28, 5, 3, v); p.r(m + 7, hz - 20, 5, 2, v); p.r(m + 11, hz - 21, 2, 3, v); p.r(m - 1, hz - 30, 4, 8, v); p.r(m, hz - 33, 3, 3, v); p.r(m + 3, hz - 29, 6, 1, v); p.r(m - 10, hz - 22, 3, 8, v); p.r(m - 1, hz - 30, 1, 7, e); p.r(m - 7, hz - 22, 12, 1, e);
    }
  }
  const gr = groundLayer(W, H, GROUND, id), waterBottom = GROUND - 1;
  // вода — подложка в слое неба, отражение рисует view
  sx.fillStyle = L.water; sx.fillRect(0, hz, W, H - hz);

  const scene = {
    id, W, H, sky, city: p.c, cityGlow: p.g, ground: gr.c, groundGlow: gr.g, horizonY: hz, waterBottom, spire, look: L,
    animBack(ctx, glow, a) {
      const pulse = a.beat === undefined ? 0 : 1 - (a.beat - Math.floor(a.beat));
      for (const [x, y, ph, big] of stars) { const v = Math.sin(a.t * 1.7 + ph); if (v < -.5) continue; ctx.fillStyle = v > .5 ? PAL.lilac : PAL.purple; ctx.fillRect(x, y, 1, 1); if (big && v > .3) { ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3); if (glow) { glow.fillStyle = PAL.uv; glow.fillRect(x, y, 1, 1); } } }
      // прожекторы от шпиля в небо, качаются с песней
      if (id !== 'dawn') { ctx.globalAlpha = .1 + pulse * .07; ctx.fillStyle = L.lit; for (const [bx, ph] of [[.2, 0], [.8, 2.4]]) { const an = Math.sin(a.t * .35 + ph) * .5, x0 = W * bx; for (let y = hz; y > 0; y -= 2) { const d = hz - y, w = 2 + d * .1; ctx.fillRect(Math.round(x0 + Math.tan(an) * d - w / 2), y, Math.round(w), 2); } } ctx.globalAlpha = 1; }
    },
    animFront(ctx, glow, a) {
      if (extra.flame) { // огонь на Ростральной колонне
        const { x, y } = extra.flame, n = 9 + (a.level ? a.level.bass * 6 : 2); for (let i = 0; i < n; i++) { const w = Math.max(1, Math.round((1 - i / n) * 9 + Math.sin(a.t * 13 + i) * 1.5)), c = i < n * .3 ? PAL.goldL : i < n * .65 ? PAL.gold : PAL.redL, X = Math.round(x - w / 2 + Math.sin(a.t * 9 + i * .7) * i * .22); ctx.fillStyle = c; ctx.fillRect(X, y - i, w, 1); if (glow) { glow.fillStyle = c; glow.fillRect(X, y - i, w, 1); } }
      }
      if (extra.bridge) { // крылья Дворцового моста поднимаются первые три такта сцены
        const { gap, cx } = extra.bridge, k0 = Math.max(0, Math.min(1, ((a.bar === undefined ? 99 : a.bar) - 22) / 3)), e = k0 * k0 * (3 - 2 * k0), an = e * .82, len = gap * .98;
        for (const d of [-1, 1]) {
          const px = cx + d * gap, py = hz - 7;
          ctx.fillStyle = '#2E1A6E'; ctx.fillRect(d < 0 ? 0 : px, py, d < 0 ? px : W - px, 5); ctx.fillStyle = '#7A58DC'; ctx.fillRect(d < 0 ? 0 : px, py, d < 0 ? px : W - px, 1);
          ctx.fillStyle = '#231258'; ctx.fillRect(px - 6, py + 2, 13, 12); ctx.fillStyle = '#7A58DC'; ctx.fillRect(px - 7, py + 1, 15, 1);
          for (let i = 24; i < W; i += 30) { const X = px + d * i; if (X < 0 || X > W) break; ctx.fillStyle = '#231258'; ctx.fillRect(X - 3, py + 5, 7, 8); ctx.fillStyle = PAL.goldL; ctx.fillRect(X, py - 5, 1, 2); if (glow) { glow.fillStyle = PAL.gold; glow.fillRect(X, py - 5, 1, 2); } ctx.fillStyle = '#2E1A6E'; ctx.fillRect(X, py - 3, 1, 3); }
          for (let i = 0; i <= len; i++) { const X = Math.round(px - d * Math.cos(an) * i), Y = Math.round(py - Math.sin(an) * i), th = 10 - Math.round(i / len * 5); ctx.fillStyle = i % 7 === 0 ? '#8A6AF0' : '#5236B8'; ctx.fillRect(X, Y, 2, th); ctx.fillStyle = '#2A1768'; ctx.fillRect(X, Y + th - 2, 2, 2); ctx.fillStyle = PAL.lilac; ctx.fillRect(X, Y, 2, 1); if (glow) { glow.fillStyle = PAL.violet; glow.fillRect(X, Y, 2, 2); } if (i % 9 === 4) { ctx.fillStyle = PAL.goldL; ctx.fillRect(X, Y - 2, 1, 1); if (glow) { glow.fillStyle = PAL.gold; glow.fillRect(X, Y - 2, 1, 1); } } }
        }
      }
      // маячок ангела на шпиле
      const s = scene.spire; if (glow && a.beat !== undefined && a.beat % 1 < .5) { glow.fillStyle = PAL.goldL; glow.fillRect(s.x - 1, s.y - 6, 3, 3); }
    },
  };
  return scene;
}
