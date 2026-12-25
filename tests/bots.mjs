// node tests/bots.mjs — управление только через те же кнопки, что и у игрока.
import { performance } from 'node:perf_hooks';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { createSim, WARN_BEATS } from '../js/sim.js';
import { BAR, BEAT, DURATION, SECTIONS } from '../js/song.js';

const FPS = 60, BEAT_FRAMES = Math.round(BEAT * FPS), RUNS = 100;
const sizes = [[195, 310], [225, 356], [480, 270], [633, 293]];
const windows = [[6, 22], [30, 46], [56, 79]];
const visible = (s, e) => e.hp > 0 && !e.leaving && e.x >= 0 && e.x <= s.W && e.y >= 0 && e.y <= s.H;
// Задержка, интервал наблюдений и ошибка ритма — в кадрах, ошибка положения — в пикселях.
const novice = { name: 'Новичок', delay: 21, think: 6, miss: .42, tap: .12, error: 8, drift: 14, item: .65, wander: .34 };
const regular = { name: 'Обычный', delay: 9, think: 3, miss: .10, tap: .62, error: 5, drift: 7, item: .85, wander: .19 };
const master = { name: 'Мастер', delay: 5, think: 2, miss: .01, tap: 1, error: 1, drift: 2, item: 1, wander: .03 };
const profiles = [
  { ...novice, name: 'Без биты', noBat: true },
  novice, regular, master,
  { ...regular, name: 'Мышь', mouse: true },
];

function mouse(seed) {
  // Ошибка руки не меняет случайные решения обычного игрока.
  const history = Array.from({ length: 13 }, () => ({}));
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  return (s, frame) => {
    const point = history[frame % history.length];
    let nearest = Infinity, target;
    for (const e of s.enemies) {
      if (!visible(s, e)) continue;
      const d = (e.x - s.hero.x) ** 2 + (e.y - s.hero.y + 12) ** 2;
      if (d < nearest) {
        nearest = d;
        target = e;
      }
    }
    const a = random() * 2 * Math.PI, r = 14 * Math.sqrt(random());
    point.x = target ? target.x + r * Math.cos(a) : s.W / 2;
    point.y = target ? target.y + r * Math.sin(a) : 0;
    // Курсор отстаёт на 12 кадров, независимо от задержки кнопок.
    return history[(frame + 1) % history.length];
  };
}

function nearest(s) {
  if (s.boss && visible(s, s.boss)) return s.boss;
  let best = null, distance = Infinity;
  for (const e of s.enemies) {
    if (!visible(s, e)) continue;
    const dx = Math.abs(e.x - s.hero.x);
    if (dx < distance) {
      best = e;
      distance = dx;
    }
  }
  return best;
}

