import { PAL, gunOffset, muzzleOffsetY } from './art.js';
import { drawText, textWidth } from './font.js';
import { BEAT } from './song.js';

const GOLD = [PAL.paper, PAL.goldL, PAL.gold, PAL.goldD];
const VIOLET = [PAL.paper, PAL.lilac, PAL.uv, PAL.violet];
const PINK = [PAL.paper, PAL.pinkL, PAL.pink, PAL.pinkD];
const SMOKE = [PAL.lilac, PAL.orchid, PAL.purple, PAL.violet, PAL.indigo];
const POWDER = SMOKE.slice(2);
const METAL = [PAL.lilac, PAL.cobalt, PAL.indigo];
const TAU = 2 * Math.PI;
const rnd = (a, b) => a + (b - a) * Math.random();
const round = Math.round;

function muzzleFlash(ctx, x, y, colors, small) {
  // Длины лучей отсчитываем от края сердцевины.
  const r = small ? 0 : 1, n = small ? 1 : 2;
  ctx.fillStyle = colors[0];
  ctx.fillRect(x - r, y - r, 2 * r + 1, 2 * r + 1);
  ctx.fillStyle = colors[1];
  ctx.fillRect(x, y - r - 3 * n, 1, 3 * n);
  ctx.fillRect(x, y + r + 1, 1, n);
  ctx.fillRect(x - r - 2 * n, y, 2 * n, 1);
  ctx.fillRect(x + r + 1, y, 2 * n, 1);
  ctx.fillStyle = colors[2];
  for (let d = r + 1; d <= r + n; d++) {
    ctx.fillRect(x - d, y - d, 1, 1);
    ctx.fillRect(x + d, y - d, 1, 1);
    ctx.fillRect(x - d, y + d, 1, 1);
    ctx.fillRect(x + d, y + d, 1, 1);
  }
}

// Контур без сглаживания. Вертикальные отрезки закрывают пропуски на крутых склонах.
export function pixelEllipse(ctx, x, y, rx, ry, color) {
  x = round(x);
  y = round(y);
  rx = Math.max(1, round(rx));
  ry = Math.max(1, round(ry));
  ctx.fillStyle = color;
  let last = ry;
  for (let i = 0; i <= rx; i++) {
    const h = round(ry * Math.sqrt(1 - i * i / (rx * rx)));
    const n = Math.max(1, last - h);
    ctx.fillRect(x + i, y + h, 1, n);
    ctx.fillRect(x + i, y - h - n + 1, 1, n);
    if (i) {
      ctx.fillRect(x - i, y + h, 1, n);
      ctx.fillRect(x - i, y - h - n + 1, 1, n);
    }
    last = h;
  }
}

