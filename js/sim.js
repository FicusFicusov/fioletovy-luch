import { BEAT, BAR, BARS, SCRIPT, sectionAt } from './song.js';

// Вся сетка песни, в том числе половинки долей, попадает на целые шаги.
const HZ = 120, DT = 1 / HZ, B = BEAT * HZ, BAR_T = BAR * HZ;
const END = BARS * BAR_T, EPS = 1e-8, DEG = Math.PI / 180;
export const PELLET_SPEED = 640, WARN_BEATS = 3;
const AUTO_SLOPE = Math.tan(60 * DEG), MOUSE_LIMIT = 78 * DEG;
const WARNING = WARN_BEATS * B, FIRE_STEP = B / 2;
const ROW = 17, ENTRY = 2 * B;
const REINFORCEMENTS = [[3, 5.5], [6, 21], [31, 45], [57, 78]];
const ENTRIES = ['left', 'right', 'arc', 'top'], HEIGHTS = [.20, .32, .26];
const PROJECTOR_GAP = 24, PROJECTOR_STOP = 128, PAIR = 56;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const unit = v => clamp(v, 0, 1);
const ease = v => v * v * (3 - 2 * v);
const mix = (a, b, k) => a + (b - a) * k;
const sq = x => x * x;
const dist2 = (x, y, p) => sq(x - p.x) + sq(y - p.y);
const decay = (v, delta) => v > delta + EPS ? v - delta : 0;
const alive = e => e.hp > 0 && !e.leaving;
const isBoss = e => e.type === 'cup' || e.type === 'pot';
const GRAVITY = 8 * 46 / sq(.62);
const PARRY = Math.ceil(.14 * HZ);
const TAP_RELOAD = .8 * BEAT, SHELL_SPREAD = 20 * DEG;
const RULES = {
  normal: {
    hp: { cup: 110, pot: 260 }, slowBars: () => 9,
    start: 0, kill: 2, reflect: 3, parry: 20, onBeat: 1,
    step: B, reload: TAP_RELOAD, spread: 9 * DEG,
    pump: age => age < .32 ? unit((age - .12) / .20) : 0,
  },
  hard: {
    hp: { cup: 82, pot: 220 }, slowBars: width => width < 300 ? 5 : 7,
    start: 20, kill: .6, reflect: 2, parry: 10, onBeat: 1,
    step: FIRE_STEP, reload: FIRE_STEP * DT, spread: 10 * DEG,
    pump: age => age < FIRE_STEP * DT ? unit((age - .08) / .12) : 0,
  },
};

const TYPES = {
  // Ширина, высота, прочность, очки.
  saucer: [19, 11, 2, 100], gull: [17, 13, 2, 150],
  comet: [13, 13, 3, 200], projector: [31, 17, 18, 400],
  mini: [15, 13, 4, 150], cup: [55, 38, null, 5000], pot: [66, 46, null, 15000],
};

function prune(list, keep) {
  let n = 0;
  for (let i = 0; i < list.length; i++) if (keep(list[i])) list[n++] = list[i];
  list.length = n;
}

