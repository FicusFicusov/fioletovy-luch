// Палитра и вся пиксельная графика: герои, враги, фарфоровые боссы, предметы.
import { context2d } from './gfx.js';

export const PAL = {
  ink: '#0B0420', night: '#160A3A', indigo: '#24115C', violet: '#3A1A8C', purple: '#5B2BD0',
  uv: '#7B3FF2', orchid: '#A56BFF', lilac: '#CDB0FF', paper: '#F3EAFF',
  pinkD: '#8A1266', pink: '#FF2E9A', pinkL: '#FF8AC9',
  goldD: '#8F5A1E', gold: '#F2B33D', goldL: '#FFE59A',
  cobalt: '#2438C4', cobaltD: '#17207A', cyan: '#59D8F2',
  skin: '#F2BC98', skinD: '#C07A80', lips: '#C22A55',
  blond: '#FFE08A', blondD: '#D0924C', red: '#E2503A', redD: '#9A2A3E', redL: '#FF9060',
  hair: '#35245C', hairL: '#5E459A', tee: '#33264F', teeD: '#241A3C', grey: '#7C6FA0', greyD: '#4A3F66',
  denim: '#5578EE', denimD: '#3448A8', wood: '#B4623A', woodD: '#74362E', steel: '#B9B4DC', green: '#4FB477',
};

// В сложной партии вертикальный ствол держим сбоку. При победе поза общая.
export const gunOffset = (aim, side = 0) => side && !aim ? 6 * side : 5 * Math.max(-1, Math.min(1, aim / .25));
// От точки выстрела до среза ствола с учётом отдачи.
export const muzzleOffsetY = (h, beat, aim = 0) => heroBob(h.state, h.runPhase, beat) + 1 - 9 * Math.cos(aim);

function heroBob(state, runPhase, beat) {
  if (state === 'run') return Math.floor(runPhase || 0) & 1;
  return beat - Math.floor(beat) < .3 ? 1 : 0;
}

// Буква в рисунке → цвет палитры
const KEY = {
  K: 'ink', k: 'tee', j: 'teeD', g: 'grey', G: 'greyD', s: 'skin', S: 'skinD', p: 'lips',
  b: 'blond', B: 'blondD', r: 'red', R: 'redD', o: 'redL', h: 'hair', H: 'hairL',
  w: 'paper', l: 'lilac', v: 'orchid', u: 'uv', U: 'violet', n: 'night', N: 'indigo',
  d: 'denim', D: 'denimD', c: 'cobalt', C: 'cobaltD', y: 'gold', Y: 'goldL', x: 'goldD',
  P: 'pink', q: 'pinkL', Q: 'pinkD', t: 'wood', T: 'woodD', e: 'steel', z: 'cyan', m: 'green',
};
const EMIT = new Set(['P', 'q', 'Y', 'z']);

