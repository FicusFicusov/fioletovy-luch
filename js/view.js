import { PAL, buildArt, gunOffset, muzzleOffsetY } from './art.js';
import { PELLET_SPEED, WARN_BEATS } from './sim.js';
import { buildScene } from './scenes.js';
import { drawText, textWidth, wrapText } from './font.js';
import { BEAT, BAR, BARS, SECTIONS, sectionAt } from './song.js';
import { createParticles, pixelEllipse } from './fx.js';
import { context2d } from './gfx.js';

const round = Math.round;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const unit = v => clamp(v, 0, 1);
const frac = v => v - Math.floor(v);
const byDepth = (a, b) => a.y - b.y;
const silence = { bass: 0, mid: 0, high: 0 };
const trail = [PAL.orchid, PAL.uv, PAL.purple, PAL.violet];
const coma = [PAL.pinkL, PAL.pink, PAL.pinkD, PAL.violet];
const enemyGlow = { a: .35 };

function buffer(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = context2d(canvas, { alpha: false });
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

function beatPulse(beat) {
  const f = frac(beat), attack = .004 / BEAT;
  return f < attack ? f / attack : ((1 - f) / (1 - attack)) ** 3;
}

function rain(ctx, frame, front) {
  const { t, W, H } = frame;
  const count = front ? 14 : 24, speed = front ? 153 : 92;
  ctx.globalAlpha = front ? .48 : .74;
  ctx.fillStyle = front ? PAL.lilac : PAL.violet;
  for (let i = 0; i < count; i++) {
    const x = Math.floor(frac(i * .618 + (front ? .3 : 0) - t * 17 / W) * W);
    const y = Math.floor(frac(i * .347 + t * (speed + i % 5 * 6) / H) * (H + 4)) - 4;
    ctx.fillRect(x, y, 1, 4);
  }
  ctx.globalAlpha = 1;
}

// Один снимок берега на слой. Сдвигаем строки уже сжатого отражения.
function water(ctx, glow, strip, scene, frame) {
  const { W, t, beat } = frame;
  const y = scene.horizonY;
  const rows = Math.min(30, scene.waterBottom - y + 1);
  if (rows <= 0) return;
  for (let layer = 0; layer < 2; layer++) {
    const dst = layer ? glow : ctx;
    strip.drawImage(dst.canvas, 0, y - 60, W, 60, 0, 0, W, 30);
    dst.fillStyle = layer ? '#000' : PAL.night;
    dst.fillRect(0, y, W, rows);
    for (let row = 0; row < rows; row++) {
      const dx = round(Math.sin(row * .9 + t * 2.2) * (1 + row * .08));
      dst.drawImage(strip.canvas, 0, 29 - row, W, 1, dx, y + row, W, 1);
    }
    dst.globalAlpha = layer ? .6 : .45;
    dst.fillRect(0, y, W, rows);
    dst.globalAlpha = 1;
  }
  const pulse = beatPulse(beat);
  for (let i = 0; i < Math.ceil(W / 36); i++) {
    const row = (i * 17 + 4) % rows;
    const x = round(frac(.17 + .618 * i) * (W - 6) + Math.sin(t * 2.2 + row * .9) * 2);
    const len = 3 + (i % 4);
    ctx.fillStyle = pulse > .28 ? PAL.lilac : PAL.purple;
    ctx.fillRect(x, y + row, len, 1);
    if (pulse > .28) {
      glow.fillStyle = PAL.uv;
      glow.fillRect(x, y + row, len, 1);
    }
  }
}

function background(ctx, glow, sc, frame, strip, won) {
  ctx.drawImage(sc.sky, 0, 0);
  sc.animBack(ctx, glow, frame);
  ctx.drawImage(sc.city, 0, 0);
  glow.drawImage(sc.cityGlow, 0, 0);
  sc.animFront(ctx, glow, frame);
  if (won) {
    ctx.globalCompositeOperation = glow.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = .42;
    ctx.drawImage(sc.cityGlow, 0, 0);
    glow.drawImage(sc.cityGlow, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = glow.globalCompositeOperation = 'source-over';
  }
  water(ctx, glow, strip, sc, frame);
}

// У обеих сторон поворота общие границы, в том числе у ограды перед врагами.
function columns(ctx, glow, a, ag, b, bg, W, H, progress, edgeY = 0) {
  const n = Math.ceil(W / 12), first = Math.floor((W - n * 12) / 2);
  for (let i = 0; i < n; i++) {
    const distance = Math.abs(i - (n - 1) / 2) / Math.max(1, (n - 1) / 2);
    const k = unit((progress - .76 * distance) / .24);
    const x = first + i * 12, w = Math.max(1, round(12 * Math.abs(k * 2 - 1)));
    const left = x + Math.floor((12 - w) / 2);
    ctx.drawImage(k < .5 ? a : b, x, 0, 12, H, left, 0, w, H);
    glow.drawImage(k < .5 ? ag : bg, x, 0, 12, H, left, 0, w, H);
    if (w < 12) {
      ctx.fillStyle = glow.fillStyle = PAL.uv;
      ctx.fillRect(left, edgeY, 1, H - edgeY);
      ctx.fillRect(left + w - 1, edgeY, 1, H - edgeY);
      glow.fillRect(left, edgeY, 1, H - edgeY);
      glow.fillRect(left + w - 1, edgeY, 1, H - edgeY);
    }
  }
}

function bolt(ctx, glow, b) {
  const x = round(b.x), y = round(b.y), h = b.own ? 13 : 11;
  const top = y - (h >> 1);
  if (b.own) {
    const speed = Math.hypot(b.vx, b.vy) || 1;
    for (let i = 3; i >= 0; i--) {
      const d = (9 + i * 3) / speed;
      ctx.fillStyle = trail[i];
      ctx.fillRect(round(x - b.vx * d) - 1, round(y - b.vy * d) - 1, i < 2 ? 3 : 2, 3);
    }
  }
  ctx.fillStyle = PAL.ink;
  ctx.fillRect(x - 3, top - 1, 7, h + 2);
  glow.fillStyle = '#000';
  glow.fillRect(x - 3, top - 1, 7, h + 2);
  ctx.fillStyle = glow.fillStyle = b.own ? PAL.uv : PAL.pink;
  ctx.fillRect(x - 2, top, 5, h);
  glow.fillRect(x - 2, top, 5, h);
  ctx.fillStyle = b.own ? PAL.lilac : PAL.pinkL;
  ctx.fillRect(x - 1, top, 3, h);
  ctx.fillStyle = PAL.paper;
  ctx.fillRect(x, top, 1, h);
}

function beam(ctx, glow, b, frame) {
  const x = round(b.x), top = round(b.y0), end = round(b.y1), h = end - top;
  const { t } = frame;
  if (b.state === 'warn') {
    ctx.fillStyle = PAL.pinkD;
    glow.fillStyle = PAL.pink;
    ctx.globalAlpha = frac(b.k * WARN_BEATS) < .5 ? 1 : .55;
    glow.globalAlpha = ctx.globalAlpha * .55;
    for (let y = top; y < end; y += 6) {
      ctx.fillRect(x, y, 1, Math.min(3, end - y));
      glow.fillRect(x, y, 1, Math.min(3, end - y));
    }
    ctx.globalAlpha = glow.globalAlpha = 1;
    return;
  }
  const up = b.state === 'reflected', base = up ? PAL.uv : PAL.pink;
  const light = up ? PAL.lilac : PAL.pinkL;
  const width = b.w || 13, left = x - (width >> 1);
  ctx.fillStyle = glow.fillStyle = base;
  ctx.fillRect(left, top, width, h);
  glow.fillRect(left, top, width, h);
  const tick = Math.floor(t * 29);
  for (let y = top; y < end; y += 5) {
    const edge = (y * 13 + tick) % 7;
    if (edge < 4) ctx.fillRect(edge < 2 ? left - 1 : left + width, y, 1, Math.min(5, end - y));
  }
  ctx.fillStyle = light;
  ctx.fillRect(x - 3, top, 7, h);
  ctx.fillStyle = PAL.paper;
  ctx.fillRect(x - 1, top, 3, h);
  // Блики бегут вместе с лучом, при парировании разворачиваются.
  const dir = up ? -1 : 1;
  for (let i = Math.floor(t * 151) % 23; i < h - 5; i += 23) {
    const y = (up ? end : top) + i * dir;
    ctx.fillRect(x - 5, y, 11, 1);
    ctx.fillRect(x - 3, y + dir, 7, 1);
    ctx.fillRect(x - 2, y + 2 * dir, 5, 1);
  }
  ctx.fillStyle = light;
  for (let i = 0; i < 9; i++) {
    const k = frac(t * 4.6 + i * .371);
    const sx = x + round((i % 2 ? 1 : -1) * (4 + k * 10));
    const sy = end - round(Math.sin(k * Math.PI) * (7 + i));
    ctx.fillRect(sx, sy, 1, 2);
    glow.fillRect(sx, sy, 1, 2);
  }
}

function groundEffects(ctx, glow, sim, frame) {
  const y = sim.GROUND;
  for (const b of sim.beams) {
    if (b.state !== 'warn') continue;
    const r = 6 + (1 - frac(b.k * WARN_BEATS)) * 7;
    pixelEllipse(ctx, b.x, y, r, r * .34, PAL.pinkD);
    pixelEllipse(glow, b.x, y, r, r * .34, PAL.pink);
  }
  for (const wave of sim.waves) {
    const x = round(wave.x);
    for (let i = 0; i < 6; i++) {
      const h = i === 1 ? 9 : Math.max(1, 6 - i + round(Math.sin(frame.t * 36 + i)));
      const px = x + (1 - i) * wave.dir;
      glow.fillStyle = PAL.pink;
      ctx.fillStyle = i === 1 ? PAL.paper : i < 3 ? PAL.pinkL : PAL.pink;
      ctx.fillRect(px, y - h, 1, h);
      glow.fillRect(px, y - h, 1, h);
    }
  }
}

function superBeam(ctx, glow, art, sim, frame, reduced) {
  const { k, x } = sim.super, { W, H, t } = frame;
  const cx = round(x), y = sim.GROUND, top = round(y * (1 - unit(k * 8)));
  const h = y - top;
  glow.globalCompositeOperation = 'lighter';
  glow.globalAlpha = reduced ? .08 : .2;
  glow.fillStyle = PAL.violet;
  glow.fillRect(0, 0, W, H);
  glow.globalAlpha = 1;
  glow.globalCompositeOperation = 'source-over';
  ctx.fillStyle = PAL.uv;
  ctx.fillRect(cx - 23, top, 46, h);
  // Широкий луч сам заполняет оба радиуса размытия.
  glow.fillStyle = PAL.indigo;
  glow.fillRect(cx - 23, top, 46, h);
  ctx.fillStyle = PAL.orchid;
  ctx.fillRect(cx - 13, top, 26, h);
  ctx.fillStyle = PAL.lilac;
  ctx.fillRect(cx - 8, top, 16, h);
  ctx.fillStyle = PAL.paper;
  ctx.fillRect(cx - 4, top, 8, h);
  for (let i = 0; i < 8; i++) {
    const dy = round(frac(t * 1.8 + i * .373) * h);
    ctx.fillRect(cx + (i % 2 ? -1 : 1) * (10 + i), y - dy, 1, Math.min(25, dy));
  }
  if (k < .25) {
    const r = round(9 + 20 * Math.sin(k * Math.PI * 4));
    const sx = round(sim.hero.x), sy = round(sim.hero.y) - 44;
    art.star(ctx, sx, sy, r, t, PAL.paper);
    art.star(glow, sx, sy, r, t, PAL.uv);
  }
}

function enemy(ctx, glow, art, e, frame, style, reduced) {
  const { t, beat } = frame;
  const x = round(e.x), y = round(e.y), type = e.type;
  if (type === 'cup' || type === 'pot') {
    art.boss(ctx, glow, type, {
      x, y, t, beat, hp01: unit(e.hp / e.maxHp), hurt: reduced ? 0 : e.hurt,
      charge: e.charge, phase: e.phase
    });
    return;
  }
  let f = Math.floor(beat) & 1;
  if (type === 'gull') {
    f = Math.floor(beat * 4) & 3;
    if (f === 3) f = 1;
  } else if (type === 'comet') {
    const dx = Math.sin(e.angle), dy = Math.cos(e.angle);
    if (e.charge > 0) {
      const length = 8 + round(15 * e.charge);
      for (let j = 0; j < length; j++) {
        const px = x + round(dx * j), py = y + round(dy * j);
        ctx.fillStyle = j < length - 3 ? PAL.pinkD : PAL.pinkL;
        ctx.fillRect(px, py, 2, 2);
        glow.fillStyle = PAL.pink;
        glow.fillRect(px, py, 2, 2);
      }
      return;
    }
    f = Math.floor(beat * 5) & 1;
    for (let i = 3; i >= 0; i--) {
      const s = 6 - i, d = 5 + i * 4;
      ctx.fillStyle = coma[i];
      ctx.fillRect(round(x - dx * d - s / 2), round(y - dy * d - s / 2), s, s);
    }
  }
  style.flip = type === 'gull' && e.vx < 0;
  style.white = !reduced && e.hurt > .5;
  style.a = type === 'comet' ? 1 : enemyGlow.a;
  art.draw(ctx, type, f, x, y, style);
  art.glow(glow, type, f, x, y, style);
  if (e.charge > 0) {
    const r = round(1 + 3 * e.charge), muzzle = y + round(e.h / 2);
    ctx.fillStyle = e.charge > .68 ? PAL.paper : PAL.pinkL;
    ctx.fillRect(x - r, muzzle - 1, r * 2 + 1, 2);
    glow.fillStyle = PAL.pink;
    glow.fillRect(x - r, muzzle - 2, r * 2 + 1, 4);
  }
}

function pickups(ctx, glow, art, sim) {
  for (const p of sim.pickups) {
    if (p.ttl < 1.5 && (Math.floor(p.ttl * 8) & 1)) continue;
    const x = round(p.x), y = round(p.y);
    if (p.vy > 0 && y < sim.GROUND) {
      art.draw(ctx, 'chute', 0, x, y - art.size(p.kind).h + 2);
    }
    art.draw(ctx, p.kind, 0, x, y);
    art.glow(glow, p.kind, 0, x, y);
  }
}

function bar(ctx, x, y, w, h, k, color, back) {
  ctx.fillStyle = back;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, round(w * unit(k)), h);
}

function crosshair(ctx, x, y, locked, recoil) {
  const d = (locked ? 3 : 4) + recoil;
  // Сначала общая обводка, затем чёрточки и белая точка.
  for (let i = 1; i >= 0; i--) {
    const w = 1 + 2 * i, len = 4 + 2 * i;
    ctx.fillStyle = i ? PAL.ink : locked ? PAL.goldL : PAL.paper;
    ctx.fillRect(x - d - 3 - i, y - i, len, w);
    ctx.fillRect(x + d - i, y - i, len, w);
    ctx.fillRect(x - i, y - d - 3 - i, w, len);
    ctx.fillRect(x - i, y + d - i, w, len);
    if (!i) ctx.fillStyle = PAL.paper;
    ctx.fillRect(x - i, y - i, w, w);
  }
}

function corners(ctx, mark) {
  ctx.fillStyle = PAL.goldL;
  const dx = Math.floor(mark.w / 2) + 3, dy = Math.floor(mark.h / 2) + 3;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const x = round(mark.x) + sx * dx, y = round(mark.y) + sy * dy;
    ctx.fillRect(sx < 0 ? x : x - 3, y, 4, 1);
    ctx.fillRect(x, sy < 0 ? y : y - 3, 1, 4);
  }
}

