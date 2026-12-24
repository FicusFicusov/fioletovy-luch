import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../js/sim.js';
import { BAR, BEAT, DURATION, SECTIONS, sectionAt } from '../js/song.js';

const DT = 1 / 120;
const make = (options = {}) => createSim({ W: 195, H: 310, ...options });
const near = (actual, expected, eps = 1e-7) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${actual} ≠ ${expected}`);

function until(s, time, input = {}) {
  while (s.t + .1 < time && s.status === 'play') s.advanceTo(s.t + .1, input);
  s.advanceTo(time, input);
}
const events = (s, type) => s.drainEvents().filter(e => e.type === type);

test('Границы попадания в бит и расширенное окно героя rhythm', () => {
  for (const hero of ['speed', 'reach', 'rhythm']) {
    const window = hero === 'rhythm' ? .115 : .08;
    for (const sign of [-1, 1]) {
      for (const error of [0, .001]) {
        const s = make({ hero });
        until(s, BEAT + sign * (window + error) - DT);
        s.advanceTo(BEAT + sign * (window + error), { fire: true });
        assert.equal(events(s, 'shot')[0].onBeat, !error);
        assert.equal(s.pellets.length, 7);
        assert.ok(s.pellets.every(p => p.hot === !error));
        assert.equal(s.stats.accuracyOnBeat, Number(!error));
      }
    }
  }
});

// Точные столкновения на пустой набережной до появления первой эскадры.
function target(s, dx, height, hp = 50, w = 16) {
  const e = { type: 'saucer', id: -s.enemies.length - 1, x: s.hero.x + dx, y: s.GROUND - height,
    w, h: 10, hp, maxHp: hp, hurt: 0, leaving: false };
  s.enemies.push(e);
  return e;
}

function bolt(s, dx = 0, dy = 0) {
  const b = { x: s.hero.x + dx, y: s.hero.y - 9 + dy, vx: 0, vy: 0, own: false, big: false };
  s.bolts.push(b);
  return b;
}

function give(s, kind) {
  s.pickups.push({ kind, x: s.hero.x, y: s.hero.y, vy: 0, ttl: 6 });
  s.advanceTo(s.t + DT);
}

test('Удержание стреляет обычной дробью по долям, повторное нажатие ждёт перезарядки', () => {
  const s = make();
  const held = { fire: true };
  s.advanceTo(0, held);
  assert.equal(s.pellets.length, 7);
  near(Math.atan2(s.pellets[0].vx, -s.pellets[0].vy), -9 * Math.PI / 180);
  assert.ok(s.pellets.every(p => Math.abs(Math.hypot(p.vx, p.vy) - 420) < 1e-6));
  until(s, 3 * BEAT, held);
  const list = s.drainEvents();
  assert.deepEqual(list.filter(e => e.type === 'shot').map(e => e.onBeat), [true, false, false, false]);
  assert.equal(list.filter(e => e.type === 'pump').length, 3);
  assert.equal(s.stats.accuracyOnBeat, .25);
  s.advanceTo(s.t + .03);
  s.advanceTo(s.t + .05, held);
  assert.equal(events(s, 'dry').length, 1);
  until(s, 3 * BEAT + .3);
  s.advanceTo(3.8 * BEAT, held);
  assert.equal(events(s, 'shot').length, 1);
  until(s, 2.2);
  assert.equal(s.pellets.length, 0);
  assert.equal(s.combo, 0);
  assert.equal(s.super.meter, 0);
});

test('Горячая дробь удваивает урон, бонус за попадание один на выстрел, на дальности урон падает', () => {
  function shoot(t, height, w) {
    const s = make();
    const e = target(s, 0, height, 50, w);
    until(s, t);
    s.advanceTo(t, { fire: true });
    until(s, t + .6);
    return { s, dmg: 50 - e.hp };
  }
  const hot = shoot(0, 100, 40), cold = shoot(.2, 100, 40);
  near(hot.dmg, cold.dmg * 2);
  assert.equal(hot.s.combo, 1);
  assert.equal(hot.s.super.meter, 2);
  assert.equal(cold.s.combo, 0);
  assert.ok(shoot(.2, 80, 2).dmg > shoot(.2, 220, 2).dmg);
  assert.equal(shoot(.2, 263, 2).dmg, 0);
});

test('Прицел ограничен, автоприцел плавно ведёт ближайшую цель, бегун быстрее на 22 %', () => {
  const s = make();
  target(s, 35, 100);
  s.advanceTo(DT);
  assert.ok(s.hero.aim > 0 && s.hero.aim < .1);
  until(s, .5);
  near(s.hero.aim, Math.atan2(35, 88), .002);
  for (const sign of [-1, 1]) {
    s.advanceTo(s.t + DT, { aim: { x: s.hero.x + sign, y: s.GROUND } });
    near(s.hero.aim, sign * 70 * Math.PI / 180);
  }
  for (const hero of ['speed', 'reach']) {
    const runner = make({ hero });
    until(runner, .2, { move: 1 });
    near(runner.hero.vx, 118 * (hero === 'speed' ? 1.22 : 1));
    assert.equal(runner.hero.state, 'run');
    assert.equal(runner.hint, null);
  }
});

test('Бита отбивает все лучи в радиусе. Фиолетовый луч пробивает две цели по одному разу', () => {
  const s = make();
  const nearEnemy = target(s, 0, 72), farEnemy = target(s, 0, 140);
  const first = bolt(s, 0, -22);
  s.advanceTo(DT, { bat: true });
  assert.ok(first.own);
  near(first.vy, -340);
  near(first.vx, 0);
  assert.equal(s.hero.lives, 3);
  assert.equal(s.stats.reflected, 1);
  assert.equal(s.score, 50);
  assert.equal(s.super.meter, 3);
  until(s, .5, { bat: true });
  assert.deepEqual([nearEnemy.hp, farEnemy.hp], [45, 45]);
  assert.equal(s.hero.batT, -1);
  assert.equal(events(s, 'batSwing').length, 1);
  for (const hero of ['reach', 'speed']) {
    const t = make({ hero });
    const a = bolt(t, 31), b = bolt(t, 24);
    t.advanceTo(DT, { bat: true });
    assert.equal(a.own, hero === 'reach');
    assert.ok(b.own);
    const enemy = target(t, -21, 10);
    until(t, .16);
    assert.equal(enemy.hp, 44);
    t.advanceTo(.25, { bat: true });
    assert.equal(t.hero.batT, -1);
    t.advanceTo(.3);
    t.advanceTo(.38, { bat: true });
    assert.ok(t.hero.batT >= 0);
  }
});

test('Парирование работает до вспышки, точно в неё и в пределах 140 мс после', () => {
  const start = 16 * BAR, live = start + 4 * BEAT;
  for (const shift of [-.14, 0, .14]) {
    const s = make({ startBar: 16 });
    until(s, live - 2 * BEAT);
    assert.equal(s.beams.length, 1);
    const beam = s.beams[0];
    assert.equal(beam.state, 'warn');
    assert.equal(beam.w, 13);
    const owner = s.enemies.find(e => e.id === beam.ownerId);
    owner.hp = owner.maxHp = 40;
    const extra = target(s, 0, 75);
    until(s, live + shift - DT);
    s.advanceTo(live + shift, { bat: true });
    until(s, Math.max(live, live + shift) + DT);
    assert.equal(beam.state, 'reflected');
    assert.equal(s.stats.parries, 1);
    assert.equal(s.stats.damageTaken, 0);
    assert.equal(s.waves.length, 0);
    assert.equal(owner.hp, 18);
    assert.equal(extra.hp, 38);
    // На этой отметке часть строя тоже попадает под отражённую колонну.
    assert.equal(s.score, 500 + 100 * s.stats.kills);
    assert.equal(s.super.meter, 20 + 4 * s.stats.kills);
    assert.equal(events(s, 'parry').length, 1);
    until(s, live + Math.max(shift, 0) + BEAT - .03);
    assert.ok(s.beams.includes(beam));
    until(s, s.t + .06);
    assert.ok(!s.beams.includes(beam));
  }
});

test('Неотбитая колонна живёт 1,25 доли, наносит урон один раз. Зонт её блокирует', () => {
  for (const protectedHero of [false, true]) {
    const s = make({ startBar: 16 });
    const live = s.t + 4 * BEAT;
    if (protectedHero) give(s, 'umbrella');
    until(s, live);
    assert.equal(s.beams[0].state, 'live');
    assert.equal(s.waves.length, 2);
    until(s, live + 1.25 * BEAT);
    assert.equal(s.beams.length, 0);
    assert.equal(s.hero.lives, protectedHero ? 3 : 2);
    assert.equal(s.stats.damageTaken, protectedHero ? 0 : 1);
  }
});

test('Две встречные искры можно перепрыгнуть. Короткое нажатие даёт низкий прыжок', () => {
  for (const jump of [false, true]) {
    const s = make({ startBar: 22.5 });
    const live = s.t + 4 * BEAT;
    until(s, live);
    assert.equal(s.waves.length, 4);
    assert.ok(s.beams[1].x - s.beams[0].x - 13 >= 34);
    until(s, live + .25);
    s.advanceTo(s.t, { jump });
    until(s, live + .56, { jump });
    near(s.GROUND - s.hero.y, jump ? 46 : 0, .05);
    until(s, live + 1.15, { jump });
    assert.equal(s.hero.lives, jump ? 3 : 2);
    assert.equal(s.waves.length, 0);
    assert.equal(s.hero.y, s.GROUND);
    assert.equal(events(s, 'land').length, Number(jump));
  }
  const tap = make();
  tap.advanceTo(0, { jump: true });
  tap.advanceTo(.05);
  until(tap, .14);
  assert.ok(tap.GROUND - tap.hero.y > 0 && tap.GROUND - tap.hero.y < 28);
  until(tap, .49);
  assert.equal(tap.hero.y, tap.GROUND);
});

test('Шаурма, зонт, патроны и рыба. Длительность эффектов и счёт при полных жизнях', () => {
  const s = make();
  give(s, 'shawarma');
  assert.equal(s.hero.lives, 4);
  give(s, 'shawarma');
  assert.equal(s.score, 1000);
  give(s, 'fish');
  assert.equal(s.super.meter, 25);
  assert.equal(s.score, 1300);
  give(s, 'umbrella');
  const begin = s.t;
  assert.equal(s.hero.shield, 6);
  const b = bolt(s, 0, -14);
  give(s, 'shells');
  assert.ok(b.own);
  assert.equal(s.hero.shells, 8);
  s.advanceTo(s.t, { fire: true });
  assert.equal(s.pellets.length, 13);
  near(Math.atan2(s.pellets[12].vx, -s.pellets[12].vy), 20 * Math.PI / 180);
  until(s, begin + 6);
  assert.equal(s.hero.shield, 0);
  near(s.hero.shells, 2 + DT);
  until(s, begin + 8 + DT);
  assert.equal(s.hero.shells, 0);
});

test('Парашют падает со скоростью 28, приз остаётся на земле шесть секунд', () => {
  const s = make({ startBar: 54 });
  const p = s.pickups[0];
  const y = p.y;
  const landAt = s.t + (s.GROUND - y) / 28;
  until(s, s.t + 1, { move: 1 });
  near(p.y, y + 28);
  assert.equal(p.ttl, 6);
  s.hero.inv = 20;
  until(s, landAt + 5.95);
  assert.ok(s.pickups.includes(p));
  assert.equal(p.y, s.GROUND);
  assert.equal(p.vy, 0);
  until(s, landAt + 6.05);
  assert.ok(!s.pickups.includes(p));
});

test('Супер очищает розовые атаки, защищает четыре доли и даёт три импульса по сетке', () => {
  const s = make({ startBar: 82 });
  for (let i = 0; i < 4; i++) give(s, 'fish');
  assert.equal(s.super.meter, 100);
  assert.equal(s.super.ready, true);
  assert.equal(events(s, 'superReady').length, 1);
  s.beams.push({ x: s.hero.x, y0: 30, y1: s.GROUND, state: 'live', w: 13, k: 0 });
  const violet = bolt(s, 14, -30);
  violet.own = true;
  const extra = target(s, 60, 100);
  const start = s.t;
  s.advanceTo(start, { super: true });
  assert.equal(s.beams.length, 0);
  assert.deepEqual(s.bolts, [violet]);
  assert.equal(s.super.ready, false);
  assert.equal(s.super.meter, 0);
  bolt(s);
  for (let i = 1; i <= 3; i++) {
    const at = 82 * BAR + i * BEAT;
    until(s, at - DT);
    assert.equal(s.boss.hp, 250 - 22 * (i - 1));
    until(s, at);
    assert.equal(s.boss.hp, 250 - 22 * i);
    assert.equal(extra.hp, 50 - 6 * i);
    assert.equal(s.super.active, true);
    near(s.super.x, s.super.k * s.W);
  }
  until(s, start + 4 * BEAT);
  assert.equal(s.super.active, false);
  assert.equal(s.hero.lives, 3);
  assert.deepEqual(s.drainEvents().filter(e => e.type.startsWith('super')).map(e => e.type),
    ['superStart', 'superPulse', 'superPulse', 'superPulse', 'superEnd']);
});

test('Чашка меняет веер на колонну и кольцо, живой босс улетает на границе следующей части', () => {
  const s = make({ startBar: 46 });
  s.hero.inv = DURATION;
  assert.equal(s.boss.type, 'cup');
  assert.equal(s.boss.hp, 110);
  assert.equal(s.bolts.length, 5);
  assert.equal(events(s, 'bossIn')[0].id, 'cup');
  until(s, 46.5 * BAR - DT);
  assert.equal(s.bolts.length, 5);
  until(s, 46.5 * BAR);
  assert.equal(s.bolts.length, 10);
  until(s, 48 * BAR);
  assert.equal(s.beams[0].state, 'warn');
  assert.equal(s.beams[0].x, s.hero.x);
  until(s, 48.5 * BAR);
  assert.equal(s.beams[0].state, 'live');
  until(s, 50 * BAR);
  assert.equal(s.bolts.length, 10);
  assert.ok(s.bolts.some(b => b.vy < 0));
  until(s, 54 * BAR);
  assert.equal(s.boss, null);
  assert.equal(events(s, 'bossEscaped')[0].id, 'cup');
  assert.deepEqual(s.stats.bossesKilled, []);
});

test('Чайник стреляет по полдоли, затем даёт три колонны, выпускает чашки и оставляет проход в дожде', () => {
  for (const W of [195, 480]) {
    const s = make({ W, startBar: 82 });
    s.hero.inv = DURATION;
    assert.equal(s.boss.hp, 250);
    assert.equal(s.bolts.length, 1);
    near(s.bolts[0].x, s.boss.x - 53);
    near(s.bolts[0].y, s.boss.y - 25);
    until(s, s.t + BEAT / 2);
    assert.equal(s.bolts.length, 2);
    assert.notEqual(s.bolts[0].vx, s.bolts[1].vx);
    until(s, 84 * BAR);
    assert.equal(s.beams.length, 3);
    for (let i = 1; i < 3; i++) assert.ok(s.beams[i].x - s.beams[i - 1].x - 13 >= 34);
    until(s, 86 * BAR);
    const minis = s.enemies.filter(e => e.type === 'mini');
    assert.equal(minis.length, 3);
    assert.ok(minis.every(e => e.hp === 4));
    s.boss.hp = 80;
    until(s, 86 * BAR + BEAT);
    const rain = s.bolts.filter(b => b.y < 8 && b.vy > 0);
    assert.ok(rain.length >= 4);
    assert.ok(rain.every(b => Math.abs(b.x - s.hero.x) > 20));
    until(s, 86 * BAR + 4 * BEAT);
    assert.ok(minis[0].y >= s.GROUND - 10);
    until(s, DURATION);
    assert.equal(s.status, 'won');
    assert.equal(s.hero.state, 'win');
    assert.equal(s.boss, null);
    assert.deepEqual(s.drainEvents().slice(-2).map(e => e.type), ['bossEscaped', 'won']);
  }
});

test('У каждого босса три фазы. Смерть убирает снаряды, цепочка взрывов длится четыре доли', () => {
  for (const [startBar, id] of [[46, 'cup'], [82, 'pot']]) {
    const s = make({ startBar });
    s.hero.inv = DURATION;
    const boss = s.boss;
    for (let i = 0; i < 13 * BAR / DT && boss.hp > 0; i++) {
      s.advanceTo(startBar * BAR + i * DT, { fire: i % 48 === 0 });
    }
    assert.equal(boss.hp, 0);
    assert.deepEqual(s.stats.bossesKilled, [id]);
    assert.ok(s.bolts.every(b => b.own));
    const list = s.drainEvents();
    assert.deepEqual(list.filter(e => e.type === 'bossPhase').map(e => e.phase), [2, 3]);
    assert.deepEqual(list.filter(e => e.type === 'bossKill').map(e => e.id), [id]);
    const kill = list.find(e => e.type === 'kill' && e.enemy === id);
    assert.ok(kill.score >= (id === 'cup' ? 5000 : 15000));
    const end = s.t + 4 * BEAT;
    until(s, end - DT);
    assert.ok(s.enemies.includes(boss));
    assert.ok(events(s, 'hit').filter(e => e.big && e.dmg === 0).length >= 3);
    until(s, end);
    assert.ok(!s.enemies.includes(boss));
    assert.equal(s.boss, null);
    assert.equal(events(s, 'bossEscaped').length, 0);
  }
});

test('Строй входит, идёт шагами и стреляет после полудоли подсветки. На бис быстрее и прочнее', () => {
  const normal = make({ startBar: 6 }), encore = make({ startBar: 6, loop: 1 });
  const w = make({ startBar: 6, W: 480 });
  assert.equal(normal.enemies.length, 10);
  assert.equal(w.enemies.length, 18);
  near(encore.enemies[0].hp, normal.enemies[0].hp * 1.35);
  const start = normal.t;
  until(normal, start + 2 * BEAT);
  const first = normal.enemies[0], x = first.x;
  near(normal.enemies[1].x - x, 27);
  near(normal.enemies[5].y - first.y, 17);
  until(normal, start + 3.5 * BEAT);
  near(Math.abs(x - first.x), 5);
  until(normal, start + 5.75 * BEAT);
  const gun = normal.enemies.find(e => e.charge > 0);
  near(gun.charge, .5);
  assert.ok(gun.y > first.y);
  assert.equal(normal.bolts.length, 0);
  until(normal, start + 6 * BEAT);
  assert.equal(normal.bolts.length, 1);
  const b = normal.bolts[0];
  near(Math.hypot(b.vx, b.vy), 95 + 25 * normal.section.energy);
  until(encore, start + 5.3 * BEAT);
  const fast = encore.bolts[0];
  near(Math.hypot(fast.vx, fast.vy), Math.hypot(b.vx, b.vy) * 1.15);
  until(normal, 10 * BAR);
  assert.equal(normal.enemies.length, 15);
});

test('У кометы сначала след на одну долю, при падении нет искр, бита превращает её в снаряд', () => {
  const edge = make({ startBar: 55.5 });
  until(edge, 56 * BAR, { move: -1 });
  assert.equal(edge.hero.x, 6);
  assert.ok(edge.enemies.find(e => e.type === 'comet').vx < 0);
  const s = make({ startBar: 56 });
  const c = s.enemies.find(e => e.type === 'comet');
  const y = c.y;
  until(s, 56 * BAR + BEAT - DT);
  near(c.y, y);
  assert.ok(c.charge > .9);
  until(s, 56 * BAR + BEAT + DT);
  assert.ok(c.y > y && c.charge === 0);
  near(Math.hypot(c.vx, c.vy), 190);
  until(s, 56 * BAR + 2.5);
  assert.ok(!s.enemies.includes(c));
  assert.equal(s.waves.length, 0);
  const t = make({ startBar: 56 });
  const rock = t.enemies.find(e => e.type === 'comet');
  until(t, t.t + BEAT);
  rock.x = t.hero.x;
  rock.y = t.hero.y - 23;
  t.advanceTo(t.t + DT, { bat: true });
  assert.ok(!t.enemies.includes(rock));
  assert.ok(t.bolts.some(b => b.own && b.vy < 0));
  assert.equal(t.stats.damageTaken, 0);
});

test('Комбо поднимает множитель до ×8, без действий уменьшается вдвое, урон обнуляет его', () => {
  const s = make();
  for (let i = 0; i < 56; i++) bolt(s);
  s.advanceTo(DT, { bat: true });
  assert.equal(s.combo, 56);
  assert.equal(s.mult, 8);
  assert.equal(s.bestCombo, 56);
  assert.equal(s.score, 8 * 50 * (1 + 2 + 3 + 4 + 5 + 6 + 7));
  assert.deepEqual(events(s, 'comboUp').map(e => e.mult), [2, 3, 4, 5, 6, 7, 8]);
  until(s, DT + 6 * BEAT);
  assert.equal(s.combo, 28);
  assert.equal(s.mult, 4);
  bolt(s);
  s.advanceTo(s.t + DT);
  assert.equal(s.combo, 0);
  assert.equal(s.mult, 1);
  assert.equal(s.hero.inv, 1.4);
  assert.equal(s.hero.state, 'hurt');
  bolt(s);
  s.advanceTo(s.t + DT);
  assert.equal(s.hero.lives, 2);
  for (let i = 0; i < 2; i++) {
    until(s, s.t + 1.4);
    bolt(s);
    s.advanceTo(s.t + DT);
  }
  assert.equal(s.status, 'dead');
  assert.equal(s.hero.state, 'dead');
  assert.equal(s.stats.damageTaken, 3);
  const end = s.t;
  s.advanceTo(DURATION);
  assert.equal(s.t, end);
  assert.equal(events(s, 'death').length, 1);
});

test('Смена ширины в прыжке сохраняет высоту, переносит строй, снаряды, предупреждение и приз', () => {
  const s = make({ startBar: 16 });
  until(s, s.t + 2 * BEAT);
  s.advanceTo(s.t, { jump: true, fire: true });
  until(s, s.t + .12, { jump: true });
  const altitude = s.GROUND - s.hero.y;
  const left = s.enemies[0], ratio = left.x / s.W;
  const b = bolt(s, 10, -80);
  const warn = s.beams[0], beamX = warn.x / s.W;
  s.pickups.push({ kind: 'fish', x: 40, y: s.GROUND, vy: 0, ttl: 6 });
  s.resize(480, 270);
  assert.deepEqual([s.W, s.H, s.GROUND], [480, 270, 244]);
  near(left.x / s.W, ratio);
  near(warn.x / s.W, beamX);
  assert.equal(warn.y1, s.GROUND);
  near(s.GROUND - s.hero.y, altitude);
  near(b.x, 480 * (97.5 + 10) / 195);
  near(s.pickups[0].y, s.GROUND);
  for (const list of [s.enemies, s.bolts, s.pellets, s.pickups]) {
    assert.ok(list.length && list.every(e => e.x >= 0 && e.x <= s.W && e.y >= 0 && e.y <= s.GROUND));
  }
  s.resize(195, 310);
  near(left.x / s.W, ratio);
  until(s, 17 * BAR);
  near(s.hero.y, s.GROUND);
  assert.equal(warn.state, 'live');
  near(warn.x, s.hero.x);
  assert.equal(s.waves.length, 2);
  s.resize(480, 270);
  assert.ok(s.waves.every(w => Math.abs(w.x - 240) < .01));
});

test('Поворот во время предупреждения и полёта сохраняет точку падения кометы и скорость', () => {
  const s = make({ startBar: 56, W: 630, H: 290 });
  const c = s.enemies.find(e => e.type === 'comet');
  const landing = () => (c.x + (s.GROUND - c.y) * c.vx / c.vy) / s.W;
  const expected = landing();
  for (const [w, h] of [[195, 310], [480, 270], [190, 250]]) {
    until(s, s.t + .25);
    s.resize(w, h);
    near(landing(), expected);
    near(Math.hypot(c.vx, c.vy), 190);
    near(Math.atan2(c.vx, c.vy), c.angle);
  }
  until(s, s.t + 3);
  const impact = events(s, 'hit').find(e => e.y === s.GROUND);
  near(impact.x, expected * s.W, 2);
});

test('startBar пропускает прошлые события, восстанавливает только последний действующий строй', () => {
  const s = make({ startBar: 34 });
  near(s.t, 34 * BAR);
  assert.equal(s.bar, 34);
  assert.equal(s.beat, 136);
  assert.equal(s.section, sectionAt(34));
  assert.equal(s.score, 0);
  assert.equal(s.enemies.filter(e => e.type === 'saucer').length, 15);
  assert.equal(s.enemies.filter(e => e.type === 'projector').length, 2);
  assert.equal(s.pickups.length, 0);
  assert.equal(s.hint, null);
  assert.deepEqual(s.drainEvents().map(e => e.type), ['section', 'beat']);
  s.advanceTo(s.t);
  assert.deepEqual(s.drainEvents(), []);
  assert.equal(make({ startBar: 38 }).enemies.length, 20);
  assert.equal(make({ startBar: 26 }).enemies.length, 1);
  assert.equal(make({ startBar: 46 }).enemies.length, 1);
  assert.equal(make({ startBar: 82 }).enemies.length, 1);
  const late = make({ startBar: 94.75 });
  until(late, DURATION);
  assert.equal(late.status, 'won');
  assert.equal(events(late, 'won').length, 1);
});

test('После паузы часы догоняют песню, физика считает максимум четверть секунды', () => {
  const s = make({ W: 480 });
  s.advanceTo(2, { move: 1 });
  near(s.t, 2);
  assert.ok(s.hero.x > 240 && s.hero.x <= 240 + .25 * 118 * 1.22);
  const x = s.hero.x;
  s.advanceTo(1, { move: -1 });
  near(s.hero.x, x);
  s.advanceTo(83 * BAR);
  assert.equal(s.section.id, 'final');
  assert.equal(s.boss.type, 'pot');
  assert.equal(s.boss.hp, 250);
  s.advanceTo(DURATION + 1);
  assert.equal(s.status, 'won');
  assert.equal(s.t, DURATION);
  const beam = make({ startBar: 16 });
  until(beam, beam.t + 2 * BEAT);
  assert.equal(beam.beams[0].state, 'warn');
  beam.advanceTo(beam.t + 4 * BEAT);
  assert.equal(beam.beams.length, 0);
  assert.equal(beam.hero.lives, 3);
});

test('Одинаковый сид и ввод дают одни события и состояние независимо от частоты кадров', () => {
  function replay(seed, fps) {
    const s = make({ seed, startBar: 30, hero: 'rhythm' });
    const start = s.t;
    for (let i = 0; i <= 12 * fps; i++) s.advanceTo(start + i / fps, { fire: true });
    const list = s.drainEvents();
    assert.ok(list.every(e => Number.isFinite(e.x) && Number.isFinite(e.y)));
    assert.deepEqual(s.drainEvents(), []);
    return JSON.stringify({ s, list });
  }
  assert.equal(replay(23, 30), replay(23, 120));
  assert.notEqual(replay(23, 60), replay(24, 60));
});

test('Вся песня без стрельбы игрока. Секции, предел строя, расстояние до снарядов и проходы', () => {
  for (const [W, H] of [[195, 310], [480, 270], [630, 290], [190, 250], [275, 410]]) {
    const s = make({ W, H });
    // Здесь проверяется расписание всех волн вплоть до конца, выживание проверяют боты.
    s.hero.inv = DURATION + 1;
    const seen = new WeakSet(), sections = [];
    let peak = 0, beats = 0, closest = Infinity, gap = Infinity;
    for (let i = 0; i <= DURATION * 120; i++) {
      s.advanceTo(i / 120, { jump: i % 120 < 55 });
      for (const e of s.drainEvents()) {
        if (e.type === 'section') sections.push(e.section);
        if (e.type === 'beat') assert.equal(e.n, beats++);
      }
      peak = Math.max(peak, s.enemies.filter(e => e.type === 'saucer').length);
      for (const b of s.bolts) {
        if (b.own || seen.has(b)) continue;
        seen.add(b);
        closest = Math.min(closest, Math.hypot(b.x - s.hero.x, b.y - s.hero.y + 9));
      }
      for (let a = 1; a < s.beams.length; a++) {
        const b = s.beams[a];
        for (let j = 0; j < a; j++) {
          const c = s.beams[j];
          gap = Math.min(gap, Math.abs(b.x - c.x) - (b.w + c.w) / 2);
        }
      }
    }
    assert.equal(s.status, 'won');
    assert.equal(beats, DURATION / BEAT + 1);
    assert.deepEqual(sections, SECTIONS);
    assert.equal(peak, 40);
    assert.ok(Number.isFinite(closest) && closest >= 60);
    assert.ok(Number.isFinite(gap) && gap >= 34);
  }
});

test('Высота входа, планирования и боссов учитывает свободное место высокого телефона', () => {
  const baseGull = make({ H: 300, startBar: 26 }).enemies[0];
  for (const [W, H, top, height] of [[480, 270, 0, 270], [195, 310, 6, 300],
    [216, 340, 24, 300], [225, 356, 34, 300]]) {
    const start = startBar => make({ W, H, startBar });
    for (const [bar, fraction] of [[1.5, .30], [6, .20], [22.5, .28]]) {
      const s = start(bar);
      until(s, s.t + 2 * BEAT);
      near(s.enemies[0].y, top + fraction * height);
    }
    near(start(26).enemies[0].y, top + baseGull.y * height / 300);
    for (const [bar, fraction] of [[46, .31], [82, .36]]) {
      const s = start(bar);
      near(s.boss.y, top + fraction * height);
      until(s, s.t + 2 * BEAT);
      near(s.boss.y, top + fraction * height + 16);
    }
  }
});

test('Дальность и спад урона совпадают на всём пути дроби, включая последний шаг', () => {
  for (const H of [270, 310, 340, 356]) {
    const range = Math.max(230, H - 26 - 40);
    for (const distance of [210, range, range + 1]) {
      const s = make({ H });
      s.advanceTo(.2);
      s.advanceTo(.2, { fire: true });
      const p = s.pellets[3];
      near(p.life * 420, range);
      const e = target(s, 0, s.GROUND - p.y + distance + 5, 50, 2);
      until(s, s.t + range / 420 + DT);
      near(50 - e.hp, distance > range ? 0 : 1 - .5 * distance / range);
      assert.equal(s.pellets.length, 0);
    }
  }
});

test('Поворот во время входа переносит строй и планирующую чайку на высоту нового экрана', () => {
  for (const startBar of [6, 26]) {
    const s = make({ startBar, W: 480, H: 270 });
    const phone = make({ startBar, W: 225, H: 356 });
    until(s, s.t + BEAT);
    s.resize(225, 356);
    until(s, startBar * BAR + 2 * BEAT - DT);
    until(phone, s.t);
    near(s.enemies[0].y, phone.enemies[0].y);
  }
});

test('На высоком телефоне с земли можно пробить нижний ряд и сбить тарелку в верхнем', () => {
  for (const [W, H] of [[216, 340], [225, 356]]) {
    const s = make({ W, H, startBar: 6 });
    const start = s.t, upper = s.enemies[Math.floor(s.enemies.length / 4)];
    assert.equal(upper.row, 0);
    for (let beat = 2; beat <= 6; beat++) {
      until(s, start + beat * BEAT, { aim: upper });
      s.advanceTo(s.t, { fire: true, aim: upper });
    }
    assert.equal(s.hero.y, s.GROUND);
    assert.equal(upper.hp, 0);
  }
});

test('Следующая линия сдвигает первую за 0,8 с, затем обе шагают с зазором в один ряд', () => {
  const s = make({ W: 225, H: 356, startBar: 1.5 });
  until(s, 4 * BAR - DT);
  const old = s.enemies[0], from = old.y;
  until(s, 4 * BAR);
  const fresh = s.enemies[3], to = 34 + .36 * 300 + 17;
  near(old.y, from);
  until(s, 4 * BAR + .4);
  near(old.y, (from + to) / 2);
  until(s, 4 * BAR + .8);
  near(old.y, to);
  near(old.y - fresh.y, 17);
  until(s, 6 * BAR - DT);
  assert.ok(old.y - fresh.y >= 17 - 1e-7);
});

test('Если ряды не помещаются, первым улетает самый старый строй', () => {
  const s = make({ W: 190, H: 250, startBar: 56 });
  s.hero.inv = DURATION;
  until(s, 63 * BAR - DT);
  const lines = s.enemies.filter(e => e.type === 'saucer');
  assert.equal(lines.length, 10);
  const y = lines[0].y;
  until(s, 63 * BAR);
  assert.ok(lines.slice(0, 5).every(e => e.leaving && e.vy < 0));
  assert.ok(lines.slice(5).every(e => !e.leaving));
  assert.ok(lines[0].y < y);
  until(s, 63 * BAR + .8);
  assert.ok(!s.enemies.includes(lines[0]));
  near(lines[5].y, 250 * .15 + 4 * 17);
});

test('Вход, шаги у краёв и развороты не сводят ряды разных групп', () => {
  for (const [W, H] of [[190, 250], [195, 310], [225, 356], [480, 270], [633, 293]]) {
    const s = make({ W, H });
    s.hero.inv = DURATION;
    for (let i = 0; i < 79 * BAR / DT; i++) {
      s.advanceTo(i * DT);
      s.drainEvents();
      let first = null, below = Infinity;
      for (const e of s.enemies) {
        if (e.type !== 'saucer' || e.leaving) continue;
        assert.ok(e.y <= s.GROUND - 118 + 1e-7);
        if (first?.born !== e.born) {
          if (first) below = first.y;
          first = e;
        }
        assert.ok(below - e.y >= 17 - 1e-7);
        near(e.y - first.y, (e.row - first.row) * 17);
      }
    }
  }
});

test('Проекторы занимают место под нижним рядом и плавно поднимаются при его потере', () => {
  for (const [W, H] of [[190, 250], [225, 356], [480, 270]]) {
    const s = make({ W, H, startBar: 34 });
    const bottom = () => Math.max(...s.enemies.filter(e => e.type === 'saucer' && !e.leaving).map(e => e.y));
    const pair = s.enemies.filter(e => e.type === 'projector');
    until(s, s.t + .8);
    const y = pair[0].y;
    near(y, bottom() + 24);
    assert.ok(y <= s.GROUND - 128);
    for (const e of s.enemies) if (e.type === 'saucer' && e.row === 2) e.hp = 0;
    s.advanceTo(s.t + DT);
    assert.ok(pair[0].y < y && pair[0].y > y - 2);
    until(s, s.t + .3);
    for (const p of pair) {
      near(p.y, bottom() + 24);
      near(p.y, y - 17);
      near(s.beams.find(b => b.ownerId === p.id).y0, p.y);
    }
    for (const e of s.enemies) if (e.type === 'saucer') e.hp = 0;
    until(s, s.t + .5);
    near(pair[0].y, Math.round(Math.max(0, H - 300) * .6) + .28 * Math.min(H, 300));
  }
});

test('Пара не пересекается при прицеливании, смене стороны игрока и повороте с предупреждением', () => {
  const s = make({ W: 633, H: 293, startBar: 34 });
  s.hero.inv = DURATION;
  const [left, right] = s.enemies.filter(e => e.type === 'projector');
  for (let i = 1; i < 4 * BAR / DT; i++) {
    s.advanceTo(34 * BAR + i * DT, { move: i % 180 < 90 ? -1 : 1 });
    if (i === 96) {
      assert.equal(s.beams.length, 2);
      s.resize(195, 310);
      near(s.beams[0].x, left.x);
      near(s.beams[1].x, right.x);
    }
    assert.ok(right.x - left.x >= 46);
    assert.ok(left.x >= 0 && right.x <= s.W);
    for (const p of [left, right]) assert.ok(p.y <= s.GROUND - 128);
    if (s.beams.length === 2) assert.ok(s.beams[1].x - s.beams[0].x >= 47);
  }
});

test('Сразу после поворота сохраняются высота рядов и зазор до луча', () => {
  const s = make({ W: 225, H: 356, startBar: 30 });
  s.hero.inv = DURATION;
  until(s, 34.5 * BAR);
  for (const [w, h] of [[480, 270], [216, 340], [190, 250]]) {
    s.resize(w, h);
    const rows = s.enemies.filter(e => e.type === 'saucer' && e.col === 0);
    for (let i = 1; i < rows.length; i++) near(rows[i].y - rows[i - 1].y, 17);
    for (const beam of s.beams) near(beam.y0, rows.at(-1).y + 24);
    const y = rows[0].y;
    s.advanceTo(s.t + DT);
    assert.ok(Math.abs(rows[0].y - y) < 1);
  }
});

test('При заполнении всех 40 мест следующий строй входит после ухода старшего', () => {
  const s = make({ W: 275, H: 410, startBar: 56 });
  s.hero.inv = DURATION;
  until(s, 71 * BAR - DT);
  const saucers = () => s.enemies.filter(e => e.type === 'saucer');
  const old = saucers();
  assert.equal(old.length, 40);
  until(s, 71 * BAR);
  assert.ok(old[0].leaving);
  for (let i = 0; i < BAR / DT; i++) {
    s.advanceTo(s.t + DT);
    assert.ok(saucers().length <= 40);
  }
  assert.ok(!s.enemies.includes(old[0]));
  assert.ok(saucers().some(e => !old.includes(e) && !e.leaving && e.x > 0 && e.x < s.W));
});

test('До 20-й секунды двух розовых выстрелов недостаточно, чтобы отнять все три жизни', () => {
  for (const [W, H] of [[195, 310], [225, 356], [480, 270], [633, 293]]) {
    const s = make({ W, H });
    until(s, 20);
    assert.equal(s.status, 'play');
    assert.equal(s.hero.lives + s.stats.damageTaken, 3);
    assert.equal(events(s, 'enemyFire').length, 2);
  }
});