const HEADS = {
  speed: `
...BbbbbB...
..BbbbbbbbB.
.BbbYYbbbbbB
.BbYbbbssbbB
.BbbbssssssB
.BbbsKssKssB
.BbbsKssKss.
.BbbssssssS.
.BbbBsspps..
.BbbB.sssS..
BbbbB.SS....
BbbB........
BbB.........`,
  rhythm: `
...HhhhhH...
..hhHHhhhhh.
.hhHHhhhhhhh
.hhHhhhshhhh
.hhhshhsshhh
.hhlllslllh.
.SslKlslKl..
..slllslll..
..sssssssS..
..Sssssss...
...SssssS...
....SSS.....
............`,
  reach: `
...rRrrRr...
..orrorrorR.
.rRrorrRrrrR
rorrRrrorrRr
RrrRrsssrorR
rorrssssssrr
RrrsKssKssRr
rorsKssKssr.
.rRssssssSR.
.Rr.ssppS...
....sssS....
....SSS.....
............`,
};
const TORSOS = {
  speed: `
...wwwwww...
..swwwwwws..
..swwwwwls..
..Sswwwwls..
...lwwwwl...
...lwwwwl...
...DdddDd...`,
  rhythm: `
...kkkkkk...
..kkkkkkkk..
..skllllks..
..Skklkkks..
..Gkkkkkjs..
...kkkkjj...
...jkkkjj...`,
  reach: `
...skkkks...
..sskkkkss..
..Sskkkkjs..
..SGkkkkjs..
..s.kkkjjS..
....kkkj....
...jkkkkj...`,
};
const LEGS = {
  idle: `
...PPPPPP...
...PPPPPP...
...PPQPPP...
...PP.PPP...
...PP..PP...
...PP..PP...
...WW..WW...
...WWW.WWW..`,
  run0: `
...PPPPPP...
...PPPPPP...
..QQPPPPPP..
.QQQ...PPPP.
.QQQ....PPP.
WQQ......PP.
WW.......PWW
W........WWW`,
  run1: `
...PPPPPP...
...PPPPPP...
...QQPPPP...
...QQPPPP...
..QQQ.PP....
.WQQ..PP....
.WW...PP....
......WWW...`,
  run2: `
...PPPPPP...
...PPPPPP...
..PPQQQQQQ..
.PPP...QQQQ.
.PPP....QQQ.
WPP......QQ.
WW.......QWW
W........WWW`,
  run3: `
...PPPPPP...
...PPPPPP...
...PPQQQP...
...PPQQQP...
..PPP.QQ....
.WPP..QQ....
.WW...QQ....
......WWW...`,
  jump: `
...PPPPPP...
..PPPPPPPP..
..QQPPPPPP..
.QQQ..PPP...
.QQ...PPP...
.WW....WWW..
.W..........
............`,
};
const PANTS = { speed: ['denim', 'denimD', 'paper'], rhythm: ['denimD', 'cobaltD', 'steel'], reach: ['greyD', 'tee', 'pinkL'] };

