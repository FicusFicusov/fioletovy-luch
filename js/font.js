// Пиксельный текст на игровом холсте. Рисунок букв — tools/glyphs.txt.
import { GLYPHS } from './glyphs.js';
import { context2d } from './gfx.js';

const cache = new Map();
const glyphOf = (ch) => GLYPHS[ch] || GLYPHS['?'];

// Каждый символ один раз рисуется в свой маленький холст нужного цвета.
function bake(ch, color) {
  const key = color + ch;
  let c = cache.get(key);
  if (c) return c;
  const g = glyphOf(ch), w = g[0].length;
  c = document.createElement('canvas');
  c.width = w; c.height = 9;
  const x = context2d(c);
  x.fillStyle = color;
  for (let r = 0; r < 9; r++) for (let i = 0; i < w; i++) if (g[r][i] === '#') x.fillRect(i, r, 1, 1);
  if (cache.size > 1500) cache.clear();
  cache.set(key, c);
  return c;
}

export function textWidth(text, scale = 1) {
  let w = 0;
  for (const ch of text) w += glyphOf(ch)[0].length + 1;
  return Math.max(0, w - 1) * scale;
}

function run(ctx, text, x, y, color, scale) {
  for (const ch of text) {
    const g = bake(ch, color);
    ctx.drawImage(g, x, y, g.width * scale, 9 * scale);
    x += (g.width + 1) * scale;
  }
}

export function drawText(ctx, text, x, y, { color = '#F3EAFF', scale = 1, align = 'left', shadow = null } = {}) {
  text = String(text);
  const w = textWidth(text, scale);
  x = Math.round(align === 'center' ? x - w / 2 : align === 'right' ? x - w : x);
  y = Math.round(y);
  ctx.imageSmoothingEnabled = false;
  if (shadow) { run(ctx, text, x + scale, y, shadow, scale); run(ctx, text, x, y + scale, shadow, scale); run(ctx, text, x + scale, y + scale, shadow, scale); }
  run(ctx, text, x, y, color, scale);
  return w;
}

export function wrapText(text, maxWidth, scale = 1) {
  const lines = [];
  let line = '';
  for (const word of String(text).replace(/ —/g, '\u00a0—').split(' ')) {
    const next = line ? line + ' ' + word : word;
    if (line && textWidth(next, scale) > maxWidth) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