function controller(p, seed, hard) {
  const RUN_STEP = 144 / FPS; // Примерный путь бегуна за кадр.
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

  let move = 0, turn = random() < .5 ? 1 : -1, wanderX = 0, distracted = false;
  let swing = -Infinity, jump = -Infinity, power = -Infinity;
  let tap = false, offset = 0;
  const delay = p.delay / FPS;
  const queue = Array.from({ length: p.delay + 1 }, () => ({}));
  const pointer = !hard && p.mouse && mouse(seed);
  const parry = !hard || !p.noBat;
  let enemy = null, chooseAt = 0, errorX = 0;
  return function read(s, frame) {
    const input = queue[frame % queue.length];
    const h = s.hero, ground = s.GROUND;
    // Ритм предсказуем. Игрок то зажимает огонь, то пытается попасть в такт.
    if (frame % (4 * BEAT_FRAMES) === 0) {
      tap = random() < p.tap;
      offset = Math.round((random() * 2 - 1) * p.error);
    }
    // Все отпускают огонь на пустом поле с той же задержкой реакции.
    input.fire = s.enemies.some(e => visible(s, e)) &&
      (!tap || (frame + p.delay + BEAT_FRAMES - offset) % BEAT_FRAMES === 0);
    if (frame % p.think === 0) {
      if (frame % BEAT_FRAMES === 0) {
        distracted = random() < p.wander;
        wanderX = h.x + (random() - .5) * 180;
      }
      const mid = s.W / 2, span = Math.min(82, s.W * .32);
      if (turn * (h.x - mid) > span) turn *= -1;
      let target = mid + turn * (span + 10);
      if (hard) {
        // Две доли следим за одним врагом. Ошибка сохраняется до следующего выбора.
        if (frame >= chooseAt) {
          enemy = nearest(s);
          if (enemy) {
            chooseAt = frame + 2 * BEAT_FRAMES;
            errorX = (random() * 2 - 1) * p.drift;
          }
        }
        if (enemy && visible(s, enemy)) target = enemy.x + errorX;
        else if (distracted) target = wanderX;
      } else {
        if (s.boss && s.boss.hp > 0) target = s.boss.x;
        if (distracted) target = wanderX;
      }
      for (const o of s.pickups) {
        if (o.y > ground - 60 && notice(o, p.item)) target = o.x;
      }

      let bat = false, hop = false, danger = false;
      for (const b of s.beams) {
        if (b.state === 'reflected') continue;
        const dx = b.x - h.x, eta = b.state === 'warn' ? (1 - b.k) * WARN_BEATS * BEAT : 0;
        if (Math.abs(dx) > 32 || !notice(b, 1 - p.miss)) continue;
        if (parry && b.state === 'warn' && Math.abs(dx) < 18) {
          target = b.x;
          if (eta <= delay + .11) bat = true;
        } else if (parry && b.state === 'live' && Math.abs(dx) < 11) {
          bat = true;
          danger = true;
        } else if (Math.abs(dx) < 22) {
          target = h.x - (Math.sign(dx) || (hard ? h.face : 0)) * 40;
        }
      }
      let predicted = h.x;
      if (hard) {
        // До следующего нажатия бегун выполнит команды из очереди.
        for (let i = 1; i <= p.delay; i++) {
          const next = queue[(frame + i) % queue.length];
          predicted += (next.move || 0) * RUN_STEP;
        }
      } else predicted += h.vx * delay;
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
    input.bat = !p.noBat && frame === swing;
    input.jump = frame - jump < .38 * FPS;
    input.super = !p.noBat && frame === power;
    input.move = move;
    // Нажатия после наблюдения действительно задержаны, у новичка на 21/60 с.
    const delayed = queue[(frame + 1) % queue.length];
    if (pointer) {
      const point = pointer(s, frame);
      delayed.aim = frame < 12 ? { x: s.W / 2, y: 0 } : point;
    }
    return delayed;
  };
}

function run(profile, W, H, seed, hard) {
  const sim = createSim({ W, H, seed, hard });
  const read = controller(profile, seed, hard);
  const sky = windows.map(() => ({ frames: 0, empty: 0 })), fights = {};
  let part = 0, bossStart;
  for (let frame = 0; frame <= DURATION * FPS && sim.status === 'play'; frame++) {
    sim.advanceTo(frame / FPS, read(sim, frame));
    if (part < windows.length && sim.bar >= windows[part][1]) part++;
    if (part < windows.length && sim.bar >= windows[part][0] && sim.status === 'play') {
      sky[part].frames++;
      if (!sim.enemies.some(e => visible(sim, e))) sky[part].empty++;
    }
    for (const e of sim.drainEvents()) {
      if (e.type === 'bossIn') bossStart = sim.t;
      if (e.type === 'bossKill' || e.type === 'bossEscaped') fights[e.id] = sim.t - bossStart;
    }
  }
  const kills = sim.stats.bossesKilled;
  return { t: sim.t, score: sim.score, win: sim.status === 'won', section: sim.section.id, sky, fights,
    shots: sim.stats.shots, hits: sim.stats.hits, damageTaken: sim.stats.damageTaken,
    cup: kills.includes('cup'), pot: kills.includes('pot') };
}

function play({ profile, hard }) {
  return sizes.map(([W, H]) => Array.from({ length: RUNS }, (_, i) => run(profile, W, H, i + 1, hard)));
}

// Партии независимы. Каждый игрок проходит все четыре размера в своём потоке.
function simulate(job) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: job });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}

if (parentPort) parentPort.postMessage(play(workerData));
else await report();

function measures(empty, cup, pot) {
  const format = (values, digits) => values.map(n => Number.isFinite(n) ? n.toFixed(digits) : '—').join(' / ');
  return { 'Пусто, %': format(empty, 1), 'Боссы, с': format([cup, pot], 2) };
}