const SPRITES = {
  saucer: [`
.......QQQQQQQQ.......
.....QQqqqqqqqqQQ.....
....QqwqKqqqqKqqqQ....
....QqqqKqqqqKqqqQ....
..yyyyyyyyyyyyyyyyyy..
.wwwcwwwcwwwcwwwcwwww.
wwwcwwwcwwwcwwwcwwwcww
.lcllllcllllcllllclll.
...llPPllllwwllllPPl..
.....vUUUUPPUUUUv.....`, `
.......QQQQQQQQ.......
.....QQqqqqqqqqQQ.....
....QqwqKqqqqKqqqQ....
....QqqqKqqqqKqqqQ....
..yyyyyyyyyyyyyyyyyy..
.wwwcwwwcwwwcwwwcwwww.
wwwcwwwcwwwcwwwcwwwcww
.lcllllcllllcllllclll.
...llwwllllPPllllwwl..
.....vUPPUUUUUPPv.....`],
  gull: [`
..gl.........lg.....
..llw.......wll.....
...lwww...wwwl......
....lwwwwwwww.zzzz..
.....wwwwwwwwzwwwwz.
.l..lwwwwwwwwzwwPwzy
.lllwwwwwwwwwzwwwwzyy
..lllwwwwwww..zzzz..
.....llllll.........
.......y..y.........`, `
....................
....................
..............zzzz..
.gllwwwwwwwwwzwwwwz.
..llwwwwwwwwwzwwPwzy
.lllwwwwwwwwwzwwwwzyy
..lllwwwwwww..zzzz..
.....llllll.........
.......y..y.........
....................`, `
....................
....................
..............zzzz..
.....wwwwwwwwzwwwwz.
.l..wwwwwwwwwzwwPwzy
.lllwlwwwwlwwzwwwwzyy
..llwl...wwl..zzzz..
...lwl...lwl........
...gl.....lg........
....................`],
  comet: [`
....QQQQ....
..QQPPPPQ...
.QPPqqqPPQ..
.QPqwwwqPPQ.
QPPqwwwwqPQ.
QPqqwwwwqPQ.
QPPqwwwqqPQ.
.QPPqqqqPQ..
.QQPPPPPQQ..
...QQQQQ....`, `
...QQQQQ....
.QQPPPPPQ...
.QPPqqqPPQ..
QPPqwwwqPQ..
QPqwwwwqPPQ.
QPqwwwwqqPQ.
QPPqqwwqPPQ.
.QPPqqqPPQ..
..QPPPPPQ...
...QQQQ.....`],
  mini: [`
....q...q.......
...q...q........
.yyyyyyyyyyy....
.wqqqqqqqqqwwww.
.wwcwwcwwcwl..w.
.wcwwcwwcwwl..w.
.wwPPwwPPwwlww..
..wwcwwcwwl.....
...wwwwwwl......
.yyyyyyyyyyyy...
..lllllllllll...`, `
.....q...q......
....q...q.......
.yyyyyyyyyyy....
.wqqqqqqqqqwwww.
.wwcwwcwwcwl..w.
.wcwwcwwcwwl..w.
.wwPPwwPPwwlww..
..wwcwwcwwl.....
...wwwwwwl......
.yyyyyyyyyyyy...
..lllllllllll...`],
  heart: [`
.PP...PP.
PqqP.PPPP
PqPPPPPPP
PPPPPPPPP
.PPPPPPP.
..PPPPP..
...PPP...
....P....`],
  heartOff: [`
.UU...UU.
U..U.U..U
U...U...U
U.......U
.U.....U.
..U...U..
...U.U...
....U....`],
  starIcon: [`
....v....
....v....
v..vwv..v
.vvwwwvv.
..vwwwv..
.vwwwwwv.
.vwv.vwv.
vv.....vv
v.......v`],
  shawarma: [`
....mtmr....
...mrtYmtm..
..trmtrtmrt.
..tYYYYYYYt.
..yYYyYYyYy.
..wwwwwwwww.
...wlwwwlw..
...wwwPwww..
...wlwwwlw..
....wwwww...
....wlwlw...
.....www....
.....lwl....`],
  umbrella: [`
......w.......
....uuwvv.....
..uuuuvvvvu...
.uuuuvvvvvuuu.
uuuuuvvvvvuuuu
u.uu..vv..uu.u
......w.......
......w.......
......w.......
......w.......
...w..w.......
...wwww.......`],
  shells: [`
.PP..PP..PP.
PqPPPqPPPqPP
PqPPPqPPPqPP
PqPPPqPPPqPP
PPPPPPPPPPPP
PqPPPqPPPqPP
yYyyyYyyyYyy
yYyyyYyyyYyy
xyyxxyyxxyyx`],
  fish: [`
.....eeeeee......
e..eezzzzzzee....
eeezzeezzeezzee..
.eezwwwwwwwwzKze.
eee.wwwwwwwwwwwe.
e...eewwwwwwee...
......eeeee......`],
  chute: [`
.....llwwll.....
...uulwwwwluu...
.uuuulwwwwluuuu.
uuuuulwwwwluuuuu
u..uu.lwwl.uu..u
.l...l....l...l.
..l...l..l...l..
...l..l..l..l...
....l..ll..l....
.....l.ll.l.....
......llll......`],
  shard: [`
ww.
wcw
.wl`, `
.w.
wwc
..l`, `
wy
cw
.l`, `
wwl
.c.`],
};

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const rows = (s) => s.replace(/^\n/, '').split('\n');