export function createSim({ W, H, seed = 1, hero = 'speed', loop = 0, startBar = 0, hard = false }) {
  const rules = hard ? RULES.hard : RULES.normal;
  let tick = clamp(Math.round(startBar * BAR_T), 0, END);
  let cursor = 0, nextId = 1, rng = seed >>> 0;
  let lastHurt = tick, clearAt = tick, nextEntry = 0, doubleRow = false;
  let lastShot = -Infinity, lastBat = -Infinity, hurtUntil = 0, pumping = false;
  let lastCombo = tick, hintUntil = 0, superStart = 0, pulses = 0, slowUntil = 0;
  let fireHeld = false, batHeld = false, jumpHeld = false, superHeld = false;
  let locked = null, angle = 0;
  let events = [];
  const groups = [], projectors = [], arrivals = [];
  const enemies = [], bolts = [], beams = [], waves = [], pellets = [], pickups = [];
  const reach = hero === 'reach' ? 34 : 26;
  const speed = 118 * (hero === 'speed' ? 1.22 : 1);
  const timing = hero === 'rhythm' ? .115 : .08;
  const hpScale = 1 + .35 * loop, boltScale = 1 + .15 * loop;
  const interval = beats => Math.max(1, Math.round(beats * B * .8 ** loop));
  function enemyY(fraction, height = H) {
    const top = Math.round(Math.max(0, height - 300) * .6);
    return top + fraction * Math.min(height, 300);
  }
  const h = {
    x: W / 2, y: H - 26, vx: 0, vy: 0, face: 1, state: 'idle',
    runPhase: 0, aim: 0, recoil: 0, pump: 0, batT: -1, inv: 0, lives: 5,
    maxLives: 5, shield: 0, shells: 0, kind: hero,
  };
  const star = { meter: rules.start, ready: false, active: false, k: 0, x: 0 };
  const stats = {
    shots: 0, hits: 0, onBeat: 0, kills: 0, reflected: 0, parries: 0,
    damageTaken: 0, bossesKilled: [], accuracyOnBeat: 0,
  };
  const sim = {
    t: 0, beat: 0, bar: 0, section: null, W, H, GROUND: H - 26, loop, hard,
    hero: h, enemies, bolts, beams, waves, pellets, pickups, super: star,
    score: 0, combo: 0, mult: 1, bestCombo: 0, stats, boss: null, hint: null,
    target: null, pointer: null, status: 'play', resize, advanceTo,
    drainEvents() {
      const out = events;
      events = [];
      return out;
    },
  };

  function random() {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  }

  function emit(type, x = h.x, y = h.y - 10, data) {
    events.push({ type, x, y, ...data });
  }

  function combo(value) {
    const mult = Math.min(8, 1 + Math.floor(value / 8));
    if (mult > sim.mult) emit('comboUp', h.x, h.y, { mult });
    if (value < sim.combo) emit('comboLost');
    sim.combo = value;
    sim.mult = mult;
    sim.bestCombo = Math.max(sim.bestCombo, value);
    lastCombo = tick;
  }

  function charge(n) {
    if (star.active) return;
    star.meter = Math.min(100, star.meter + n);
    if (star.meter === 100 && !star.ready) {
      star.ready = true;
      emit('superReady');
    }
  }

  function hurt(direct = false) {
    if (h.inv || star.active || sim.status !== 'play') return;
    h.inv = 2;
    lastHurt = tick;
    // На первом круге после пули или столкновения даём освоиться без биты.
    if (direct && !loop) slowUntil = tick + rules.slowBars(W) * BAR_T;
    prune(bolts, b => b.own || dist2(h.x, h.y - 9, b) >= 70 * 70);
    hurtUntil = tick + .2 * HZ;
    stats.damageTaken++;
    combo(0);
    emit('hurt');
    if (--h.lives <= 0) {
      sim.status = h.state = 'dead';
      emit('death');
    }
  }

  // Чем дольше игрок без ударов, тем злее враги. Удар сбрасывает накал.
  function heat() {
    return unit(((tick - lastHurt) / BAR_T - 4) / 8);
  }

  function canFire(at) {
    // В последние шесть тактов передышки разрешаем залпы раз в два такта.
    return at >= slowUntil || (at >= slowUntil - 6 * BAR_T && at % (2 * BAR_T) === 0);
  }

  function rest() {
    if (h.lives >= h.maxLives || h.lives <= 0) return;
    h.lives++;
    emit('pickup', h.x, h.y, { kind: 'shawarma' });
  }

  function damage(e, dmg, big = false) {
    if (!alive(e)) return;
    // До конца фразы ограничиваем только потерю прочности.
    const floor = isBoss(e) ? e.maxHp * (1 - unit((tick - e.born) / e.minAge)) : 0;
    e.hp = Math.min(e.hp, Math.max(floor, e.hp - dmg));
    e.hurt = 1;
    emit('hit', e.x, e.y, { dmg, big });
    if (e.hp > EPS) return;
    e.hp = 0;
    const score = TYPES[e.type][3] * sim.mult;
    sim.score += score;
    stats.kills++;
    emit('kill', e.x, e.y, { enemy: e.type, score });
    combo(sim.combo + 1);
    charge(rules.kill);
    if (e.type === 'projector') prune(beams, b => b.ownerId !== e.id || b.state !== 'warn');
    if (!isBoss(e)) return;
    e.dying = true;
    e.deathTick = tick;
    e.charge = 0;
    stats.bossesKilled.push(e.type);
    emit('bossKill', e.x, e.y, { id: e.type });
    rest();
    prune(bolts, b => b.own || b.ownerId !== e.id);
    prune(beams, b => b.state === 'reflected' || b.ownerId !== e.id);
    for (const m of enemies) if (m.type === 'mini') m.leaving = true;
  }

  function doneHint(key) {
    if (sim.hint?.key === key) sim.hint = null;
  }

  function startSuper() {
    if (!star.ready || star.active) return;
    star.meter = star.k = star.x = pulses = 0;
    star.active = true;
    star.ready = false;
    superStart = tick;
    prune(bolts, b => b.own);
    prune(beams, b => b.state === 'reflected');
    emit('superStart');
    doneHint('super');
  }

  function updateSuper() {
    if (!star.active) return;
    star.k = unit((tick - superStart) / (4 * B));
    star.x = star.k * W;
    if (star.k === 1) {
      star.active = false;
      emit('superEnd');
    } else if (tick > superStart && tick % B === 0 && pulses < 3) {
      pulses++;
      emit('superPulse', star.x, sim.GROUND);
      for (const e of enemies) damage(e, isBoss(e) ? 22 : 6, true);
    }
  }

  function chooseTarget(pointer) {
    let best = Infinity, target = null, urgent = false;
    for (const e of enemies) {
      if (!alive(e) || e.x < -e.w / 2 || e.x > W + e.w / 2 || e.y < -e.h / 2) continue;
      if (pointer) {
        const d = dist2(pointer.x, pointer.y, e);
        if (e === locked && d < 30 * 30) return e;
        if (isBoss(e)) {
          if (Math.abs(e.x - pointer.x) > e.w / 2 + 10 || Math.abs(e.y - pointer.y) > e.h / 2 + 10) continue;
        } else if (d >= 24 * 24) continue;
        if (d < best) {
          best = d;
          target = e;
        }
        continue;
      }
      const dx = e.x - h.x, dy = h.y - 12 - e.y;
      if (dy <= 0 || Math.abs(dx) > dy * AUTO_SLOPE) continue;
      const diving = e.type === 'gull' && e.diving && e.vy >= 0;
      if (urgent && !diving) continue;
      const rank = Math.abs(dx) / dy + .002 * dy - (e === locked ? .18 : 0);
      if (rank < best || (diving && !urgent)) {
        urgent = diving;
        best = rank;
        target = e;
      }
    }
    return target;
  }

  function aimAt(pointer, turn) {
    if (!!pointer !== !!sim.pointer) locked = null;
    if (pointer) {
      sim.pointer ??= {};
      sim.pointer.x = pointer.x;
      sim.pointer.y = pointer.y;
    } else sim.pointer = null;
    locked = chooseTarget(pointer);
    if (locked) {
      const { id, x, y, w, h, type } = locked;
      if (sim.target?.id !== id) sim.target = { id, x, y, w, h, type };
      sim.target.x = x;
      sim.target.y = y;
    } else sim.target = null;

    const p = locked || pointer;
    angle = 0;
    if (p) {
      let dx = p.x - h.x, dy = h.y - 12 - p.y;
      // Время встречи при постоянной скорости. Строй шагает рывками.
      if (locked && locked.type !== 'saucer') {
        const { vx, vy } = locked;
        const a = sq(PELLET_SPEED) - sq(vx) - sq(vy);
        if (a > 0) {
          const b = dx * vx - dy * vy;
          const t = (b + Math.sqrt(b * b + a * (dx * dx + dy * dy))) / a;
          dx += vx * t;
          dy -= vy * t;
        }
      }
      angle = pointer ? clamp(Math.atan2(dx, Math.max(dy, 10)), -MOUSE_LIMIT, MOUSE_LIMIT)
        : Math.atan2(dx, dy);
    }
    if (pointer) h.aim = angle;
    else if (turn) h.aim += (angle - h.aim) * 26 * DT;
  }

  function shoot(time, tap) {
    const reload = tap ? TAP_RELOAD : rules.reload;
    if (time - lastShot < reload - EPS) {
      if (tap) emit('dry');
      return;
    }
    lastShot = time;
    if (!sim.pointer && locked) h.aim = angle;
    pumping = true;
    h.recoil = 1;
    h.pump = 0;
    const hot = tap && Math.abs(time - Math.round(time / BEAT) * BEAT) <= timing + EPS;
    const shells = h.shells > 0, count = shells ? 13 : 7, spread = shells ? SHELL_SPREAD : rules.spread;
    const x = h.x, y = h.y - 12;
    // Сторона ствола нужна только для рисунка. Дальность сохраняем при повороте экрана.
    const shot = { hit: false, aim: h.aim, face: h.face, range: Math.max(230, sim.GROUND - 40) };
    for (let i = 0; i < count; i++) {
      // Сохраняем порядок вычислений обеих версий. У вертикального веера пары строго симметричны.
      const a = hard ? spread * (2 * i - count + 1) / (count - 1)
        : h.aim + spread * (2 * i / (count - 1) - 1);
      pellets.push({ x, y, vx: PELLET_SPEED * Math.sin(a), vy: -PELLET_SPEED * Math.cos(a),
        life: shot.range / PELLET_SPEED, hot, shot });
    }
    stats.shots++;
    if (hot) stats.onBeat++;
    stats.accuracyOnBeat = stats.onBeat / stats.shots;
    if (hard) emit('shot', x, y, { onBeat: hot, shells, face: shot.face });
    else emit('shot', x + Math.sin(h.aim) * 9, y - Math.cos(h.aim) * 9, { onBeat: hot, shells });
    doneHint('fire');
  }

  function controls(input, time) {
    if (input.jump && !jumpHeld && h.y >= sim.GROUND) {
      h.vy = -GRAVITY * .31;
      emit('jump', h.x, h.y);
      doneHint('jump');
    }
    if (!input.jump && jumpHeld && h.vy < -100) h.vy = -100;
    if (input.fire && !fireHeld) shoot(time, true);
    if (input.bat && !batHeld && time - lastBat >= .9 * BEAT - EPS) {
      lastBat = time;
      h.batT = 0;
      emit('batSwing');
      doneHint('bat');
    }
    if (input.super && !superHeld) startSuper();
    jumpHeld = !!input.jump;
    fireHeld = !!input.fire;
    batHeld = !!input.bat;
    superHeld = !!input.super;
  }

  function moveHero(input) {
    const move = clamp(input.move || 0, -1, 1);
    if (move) {
      h.face = Math.sign(move);
      doneHint('move');
    }
    h.vx += clamp(speed * move - h.vx, -16, 16);
    h.x = clamp(h.x + h.vx * DT, 6, W - 6);
    if (h.x === 6 || h.x === W - 6) h.vx = 0;
    h.runPhase += Math.abs(h.vx) * DT / 22;
    if (h.y < sim.GROUND || h.vy < 0) {
      h.y += (h.vy + GRAVITY * DT / 2) * DT;
      h.vy += GRAVITY * DT;
      if (h.y >= sim.GROUND) {
        h.y = sim.GROUND;
        h.vy = 0;
        emit('land', h.x, h.y);
      }
    }
    const age = sim.t - lastShot;
    h.recoil = unit(1 - age / .14);
    h.pump = rules.pump(age);
    if (pumping && age >= .14) {
      pumping = false;
      emit('pump');
    }
    const batAge = (sim.t - lastBat) / .2;
    h.batT = batAge < 1 - EPS ? unit(batAge) : -1;
  }

  function updatePellets() {
    for (const p of pellets) {
      const dt = Math.min(DT, p.life);
      const dx = p.vx * dt, dy = p.vy * dt;
      const x = p.x + dx / 2, y = p.y + dy / 2;
      const w = Math.abs(dx) + EPS, h = Math.abs(dy) + EPS;
      let first = null, at = dt;
      for (const e of enemies) {
        if (Math.abs(x - e.x) * 2 > e.w + w || Math.abs(y - e.y) * 2 > e.h + h || !alive(e)) continue;
        // Проверяем весь отрезок за шаг, в том числе касание угла.
        const tx = p.vx ? (e.x - p.x) / p.vx : 0, rx = p.vx ? Math.abs(e.w / (2 * p.vx)) : Infinity;
        const ty = p.vy ? (e.y - p.y) / p.vy : 0, ry = p.vy ? Math.abs(e.h / (2 * p.vy)) : Infinity;
        const enter = Math.max(0, tx - rx, ty - ry);
        if (enter > Math.min(at, tx + rx, ty + ry) + EPS) continue;
        first = e;
        at = enter;
      }
      p.x += p.vx * at;
      p.y += p.vy * at;
      p.life -= at;
      if (first) {
        if (!p.shot.hit) {
          p.shot.hit = true;
          stats.hits++;
          if (p.hot) {
            combo(sim.combo + 1);
            charge(rules.onBeat);
          }
        }
        damage(first, (p.hot ? 2 : 1) * (.5 + .5 * p.life * PELLET_SPEED / p.shot.range), p.hot);
        p.life = 0;
      }
    }
    prune(pellets, p => p.life > EPS && p.y >= 0 && p.x >= 0 && p.x <= W);
  }

  function hostile(e, x, y, angle, v, big = false) {
    if (sq(x - h.x) + sq(y - h.y + 9) < 60 * 60) return;
    v *= 1 + 0.7 * heat();
    bolts.push({ x, y, vx: v * boltScale * Math.sin(angle), vy: v * boltScale * Math.cos(angle),
      own: false, big, ownerId: e.id });
  }

  function reflect(b) {
    let closest = Infinity, angle = 0;
    for (const e of enemies) {
      if (!alive(e)) continue;
      const d = dist2(b.x, b.y, e);
      if (d < closest) {
        closest = d;
        angle = Math.atan2(e.x - b.x, b.y - e.y);
      }
    }
    b.vx = 340 * Math.sin(angle);
    b.vy = -340 * Math.cos(angle);
    b.own = true;
    b.pierced = [];
    sim.score += 50 * sim.mult;
    stats.reflected++;
    combo(sim.combo + 1);
    charge(rules.reflect);
    emit('reflect', b.x, b.y);
  }

  function updateBolts() {
    // Смерть босса может убрать из массива его пули прямо в этом цикле.
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      if (!b || b.moved === tick) continue;
      b.moved = tick;
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      if (b.own) {
        b.pierced ??= [];
        for (const e of enemies) {
          if (!alive(e) || Math.abs(b.x - e.x) > e.w / 2 + 1 || Math.abs(b.y - e.y) > e.h / 2 + 3) continue;
          if (b.pierced.includes(e.id)) continue;
          b.pierced.push(e.id);
          damage(e, 5, true);
        }
      } else {
        const dx = Math.abs(b.x - h.x), dy = Math.abs(b.y - h.y + 9);
        const r = h.batT >= 0 ? reach : h.shield > 0 ? 18 : 0;
        if (r && dx * dx + dy * dy <= r * r) reflect(b);
        else if (dx <= 4.5 && dy <= 13.5) {
          b.spent = true;
          hurt(true);
        }
      }
    }
    prune(bolts, b => !b.spent && b.x >= -5 && b.x <= W + 5 && b.y >= -6 && b.y <= sim.GROUND + 6);
  }

  function contact() {
    for (const e of enemies) {
      if (!alive(e)) continue;
      const flying = e.type === 'gull' || e.type === 'comet' || e.type === 'mini';
      if (h.batT >= 0 && e.lastBat !== lastBat && dist2(h.x, h.y - 9, e) <= reach * reach) {
        e.lastBat = lastBat;
        damage(e, 6, true);
        if (e.type === 'comet' || e.type === 'gull') {
          e.hp = 0;
          const b = { x: e.x, y: e.y, big: true };
          reflect(b);
          bolts.push(b);
        }
      } else if (flying && Math.abs(e.x - h.x) < 4 + e.w / 2 && Math.abs(e.y - h.y + 9) < 9 + e.h / 2) {
        hurt(true);
      }
    }
  }

  function warn(e, x) {
    if (tick < slowUntil) return;
    const b = { ownerId: e.id, x: clamp(x, 7, W - 7), y0: e.y, y1: sim.GROUND,
      w: 13, state: 'warn', k: 0, liveAt: tick + WARNING };
    // На телефоне оставляем проход между парой прицельных лучей.
    if (W < 300 && e.pattern === 'aim' && e.count === 2) b.outward = e.slot ? 1 : -1;
    beams.push(b);
    emit('beamWarn', b.x, b.y0);
  }

  function parry(b) {
    b.state = 'reflected';
    b.k = 0;
    b.end = tick + B;
    prune(waves, w => w.from !== b);
    stats.parries++;
    sim.score += 500 * sim.mult;
    combo(sim.combo + 1);
    charge(rules.parry);
    emit('parry', b.x, h.y - 9);
    for (const e of enemies) {
      if (e.id === b.ownerId) damage(e, 22, true);
      else if (Math.abs(e.x - b.x) <= (e.w + b.w) / 2 && e.y >= b.y0 - e.h / 2) damage(e, 12, true);
    }
  }

  function updateBeams() {
    for (const b of beams) {
      if (b.state === 'warn') {
        b.k = unit(1 - (b.liveAt - tick) / WARNING);
        if (tick < b.liveAt) continue;
        b.state = 'live';
        b.end = b.liveAt + 1.25 * B;
        if (tick >= b.end) continue;
        emit('beamLive', b.x, sim.GROUND);
        // Первый залп вдвое медленнее. С припева искры проходят около трети широкого поля.
        const waveSpeed = sim.bar < 22 ? 45 : sim.bar < 30 ? 90 : clamp(W * .29, 90, 180);
        for (const dir of [-1, 1]) {
          if (b.outward && b.outward !== dir) continue;
          waves.push({ x: b.x, dir, speed: waveSpeed, life: 1.1, from: b });
          emit('wave', b.x, sim.GROUND, { dir });
        }
      }
      if (b.state === 'reflected') {
        b.k = unit(1 - (b.end - tick) / B);
      } else {
        b.liveAt ??= tick;
        b.end ??= b.liveAt + 1.25 * B;
        b.k = unit((tick - b.liveAt) / (1.25 * B));
        if (tick >= b.end || Math.abs(h.x - b.x) > b.w / 2 + 4 || h.y < b.y0) continue;
        // Искры и колонна дают одинаковое время на ответ после вспышки.
        if (h.batT >= 0) parry(b);
        else if (!h.shield && tick - b.liveAt >= PARRY) hurt();
      }
    }
    prune(beams, b => b.state === 'warn' || tick < b.end);
    for (const w of waves) {
      if (w.from?.liveAt === tick) continue;
      w.x += w.dir * w.speed * DT;
      w.life -= DT;
      if (w.from && tick - w.from.liveAt < PARRY) continue;
      if (Math.abs(w.x - h.x) <= 6 && h.y > sim.GROUND - 9) hurt();
    }
    prune(waves, w => w.life > EPS && w.x >= 0 && w.x <= W);
  }

  function updatePickups() {
    for (const p of pickups) {
      p.y = Math.min(sim.GROUND, p.y + p.vy * DT);
      if (p.y >= sim.GROUND) {
        p.vy = 0;
        p.ttl -= DT;
      }
      if (Math.abs(h.x - p.x) > 12 || p.y < h.y - 19 || p.y > h.y + 12) continue;
      p.ttl = 0;
      if (p.kind === 'shawarma') {
        if (h.lives < h.maxLives) h.lives++;
        else sim.score += 1000 * sim.mult;
      } else if (p.kind === 'umbrella') h.shield = 6;
      else if (p.kind === 'shells') h.shells = 8;
      else if (p.kind === 'fish') {
        charge(25);
        sim.score += 300 * sim.mult;
      }
      emit('pickup', p.x, p.y, { kind: p.kind });
    }
    prune(pickups, p => p.ttl > EPS);
  }

  function spawn(type, x, y, born) {
    const [w, height, baseHp] = TYPES[type];
    const hp = baseHp ?? rules.hp[type];
    const e = { id: nextId++, type, x, y, vx: 0, vy: 0, hp: hp * hpScale,
      maxHp: hp * hpScale, hurt: 0, phase: 0, charge: 0, angle: 0,
      leaving: false, w, h: height, born };
    enemies.push(e);
    return e;
  }

  function place(e, x, y) {
    e.vx = (x - e.x) * HZ;
    e.vy = (y - e.y) * HZ;
    e.x = x;
    e.y = y;
  }

  // Уцелевшие тарелки остаются в порядке рядов, даже если крайний ряд выбит целиком.
  function trimGroups() {
    for (const g of groups) {
      prune(g.members, alive);
      if (g.extra && !g.members.length) doubleRow = clearAt - g.born < 2 * BAR_T;
    }
    prune(groups, g => g.members.length);
    prune(projectors, e => alive(e) && tick < e.until);
  }

  function rowLimit() {
    return sim.GROUND - (projectors.length ? PROJECTOR_STOP + PROJECTOR_GAP : 118);
  }

  function firstRow(g) {
    return g.members[0].row * ROW;
  }

  function lastRow(g) {
    return g.members[g.members.length - 1].row * ROW;
  }

  function leaveOldest(count) {
    for (const g of groups.splice(0, count)) {
      for (const e of g.members) e.leaving = true;
    }
  }

  function separateGroups(at) {
    // Сверху вниз, от нового строя к старым. Сдвигаем только на недостающий зазор.
    const limit = rowLimit();
    let next = -Infinity;
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      const y = Math.max(Math.min(g.y, limit - lastRow(g)), next - firstRow(g));
      if (y + lastRow(g) > limit) {
        // Ниже уже нет места ни для этого строя, ни для более старых.
        leaveOldest(i + 1);
        break;
      }
      // При повороте доводим до конца уже начатый сдвиг.
      if (at == null) g.slide += y - g.y;
      else {
        g.slide = y - g.y;
        g.slideAt = at;
      }
      g.y = y;
      next = y + lastRow(g) + ROW;
    }
  }

  function columns() {
    return clamp(Math.floor((W - 40) / 27), 5, 9);
  }

  function reinforce() {
    // Последняя тарелка может погибнуть в конце этого же шага.
    if (groups.reduce((n, g) => n + g.members.length, 0) > 2 || sim.boss || arrivals.some(a => a.entry)) {
      clearAt = tick;
      return;
    }
    const bar = Math.max(REINFORCEMENTS[0][0], Math.ceil((clearAt + B) / (2 * B)) / 2);
    if (bar * BAR_T > tick) return;
    clearAt = tick;
    if (!REINFORCEMENTS.some(([from, to]) => bar >= from && bar < to)) return;
    for (let i = cursor; i < SCRIPT.length && SCRIPT[i].bar < bar + 1; i++) {
      if (['line', 'formation', 'leave'].includes(SCRIPT[i].type)) return;
    }
    const i = nextEntry++;
    const count = Math.min(columns(), bar < 6 ? 4 : bar < 22 ? 6 : 7);
    formation({ bar, extra: true, count,
      rows: bar >= 13 && (doubleRow || heat() === 1) ? 2 : 1, enter: ENTRIES[i % ENTRIES.length],
      y: HEIGHTS[i % HEIGHTS.length], fire: bar < 6 ? 0 : 8 - 6.5 * heat() }, bar * BAR_T);
    doubleRow = false;
  }

  function formation(entry, born) {
    trimGroups();
    const cols = entry.count || columns();
    let space = 40, leaving = false;
    for (const e of enemies) if (e.type === 'saucer' && e.hp > 0) {
      space--;
      if (e.leaving) leaving = true;
    }
    if (space <= 0) {
      // Уходящие ещё видны. Повторяем попытку на следующую долю.
      if (!leaving) leaveOldest(1);
      arrivals.push({ entry, at: (Math.floor(tick / B) + 1) * B });
      return;
    }
    const count = Math.min(space, cols * (entry.rows || 1));
    const rows = Math.ceil(count / cols);
    // У первых двух стреляющих строев сценария по выстрелу до 20-й секунды.
    const every = entry.extra || entry.bar >= 22 ? entry.fire : entry.bar < 13 ? 24 : 4;
    const first = entry.extra ? 4 * B : interval(entry.bar < 10 ? entry.fire : every);
    const g = {
      extra: entry.extra,
      x: W / 2, y: Math.min(enemyY(entry.y), sim.GROUND - 118 - (rows - 1) * ROW),
      fraction: entry.y,
      cols, rows, spacing: 27, members: [], dir: entry.enter === 'right' ? -1 : 1,
      born, enter: entry.enter, step: -Infinity, dx: 0, dy: 0, gun: null,
      period: entry.fire ? interval(every) : Infinity,
    };
    g.fireAt = entry.fire ? born + ENTRY + first : Infinity;
    groups.push(g);
    for (let i = 0; i < count; i++) {
      const e = spawn('saucer', W / 2, -12, born);
      e.col = i % cols;
      e.row = Math.floor(i / cols);
      g.members.push(e);
    }
    separateGroups(born);
  }

  function pickGun(g) {
    // В каждом столбце стреляет только нижняя из оставшихся тарелок.
    const bottom = [];
    for (const e of g.members) bottom[e.col] = e;
    const guns = bottom.filter(Boolean);
    return guns[Math.floor(random() * guns.length)];
  }

  function positionGroup(g, below, resized = false) {
    const k = ease(unit((tick - g.born) / ENTRY));
    const slide = unit((tick - g.slideAt) / ENTRY);
    const half = (g.cols - 1) * g.spacing / 2;
    const hop = unit((tick - g.step) / 17);
    let x = g.x - g.dx * (1 - ease(hop));
    let y = g.y - g.slide * (1 - ease(slide)) - g.dy * (1 - ease(hop));
    if (slide === 1) y -= 2 * Math.sin(Math.PI * hop);
    if (k < 1) {
      if (g.enter === 'top') y = mix(-g.rows * ROW, y, k);
      else x = mix(g.enter === 'right' ? W + half + 14 : -half - 14, x, k);
      if (g.enter === 'arc') y += 55 * Math.sin(Math.PI * k);
    }
    // Пока нижний строй съезжает, входящий следует за ним, не пересекая его.
    y = Math.min(y, (below ? below.members[0].y - ROW : sim.GROUND - 118) - lastRow(g));
    for (const e of g.members) {
      if (resized) {
        e.y = y + ROW * e.row;
        continue;
      }
      place(e, x - half + e.col * g.spacing, y + ROW * e.row);
      e.phase = Math.floor(sim.beat) & 1;
      e.charge = 0;
    }
  }

  function march(g, below) {
    const cadence = sim.section.energy < .5 ? 2 * B : B;
    if (tick - g.born > ENTRY && tick % cadence === 0) {
      const half = (g.cols - 1) * g.spacing / 2;
      const floor = below ? below.y + firstRow(below) - ROW : rowLimit();
      const reverse = Math.abs(g.x + 5 * g.dir - W / 2) + half + 12 > W / 2;
      if (reverse) g.dir *= -1;
      g.step = tick;
      g.dx = clamp(g.x + 5 * g.dir, half + 12, W - half - 12) - g.x;
      g.dy = reverse && tick - g.slideAt >= ENTRY ? clamp(floor - lastRow(g) - g.y, 0, 7) : 0;
      g.x += g.dx;
      g.y += g.dy;
    }
    positionGroup(g, below);
    if (tick > g.fireAt) g.fireAt += Math.ceil((tick - g.fireAt) / g.period) * g.period;
    if (tick < g.fireAt - B / 2 || !canFire(g.fireAt)) return;
    if (!g.gun || !alive(g.gun)) g.gun = pickGun(g);
    const e = g.gun;
    e.charge = unit(1 - (g.fireAt - tick) / (B / 2));
    if (tick === g.fireAt) {
      const muzzle = e.y + e.h / 2;
      // В спокойных частях песни прицел шире. В припеве приходится чаще уходить.
      const spread = 55 + 140 * (1 - sim.section.energy);
      const a = Math.atan2(h.x - e.x + (random() - .5) * spread, h.y - 9 - muzzle);
      hostile(e, e.x, muzzle, a, 72 + 18 * sim.section.energy);
      emit('enemyFire', e.x, muzzle);
      g.gun = null;
      g.fireAt += g.period;
    }
  }

  function spread(i, n) {
    return W * (i + .5) / n;
  }

  function projectorY() {
    const bottom = groups[0]?.members.at(-1);
    return Math.min(bottom ? bottom.y + PROJECTOR_GAP : enemyY(.28), sim.GROUND - PROJECTOR_STOP);
  }

  function projector(e, age) {
    if (tick >= e.until) {
      e.leaving = true;
      return;
    }
    if (tick > e.next) e.next += Math.ceil((tick - e.next) / e.period) * e.period;
    let x = e.x;
    if (e.pattern === 'aim') {
      if (tick >= e.next - ENTRY) {
        let target = clamp(h.x, 16, W - 16);
        if (projectors.length === 2) {
          // Фиксируем ведущий проектор до залпа. Левый и правый не меняются местами.
          e.lead ??= h.x < W / 2 ? 0 : 1;
          const left = clamp(h.x - e.lead * PAIR, 16, W - 16 - PAIR);
          target = left + e.slot * PAIR;
        }
        x = mix(e.x, target, 1 / (e.next - tick + 1));
      }
    } else x = spread(e.slot, e.count);
    const targetY = projectorY();
    const y = age <= ENTRY || e.y === -12 ? mix(-12, targetY, ease(unit(age / ENTRY)))
      : e.y + clamp(targetY - e.y, -90 * DT, 90 * DT);
    place(e, x, y);
    for (const b of beams) if (b.ownerId === e.id) b.y0 = y;
    e.charge = e.next < slowUntil ? 0 : unit(1 - (e.next - tick) / (B / 2));
    if (tick === e.next) {
      warn(e, e.x);
      e.lead = null;
      e.next += e.period;
    }
  }

  function arrival(type, born) {
    const dir = random() < .5 ? 1 : -1;
    if (type === 'gull') {
      const e = spawn(type, dir === 1 ? -12 : W + 12, enemyY(.22), born);
      e.dir = dir;
      e.glideX = clamp(h.x - dir * 70, 12, W - 12);
      e.glide = .2 + .1 * random();
      e.glideY = enemyY(e.glide);
      e.diveAt = born + 2 * B;
    } else {
      const end = clamp(h.x + (random() - .5) * 100, 6, W - 6);
      const dx = dir * (.32 + random() * .42) * sim.GROUND;
      let start = clamp(end - dx, 6, W - 6);
      if (start === end) start = clamp(end + dx, 6, W - 6);
      const e = spawn(type, start, 7, born);
      directComet(e, end - start, sim.GROUND - e.y);
    }
  }

  function fly(e, age) {
    if (tick < e.diveAt) {
      if (e.type === 'gull') {
        const k = ease(unit(age / (2 * B)));
        place(e, mix(e.dir === 1 ? -12 : W + 12, e.glideX, k),
          e.glideY + 12 * Math.sin(Math.PI * k));
      } else if (sim.boss) {
        const a = e.phase + age * .038;
        place(e, sim.boss.x + 54 * Math.cos(a), sim.boss.y + 40 * Math.sin(a));
      } else e.leaving = true;
      return;
    }
    // После начала пикирования цель неподвижна. У игрока остаётся время уйти.
    if (!e.diving) {
      e.diving = true;
      e.fromX = e.x;
      e.fromY = e.y;
      e.toX = h.x;
      e.dir = Math.sign(e.toX - e.fromX) || 1;
    }
    const diveBeats = e.type === 'gull' && e.born < 46 * BAR_T ? 2.5 : 2;
    const k = (tick - e.diveAt) / (diveBeats * B);
    if (k >= 2) {
      e.hp = 0;
      return;
    }
    const dx = e.toX - e.fromX;
    const x = k <= 1 ? e.fromX + dx * k : e.toX + e.dir * Math.max(90, Math.abs(dx)) * (k - 1);
    place(e, x, mix(e.fromY, sim.GROUND - 9, Math.sin(Math.PI * k / 2)));
    e.angle = Math.atan2(e.vy, Math.abs(e.vx));
    if (k > 1 && (x < -12 || x > W + 12)) e.hp = 0;
  }

  function directComet(e, dx, dy) {
    e.angle = Math.atan2(dx, dy);
    e.vx = Math.sin(e.angle) * 190;
    e.vy = Math.cos(e.angle) * 190;
  }

  function comet(e, age) {
    e.charge = age < B ? (age + 1) / B : 0;
    if (age < B) return;
    e.x += e.vx * DT;
    e.y += e.vy * DT;
    if (e.y >= sim.GROUND) {
      e.x -= (e.y - sim.GROUND) * e.vx / e.vy;
      e.y = sim.GROUND;
      e.hp = 0;
      emit('hit', e.x, sim.GROUND, { dmg: 0, big: false });
    }
  }

  function cupAttack(e, mode, time) {
    const y = e.y + e.h / 2;
    if (mode === 1) {
      // На первом круге один залп колонн за два такта.
      if (time % interval(8) === 0) {
        warn(e, h.x);
        if (e.phase >= 2) warn(e, h.x < W / 2 ? h.x + 52 : h.x - 52);
      }
      return;
    }
    const fan = mode === 0, period = interval(fan ? 2 : 4);
    if (!canFire(tick + (period - time % period) % period)) return;
    e.charge = unit(1 - (period - time % period) / (B / 2));
    if (time % period) return;
    const n = (fan ? 3 : 10) + 2 * (e.phase - 1);
    const angle = Math.atan2(h.x - e.x, h.y - 9 - y);
    for (let i = 0; i < n; i++) {
      const a = angle + (fan ? (i - (n - 1) / 2) * .24 : i * Math.PI * 2 / n);
      hostile(e, e.x, y, a, fan ? 95 : 70, true);
    }
    emit('enemyFire', e.x, y);
  }

  function potAttack(e, mode, time) {
    if (mode === 0) {
      const period = interval(1);
      if (canFire(tick + period - time % period)) e.charge = (time % period) / period;
      if (time % period === 0 && canFire(tick)) {
        // Край носика на рисунке чайника — (3, 16) от левого верхнего угла.
        const x = e.x - 53, y = e.y - 25;
        const target = W / 2 + .44 * W * Math.sin(time * Math.PI / (4 * B));
        hostile(e, x, y, Math.atan2(target - x, sim.GROUND - y), 110, true);
        emit('enemyFire', x, y);
      }
    } else if (mode === 1 && time % interval(8) === 0) {
      for (let i = 0; i < 3; i++) warn(e, spread(i, 3));
    } else if (mode === 2 && time === 0 && canFire(tick)) {
      for (let i = 0; i < 3; i++) {
        const m = spawn('mini', e.x, e.y, tick);
        m.phase = i * Math.PI * 2 / 3;
        m.diveAt = tick + (2 + i) * B;
      }
    }
    if (e.phase === 3 && time % interval(1) === 0 && canFire(tick)) {
      // Одна и та же дорожка остаётся открытой на несколько залпов подряд.
      if (e.lane == null || time % (4 * B) === 0) e.lane = clamp(h.x, 24, W - 24);
      for (let x = 9; x < W; x += 22) {
        if (Math.abs(x - e.lane) > 22) hostile(e, x, 5, 0, 105);
      }
      emit('enemyFire', e.lane, 5);
    }
  }

  function bossPhase(e) {
    const phase = e.hp <= e.maxHp / 3 ? 3 : e.hp <= e.maxHp * 2 / 3 ? 2 : 1;
    if (phase === e.phase) return;
    e.phase = phase;
    emit('bossPhase', e.x, e.y, { id: e.type, phase });
  }

  function boss(e, age) {
    if (e.dying) {
      const d = tick - e.deathTick;
      if (d >= 4 * B) {
        e.dying = false;
        if (sim.boss === e) sim.boss = null;
      } else if (d > 0 && d % (B / 2) === 0) {
        e.hurt = 1;
        emit('hit', e.x + (random() - .5) * e.w, e.y + (random() - .5) * e.h,
          { dmg: 0, big: true });
      }
      return;
    }
    if (tick >= e.until) {
      e.leaving = true;
      if (sim.boss === e) sim.boss = null;
      if (tick - e.until > HZ) e.hp = 0;
      emit('bossEscaped', e.x, e.y, { id: e.type });
      return;
    }
    const t = age / BAR_T, cup = e.type === 'cup';
    const radius = Math.min(cup ? 92 : 78, W / 2 - (cup ? 36 : 57));
    const x = W / 2 + radius * Math.sin(t * Math.PI / 2);
    const y = enemyY(cup ? .31 : .36) + 16 * Math.sin(t * Math.PI);
    place(e, x, y);
    const mode = Math.floor(t / 2) % 3, time = age % (2 * BAR_T);
    e.charge = 0;
    if (cup) cupAttack(e, mode, time);
    else potAttack(e, mode, time);
  }

  function updateEnemies() {
    trimGroups();
    reinforce();
    for (let i = 0; i < groups.length; i++) march(groups[i], groups[i - 1]);
    for (const e of enemies) {
      e.hurt = decay(e.hurt, DT * 8);
      const age = tick - e.born;
      if (e.leaving) {
        e.vy = -190;
        e.vx = 0;
        e.y += DT * e.vy;
        if (e.y < -e.h) e.hp = 0;
      } else if (e.type === 'projector') projector(e, age);
      else if (e.type === 'gull' || e.type === 'mini') fly(e, age);
      else if (e.type === 'comet') comet(e, age);
      else if (isBoss(e)) boss(e, age);
    }
  }

  function script(entry, born) {
    switch (entry.type) {
      case 'line':
      case 'formation':
        formation(entry, born);
        break;
      case 'leave':
        // Учитываем последнюю зачистку до ухода уцелевших тарелок.
        trimGroups();
        rest();
        for (const e of enemies) if (!isBoss(e)) e.leaving = true;
        groups.length = arrivals.length = 0;
        clearAt = tick;
        break;
      case 'projectors':
        if (born + entry.lives * BAR_T <= tick) break;
        for (let i = 0; i < entry.count; i++) {
          const e = spawn('projector', spread(i, entry.count), -12, born);
          projectors.push(e);
          e.slot = i;
          e.count = entry.count;
          e.pattern = entry.pattern;
          e.period = interval(entry.bar < 30 ? 2 * entry.every : entry.every);
          e.next = born + ENTRY;
          e.until = born + entry.lives * BAR_T;
        }
        // Пока проекторы входят, освобождаем для них место под нижним рядом.
        trimGroups();
        separateGroups(born);
        break;
      case 'gulls':
      case 'comets': {
        // В первой плотной стае оставляем паузу в три удара между чайками.
        const stride = entry.type === 'gulls' && entry.every < 2 ? 2 : 1;
        for (let i = 0; i < entry.count; i += stride) {
          const at = born + i * entry.every * B;
          if (at >= tick) arrivals.push({ type: entry.type === 'gulls' ? 'gull' : 'comet', at });
        }
        break;
      }
      case 'boss': {
        const e = spawn(entry.id, W / 2, enemyY(.32), born);
        e.minAge = (entry.id === 'cup' ? 5 : 9) * BAR_T;
        e.until = entry.until * BAR_T;
        e.phase = 1;
        sim.boss = e;
        emit('bossIn', e.x, e.y, { id: entry.id });
        break;
      }
      case 'pickup': {
        const x = clamp(h.x + (random() - .5) * Math.min(W * .8, 260), 12, W - 12);
        const y = 12 + 28 * (tick - born) * DT;
        const ttl = 6 - Math.max(0, y - sim.GROUND) / 28;
        if (ttl > 0) pickups.push({ x, y: Math.min(sim.GROUND, y), vy: 28, kind: entry.kind, ttl });
        break;
      }
      case 'hint':
        hintUntil = born + 6 * B;
        if (tick < hintUntil) {
          sim.hint = { key: entry.key, k: 0 };
          emit('hint', h.x, h.y, { key: entry.key });
        }
        break;
    }
  }

  function clock() {
    sim.t = tick / HZ;
    sim.beat = tick / B;
    sim.bar = tick / BAR_T;
    const section = sectionAt(sim.bar);
    if (section !== sim.section) {
      sim.section = section;
      emit('section', W / 2, H * .3, { section });
    }
    if (tick % B === 0) emit('beat', h.x, h.y, { n: sim.beat, bar: sim.bar });
    while (cursor < SCRIPT.length && SCRIPT[cursor].bar * BAR_T <= tick) {
      const entry = SCRIPT[cursor++];
      script(entry, entry.bar * BAR_T);
    }
    for (let i = arrivals.length - 1; i >= 0; i--) {
      const a = arrivals[i];
      if (a.at > tick) continue;
      if (a.entry) formation(a.entry, a.at);
      else if (a.at === tick) arrival(a.type, a.at);
      arrivals.splice(i, 1);
    }
    if (sim.hint) {
      if (tick >= hintUntil) sim.hint = null;
      else sim.hint.k = 1 - (hintUntil - tick) / (6 * B);
    }
    if (sim.combo && tick - lastCombo >= 6 * B) {
      const times = Math.floor((tick - lastCombo) / (6 * B));
      combo(Math.floor(sim.combo / 2 ** times));
    }
  }

  function timers(seconds) {
    h.shield = decay(h.shield, seconds);
    h.shells = decay(h.shells, seconds);
    h.inv = decay(h.inv, seconds);
  }

  function finish() {
    sim.status = 'won';
    h.state = 'win';
    emit('won');
  }

  function step(input, edgeTime) {
    tick++;
    clock();
    timers(DT);
    updateEnemies();
    if (tick >= END) return finish();
    moveHero(input);
    if (!hard) aimAt(input.aim, true);
    updatePickups();
    const held = fireHeld;
    if (edgeTime !== undefined) controls(input, edgeTime);
    if (held && fireHeld && tick % rules.step === 0) shoot(sim.t, false);
    updateSuper();
    updatePellets();
    contact();
    updateBolts();
    updateBeams();
    if (sim.boss && alive(sim.boss)) bossPhase(sim.boss);
    prune(enemies, e => e.hp > 0 || e.dying);
    if (locked && !alive(locked)) aimAt(input.aim, false);
    if (sim.status === 'play') {
      h.state = tick < hurtUntil ? 'hurt' : h.y < sim.GROUND || h.vy < 0 ? 'jump'
        : Math.abs(h.vx) > .1 ? 'run' : 'idle';
    }
  }

  function advanceTo(songT, input = {}) {
    if (sim.status !== 'play' || !Number.isFinite(songT) || songT < sim.t - EPS) return;
    const goal = Math.min(END, Math.floor(songT * HZ + EPS));
    if (goal === tick) {
      if (!hard) aimAt(input.aim, false);
      controls(input, songT);
      return;
    }
    // При большом разрыве сразу переходим к последней четверти секунды.
    const skip = goal - tick - HZ / 4;
    if (skip > 0) {
      tick += skip;
      timers(skip * DT);
      if (skip > HZ * 3) {
        bolts.length = pellets.length = beams.length = waves.length = 0;
        for (const e of enemies) {
          if (e.leaving || e.type === 'comet') e.hp = 0;
        }
      }
      for (const p of pickups) {
        const y = p.y + 28 * skip * DT;
        p.ttl -= Math.max(0, y - sim.GROUND) / 28;
        p.y = Math.min(sim.GROUND, y);
      }
      prune(pickups, p => p.ttl > 0);
    }
    while (tick < goal && sim.status === 'play') step(input, tick + 1 === goal ? songT : undefined);
  }

  function resize(width, height) {
    if (W === width && H === height) return;
    const sx = width / W, sy = (height - 26) / sim.GROUND;
    const ground = height - 26;
    const scaleX = x => clamp(x * sx, 0, width);
    const scaleY = y => clamp(y * sy, 0, ground);
    h.x = clamp(h.x * sx, 6, width - 6);
    h.y = clamp(ground - (sim.GROUND - h.y), 0, ground);
    trimGroups();
    for (const g of groups) {
      g.spacing = Math.min(g.spacing * sx, (width - 24) / (g.cols - 1));
      const half = g.spacing * (g.cols - 1) / 2;
      g.x = clamp(g.x * sx, 12 + half, width - 12 - half);
      g.y = Math.min(g.y + enemyY(g.fraction, height) - enemyY(g.fraction),
        ground - 118 - lastRow(g));
      g.dx *= sx;
      g.dy *= sy;
    }
    for (const e of enemies) {
      e.x = scaleX(e.x);
      e.y = scaleY(e.y);
      if (e.type === 'comet' && !e.leaving) directComet(e, e.vx * sx, e.vy * sy);
      if (e.glideX != null) {
        e.glideX = scaleX(e.glideX);
        e.glideY = enemyY(e.glide, height);
      }
      if (e.fromX != null) {
        e.fromX = scaleX(e.fromX);
        e.toX = scaleX(e.toX);
        e.fromY = scaleY(e.fromY);
      }
      if (e.lane != null) e.lane = scaleX(e.lane);
    }
    for (const list of [bolts, pellets, pickups]) {
      for (const p of list) {
        p.x = scaleX(p.x);
        p.y = scaleY(p.y);
      }
    }
    for (const b of beams) {
      b.x = scaleX(b.x);
      b.y0 = scaleY(b.y0);
      b.y1 = ground;
    }
    for (const w of waves) w.x = scaleX(w.x);
    star.x = scaleX(star.x);
    sim.W = W = width;
    sim.H = H = height;
    sim.GROUND = ground;
    separateGroups();
    for (let i = 0; i < groups.length; i++) positionGroup(groups[i], groups[i - 1], true);
    // При сужении экрана не сжимаем пару и проход между её лучами.
    if (projectors.length === 2) {
      const [a, b] = projectors;
      if (b.x - a.x < PAIR) {
        a.x = clamp((a.x + b.x - PAIR) / 2, 16, W - 16 - PAIR);
        b.x = a.x + PAIR;
      }
    }
    for (const e of projectors) {
      e.y = mix(-12, projectorY(), ease(unit((tick - e.born) / ENTRY)));
      for (const b of beams) if (b.ownerId === e.id) {
        b.x = e.x;
        b.y0 = e.y;
      }
    }
    if (!hard) aimAt(null, false);
  }

  // Строй входит заново, а возраст босса считаем с начала его фразы.
  let previous = null;
  while (cursor < SCRIPT.length && SCRIPT[cursor].bar * BAR_T < tick) {
    const entry = SCRIPT[cursor++];
    if (entry.type === 'formation') previous = entry;
    if (entry.type === 'leave') previous = null;
    if (entry.type === 'boss' && tick < entry.until * BAR_T) script(entry, entry.bar * BAR_T);
  }
  const current = SCRIPT[cursor];
  if (previous && !(current?.bar * BAR_T === tick && ['formation', 'leave'].includes(current.type))) {
    formation(previous, tick);
  }
  clock();
  updateEnemies();
  if (tick === END) finish();
  return sim;
}
