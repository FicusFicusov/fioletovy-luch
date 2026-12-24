// node tests/bots.mjs — управление только через те же кнопки, что и у игрока.
import { performance } from 'node:perf_hooks';
import { createSim } from '../js/sim.js';
import { BAR, BEAT, DURATION, SECTIONS } from '../js/song.js';

const FPS = 60, BEAT_FRAMES = Math.round(BEAT * FPS), RUNS = 100;
const sizes = [[195, 310], [225, 356], [480, 270], [633, 293]];
// Задержка реакции, интервал наблюдений и погрешность ритма заданы в кадрах.
const profiles = [
  { name: 'Новичок', delay: 21, think: 6, miss: .42, tap: .12, error: 8, item: .65, wander: .34 },
  { name: 'Обычный', delay: 9, think: 3, miss: .10, tap: .62, error: 5, item: .85, wander: .19 },
  { name: 'Мастер', delay: 5, think: 2, miss: .01, tap: 1, error: 1, item: 1, wander: .03 },
];

function controller(p, seed) {
  // Отдельный поток ошибок игрока. Видимость опасности определяем при первой встрече.
  let rng = Math.imul(seed + 71, 0x9e3779b1);
  function random() {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    return (rng >>> 0) / 4294967296;
  }
  const attention = new WeakMap();
  function notice(o, chance) {
    if (!attention.has(o)) attention.set(o, random() < chance);
    return attention.get(o);
  }

  let move = 0, turn = random() < .5 ? 1 : -1, aimX = 0, distracted = false;
  let swing = -Infinity, jump = -Infinity, power = -Infinity;
  let tap = false, offset = 0;
  const delay = p.delay / FPS;
  const queue = Array.from({ length: p.delay + 1 }, () => ({}));
  return function read(s, frame) {
    const input = queue[frame % queue.length];
    const h = s.hero, ground = s.GROUND;
    // Ритм предсказуем. Игрок то зажимает огонь, то пытается попасть в такт.
    if (frame % (4 * BEAT_FRAMES) === 0) {
      tap = random() < p.tap;
      offset = Math.round((random() * 2 - 1) * p.error);
    }
    input.fire = !tap || (frame + p.delay + BEAT_FRAMES - offset) % BEAT_FRAMES === 0;
    if (frame % p.think === 0) {
      if (frame % BEAT_FRAMES === 0) {
        distracted = random() < p.wander;
        aimX = h.x + (random() - .5) * 180;
      }
      const mid = s.W / 2, span = Math.min(82, s.W * .32);
      if (turn * (h.x - mid) > span) turn *= -1;
      let target = mid + turn * (span + 10);
      if (s.boss && s.boss.hp > 0) target = s.boss.x;
      if (distracted) target = aimX;
      for (const o of s.pickups) {
        if (o.y > ground - 60 && notice(o, p.item)) target = o.x;
      }

      let bat = false, hop = false, danger = false;
      for (const b of s.beams) {
        if (b.state === 'reflected') continue;
        const dx = b.x - h.x, eta = b.state === 'warn' ? (1 - b.k) * 2 * BEAT : 0;
        if (Math.abs(dx) > 32 || !notice(b, 1 - p.miss)) continue;
        if (b.state === 'warn' && Math.abs(dx) < 18) {
          target = b.x;
          if (eta <= delay + .11) bat = true;
        } else if (b.state === 'live' && Math.abs(dx) < 11) {
          bat = true;
          danger = true;
        } else if (Math.abs(dx) < 22) {
          target = h.x - Math.sign(dx) * 40;
        }
      }
      const predicted = h.x + h.vx * delay;
      move = Math.abs(target - predicted) > 6 ? Math.sign(target - predicted) : 0;
      if (h.x < 12 && move < 0 || h.x > s.W - 12 && move > 0) move = -move;
      for (const w of s.waves) {
        const dx = h.x - w.x, rel = w.speed * w.dir - h.vx;
        const eta = dx / rel;
        if (eta >= 0 && eta < delay + .32 && eta <= w.life && notice(w, 1 - p.miss)) hop = true;
      }

      function approaching(b) {
        const dx = b.x - h.x, dy = b.y - h.y + 9;
        if (Math.abs(dx) > 135 || Math.abs(dy) > 160) return;
        const vx = b.vx - h.vx, vy = b.vy - h.vy;
        const t = Math.max(0, Math.min(delay + .17, -(dx * vx + dy * vy) / (vx * vx + vy * vy || 1)));
        if ((dx + vx * t) ** 2 + (dy + vy * t) ** 2 <= 25 ** 2 && notice(b, 1 - p.miss)) {
          bat = true;
          if (t <= delay + .04) danger = true;
        }
      }
      for (const b of s.bolts) if (!b.own) approaching(b);
      for (const e of s.enemies) {
        if (e.type === 'gull' || e.type === 'comet' || e.type === 'mini') approaching(e);
      }
      if (bat && frame - swing >= .9 * BEAT_FRAMES) swing = frame;
      if (hop && frame - jump > FPS * .62) jump = frame;
      if (s.super.ready && frame - power > FPS && !distracted &&
          (s.boss || danger || s.enemies.length > 6)) power = frame;
    }
    input.bat = frame === swing;
    input.jump = frame - jump < .38 * FPS;
    input.super = frame === power;
    input.move = move;
    // Нажатия после наблюдения действительно задержаны, у новичка на 21/60 с.
    return queue[(frame + 1) % queue.length];
  };
}