function bakeRows(list, map = KEY, only = null) {
  const h = list.length, w = Math.max(...list.map((r) => r.length));
  const c = mk(w, h), x = context2d(c);
  list.forEach((r, y) => { for (let i = 0; i < r.length; i++) {
    const ch = r[i];
    if (ch === '.' || ch === ' ' || (only && !only.has(ch))) continue;
    x.fillStyle = PAL[map[ch]] || '#f0f'; x.fillRect(i, y, 1, 1);
  } });
  return c;
}
function silhouette(src, color) {
  const c = mk(src.width, src.height), x = context2d(c);
  x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  return c;
}
// Тёмная обводка в один пиксель: фигуры читаются на любом фоне
function outline(src, color = PAL.ink) {
  const c = mk(src.width + 2, src.height + 2), x = context2d(c), s = silhouette(src, color);
  for (const [dx, dy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) x.drawImage(s, dx, dy);
  x.drawImage(src, 1, 1);
  return c;
}

// ——— Фарфор: белый корпус, кобальтовая сетка, золото в узлах ———
function porcelain(w, h, inside, { net = 8, rim = [], glow = null, bend = 0.5 } = {}) {
  const c = mk(w, h), x = context2d(c), g = mk(w, h), gx = context2d(g);
  const put = (X, i, j, col) => { X.fillStyle = col; X.fillRect(i, j, 1, 1); };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const part = inside(i, j);
    if (!part) continue;
    if (typeof part === 'string') { put(x, i, j, PAL[part]); if (part === 'pink' || part === 'pinkL') put(gx, i, j, PAL[part]); continue; }
    // part — объект {u, v, light}: координаты на поверхности и освещение 0..1
    const u = Math.round(part.u * net * 4), v = Math.round(j);
    const a = ((u + v) % net + net) % net, b = ((u - v) % net + net) % net;
    let col = part.light > 0.86 ? '#FFFFFF' : part.light > 0.42 ? PAL.paper : part.light > 0.2 ? PAL.lilac : PAL.orchid;
    if (!part.plain) {
      if (a === 0 && b === 0) col = PAL.gold;
      else if (a === 0 || b === 0) col = part.light > 0.3 ? PAL.cobalt : PAL.cobaltD;
    }
    put(x, i, j, col);
  }
  return { c, g };
}
const ell = (i, j, cx, cy, rx, ry) => { const a = (i + .5 - cx) / rx, b = (j + .5 - cy) / ry; return a * a + b * b <= 1; };
const surf = (i, j, cx, cy, rx, ry, plain) => {
  const a = Math.max(-1, Math.min(1, (i + .5 - cx) / rx)), b = (j + .5 - cy) / ry;
  return { u: Math.asin(a) / Math.PI + 1, v: b, light: Math.max(0, Math.min(1, .72 - a * .38 - b * .34)), plain };
};