function createHud(ctx, glow, art) {
  let lastScore = -1, score = '', oldText = '', oldWidth = 0, lines, hintWidth;
  const sixDigits = textWidth('999\u2009999');
  const shadow = { color: PAL.ink, align: 'center', scale: 2 };
  const number = { color: PAL.paper, align: 'center', scale: 2 };
  const mult = { color: PAL.gold, align: 'right', scale: 2, shadow: PAL.ink };
  const label = { color: PAL.paper, align: 'center', shadow: PAL.ink };
  const caption = { color: PAL.lilac, scale: 2 };
  const outline = { color: PAL.ink, scale: 2 };
  const shout = { color: PAL.paper, scale: 1 };

  function stroke(text, x, y, style) {
    drawText(ctx, text, x - 1, y, style);
    drawText(ctx, text, x + 1, y, style);
    drawText(ctx, text, x, y - 1, style);
    drawText(ctx, text, x, y + 1, style);
  }

  function superLine(text, W, y, scale, color) {
    const width = textWidth(text, scale), x = round((W - width) / 2);
    glow.fillStyle = '#000';
    glow.fillRect(x - 1, y - 1, width + 2, 7 * scale + 2);
    outline.scale = shout.scale = scale;
    shout.color = color;
    stroke(text, x, y, outline);
    drawText(ctx, text, x, y, shout);
  }

  function superTitle(W, H, frame) {
    const jump = Math.max(0, 2 - frame);
    const y = round(H * .36) + 2 * jump * jump;
    superLine('ФИОЛЕТОВЫЙ', W, y, 1, PAL.lilac);
    superLine('ЛУЧ!', W, y + 11, (W < 240 ? 3 : 4) - jump, PAL.paper);
  }

  function title(text, age, W, H) {
    if (!text || age < 0 || age >= 5) return;
    outline.scale = caption.scale = textWidth(text, 2) > W - 12 ? 1 : 2;
    const w = textWidth(text, caption.scale);
    const x = round((W - w) / 2), y = round(H * .3);
    const count = Math.min(text.length, 1 + Math.floor(age * 4));
    const shown = text.slice(0, count);
    const length = textWidth(shown, caption.scale), line = y + 8 * caption.scale + 2;
    // Шпиль и белый фарфор могут оказаться прямо за буквами.
    glow.fillStyle = '#000';
    glow.fillRect(x - 1, y - 1, length + 2, line - y + 3);
    ctx.fillStyle = PAL.ink;
    ctx.globalAlpha = .5;
    ctx.fillRect(x - 1, y - 1, length + 2, 7 * caption.scale + 2);
    ctx.globalAlpha = 1;
    stroke(shown, x, y, outline);
    drawText(ctx, shown, x, y, caption);
    ctx.fillStyle = PAL.ink;
    ctx.fillRect(x, line + 1, length, 1);
    ctx.fillStyle = PAL.lilac;
    ctx.fillRect(x, line, length, 1);
  }

  function hint(text, W, H) {
    if (!text) return;
    if (oldText !== text || oldWidth !== W) {
      oldText = text;
      oldWidth = W;
      const joined = text.replace(/(^| )(в|с|к|от|по|на|или) /gi, '$1$2\u00a0');
      lines = wrapText(joined, W - 34, 1);
      hintWidth = Math.max(...lines.map(line => textWidth(line))) + 10;
    }
    const x = round((W - hintWidth) / 2), y = round(H * .42), h = lines.length * 10 + 5;
    glow.fillStyle = '#000';
    glow.fillRect(x, y, hintWidth, h);
    ctx.fillStyle = PAL.violet;
    ctx.fillRect(x, y, hintWidth, h);
    ctx.fillStyle = PAL.ink;
    ctx.fillRect(x + 1, y + 1, hintWidth - 2, h - 2);
    for (let i = 0; i < lines.length; i++) drawText(ctx, lines[i], W / 2, y + 4 + i * 10, label);
  }

  function draw(sim, frame, insets, comboBeat) {
    const { W, beat } = frame, narrow = W < 240;
    const top = round(insets.t || 0), left = 6 + round(insets.l || 0);
    const right = W - 6 - round(insets.r || 0);
    // Если рядом со счётом тесно, помещаем множитель над ним.
    const compact = narrow && right - left < 56 + sixDigits + 25;
    const { hero, boss, super: star } = sim;
    // Свет от пролетающих сзади лучей не должен закрашивать интерфейс.
    glow.fillStyle = '#000';
    glow.fillRect(0, 0, W, 2);
    glow.fillRect(left - 1, top + 5, 11 * hero.maxLives, 10);
    glow.fillRect(left - 1, top + 17, 57, 11);
    bar(ctx, 0, 0, W, 2, sim.bar / BARS, PAL.uv, PAL.indigo);
    ctx.fillStyle = PAL.lilac;
    for (let i = 1; i < SECTIONS.length; i++) {
      ctx.fillRect(round(W * SECTIONS[i].bar / BARS), 0, 1, 2);
    }
    for (let i = 0; i < hero.maxLives; i++) {
      art.draw(ctx, i < hero.lives ? 'heart' : 'heartOff', 0, left + 11 * i, top + 6);
    }
    art.draw(ctx, 'starIcon', 0, left, top + 18);
    const fill = star.ready ? (frac(beat) < .5 ? PAL.gold : PAL.paper) : PAL.uv;
    bar(ctx, left + 11, top + 20, 44, 4, star.meter / 100, fill, PAL.indigo);
    if (sim.mult >= 2) {
      mult.scale = compact ? 1 : 2;
      glow.fillRect(right - 25, top + 5, 27, 20);
      drawText(ctx, '×' + sim.mult, right, top + 6, mult);
      bar(ctx, right - 24, top + (compact ? 14 : 22), 24, mult.scale,
        1 - (beat - comboBeat) / 6, PAL.gold, PAL.indigo);
    }

    if (lastScore !== sim.score) {
      lastScore = sim.score;
      score = String(lastScore).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
    }
    const lo = left + (narrow ? 56 : 11 * hero.maxLives + 2), hi = compact ? right : right - 25;
    const w = textWidth(score, 2);
    number.scale = shadow.scale = w <= hi - lo ? 2 : 1;
    const half = w * number.scale / 4;
    const sx = round(clamp(W / 2, lo + half, hi - half)), sy = top + (narrow ? 16 : 6);
    glow.fillRect(round(sx - half) - 1, sy - 1, round(half * 2) + 3, 7 * number.scale + 3);
    if (star.active) stroke(score, sx, sy, shadow);
    drawText(ctx, score, sx + 1, sy + 1, shadow);
    drawText(ctx, score, sx, sy, number);

    if (boss) {
      const width = narrow ? W - 16 : Math.min(W - 40, 200, 2 * right - W);
      const x = narrow ? 8 : round((W - width) / 2);
      const y = top + (narrow ? 41 : 33);
      const name = boss.type === 'pot' ? 'ЧАЙНИК' : 'ЧАШКА';
      const length = textWidth(name);
      const nx = narrow ? x : round(x + (width - length) / 2), ny = y - 10;
      glow.fillRect(nx - 1, ny - 1, length + 3, 9);
      glow.fillRect(x, y, width, 4);
      drawText(ctx, name, nx + length / 2, ny, label);
      bar(ctx, x, y, width, 4, boss.hp / boss.maxHp, PAL.pink, PAL.pinkD);
      ctx.fillStyle = PAL.ink;
      ctx.fillRect(x + round(width / 3), y, 1, 4);
      ctx.fillRect(x + round(width * 2 / 3), y, 1, 4);
    }
  }
  return { draw, title, hint, superTitle };
}