export function createParticles(art) {
  // Осколки даже при массовом взрыве не занимают места надписей.
  const labels = Array.from({ length: 4 }, () => ({
    x: 0, y: 0, age: Infinity, life: 0, score: 0, text: '', size: 0,
    drawX: 0, drawY: 0, offset: 0
  }));
  const pool = Array.from({ length: 600 - labels.length }, () => ({
    type: '', x: 0, y: 0, vx: 0, vy: 0, gravity: 0, age: 0, life: 0,
    size: 1, colors: GOLD
  }));
  let count = 0, beatCooldown = 0;
  const labelStyle = { align: 'center', color: PAL.paper, shadow: PAL.ink };
  const flipped = { flip: true };

  function spawn(type, x, y, life, colors, size, vx = 0, vy = 0, gravity = 0) {
    if (count === pool.length) return null;
    const p = pool[count++];
    p.type = type;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.gravity = gravity;
    p.age = 0;
    p.life = life;
    p.colors = colors;
    p.size = size;
    return p;
  }

  function sparks(x, y, n, colors, speed, up = false) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, up ? Math.PI : TAU), v = rnd(speed * .35, speed);
      spawn('spark', x, y, rnd(.15, .4), colors, i % 4 ? 1 : 2,
        Math.cos(a) * v, -Math.sin(a) * v, 155);
    }
  }

  function puff(x, y, n, colors = SMOKE) {
    for (let i = 0; i < n; i++) {
      spawn('smoke', x + rnd(-3, 3), y - 2, rnd(.21, .48), colors, 2 + i % 3,
        rnd(-22, 22), rnd(-28, -10));
    }
  }

  function ring(x, y, colors, size) {
    spawn('ring', x, y, .28, colors, size);
  }

  function explode(x, y, large, porcelain) {
    puff(x, y, large ? 8 : 4);
    ring(x, y, large ? GOLD : PINK, large ? 25 : 13);
    for (let i = 0; i < (large ? 12 : 6); i++) {
      const shard = porcelain && i % 3;
      spawn(shard ? 'shard' : 'debris', x, y, rnd(.45, .95), METAL,
        shard ? i % 4 : 1 + i % 2, rnd(-68, 68), rnd(-100, 28), 290);
    }
    sparks(x, y, large ? 20 : 10, GOLD, large ? 134 : 86);
  }

  function label(x, y, score = 0) {
    let slot = labels[0];
    // Радиус и время считаем от первого события, без смещения всплывающего текста.
    for (const p of labels) {
      if (score && p.score && p.age <= .12 && Math.hypot(p.x - x, p.y - y) <= 24) {
        p.score += score;
        p.text = '+' + p.score;
        p.size = Math.ceil(textWidth(p.text) / 2);
        return;
      }
      if (p.age > slot.age) slot = p;
    }
    slot.x = x;
    slot.y = y;
    slot.age = slot.offset = 0;
    slot.life = score ? .68 : .78 * BEAT;
    slot.score = score;
    slot.text = score ? '+' + score : 'В БИТ!';
    slot.size = Math.ceil(textWidth(slot.text) / 2);
  }

  function event(e, sim) {
    const h = sim.hero;
    const x = e.x ?? h.x, y = e.y ?? h.y - 12;
    switch (e.type) {
      case 'shot': {
        // У вертикального ствола поднимаем вспышку, чтобы не закрывать глаза.
        const mx = sim.hard ? x + gunOffset(0, e.face) : h.x + 16 * Math.sin(h.aim);
        const my = sim.hard ? y + muzzleOffsetY(h, sim.beat) - 6 : h.y - 13 - 16 * Math.cos(h.aim);
        const colors = e.onBeat ? VIOLET : GOLD;
        if (e.onBeat && beatCooldown <= 1e-8) {
          label(h.x, h.y - 44);
          beatCooldown = .8;
        }
        puff(mx, my, 3, POWDER);
        for (let i = 0; i < (e.shells ? 9 : 5); i++) {
          const a = h.aim + rnd(-.42, .42), v = rnd(50, 133);
          spawn('spark', mx, my, rnd(.09, .22), colors, 1, Math.sin(a) * v, -Math.cos(a) * v, 90);
        }
        spawn('muzzle', mx, my, .06, colors, 1);
        break;
      }
      case 'pump':
        spawn('casing', x, y - 3, 1.2, GOLD, 2, -h.face * rnd(30, 53), -55, 320);
        break;
      case 'hit':
        // Симуляция отмечает взрывы босса и приземления комет попаданиями без урона.
        if (e.dmg === 0) explode(x, y, e.big, e.big);
        else sparks(x, y, e.big ? 5 : 2, e.big ? GOLD : PINK, 53);
        break;
      case 'kill':
        if (e.score) label(x, y - 9, e.score);
        explode(x, y, e.enemy === 'projector' || e.enemy === 'cup' || e.enemy === 'pot',
          e.enemy !== 'comet' && e.enemy !== 'gull');
        break;
      case 'bossKill':
        ring(x, y, VIOLET, e.id === 'pot' ? 52 : 32);
        break;
      case 'reflect':
      case 'parry':
        sparks(x, y, e.type === 'parry' ? 27 : 10, VIOLET, 115);
        ring(x, y, VIOLET, e.type === 'parry' ? 35 : 13);
        break;
      case 'hurt':
      case 'death':
        sparks(x, y, 12, PINK, 76);
        ring(x, y, PINK, 18);
        break;
      case 'jump':
      case 'land':
        puff(x, y, e.type === 'land' ? 6 : 3);
        break;
      case 'superStart':
      case 'superPulse':
        ring(x, y, VIOLET, 44);
        sparks(x, y, 24, VIOLET, 140, true);
        break;
      case 'pickup':
      case 'superReady':
        ring(x, y - 5, GOLD, 18);
        sparks(x, y, 12, GOLD, 77, true);
        break;
      case 'beamLive':
        sparks(x, y, 15, PINK, 78, true);
        break;
      case 'enemyFire':
        spawn('flash', x, y, .07, PINK, 3);
        break;
    }
  }

  function firework(x, y, n) {
    const colors = n % 3 === 0 ? GOLD : n % 3 === 1 ? VIOLET : PINK;
    for (let i = 0; i < 36; i++) {
      const a = TAU * i / 36, v = i % 2 ? rnd(44, 53) : rnd(69, 84);
      spawn('spark', x, y, rnd(.56, .94), colors, i % 2 ? 1 : 2,
        Math.cos(a) * v, Math.sin(a) * v - 20, 86);
    }
    ring(x, y, colors, 13);
  }

  function step(dt, ground) {
    if (dt <= 0) return;
    beatCooldown = Math.max(0, beatCooldown - dt);
    for (const p of labels) {
      p.age += dt;
      if (p.age >= p.life) p.age = Infinity;
    }
    for (let i = count - 1; i >= 0; i--) {
      const p = pool[i];
      p.age += dt;
      if (p.age >= p.life) {
        // Живые частицы занимают начало массива, свободные ждут в конце.
        pool[i] = pool[--count];
        pool[count] = p;
        continue;
      }
      p.x += p.vx * dt;
      p.y += (p.vy + .5 * p.gravity * dt) * dt;
      p.vy += p.gravity * dt;
      if (p.type === 'casing' && p.y >= ground && p.vy > 0) {
        p.y = ground;
        p.vy = p.vy > 18 ? -p.vy * .46 : 0;
        p.vx *= .6;
      }
    }
  }

  function draw(ctx, glow, reduced, showLabels = true) {
    for (let i = 0; i < count; i++) {
      const p = pool[i], k = p.age / p.life, s = p.size;
      const x = round(p.x), y = round(p.y), colors = p.colors;
      const color = colors[Math.floor(k * colors.length)];
      switch (p.type) {
        case 'ring': {
          const r = 2 + (s - 2) * (1 - (1 - k) ** 2);
          pixelEllipse(ctx, x, y, r, r, color);
          break;
        }
        case 'shard':
          art.draw(ctx, 'shard', s + Math.floor(p.age * 17), x, y, p.vx < 0 ? flipped : undefined);
          break;
        case 'casing': {
          const flat = p.vy === 0 || (Math.floor(p.age * 21) & 1);
          ctx.fillStyle = PAL.goldD;
          ctx.fillRect(x, y - (flat ? 1 : 2), flat ? 3 : 2, flat ? 2 : 3);
          ctx.fillStyle = PAL.goldL;
          ctx.fillRect(x, y - (flat ? 1 : 2), flat ? 2 : 1, flat ? 1 : 2);
          break;
        }
        case 'muzzle':
          if (!reduced) muzzleFlash(ctx, x, y, colors, k >= .5);
          break;
        case 'flash': {
          if (reduced) break;
          const r = Math.max(1, round(s * (1 - k)));
          ctx.fillStyle = colors[1];
          ctx.fillRect(x - r, y - 1, r * 2 + 1, 3);
          ctx.fillRect(x - 1, y - r, 3, r * 2 + 1);
          ctx.fillStyle = PAL.paper;
          ctx.fillRect(x - 2, y - 2, 5, 5);
          glow.fillStyle = colors[2];
          glow.fillRect(x - r, y - r, 2 * r + 1, 2 * r + 1);
          break;
        }
        default:
          ctx.fillStyle = color;
          ctx.fillRect(x, y, s, s);
          if (p.type === 'spark' && k < .72) {
            glow.fillStyle = color;
            glow.fillRect(x, y, s, s);
          }
      }
    }
    // Счёт и попадание в такт остаются поверх осколков.
    if (!showLabels) return;
    for (let i = 0; i < labels.length; i++) {
      const p = labels[i];
      if (p.age >= p.life) continue;
      p.drawX = Math.max(p.size + 2, Math.min(ctx.canvas.width - p.size - 2, round(p.x)));
      const rise = p.age * ((p.score ? 29 : 38) - 13 * p.age);
      const y = round(p.y - rise);
      p.drawY = Math.max(2, y + p.offset);
      // Соседние суммы разводим по высоте. После исчезновения соседа не прыгаем обратно.
      for (let j = 0; j < i; j++) {
        const prev = labels[j];
        if (prev.age >= prev.life || Math.abs(p.drawX - prev.drawX) >= p.size + prev.size + 2 ||
            Math.abs(p.drawY - prev.drawY) >= 10) continue;
        p.drawY = prev.drawY + (p.y < ctx.canvas.height / 2 ? 10 : -10);
        p.offset = p.drawY - y;
        j = -1;
      }
      labelStyle.color = p.score ? PAL.paper : PAL.gold;
      drawText(ctx, p.text, p.drawX, p.drawY, labelStyle);
    }
  }

  function resize(sx, sy) {
    for (const p of labels) {
      p.x *= sx;
      p.y *= sy;
    }
    for (let i = 0; i < count; i++) {
      pool[i].x *= sx;
      pool[i].y *= sy;
    }
  }

  function reset() {
    count = beatCooldown = 0;
    for (const p of labels) p.age = Infinity;
  }
  return { event, step, draw, firework, resize, reset };
}