function drawProjector() {
  return [0, 1].map((f) => porcelain(38, 20, (i, j) => {
    if (ell(i, j, 19, 2, 2.2, 2)) return 'gold';
    if (j >= 9 && j <= 10 && Math.abs(i - 18.5) < 18.5) return j === 9 ? 'gold' : 'goldD';
    if (j < 9 && ell(i, j, 19, 10, 13, 7.5)) return surf(i, j, 19, 10, 13, 9);
    if (j > 10 && ell(i, j, 19, 10, 18.5, 5.6)) return (j === 12 && (i + f * 3) % 6 < 2) ? 'pink' : surf(i, j, 19, 10, 19, 9, true);
    if (j >= 14 && Math.abs(i - 18.5) < 5 - (j - 14) * .5) return j > 17 ? 'pinkL' : 'pink';
    return null;
  }, { net: 6 }));
}
function drawCup() {
  return [0, 1].map((f) => porcelain(68, 50, (i, j) => {
    if (j >= 7 && j <= 8 && ell(i, 7, 30, 7, 23, 2.4) ) return j === 7 ? 'goldL' : 'gold';
    if (ell(i, j, 30, 7, 21, 3.4) && j < 11 && j > 4) return (i + j + f) % 5 === 0 ? 'pinkL' : 'pink';
    const w = 23 - Math.pow(Math.max(0, j - 7) / 27, 2.4) * 13;
    if (j > 8 && j < 34 && Math.abs(i - 30) < w) {
      if (j >= 17 && j <= 22) { // злые глаза
        for (const [dir, x0] of [[1, 16], [-1, 43]]) {
          const d = (i - x0) * dir, sl = j - 17;
          if (d >= 0 && d < 10 && sl >= Math.floor(d / 3) && sl <= 5 - (d < 2 ? 2 : 0)) return (d > 4 && d < 7 && sl > 2) ? 'ink' : (d + f) % 9 === 0 ? 'pinkL' : 'pink';
        }
      }
      return surf(i, j, 30, 20, 25, 18);
    }
    const hx = ell(i, j, 54, 18, 10, 10), hi = ell(i, j, 53, 18, 6, 6.5);
    if (hx && !hi && i > 48) return j < 11 ? 'gold' : { u: 1, light: .8 - (j - 8) / 26, plain: true };
    if (j >= 33 && j <= 34 && Math.abs(i - 30) < 11) return 'gold';
    if (j === 36 && Math.abs(i - 33.5) < 33) return 'goldL';
    if (j === 37 && Math.abs(i - 33.5) < 33.5) return 'gold';
    if (j > 34 && ell(i, j, 34, 37, 34, 8)) return (j === 41 && (i + f * 4) % 8 < 3 && Math.abs(i - 34) < 26) ? 'pink' : surf(i, j, 34, 34, 36, 14, j < 39 ? false : true);
    if (j > 43 && Math.abs(i - 33.5) < 8 - (j - 44) * .8) return j > 47 ? 'pinkL' : 'pink';
    return null;
  }, { net: 8 }));
}
function drawPot() {
  return [0, 1].map((f) => porcelain(112, 82, (i, j) => {
    const cx = 54;
    if (ell(i, j, cx, 5, 4.5, 4.5)) return j < 4 ? 'goldL' : 'gold';
    if (j > 8 && j < 18 && ell(i, j, cx, 19, 19, 10)) return surf(i, j, cx, 18, 20, 12);
    if (j >= 18 && j <= 19 && Math.abs(i - cx) < 21) return j === 18 ? 'goldL' : 'gold';
    // глаза
    if (j >= 34 && j <= 40) {
      const sl = j - 34;
      for (const [dir, x0] of [[1, cx - 21], [-1, cx + 20]]) {
        const d = (i - x0) * dir;
        if (d >= 0 && d < 13 && sl >= Math.floor(d < 2 ? 0 : 0) && sl * 2 >= d - 9 + (d > 4 ? 0 : 0) && sl >= Math.floor(d / 4) && sl <= 6 - (d < 2 ? 2 : 0))
          return (d > 5 && d < 9 && sl > 2) ? 'ink' : sl === 6 ? 'pinkD' : (d + f) % 9 === 0 ? 'pinkL' : 'pink';
      }
    }
    if (j > 19 && j < 63 && ell(i, j, cx, 40, 33, 24)) return surf(i, j, cx, 40, 34, 26);
    // носик слева, тянется вверх
    const t = (50 - j) / 34, sx = 24 - 15 * t - 6 * t * t, sw = 7.5 - 4.4 * t;
    if (j >= 16 && j <= 50 && Math.abs(i - sx) < sw) return j < 19 ? (j === 16 ? 'pinkL' : 'gold') : { u: 1 + (i - sx) / 40, light: .85 - (i - sx + sw) / (sw * 2.4), plain: j < 24 };
    // ручка справа
    if (i > 80 && ell(i, j, 86, 38, 20, 18) && !ell(i, j, 84, 38, 14, 12.5)) return j < 24 ? 'gold' : { u: 1, light: .8 - (j - 22) / 50, plain: true };
    if (j >= 62 && j <= 63 && Math.abs(i - cx) < 19) return 'gold';
    if (j === 65 && Math.abs(i - cx) < 51) return 'goldL';
    if (j === 66 && Math.abs(i - cx) < 52) return 'gold';
    if (j > 63 && ell(i, j, cx, 66, 53, 11)) return (j === 71 && ((i + f * 5) % 10) < 4 && Math.abs(i - cx) < 42) ? 'pink' : surf(i, j, cx, 62, 55, 18, j > 68);
    if (j > 74 && Math.abs(i - cx) < 12 - (j - 75)) return j > 79 ? 'pinkL' : 'pink';
    return null;
  }, { net: 10 }));
}
const CRACKS = {
  cup: [[[22, 9, 25, 15], [25, 15, 21, 20], [25, 15, 30, 18]], [[40, 32, 37, 25], [37, 25, 42, 20], [37, 25, 31, 27], [44, 12, 40, 16]]],
  pot: [[[40, 20, 44, 28], [44, 28, 38, 33], [44, 28, 50, 31], [70, 60, 66, 52], [66, 52, 71, 46]], [[60, 19, 57, 27], [57, 27, 63, 33], [30, 52, 38, 48], [38, 48, 36, 42], [38, 48, 47, 51], [80, 40, 74, 44], [74, 44, 76, 50]]],
};