function run(profile, W, H, seed) {
  const sim = createSim({ W, H, seed });
  const read = controller(profile, seed);
  for (let frame = 0; frame <= DURATION * FPS && sim.status === 'play'; frame++) {
    sim.advanceTo(frame / FPS, read(sim, frame));
    sim.drainEvents();
  }
  const kills = sim.stats.bossesKilled;
  return { t: sim.t, score: sim.score, win: sim.status === 'won', section: sim.section,
    cup: kills.includes('cup'), pot: kills.includes('pot') };
}

const started = performance.now(), table = [], details = [], failures = [];
for (const profile of profiles) {
  const results = [];
  for (const [W, H] of sizes) {
    const runs = Array.from({ length: RUNS }, (_, i) => run(profile, W, H, i + 1));
    const sum = key => runs.reduce((n, r) => n + Number(r[key]), 0);
    const deaths = [];
    for (const [i, section] of SECTIONS.entries()) {
      const count = runs.filter(r => !r.win && r.section === section).length;
      if (!count) continue;
      const end = SECTIONS[i + 1]?.bar * BAR || DURATION;
      deaths.push(`${Math.round(section.bar * BAR)}–${Math.round(end)} ×${count}`);
    }
    const mean = sum('t') / runs.length, wins = sum('win') * 100 / runs.length;
    const first = Math.min(...runs.map(r => r.t));
    const both = runs.filter(r => r.win && r.cup && r.pot).length;
    results.push(profile === profiles[0] ? mean : wins);
    table.push({
      Игрок: profile.name, W, H, 'Мин, с': first.toFixed(2), 'Ср. время, с': mean.toFixed(1),
      'Ср. счёт': Math.round(sum('score') / runs.length), Победы: wins + '%',
      Чашка: sum('cup'), Чайник: sum('pot'), Оба: both,
      'Где погибли, с': deaths.join(', ') || '—',
    });
    if (process.argv.includes('--details')) {
      for (const [i, r] of runs.entries()) details.push({
        Игрок: profile.name, W, H, Сид: i + 1, 'Смерть, с': r.win ? 'Победа' : r.t.toFixed(2),
        Счёт: r.score, Чашка: r.cup ? 'да' : 'нет', Чайник: r.pot ? 'да' : 'нет',
      });
    }
    if ((profile === profiles[0] && (mean < 60 || mean > 85 || first < 20)) ||
        (profile === profiles[1] && (wins < 45 || wins > 60)) ||
        (profile === profiles[2] && (both <= .9 * runs.length || both !== sum('win')))) {
      failures.push(profile.name + ' ' + W + '×' + H);
    }
  }
  const spread = Math.max(...results) - Math.min(...results);
  const unit = profile === profiles[0] ? 'с' : 'п. п.';
  console.log(`${profile.name} — разброс между размерами ${spread.toFixed(1)} ${unit}`);
  if (spread > 10) failures.push(profile.name + ' — разброс больше 10 ' + unit);
}
if (details.length) console.table(details);
console.table(table);
const seconds = (performance.now() - started) / 1000;
console.log(`Сиды 1–${RUNS}. Боссы — число побед над ними. Весь прогон за ${seconds.toFixed(2)} с.`);
console.log('Для отчёта по каждому сиду запустите node tests/bots.mjs --details');
if (seconds >= 40) failures.push('прогон дольше 40 с');
if (failures.length) {
  console.error('За пределами заданных значений — ' + failures.join(', '));
  process.exitCode = 1;
}