export function createView(gfx) {
  const { ctx, glow } = gfx;
  const art = buildArt(), particles = createParticles(art), hud = createHud(ctx, glow, art);
  const scenes = new Map(), sorted = [];
  const frame = { W: 0, H: 0, t: 0, beat: 0, bar: 0, level: silence };
  const fx = {
    bloom: 1, flash: 0, gray: 0, aberration: 0, shake: { x: 0, y: 0 },
    wave: 0, waveX: 0, waveY: 0
  };
  const view = {
    setHero, resize, draw, onEvents,
    insets: { l: 0, r: 0, t: 0 }, hintText: {}
  };
  const sprite = { flip: false, white: false };
  let kind = 'speed', session, strip, layers, current, previous, changeBeat;
  let title, titleBeat, combo, comboBeat, goldFrames, lastFire, lastTick, finishTime;
  let kickAt, force, splitAt, flashAt, light, waveAt, superBeat, superFrame;
  let mark, shotAt;

  function setHero(value) {
    kind = value;
  }

  function resize() {
    if (frame.W === gfx.W && frame.H === gfx.H) return;
    if (frame.W && frame.H > 26) {
      // Координаты эффектов меняются вместе с полем, как у снарядов в sim.resize.
      const sx = gfx.W / frame.W, sy = (gfx.H - 26) / (frame.H - 26);
      particles.resize(sx, sy);
      fx.waveX *= sx;
      fx.waveY *= sy;
    }
    frame.W = gfx.W;
    frame.H = gfx.H;
    mark = null;
    scenes.clear();
    strip = buffer(gfx.W, 30);
    layers = null;
  }

  function scene(id) {
    if (!scenes.has(id)) scenes.set(id, buildScene(id, gfx.W, gfx.H, gfx.H - 26));
    return scenes.get(id);
  }

  function reset(sim) {
    session = sim;
    current = previous = title = '';
    titleBeat = comboBeat = sim?.beat || 0;
    lastTick = sim?.t || 0;
    combo = goldFrames = force = light = superFrame = 0;
    kickAt = splitAt = flashAt = waveAt = superBeat = shotAt = -Infinity;
    mark = null;
    finishTime = null;
    lastFire = -1;
    particles.reset();
  }

  function tick(sim, now) {
    if (sim !== session || now < lastTick) reset(sim);
    particles.step(now - lastTick, gfx.H - 26);
    lastTick = now;
  }

  function kick(now, power, flash = 0) {
    if (power >= force * unit(1 - (now - kickAt) / .25)) {
      force = power;
      kickAt = now;
    }
    if (flash > 0 && flash >= light * unit(1 - (now - flashAt) / .2)) {
      light = flash;
      flashAt = now;
    }
  }

  function onEvents(events, sim) {
    if (!sim || !events.length) return;
    const now = sim.t;
    tick(sim, now);
    for (const e of events) {
      particles.event(e, sim);
      switch (e.type) {
        case 'shot':
          shotAt = now;
          kick(now, 1);
          if (e.onBeat) goldFrames = 3;
          break;
        case 'hurt':
          kick(now, 5, .19);
          splitAt = now;
          break;
        case 'bossKill':
          kick(now, 7, .31);
          break;
        case 'parry':
          kick(now, 4, .14);
          break;
        case 'superStart':
          kick(now, 5, .29);
          splitAt = now;
          superBeat = sim.beat;
          superFrame = 0;
          break;
        case 'superPulse':
          kick(now, 2, .12);
          break;
        case 'section':
          title = e.section.title;
          titleBeat = sim.beat;
          break;
        case 'comboLost':
          comboBeat = sim.beat;
          break;
      }
      if (e.type === 'parry' || e.type === 'bossKill' || e.type === 'superStart') {
        waveAt = now;
        fx.waveX = round(e.x ?? sim.hero.x);
        fx.waveY = round(e.y ?? sim.hero.y);
      }
    }
  }

  function camera(now, reduced, active, gray) {
    const age = now - kickAt;
    const a = reduced ? 0 : force * unit(1 - age / .25);
    fx.shake.x = a && force > 1 ? round(a * Math.sin(age * 124)) : 0;
    fx.shake.y = a ? -round(a * (force === 1 ? 1 : Math.cos(age * 97))) : 0;
    fx.aberration = reduced ? 0 : round(2 * unit(1 - (now - splitAt) / .22));
    fx.flash = reduced ? 0 : light * unit(1 - (now - flashAt) / .2);
    fx.wave = !reduced && now - waveAt < .48 ? unit((now - waveAt) / .48) : 0;
    fx.bloom = 1 + (reduced ? .3 : 1) * (.35 * beatPulse(frame.beat) + (active ? .5 : 0));
    fx.gray = gray;
  }

  function sky(sc, old, progress, won) {
    if (!old) {
      background(ctx, glow, sc, frame, strip, won);
      return;
    }
    const { W, H } = frame;
    if (!layers) layers = [buffer(W, H), buffer(W, H), buffer(W, H), buffer(W, H)];
    const [a, ag, b, bg] = layers;
    ag.fillStyle = bg.fillStyle = '#000';
    ag.fillRect(0, 0, W, H);
    bg.fillRect(0, 0, W, H);
    background(a, ag, old, frame, strip, false);
    background(b, bg, sc, frame, strip, won);
    ctx.fillStyle = PAL.violet;
    ctx.fillRect(0, 0, W, H);
    columns(ctx, glow, a.canvas, ag.canvas, b.canvas, bg.canvas, W, H, progress);
  }

  function actors(sim, reduced) {
    const { W, H, t, beat } = frame;
    if (!sim) {
      for (let i = 0; i < 2; i++) {
        const x = round(W * (.5 + (i ? 1 : -1) * (.31 + .11 * Math.sin(t * .46 + i))));
        const y = round(H * (.33 + i * .11) + 5 * Math.sin(t * 1.6 + i));
        const f = Math.floor(beat + i) & 1;
        art.draw(ctx, 'saucer', f, x, y);
        art.glow(glow, 'saucer', f, x, y, enemyGlow);
      }
      return;
    }
    // Не менять порядок обхода врагов в симуляции.
    let count = 0;
    for (const e of sim.enemies) {
      // При повороте sim.resize сдвигает улетевших врагов к краю экрана.
      if (e.leaving && (e.x <= 0 || e.x >= W)) continue;
      sorted[count++] = e;
    }
    sorted.length = count;
    sorted.sort(byDepth);
    for (const e of sorted) enemy(ctx, glow, art, e, frame, sprite, reduced);
    for (const b of sim.beams) beam(ctx, glow, b, frame);
    if (sim.super.active) superBeam(ctx, glow, art, sim, frame, reduced);
    for (const b of sim.bolts) bolt(ctx, glow, b);
  }

  function player(sim, reduced) {
    const { t, beat } = frame;
    const h = sim.hero;
    const x = round(h.x), y = round(h.y);
    if (h.state !== 'dead') {
      const phase = frac(beat);
      const k = Math.min(phase / .065, (1 - phase) / .935);
      pixelEllipse(ctx, x, y, 5 + k * 14, 2 + k * 3, goldFrames ? PAL.gold : PAL.violet);
      if (goldFrames) goldFrames--;
    }
    art.hero(ctx, glow, h.kind || kind, {
      x, y, face: h.face, state: h.state, runPhase: h.runPhase,
      hard: sim.hard, aim: h.aim, recoil: h.recoil, pump: h.pump, batT: h.batT,
      beat, blink: !reduced && h.inv > 0 && Math.floor(h.inv * 12) % 2 === 1,
      shield: h.shield, t
    });
    let shot, dx, dy;
    for (const p of sim.pellets) {
      // Считаем срез ствола один раз на веер. Угол и сторону берём в момент выстрела.
      if (shot !== p.shot) {
        shot = p.shot;
        dx = gunOffset(shot.aim, sim.hard ? shot.face : 0) + 9 * Math.sin(shot.aim);
        dy = muzzleOffsetY(h, beat, shot.aim);
      }
      const d = shot.range - p.life * PELLET_SPEED;
      const k = unit(1 - d / 60);
      const size = p.hot ? 3 : 2;
      const px = round(p.x + k * dx) - 1, py = round(p.y + k * dy) - size;
      ctx.fillStyle = PAL.paper;
      ctx.fillRect(px, py, size, 1);
      ctx.fillStyle = p.hot ? PAL.lilac : PAL.goldL;
      ctx.fillRect(px, py + 1, size, size);
      ctx.fillStyle = p.hot ? PAL.uv : PAL.gold;
      ctx.fillRect(px, py + 1 + size, size, size);
      if (p.hot) {
        glow.fillStyle = PAL.uv;
        glow.fillRect(px, py, 3, 7);
      }
    }
  }

  function sight(sim, reduced) {
    const { pointer, target, t } = sim;
    if (pointer) {
      const kick = reduced ? 0 : Math.ceil(2 * unit(1 - (t - shotAt) / .12));
      crosshair(ctx, round(pointer.x) - fx.shake.x, round(pointer.y) - fx.shake.y, target, kick);
    }
    // У верхнего края рамка легла бы на счёт.
    if (!target || target.y < 24 || target.type === 'cup' || target.type === 'pot') {
      mark = null;
      return;
    }
    // Сглаживаем только смену цели, чтобы не отставать от пикирующей чайки.
    if (!mark) mark = { ...target, since: -Infinity };
    if (mark.id !== target.id) {
      mark.from = { x: mark.x, y: mark.y, w: mark.w, h: mark.h };
      mark.since = t;
      mark.id = target.id;
    }
    const k = unit((t - mark.since) / .07);
    for (const key of ['x', 'y', 'w', 'h']) {
      mark[key] = k === 1 ? target[key] : mark.from[key] + (target[key] - mark.from[key]) * k;
    }
    corners(ctx, mark);
  }

  function draw(sim, {
    time, songT, beat, level, reducedFx = false, attract = false, hud: showHud = true, paused = false
  } = {}) {
    if (attract) sim = null;
    if (frame.W !== gfx.W || frame.H !== gfx.H) resize();
    if (sim !== session) reset(sim);
    const dead = sim?.status === 'dead', won = sim?.status === 'won';
    const clock = time ?? songT ?? sim?.t ?? 0;
    // На экране результата время симуляции уже остановлено, а эффекты ещё идут.
    if (dead || won) finishTime ??= clock;
    const tail = finishTime == null ? 0 : Math.max(0, clock - finishTime);
    const now = sim ? sim.t + tail : clock;
    tick(sim, now);
    frame.t = sim ? (dead || won ? now : songT ?? now) : clock;
    frame.beat = dead || won ? sim.beat + tail / BEAT : beat ?? sim?.beat ?? now / BEAT;
    frame.bar = sim?.bar ?? frame.beat * BEAT / BAR;
    frame.level = level || silence;
    const { W, H } = frame;
    const section = sim ? sim.section || sectionAt(frame.bar) : SECTIONS[0];
    if (current !== section.scene) {
      previous = current;
      current = section.scene;
      changeBeat = section.bar * BAR / BEAT;
    }
    const progress = unit((frame.beat - changeBeat) / 2);
    if (progress >= 1) previous = '';
    const sc = scene(current), old = previous && scene(previous);
    const wet = current === 'bridge' || current === 'isaac';
    sky(sc, old, progress, won);
    if (wet) rain(ctx, frame, false);
    actors(sim, reducedFx);
    if (old) {
      columns(ctx, glow, old.ground, old.groundGlow, sc.ground, sc.groundGlow, W, H, progress, H - 26);
    } else {
      ctx.drawImage(sc.ground, 0, 0);
      glow.drawImage(sc.groundGlow, 0, 0);
    }
    if (sim) {
      groundEffects(ctx, glow, sim, frame);
      pickups(ctx, glow, art, sim);
      player(sim, reducedFx);
    }
    if (won && lastFire !== Math.floor(frame.beat)) {
      lastFire = Math.floor(frame.beat);
      particles.firework(W * (.15 + .7 * frac(lastFire * .618)), H * (.18 + .28 * frac(lastFire * .372)), lastFire);
    }
    particles.draw(ctx, glow, reducedFx, showHud);
    if (wet) rain(ctx, frame, true);
    camera(now, reducedFx, sim?.super.active, dead ? unit(tail / .8) : 0);
    if (!paused && sim?.status === 'play' && !sim.hard) sight(sim, reducedFx);
    if (sim && showHud) {
      if (combo !== sim.combo) {
        comboBeat = sim.beat;
        combo = sim.combo;
      }
      if (!paused) {
        // При старте между ударами разность может оказаться чуть меньше четырёх.
        const age = sim.beat - superBeat + 1e-8;
        if (age < 4) {
          if (reducedFx || age < 3.5 || !(superFrame & 1)) {
            hud.superTitle(W, H, reducedFx ? 2 : superFrame);
          }
          superFrame++;
        } else {
          hud.title(title, frame.beat - titleBeat, W, H);
          if (sim.hint) hud.hint(view.hintText[sim.hint.key], W, H);
        }
      }
      hud.draw(sim, frame, view.insets, comboBeat);
    }
    return fx;
  }

  resize();
  return view;
}