// Линия из целых пикселей, толщина th
function pline(ctx, x0, y0, x1, y1, color, th = 1) {
  ctx.fillStyle = color;
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  const o = Math.floor(th / 2);
  for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n) - o, Math.round(y0 + (y1 - y0) * i / n) - o, th, th);
}

// Звезда из росчерка на обложке, координаты вокруг центра
const STAR = [[285, 640], [330, 660], [390, 785], [310, 770], [290, 855], [262, 790], [135, 910], [212, 750], [45, 785], [170, 680], [160, 605], [212, 630], [242, 562]]
  .map(([x, y]) => [(x - 232) / 180, (y - 722) / 180]);

export function buildArt() {
  const S = {};
  for (const [name, frames] of Object.entries(SPRITES)) {
    S[name] = frames.map((f) => {
      const r = rows(f), base = bakeRows(r), c = name === 'heartOff' || name === 'shard' ? base : outline(base);
      const o = c === base ? 0 : 1, g0 = bakeRows(r, KEY, EMIT), g = mk(c.width, c.height);
      context2d(g).drawImage(g0, o, o);
      return { c, g, w: silhouette(c, PAL.paper) };
    });
  }
  const fromP = (arr) => arr.map(({ c, g }) => { const oc = outline(c), og = mk(oc.width, oc.height); context2d(og).drawImage(g, 1, 1); return { c: oc, g: og, w: silhouette(oc, PAL.paper) }; });
  S.projector = fromP(drawProjector()); S.cup = fromP(drawCup()); S.pot = fromP(drawPot());
  const empty = context2d(mk(1, 1)).canvas;
  S.spark = [{ c: empty, g: empty, w: empty }];
  for (const id of ['cup', 'pot']) { // трещины по мере боя
    S[id + 'Crack'] = [1, 2].map((n) => { const c = mk(S[id][0].c.width, S[id][0].c.height), x = context2d(c);
      CRACKS[id].slice(0, n).flat().forEach(([a, b, d, e]) => { pline(x, a + 1, b + 1, d + 1, e + 1, PAL.ink); pline(x, a + 2, b + 1, d + 2, e + 1, PAL.pink); }); return c; });
  }

  // Герои: голова + торс + ноги, собранные в кадры с обводкой
  const H = {};
  for (const kind of Object.keys(HEADS)) {
    const [p, q, w] = PANTS[kind], lk = { ...KEY, P: p, Q: q, W: w };
    H[kind] = {};
    for (const [fr, src] of Object.entries(LEGS)) for (const bob of [0, 1]) {
      const c = mk(16, 28), x = context2d(c);
      x.drawImage(bakeRows(rows(src), lk), 1, 20);
      x.drawImage(bakeRows(rows(TORSOS[kind])), 1, 13 + bob);
      x.drawImage(bakeRows(rows(HEADS[kind])), 2, 1 + bob);
      const o = outline(c);
      H[kind][fr + bob] = { c: o, w: silhouette(o, PAL.paper) };
    }
  }

  const pick = (name, frame) => { const a = S[name]; return a ? a[((frame | 0) % a.length + a.length) % a.length] : null; };
  const BOTTOM = new Set(['shawarma', 'umbrella', 'shells', 'fish', 'chute']);
  const TOPLEFT = new Set(['heart', 'heartOff', 'starIcon']);
  function place(ctx, img, name, x, y, flip) {
    const w = img.width, h = img.height;
    let X = Math.round(x - w / 2), Y = Math.round(y - h / 2);
    if (BOTTOM.has(name)) Y = Math.round(y - h + 1);
    if (TOPLEFT.has(name)) { X = Math.round(x) - (name === 'heartOff' ? 0 : 1); Y = Math.round(y) - (name === 'heartOff' ? 0 : 1); }
    if (flip) { ctx.save(); ctx.translate(X + w, Y); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0); ctx.restore(); } else ctx.drawImage(img, X, Y);
  }

  const art = {
    PAL, pline,
    has: (n) => !!S[n],
    size: (n) => ({ w: S[n][0].c.width, h: S[n][0].c.height, frames: S[n].length }),
    draw(ctx, name, frame, x, y, { flip = false, white = false } = {}) { const s = pick(name, frame); if (s) place(ctx, white ? s.w : s.c, name, x, y, flip); },
    glow(ctx, name, frame, x, y, { flip = false, a = 1 } = {}) { const s = pick(name, frame); if (!s) return; ctx.globalAlpha = a; place(ctx, s.g, name, x, y, flip); ctx.globalAlpha = 1; },

    star(ctx, cx, cy, r, t, color = PAL.paper, th = 2) {
      const step = Math.floor(t * 8);
      let prev = null, first = null;
      for (let i = 0; i <= STAR.length; i++) {
        const [a, b] = STAR[i % STAR.length], j = i % STAR.length;
        const wob = Math.sin(step * 12.9898 + j * 78.233) * r * .05;
        const p = [cx + a * r + wob, cy + b * r - wob];
        if (prev) pline(ctx, prev[0], prev[1], i === STAR.length ? first[0] : p[0], i === STAR.length ? first[1] : p[1], color, th); else first = p;
        prev = p;
      }
    },

    // Помповый дробовик: угол 0 — вверх, плюс — вправо
    gun(ctx, x, y, ang, recoil = 0, pump = 0) {
      const dx = Math.sin(ang), dy = -Math.cos(ang), b = -recoil * 4;
      const at = (d) => [x + dx * (d + b), y + dy * (d + b)];
      const seg = (a, c, col, th) => { const [x0, y0] = at(a), [x1, y1] = at(c); pline(ctx, x0, y0, x1, y1, col, th); };
      seg(-5, 13, PAL.ink, 4); seg(-5, -1, PAL.wood, 2); seg(-1, 2, PAL.greyD, 2); seg(2, 12, PAL.steel, 2);
      const p = 7 - Math.sin(pump * Math.PI) * 4; seg(p - 1, p + 2, PAL.woodD, 2);
      const [hx, hy] = at(p), [gx, gy] = at(-1);
      ctx.fillStyle = PAL.skin; ctx.fillRect(Math.round(hx) - 1, Math.round(hy) - 1, 2, 2); ctx.fillRect(Math.round(gx) - 1, Math.round(gy), 2, 2);
    },
    bat(ctx, x, y, ang, len = 18) {
      const dx = Math.sin(ang), dy = -Math.cos(ang), l = (a, b, c, th) => pline(ctx, x + dx * a, y + dy * a, x + dx * b, y + dy * b, c, th);
      l(0, len, PAL.ink, len > 14 ? 5 : 4); l(0, len * .4, PAL.woodD, 1); l(len * .35, len, PAL.wood, len > 14 ? 3 : 2); l(len * .5, len - 1, PAL.redL, 1);
    },

    hero(ctx, glow, kind, o) {
      const set = H[kind] || H.speed, x = Math.round(o.x), y = Math.round(o.y), face = o.face < 0 ? -1 : 1;
      const beatK = o.beat === undefined ? 0 : o.beat - Math.floor(o.beat);
      const fr = o.state === 'run' ? 'run' + (Math.floor(o.runPhase || 0) & 3) : o.state === 'jump' ? 'jump' : 'idle';
      const runBob = heroBob(o.state, o.runPhase, beatK);
      const img = set[fr + runBob], blink = !!o.blink, cy = y - 13 + runBob;
      if (o.state === 'dead') { ctx.save(); ctx.translate(x, y - 7); ctx.rotate(-Math.PI / 2 * face); if (face < 0) ctx.scale(-1, 1); ctx.drawImage(set.idle0.c, -9, -14); ctx.restore(); return; }
      const swinging = o.batT >= 0 && o.batT <= 1 && o.batT !== undefined;
      if (o.state === 'win') { art.bat(ctx, x - 5 * face, cy, -.5 * face + Math.sin(beatK * 6.28) * .2, 18); }
      else if (!swinging) art.bat(ctx, x - 4 * face, cy + 7, -.75 * face, 13); // бита за спиной
      ctx.save(); ctx.translate(x, y); if (face < 0) ctx.scale(-1, 1);
      ctx.drawImage(blink ? img.w : img.c, -9, -29);
      ctx.restore();
      const a = o.state === 'win' ? .45 * face : (o.aim || 0);
      const dx = gunOffset(a, o.hard ? face : 0);
      if (!swinging) art.gun(ctx, x + dx, cy + 2, a, o.recoil || 0, o.pump || 0);
      else {
        const k = 1 - Math.pow(1 - o.batT, 2), A = (-2.3 + k * 4.4) * face, r = o.reach || 22;
        for (let i = 14; i > 0; i--) { // след удара
          const q = A - i * .085 * face, col = [PAL.paper, PAL.lilac, PAL.orchid, PAL.uv, PAL.uv, PAL.purple, PAL.violet][(i - 1) >> 1];
          for (let d = r - 9; d < r + 1; d += 2) { const X = Math.round(x + Math.sin(q) * d), Y = Math.round(cy - Math.cos(q) * d); ctx.fillStyle = col; ctx.fillRect(X, Y, 2, 2); if (glow) { glow.fillStyle = PAL.uv; glow.fillRect(X, Y, 2, 2); } }
        }
        art.bat(ctx, x, cy, A, r - 2);
      }
      if (o.shield > 0 && (o.shield > 1.5 || Math.floor(o.shield * 8) % 2)) { // зонт над головой
        const uy = y - 40 + runBob; ctx.fillStyle = PAL.paper; ctx.fillRect(x, uy, 1, 24);
        for (let i = -15; i <= 15; i++) { const h = Math.round(Math.sqrt(1 - (i / 15.5) ** 2) * 10), pn = Math.floor((i + 15) / 6.2) % 2; ctx.fillStyle = PAL.ink; ctx.fillRect(x + i, uy - h, 1, h + 2 - (Math.abs(i) % 6 === 3 ? 0 : 1)); ctx.fillStyle = pn ? PAL.orchid : PAL.uv; ctx.fillRect(x + i, uy - h + 1, 1, h - (Math.abs(i) % 6 === 3 ? 0 : 1)); if (glow) { glow.fillStyle = PAL.violet; glow.fillRect(x + i, uy - h + 1, 1, Math.max(1, h - 1)); } }
      }
    },

    boss(ctx, glow, id, o) {
      const f = Math.floor((o.beat || 0) * 2) & 1, s = S[id][f], w = s.c.width, h = s.c.height;
      const X = Math.round(o.x - w / 2), Y = Math.round(o.y - h / 2), hurt = o.hurt > .5;
      const t = o.t || 0; // пар над чаем
      if (id === 'cup') for (let i = 0; i < 7; i++) { const k = (t * .5 + i / 7) % 1; ctx.fillStyle = k < .4 ? PAL.pinkL : k < .7 ? PAL.pink : PAL.pinkD; ctx.fillRect(Math.round(X + 17 + i * 4 + Math.sin(k * 6 + i) * 3), Math.round(Y + 4 - k * 18), k < .5 ? 2 : 1, 2); }
      ctx.drawImage(hurt ? s.w : s.c, X, Y);
      const ph = o.hp01 < .34 ? 1 : o.hp01 < .67 ? 0 : -1;
      if (ph >= 0 && !hurt) ctx.drawImage(S[id + 'Crack'][ph], X, Y);
      if (glow) { glow.drawImage(s.g, X, Y); if (ph >= 0) { glow.globalAlpha = .7; glow.drawImage(S[id + 'Crack'][ph], X, Y); glow.globalAlpha = 1; }
        if (o.charge > 0) { const r = Math.round(4 + o.charge * 7); glow.fillStyle = PAL.pink; glow.fillRect(Math.round(o.x) - r, Y + h - 4, r * 2, 3); ctx.fillStyle = PAL.pinkL; ctx.fillRect(Math.round(o.x) - (r >> 1), Y + h - 4, r, 2); } }
    },
  };
  return art;
}