async function report() {
  const started = performance.now(), table = [], details = [], failures = [];
  const jobs = [false, true].flatMap(hard => profiles
    .filter(profile => !hard || !profile.mouse)
    .map(profile => ({ profile, hard })));
  const all = await Promise.all(jobs.map(simulate));
  for (const [index, { profile, hard }] of jobs.entries()) {
    const mode = hard ? 'Сложная' : 'Обычная';
    for (const [size, [W, H]] of sizes.entries()) {
      const runs = all[index][size];
      const sum = key => runs.reduce((n, r) => n + Number(r[key]), 0);
      const deaths = [];
      for (const [i, section] of SECTIONS.entries()) {
        const count = runs.filter(r => !r.win && r.section === section.id).length;
        if (!count) continue;
        const end = SECTIONS[i + 1]?.bar * BAR || DURATION;
        deaths.push(`${Math.round(section.bar * BAR)}–${Math.round(end)} ×${count}`);
      }
      const mean = sum('t') / runs.length, wins = sum('win') * 100 / runs.length;
      const first = Math.min(...runs.map(r => r.t));
      const both = runs.filter(r => (hard || r.win) && r.cup && r.pot).length * 100 / runs.length;
      const accuracy = 100 * sum('hits') / Math.max(1, sum('shots'));
      // Учитываем только сыгранное время и бои до гибели или ухода босса.
      const empty = windows.map((_, i) => {
        const frames = runs.reduce((n, r) => n + r.sky[i].frames, 0);
        return 100 * runs.reduce((n, r) => n + r.sky[i].empty, 0) / frames;
      });
      const fight = id => {
        const times = runs.map(r => r.fights[id]).filter(Number.isFinite);
        return times.reduce((a, b) => a + b, 0) / times.length;
      };
      const cup = fight('cup'), pot = fight('pot');
      table.push({
        Сложность: mode, Игрок: profile.name, W, H, 'Мин, с': first.toFixed(2), 'Ср. время, с': mean.toFixed(1),
        'Ср. счёт': Math.round(sum('score') / runs.length), Победы: wins + '%',
        Ударов: (sum('damageTaken') / runs.length).toFixed(2), Меткость: accuracy.toFixed(1) + '%',
        Чашка: sum('cup'), Чайник: sum('pot'), Оба: both,
        ...measures(empty, cup, pot),
        'Где погибли, с': deaths.join(', ') || '—',
      });
      if (process.argv.includes('--details')) {
        for (const [i, r] of runs.entries()) details.push({
          Сложность: mode, Игрок: profile.name, W, H, Сид: i + 1, 'Смерть, с': r.win ? 'Победа' : r.t.toFixed(2),
          Счёт: r.score, Ударов: r.damageTaken, Чашка: r.cup ? 'да' : 'нет', Чайник: r.pot ? 'да' : 'нет',
          ...measures(r.sky.map(p => 100 * p.empty / p.frames), r.fights.cup, r.fights.pot),
        });
      }
      function check(ok, criterion) {
        if (!ok) failures.push(`${mode}, ${profile.name} ${W}×${H} (${criterion})`);
      }
      if (profile.noBat) {
        if (hard) continue;
        check(wins >= 30 && wins <= 60, 'победы 30–60 %');
        check(mean >= 95, 'средняя партия ≥ 95 с');
      } else if (profile === novice) {
        if (hard) check(wins >= 35 && wins <= 70, 'победы 35–70 %');
        else {
          check(wins >= 60 && wins <= 85, 'победы 60–85 %');
          check(first >= 35, 'кратчайшая партия ≥ 35 с');
        }
      } else if (profile === master) {
        check(wins >= 99, 'победы ≥ 99 %');
        check(both >= 90, 'оба босса ≥ 90 %');
      } else {
        check(wins >= 92, 'победы ≥ 92 %');
        if (hard || profile.mouse) check(accuracy >= 60, 'меткость ≥ 60 %');
        if (hard) {
          check(cup >= 8 && cup <= 12, 'чашка 8–12 с');
          check(pot >= 14 && pot <= 20.5, 'чайник 14–20,5 с');
          check(both >= 80, 'оба босса ≥ 80 %');
        } else if (profile === regular) {
          check(cup >= 8 && cup <= 11, 'чашка 8–11 с');
          check(pot >= 14 && pot <= 19, 'чайник 14–19 с');
        }
      }
      if (!profile.noBat) {
        const limit = profile === novice ? 20 : profile === master ? 30 : 25;
        empty.forEach((n, i) => check(n <= limit, `пустое небо на тактах ${windows[i].join('–')} ≤ ${limit} %`));
      }
    }
  }
  if (details.length) console.table(details);
  console.table(table);
  const seconds = (performance.now() - started) / 1000;
  console.log(`Пустое небо по тактам ${windows.map(w => w.join('–')).join(' / ')}. Боссы, с — чашка / чайник.`);
  console.log(`Сиды 1–${RUNS}. Боссы — число побед над ними. Весь прогон за ${seconds.toFixed(2)} с.`);
  console.log('Для отчёта по каждому сиду запустите node tests/bots.mjs --details');
  if (seconds > 60) failures.push('прогон дольше 60 с');
  if (failures.length) {
    console.error('За пределами заданных значений — ' + failures.join(', '));
    process.exitCode = 1;
  }
}
