import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../js/sim.js';
import { createInput, hints, hardHints } from '../js/input.js';
import { textWidth } from '../js/font.js';
import { GLYPHS } from '../js/glyphs.js';
import { PAL, gunOffset } from '../js/art.js';
import { createView } from '../js/view.js';
import { context2d, createGfx, createQuality } from '../js/gfx.js';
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

function controls(t, actions = {}) {
  function surface() {
    return { addEventListener(type, fn) { this[type] = fn; } };
  }
  const canvas = surface(), deck = surface(), buttons = [];
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  globalThis.window = surface();
  Object.defineProperty(globalThis, 'navigator', { configurable: true,
    value: { getGamepads: () => [{ connected: true, axes: [], buttons }] } });
  t.after(() => {
    delete globalThis.window;
    if (nav) Object.defineProperty(globalThis, 'navigator', nav);
    else delete globalThis.navigator;
  });
  const game = { state: 'title' };
  const input = createInput(canvas, deck, { state: () => game.state, ...actions });
  input.resize({ left: 10, top: 12 }, .5);
  const event = { target: canvas, clientX: 80, clientY: 52, buttons: 0, button: 0, preventDefault() {} };
  return { game, input, event, buttons, canvas, deck };
}

test('Мышь включается кликом или длинным движением. Клавиши, пульт и геймпад возвращают авто', t => {
  const { game, input, event, buttons, canvas, deck } = controls(t);
  const move = (x, t) => {
    window.mousemove({ ...event, clientX: x, timeStamp: t });
    return input.read().aim;
  };
  canvas.mousedown(event);
  game.state = 'play';
  assert.equal(input.read().aim, null);
  assert.equal(move(80, 0), null);
  assert.equal(move(82, 5), null);
  assert.equal(move(110, 400), null);
  assert.equal(move(134, 450), null);
  assert.equal(move(110, 500), null);
  assert.deepEqual(move(112, 550), { x: 51, y: 20 });
  canvas.mouseleave();
  assert.equal(input.read().aim, null);
  canvas.mousedown(event);
  canvas.mouseleave();
  assert.deepEqual(input.read().aim, { x: 35, y: 20 });
  window.mouseup({ target: deck, buttons: 0 });
  assert.equal(input.read().aim, null);
  for (const code of ['KeyX', 'KeyJ']) {
    canvas.mousedown(event);
    window.mouseup(event);
    window.keydown({ ...event, code, timeStamp: 600 });
    assert.equal(input.read().aim, null);
    assert.ok(input.read().fire);
    window.keyup({ code });
    assert.equal(move(10, 2000), null);
    assert.equal(move(90, 2100), null);
    assert.deepEqual(move(92, 2101), { x: 41, y: 20 });
  }
  deck.pointerdown({ target: { closest: () => null }, pointerId: 1, preventDefault() {} });
  assert.equal(input.read().aim, null);
  for (const i of [2, 7]) {
    canvas.mousedown({ ...event, button: 2 });
    assert.ok(input.read().aim);
    buttons[i] = { pressed: true };
    assert.equal(input.read().aim, null);
    assert.ok(input.read().fire);
    buttons[i].pressed = false;
    input.read();
  }
  canvas.mousedown(event);
  input.clear();
  assert.equal(input.read().aim, null);
  assert.equal(input.read().fire, false);
  assert.equal(move(120, 2200), null);
});

test('Сложная. Левая кнопка стреляет, правая бьёт. Движение мыши не меняет нажатий', t => {
  const { game, input, event, buttons, canvas, deck } = controls(t);
  function check(fire, bat) {
    const expected = { move: 0, jump: false, fire, bat, super: false };
    const read = () => {
      const { aim, ...controls } = input.read();
      return controls;
    };
    assert.deepEqual(read(), expected);
    for (const x of [10, 220, 30]) {
      window.mousemove({ ...event, clientX: x, clientY: 80, buttons: +fire + 2 * bat });
      assert.deepEqual(read(), expected);
    }
  }
  canvas.mousedown(event);
  game.state = 'play';
  check(false, false);
  canvas.mousedown({ ...event, button: 1 });
  check(false, false);
  canvas.mousedown(event);
  check(true, false);
  const s = make({ hard: true });
  s.advanceTo(0, input.read());
  until(s, BEAT, input.read());
  assert.equal(s.stats.shots, 3);
  canvas.mousedown({ ...event, button: 2 });
  check(true, true);
  s.advanceTo(s.t, input.read());
  assert.equal(events(s, 'batSwing').length, 1);
  window.mouseup({ target: deck, buttons: 2 });
  check(false, true);
  window.mouseup({ target: deck, buttons: 0 });
  check(false, false);
  for (const button of [0, 2]) {
    canvas.mousedown({ ...event, button });
    window.mouseup({ buttons: 0 });
    assert.ok(input.read()[button ? 'bat' : 'fire']);
    check(false, false);
  }
  canvas.mousedown(event);
  window.blur();
  check(false, false);
  for (const code of ['KeyX', 'KeyJ']) {
    window.keydown({ ...event, code });
    check(true, false);
    window.keyup({ code });
    check(false, false);
  }
  const fire = { dataset: { action: 'fire' }, classList: { add() {}, remove() {} } };
  deck.pointerdown({ ...event, pointerId: 1, target: { closest: () => fire } });
  check(true, false);
  window.pointerup({ pointerId: 1 });
  check(false, false);
  for (const i of [2, 7]) {
    buttons[i] = { pressed: true };
    check(true, false);
    buttons[i].pressed = false;
    check(false, false);
  }
});

test('На заставке стрелки меняют героя и сложность, Enter и пробел начинают партию', t => {
  const calls = [];
  controls(t, {
    step: delta => calls.push(['hero', delta]),
    stepMode: (delta, focus) => calls.push(['mode', delta, focus]),
    play: () => calls.push('play'),
  });
  function press(code, dataset, repeat = false) {
    const target = { closest: () => dataset && { dataset } };
    window.keydown({ target, code, repeat, preventDefault() {} });
  }
  const mode = { mode: 'normal' }, hero = { hero: 'reach' };
  press('ArrowLeft');
  press('ArrowRight', hero);
  press('ArrowUp', hero);
  press('ArrowDown');
  press('ArrowLeft', mode);
  press('ArrowRight', mode);
  press('ArrowDown', mode);
  press('ArrowUp', mode, true);
  press('Space', mode);
  press('Enter', hero);
  press('Enter');
  press('Space', {}); // Кнопки звука и ссылки сохраняют собственное действие.
  assert.deepEqual(calls, [
    ['hero', -1], ['hero', 1], ['mode', -1, false], ['mode', 1, false],
    ['mode', -1, true], ['mode', 1, true], ['mode', 1, true], 'play', 'play', 'play',
  ]);
});

test('Подсказки огня помещаются на 1280×640 и в узком окне, все буквы есть в шрифте', t => {
  for (const [hard, device, text, first] of [
    [false, 'keyboard', 'X или J — огонь, целится сам. Мышь — целишься ты', 'X или J — огонь, целится сам.'],
    [true, 'keyboard', 'X, J или мышь — огонь вверх. В такт — двойной урон', 'X, J или мышь — огонь вверх.'],
    [false, 'touch', 'Жми ОГОНЬ в такт музыке: в бит — двойной урон', 'Жми ОГОНЬ в такт музыке:'],
    [true, 'touch', 'Вставай под тарелку и жми ОГОНЬ в такт', 'Вставай под тарелку и жми'],
  ]) {
    assert.equal((hard ? hardHints : hints)[device].fire, text);
    for (const ch of text + '\u00a0') assert.ok(GLYPHS[ch], ch);
    for (const [width, height, lines] of [[1280, 640, 1], [380, 620, 2]]) {
      const scale = Math.floor(Math.min(width / 190, height / 250));
      const s = make({ W: width / scale, H: height / scale, startBar: 2, hard });
      assert.equal(s.hint.key, 'fire');
      const box = drawing(t, s, device)().find(r => r.color === PAL.violet && r.y === Math.round(s.H * .42));
      assert.equal(box.h, lines * 10 + 5);
      assert.ok(box.x >= 12 && box.x + box.w <= s.W - 12);
      assert.equal(box.w, textWidth(lines === 1 ? text : first) + 10);
    }
  }
});

for (const [hard, step, spread, repeats] of [[false, BEAT, 9, 3], [true, BEAT / 2, 10, 6]]) {
  test(`Удержание стреляет раз в ${step} с, повторное нажатие ждёт 0,8 доли`, () => {
    const s = make({ hard });
    assert.equal(s.hard, hard);
    const held = { fire: true };
    s.advanceTo(0, held);
    assert.equal(s.pellets.length, 7);
    near(Math.atan2(s.pellets[0].vx, -s.pellets[0].vy), -spread * Math.PI / 180);
    assert.ok(s.pellets.every(p => Math.abs(Math.hypot(p.vx, p.vy) - 640) < 1e-6));
    for (let n = 1; n <= repeats; n++) {
      const next = n * step;
      until(s, next - (hard ? .06 : .18), held);
      near(s.hero.pump, .5, .08);
      until(s, next - DT, held);
      assert.equal(s.stats.shots, n);
      s.advanceTo(next, held);
      assert.equal(s.stats.shots, n + 1);
      assert.equal(s.hero.recoil, 1);
      assert.equal(s.hero.pump, 0);
    }
    const list = s.drainEvents();
    assert.deepEqual(list.filter(e => e.type === 'shot').map(e => e.onBeat),
      [true, ...Array(repeats).fill(false)]);
    assert.equal(list.filter(e => e.type === 'pump').length, repeats);
    assert.equal(s.stats.accuracyOnBeat, 1 / (1 + repeats));
    s.advanceTo(s.t + .03);
    s.advanceTo(s.t + .05, held);
    assert.equal(events(s, 'dry').length, 1);
    until(s, 3.8 * BEAT - 2 * DT);
    s.advanceTo(3.8 * BEAT - DT, held);
    assert.equal(events(s, 'dry').length, 1);
    s.advanceTo(s.t);
    s.advanceTo(3.8 * BEAT, held);
    assert.equal(events(s, 'shot').length, 1);
    until(s, 2.2);
    assert.equal(s.pellets.length, 0);
    assert.equal(s.combo, 0);
    assert.equal(s.super.meter, hard ? 20 : 0);
  });
}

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
  assert.equal(hot.s.super.meter, 1);
  assert.equal(cold.s.combo, 0);
  assert.equal(cold.s.super.meter, 0);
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
    s.advanceTo(s.t + DT, { aim: { x: s.hero.x + 90 * sign, y: s.GROUND } });
    near(s.hero.aim, sign * 78 * Math.PI / 180);
  }
  for (const hero of ['speed', 'reach']) {
    const runner = make({ hero });
    until(runner, .2, { move: 1 });
    near(runner.hero.vx, 118 * (hero === 'speed' ? 1.22 : 1));
    assert.equal(runner.hero.state, 'run');
    assert.equal(runner.hint, null);
  }
});

test('Под героем угол и ствол проходят через центр без скачка', () => {
  const s = make();
  for (const y of [s.hero.y - 12, s.hero.y + 5]) {
    for (const dx of [-1, -.01, 0, .01, 1]) {
      const aim = { x: s.hero.x + dx, y };
      s.advanceTo(s.t, { aim });
      near(s.hero.aim, Math.atan2(dx, 10));
      near(gunOffset(s.hero.aim), 20 * s.hero.aim);
      assert.deepEqual(s.pointer, aim);
      assert.equal(s.target, null);
    }
  }
  s.advanceTo(DT);
  assert.equal(s.pointer, null);
});

test('Авто держит цель до явного преимущества, ухода, гибели или выхода за 60 градусов', () => {
  const s = make({ W: 480 });
  const a = target(s, 30, 112), b = target(s, 40, 112);
  s.advanceTo(DT);
  assert.equal(s.target.id, a.id);
  near(s.hero.aim, Math.atan2(30, 100) * 26 * DT);
  b.x = s.hero.x + 13;
  s.advanceTo(2 * DT);
  assert.equal(s.target.id, a.id);
  b.x -= 2;
  s.advanceTo(3 * DT);
  assert.equal(s.target.id, b.id);
  b.leaving = true;
  s.advanceTo(4 * DT);
  assert.equal(s.target.id, a.id);
  a.x = s.hero.x + 173;
  s.advanceTo(5 * DT);
  assert.equal(s.target.id, a.id);
  a.x++;
  s.advanceTo(6 * DT);
  assert.equal(s.target, null);
  a.x = s.hero.x;
  s.advanceTo(7 * DT);
  a.hp = 0;
  s.advanceTo(8 * DT);
  assert.equal(s.target, null);
});

test('Авто доворачивает дробовик к выстрелу даже при удержании. Рывок строя не сбивает прицел', () => {
  for (const held of [false, true]) {
    const s = make({ W: 480 });
    if (held) {
      s.advanceTo(0, { fire: true });
      until(s, BEAT - DT, { fire: true });
    }
    const e = target(s, 125, 112, .5, 4);
    e.vx = -200;
    e.vy = 100;
    s.advanceTo(held ? BEAT : 0, { fire: true });
    near(s.hero.aim, Math.atan2(125, 100));
    until(s, s.t + .3);
    assert.equal(e.hp, 0);
    assert.equal(s.stats.hits, 1);
  }
});

test('Пикирующая чайка перебивает цель. Авто и мышь берут упреждение по обеим осям', () => {
  for (const mouse of [false, true]) {
    const s = make({ startBar: 26 });
    const gull = s.enemies[0], other = target(s, 0, 180);
    until(s, s.t + 2 * BEAT - DT);
    assert.equal(s.target.id, other.id);
    until(s, s.t + .2);
    assert.ok(gull.diving && gull.vy > 0 && gull.vx);
    const aim = mouse ? { x: gull.x + 6, y: gull.y } : null;
    s.advanceTo(s.t, { fire: true, aim });
    assert.equal(s.target.id, gull.id);
    const p = s.pellets[3];
    const t = (gull.y - p.y) / (p.vy - gull.vy);
    assert.ok(t > 0);
    near(p.x + t * p.vx, gull.x + t * gull.vx);
    until(s, s.t + t + .05);
    assert.ok(gull.hp < gull.maxHp);
  }
});

test('Мышь подхватывает цель ближе 24, держит до 30 и отпускает в пустом месте', () => {
  const s = make();
  const a = target(s, 0, 112), b = target(s, 27, 112);
  const point = dx => s.advanceTo(s.t, { aim: { x: a.x + dx, y: a.y } });
  point(-24);
  assert.equal(s.target, null);
  near(s.hero.aim, Math.atan2(-24, 100));
  point(-23);
  near(s.hero.aim, 0);
  assert.deepEqual(s.target, { id: a.id, x: a.x, y: a.y, w: a.w, h: a.h, type: a.type });
  point(29);
  assert.equal(s.target.id, a.id);
  point(30);
  assert.equal(s.target.id, b.id);
  near(s.hero.aim, Math.atan2(27, 100));
  point(60);
  assert.equal(s.target, null);
  near(s.hero.aim, Math.atan2(60, 100));
  for (const startBar of [46, 82]) {
    const t = make({ startBar }), boss = t.boss;
    const aim = { x: boss.x + boss.w / 2 + 10, y: boss.y + boss.h / 2 + 10 };
    t.advanceTo(t.t, { aim });
    assert.equal(t.target.id, boss.id);
    aim.x++;
    t.advanceTo(t.t, { aim });
    assert.equal(t.target, null);
  }
});

test('Дробь летит симметрично вверх при беге, любом положении врагов и курсора', () => {
  for (const [shells, count, spread] of [[0, 7, 10], [8, 13, 20]]) {
    for (const move of [-1, 0, 1]) for (const dx of [-100, 0, 100]) {
      const s = make({ W: 480, hard: true });
      const aim = { x: s.hero.x + dx, y: move ? 30 : s.GROUND };
      until(s, .2, { move, aim });
      s.hero.shells = shells;
      const e = target(s, dx, 112, 1);
      s.advanceTo(s.t, { fire: true, move, aim });
      assert.equal(s.pellets.length, count);
      assert.deepEqual([s.hero.aim, s.target, s.pointer], [0, null, null]);
      for (const [i, p] of s.pellets.entries()) {
        const opposite = s.pellets[count - 1 - i];
        near(p.x, s.hero.x);
        near(p.y, s.hero.y - 12);
        near(p.vx, -opposite.vx);
        near(p.vy, opposite.vy);
        near(Math.hypot(p.vx, p.vy), 640);
        near(Math.atan2(p.vx, -p.vy), spread * Math.PI / 180 * (2 * i / (count - 1) - 1));
      }
      const center = s.pellets[Math.floor(count / 2)];
      assert.equal(center.vx, 0);
      assert.equal(center.vy, -640);
      until(s, .38, { move, aim });
      assert.equal(e.hp, dx ? 1 : 0);
      assert.equal(s.stats.hits, dx ? 0 : 1);
      near(s.super.meter, dx ? 20 : 20.6);
    }
  }
});

test('При удержании выстрел тоже идёт вверх. Симуляция не читает aim', () => {
  const s = make({ W: 480, hard: true });
  const input = { fire: true, move: 1, get aim() { assert.fail('Прочитан aim'); } };
  s.advanceTo(0, input);
  until(s, BEAT - DT, input);
  target(s, -80, 100);
  s.advanceTo(BEAT, input);
  const pellet = s.pellets.at(-4);
  assert.equal(pellet.vx, 0);
  near(pellet.x, s.hero.x);
  assert.equal(pellet.shot.face, 1);
  s.resize(195, 310);
  s.advanceTo(s.t, input);
  assert.deepEqual([s.hero.aim, s.target, s.pointer], [0, null, null]);
});

test('При 640 пикселях в секунду дробь не пролетает сквозь цель между двумя шагами', () => {
  const s = make();
  s.advanceTo(0, { fire: true });
  const thin = target(s, 0, 36, 1, 1);
  thin.h = 1;
  until(s, 4 * DT);
  assert.equal(thin.hp, 1);
  s.advanceTo(5 * DT);
  assert.equal(thin.hp, 0);
  assert.equal(s.stats.hits, 1);
  const wide = target(s, 0, 100, 50, 80);
  until(s, .2);
  assert.ok(wide.hp < 45);
  assert.equal(s.stats.hits, 1);
});

test('Только на Apple все рабочие холсты получают willReadFrequently без потери настроек', t => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    if (nav) Object.defineProperty(globalThis, 'navigator', nav);
    else delete globalThis.navigator;
  });
  const options = Object.freeze({ alpha: false });
  const canvas = { getContext: (type, opts) => [type, opts] };
  for (const vendor of ['Apple Computer, Inc.', 'Google Inc.', undefined]) {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { vendor } });
    const extra = vendor === 'Apple Computer, Inc.' ? { willReadFrequently: true } : {};
    assert.deepEqual(context2d(canvas), ['2d', extra]);
    assert.deepEqual(context2d(canvas, options), ['2d', { alpha: false, ...extra }]);
  }
});

test('Уменьшается только экранный холст при крупном чётном масштабе на телефоне', t => {
  const images = [];
  const canvas = {
    width: 300, height: 150,
    getContext(type, options) {
      if (type === 'webgl') return null;
      assert.deepEqual(options, { alpha: false });
      return { drawImage: (...args) => images.push(args) };
    },
  };
  globalThis.document = { createElement: () => ({ getContext() { return { canvas: this }; } }) };
  t.after(() => { delete globalThis.document; });
  const touch = { matches: true };
  const gfx = createGfx(canvas, touch);
  function check(w, h, scale, div) {
    gfx.resize(w, h);
    assert.deepEqual([gfx.scale, gfx.outputScale], [scale, scale / div]);
    assert.deepEqual([canvas.width, canvas.height], [Math.round(w / div), Math.round(h / div)]);
    assert.deepEqual([gfx.W, gfx.H], [Math.ceil(w / scale), Math.ceil(h / scale)]);
    for (const { canvas } of [gfx.ctx, gfx.glow]) {
      assert.deepEqual([canvas.width, canvas.height], [gfx.W, gfx.H]);
    }
  }
  check(1170, 2340, 6, 2);
  gfx.present();
  assert.equal(images.length, 2);
  for (const image of images) assert.deepEqual(image.slice(1), [0, 0, 585, 1170]);
  check(1171, 2341, 6, 2);
  check(780, 1560, 4, 1);
  check(1365, 2730, 7, 1);
  check(1560, 3120, 8, 2);
  gfx.setQuality(2);
  assert.deepEqual([canvas.width, canvas.height, gfx.outputScale], [390, 780, 2]);
  assert.deepEqual([gfx.W, gfx.H, gfx.scale], [195, 390, 8]);
  gfx.setQuality(1);
  assert.deepEqual([canvas.width, canvas.height, gfx.outputScale], [780, 1560, 4]);
  gfx.setQuality(2);
  check(1170, 2340, 6, 2);
  assert.equal(gfx.quality, 1);
  touch.matches = false;
  check(1170, 2340, 6, 1);
});

function cadence(scale = 4) {
  const quality = createQuality();
  let now = 0;
  function frames(n, dt, playing = true) {
    let level;
    for (let i = 0; i < n; i++) level = quality.frame(now += dt, playing, scale);
    return level;
  }
  return { frames, start: quality.start, pause: quality.pause };
}

test('После 60 кадров нужны два медленных окна на каждую ступень, 10% выигрыша достаточно', () => {
  const { frames } = cadence();
  assert.equal(frames(60 + 239, 40), 0);
  assert.equal(frames(1, 40), 1);
  assert.equal(frames(239, 36), 1);
  assert.equal(frames(1, 36), 2);
  assert.equal(frames(480, 25), 2);
});

test('Решает медиана, окно в 21 мс прерывает серию, при нечётном масштабе нет второй ступени', () => {
  const { frames } = cadence(3);
  frames(60 + 120, 40);
  frames(60, 12);
  assert.equal(frames(60, 30), 0);
  assert.equal(frames(120, 40), 0);
  frames(61, 16);
  assert.equal(frames(59, 100), 0);
  assert.equal(frames(120, 40), 0);
  assert.equal(frames(120, 40), 1);
  assert.equal(frames(480, 30), 1);
});

test('Пауза и скрытая вкладка не дают отсчётов, разрывы больше 250 мс пропускаются', () => {
  const { frames, pause } = cadence();
  frames(60 + 120, 33);
  frames(300, 33, false);
  frames(1, 150);
  frames(300, 251);
  assert.equal(frames(119, 33), 0);
  assert.equal(frames(1, 33), 1);
  pause();
  assert.equal(frames(120, 33), 1);
  assert.equal(frames(1, 33), 0);
});

test('При ограничении частоты откат остаётся в силе и в следующей партии', () => {
  const { frames, start } = cadence();
  assert.equal(frames(300, 33), 1);
  assert.equal(frames(119, 33), 1);
  assert.equal(frames(1, 33), 0);
  assert.equal(frames(300, 40), 0);
  start();
  assert.equal(frames(300, 40), 0);
});

test('Если второе снижение дало меньше 10%, остаётся первая ступень', () => {
  const { frames, start } = cadence();
  assert.equal(frames(300, 40), 1);
  assert.equal(frames(240, 30), 2);
  assert.equal(frames(120, 28), 1);
  start();
  assert.equal(frames(600, 40), 1);
});

// Запоминаем прямоугольники игрового слоя. Для фона и спрайтов хватит пустого холста.
function drawing(t, s, device = 'keyboard') {
  function canvas() {
    const ctx = {
      globalAlpha: 1, fillRect() {}, drawImage() {}, putImageData() {},
      save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    };
    ctx.canvas = { getContext: () => ctx };
    return ctx.canvas;
  }
  globalThis.document = { createElement: canvas };
  t.after(() => { delete globalThis.document; });
  const rects = [], ctx = canvas().getContext();
  ctx.fillRect = (x, y, w, h) => rects.push({ x, y, w, h, color: ctx.fillStyle, alpha: ctx.globalAlpha });
  const view = createView({ W: s.W, H: s.H, ctx, glow: canvas().getContext() });
  view.hintText = (s.hard ? hardHints : hints)[device];
  return (options = {}) => {
    rects.length = 0;
    view.onEvents(s.drainEvents(), s);
    const { shake } = view.draw(s, options);
    return rects.map(r => ({ ...r, x: r.x + shake.x, y: r.y + shake.y }));
  };
}

test('Перекрестие сжимается на цели, раздвигается на выстреле и скрывается вне игры', t => {
  const s = make(), draw = drawing(t, s);
  const aim = { x: 90, y: 100 };
  const arms = options => draw(options).filter(r => r.y === 100 && r.w === 4 && r.h === 1);
  s.advanceTo(0, { aim });
  assert.deepEqual(arms().map(r => [r.x, r.color]), [[83, PAL.paper], [94, PAL.paper]]);
  target(s, 0, s.GROUND - 100);
  s.advanceTo(0, { aim, fire: true });
  assert.deepEqual(arms().map(r => [r.x, r.color]), [[82, PAL.goldL], [95, PAL.goldL]]);
  assert.deepEqual(arms({ reducedFx: true }).map(r => r.x), [84, 93]);
  until(s, .125, { aim });
  assert.deepEqual(arms().map(r => r.x), [84, 93]);
  assert.deepEqual(arms({ paused: true }), []);
  assert.deepEqual(arms({ attract: true }), []);
  s.status = 'won';
  assert.deepEqual(arms(), []);
});

const isCorner = r => r.color === PAL.goldL && r.w * r.h === 4 && r.w !== r.h;

test('Уголки переезжают к новой цели за 70 мс. У боссов их нет', t => {
  const s = make(), draw = drawing(t, s);
  const a = target(s, -20, 100);
  target(s, 40, 100);
  const corners = () => draw().filter(isCorner);
  s.advanceTo(0);
  assert.equal(corners().length, 8);
  const left = () => Math.min(...corners().map(r => r.x));
  const start = left();
  assert.equal(start, Math.round(a.x) - a.w / 2 - 3);
  a.hp = 0;
  s.advanceTo(DT);
  assert.equal(left(), start);
  s.advanceTo(5 * DT);
  assert.ok(left() > start && left() < start + 60);
  s.advanceTo(10 * DT);
  assert.equal(left(), start + 60);
  const boss = make({ startBar: 82 });
  boss.advanceTo(boss.t);
  assert.equal(boss.target.id, boss.boss.id);
  assert.ok(!drawing(t, boss)().some(isCorner));
});

test('Дробь видна на конце ствола, через 60 пикселей совпадает с траекторией', t => {
  const s = make(), draw = drawing(t, s);
  s.advanceTo(.2);
  s.advanceTo(.2, { aim: { x: s.hero.x + 80, y: s.hero.y - 92 }, fire: true });
  const p = s.pellets[3];
  const center = () => draw({ reducedFx: true }).filter(r => r.color === PAL.goldL && r.w === 2 && r.h === 2)[3];
  const first = center();
  near(p.x, s.hero.x);
  near(p.y, s.hero.y - 12);
  assert.equal(first.x + 1, Math.round(p.x + 5 + 9 * Math.sin(s.hero.aim)));
  assert.equal(first.y + 1, Math.round(p.y + 1 - 9 * Math.cos(s.hero.aim)));
  until(s, .3, { move: -1 });
  const last = center();
  assert.equal(last.x + 1, Math.round(p.x));
  assert.equal(last.y + 1, Math.round(p.y));
});

test('Сложная. Даже над целью нет ни перекрестия, ни уголков', t => {
  const s = make({ hard: true }), draw = drawing(t, s);
  const e = target(s, 0, s.GROUND - 100);
  s.advanceTo(DT, { aim: { x: e.x, y: e.y } });
  const layer = draw();
  assert.ok(!layer.some(isCorner));
  assert.ok(!layer.some(r => r.y === 100 && r.w === 4 && r.h === 1));
});

test('Ствол следует за взглядом, дробь помнит сторону выстрела и за 60 пикселей выходит на траекторию', t => {
  for (const face of [-1, 1]) {
    const s = make({ hard: true }), draw = drawing(t, s);
    s.advanceTo(.2);
    s.hero.face = face;
    s.advanceTo(.2, { fire: true });
    const p = s.pellets[3], x = s.hero.x;
    assert.equal(gunOffset(0, face), 6 * face);
    assert.equal(p.shot.face, face);
    near(p.x, x);
    near(p.y, s.hero.y - 12);
    function check(offset) {
      const layer = draw({ reducedFx: true });
      const barrel = layer.filter(r => r.color === PAL.steel);
      assert.ok(barrel.length > 1);
      for (const r of barrel) assert.equal(r.x + 1, Math.round(s.hero.x) + 6 * s.hero.face);
      const center = layer.filter(r => r.color === PAL.goldL && r.w === 2 && r.h === 2)[3];
      near(p.x, x);
      assert.equal(center.x + 1, Math.round(x + offset * face));
      return center.y + 1;
    }
    const muzzle = check(6);
    assert.equal(muzzle, Math.round(p.y - 8));
    // На выстреле камера поднимается на один пиксель.
    const flash = draw().find(r => r.color === PAL.paper && r.w === 3 && r.h === 3);
    assert.equal(flash.x + 1, Math.round(x) + 6 * face);
    assert.equal(flash.y + 2, muzzle - 6);
    until(s, .25, { move: -face });
    assert.equal(s.hero.face, -face);
    assert.equal(p.shot.face, face);
    check(6 * (1 - 32 / 60));
    until(s, .3, { move: -face });
    assert.equal(check(0), Math.round(p.y));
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
  assert.equal(s.hero.lives, 5);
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
  const start = 16 * BAR, live = start + 5 * BEAT;
  for (const shift of [-.14, 0, .14]) {
    const s = make({ startBar: 16 });
    until(s, live - 3 * BEAT);
    assert.equal(s.beams.length, 1);
    const beam = s.beams[0];
    assert.equal(beam.state, 'warn');
    assert.equal(beam.w, 13);
    near(beam.k, 0);
    until(s, live - BEAT);
    near(beam.k, 2 / 3);
    const owner = s.enemies.find(e => e.id === beam.ownerId);
    owner.hp = owner.maxHp = 40;
    const extra = target(s, 0, 75);
    target(s, 0, 45, 2); // Отражённая колонна гарантированно убьёт хотя бы одну тарелку.
    until(s, live + shift - DT);
    s.advanceTo(live + shift, { bat: true });
    until(s, Math.max(live, live + shift) + DT);
    assert.equal(beam.state, 'reflected');
    assert.equal(s.stats.parries, 1);
    assert.equal(s.stats.damageTaken, 0);
    assert.equal(s.waves.length, 0);
    assert.equal(owner.hp, 18);
    assert.equal(extra.hp, 38);
    assert.ok(s.stats.kills > 0);
    assert.equal(s.score, 500 + 100 * s.stats.kills);
    assert.equal(s.super.meter, 20 + 2 * s.stats.kills);
    assert.equal(events(s, 'parry').length, 1);
    until(s, live + Math.max(shift, 0) + BEAT - .03);
    assert.ok(s.beams.includes(beam));
    until(s, s.t + .06);
    assert.ok(!s.beams.includes(beam));
  }
});

test('Сложная. Начальный заряд, отражение, парирование, убийство и попадание в такт', () => {
  const s = make({ hard: true });
  assert.equal(s.super.meter, 20);
  bolt(s);
  s.advanceTo(DT, { bat: true });
  assert.equal(s.super.meter, 22);
  s.beams.push({ x: s.hero.x, y0: 30, y1: s.GROUND, state: 'live', w: 13, k: 0 });
  s.advanceTo(2 * DT);
  assert.equal(s.stats.parries, 1);
  assert.equal(s.super.meter, 32);
  until(s, 2 * BEAT);
  target(s, 0, 100, 1);
  s.advanceTo(s.t, { fire: true });
  until(s, s.t + .2);
  assert.equal(s.stats.kills, 1);
  near(s.super.meter, 32 + 1 + .6);
});

test('Неотбитая колонна живёт 1,25 доли, наносит урон один раз. Зонт её блокирует', () => {
  for (const protectedHero of [false, true]) {
    const s = make({ startBar: 16 });
    const live = s.t + 5 * BEAT;
    if (protectedHero) give(s, 'umbrella');
    until(s, live);
    assert.equal(s.beams[0].state, 'live');
    assert.equal(s.waves.length, 2);
    until(s, live + 1.25 * BEAT);
    assert.equal(s.beams.length, 0);
    assert.equal(s.hero.lives, protectedHero ? 5 : 4);
    assert.equal(s.stats.damageTaken, protectedHero ? 0 : 1);
  }
});

test('Две встречные искры можно перепрыгнуть. Короткое нажатие даёт низкий прыжок', () => {
  for (const jump of [false, true]) {
    const s = make({ startBar: 22.5 });
    const live = s.t + 5 * BEAT;
    until(s, live);
    assert.equal(s.waves.length, 4);
    assert.ok(s.beams[1].x - s.beams[0].x - 13 >= 34);
    until(s, live + .25);
    s.advanceTo(s.t, { jump });
    until(s, live + .56, { jump });
    near(s.GROUND - s.hero.y, jump ? 46 : 0, .05);
    until(s, live + 1.15, { jump });
    assert.equal(s.hero.lives, jump ? 5 : 4);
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

test('Пять жизней. Удар убирает только ближние розовые пули и защищает две секунды', () => {
  const s = make();
  assert.deepEqual([s.hero.lives, s.hero.maxLives], [5, 5]);
  bolt(s, 4.51);
  s.advanceTo(DT);
  assert.equal(s.hero.lives, 5);
  bolt(s, 0, -69.9);
  const far = bolt(s, 70);
  const own = bolt(s, 0, -15);
  own.own = true;
  bolt(s, -4.5);
  s.advanceTo(2 * DT);
  assert.deepEqual(s.bolts, [far, own]);
  assert.equal(s.hero.lives, 4);
  near(s.hero.inv, 2);
  until(s, 2);
  bolt(s);
  s.advanceTo(2 + DT);
  assert.equal(s.hero.lives, 4);
  bolt(s);
  s.advanceTo(2 + 2 * DT);
  assert.equal(s.hero.lives, 3);
});

test('Уход каждой эскадры и победа над каждым боссом возвращают по жизни, максимум пять', () => {
  function check(s, lives) {
    assert.equal(s.hero.lives, Math.min(5, lives + 1));
    assert.deepEqual(events(s, 'pickup').map(e => e.kind), lives === 5 ? [] : ['shawarma']);
  }
  for (const lives of [2, 4, 5]) {
    for (const bar of [22, 46, 79]) {
      const s = make({ startBar: bar - .25 });
      s.hero.lives = lives;
      until(s, bar * BAR);
      check(s, lives);
      assert.equal(s.score, 0);
    }
    for (const startBar of [46, 82]) {
      const s = make({ startBar });
      s.hero.inv = DURATION;
      until(s, (startBar + (startBar === 46 ? 5 : 9)) * BAR);
      s.drainEvents();
      s.hero.lives = lives;
      s.boss.hp = 1;
      s.advanceTo(s.t, { fire: true });
      until(s, s.t + .5);
      assert.equal(s.stats.bossesKilled.length, 1);
      check(s, lives);
    }
  }
});

test('После четырёх тактов без урона накал ускоряет пули до ×1,7 за восемь тактов. Удар сбрасывает его', () => {
  // Сравниваем первый веер Чашки при разном времени без ударов.
  function fan(bars, scale) {
    const s = make({ startBar: 46 - bars });
    s.hero.inv = DURATION;
    until(s, 46 * BAR);
    const shots = s.bolts.filter(b => b.ownerId === s.boss.id);
    assert.equal(shots.length, 3);
    for (const b of shots) near(Math.hypot(b.vx, b.vy), 95 * scale);
    return s;
  }
  fan(4, 1);
  fan(8, 1.35);
  fan(12, 1.7);
  const s = fan(13, 1.7);
  s.hero.inv = 0;
  bolt(s);
  s.advanceTo(s.t + DT);
  assert.equal(s.stats.damageTaken, 1);
  // Первый залп после передышки — кольцо с обычной скоростью.
  until(s, 50 * BAR);
  assert.equal(s.bolts.length, 10);
  for (const b of s.bolts) near(Math.hypot(b.vx, b.vy), 70);
});

test('После прямого попадания строй на время стреляет реже только на первом круге', () => {
  for (const loop of [0, 1]) {
    const s = make({ startBar: 30, loop });
    bolt(s);
    s.advanceTo(s.t + DT);
    s.hero.inv = DURATION;
    until(s, 32 * BAR);
    assert.equal(events(s, 'enemyFire').length > 0, !!loop);
    until(s, 38 * BAR);
    const list = s.drainEvents();
    assert.ok(list.some(e => e.type === 'enemyFire'));
    assert.equal(list.some(e => e.type === 'beamWarn'), !!loop);
  }
});

test('Передышка длится девять тактов, на сложной пять или семь в зависимости от ширины', () => {
  const warning = 16.5 * BAR;
  for (const [hard, W, bars] of [[false, 299, 9], [true, 299, 5], [true, 300, 7]]) {
    // Предупреждение проектора ровно в конце передышки или за шаг до конца.
    for (const delay of [0, DT]) {
      const s = make({ hard, W, startBar: (warning - DT + delay) / BAR - bars });
      bolt(s);
      s.advanceTo(s.t + DT);
      assert.equal(s.stats.damageTaken, 1);
      s.hero.inv = DURATION;
      until(s, warning);
      assert.equal(events(s, 'beamWarn').length, delay === 0 ? 1 : 0);
    }
  }
});

test('Шаурма, зонт, патроны и рыба. Длительность эффектов и счёт при полных жизнях', () => {
  const s = make();
  s.hero.lives--;
  give(s, 'shawarma');
  assert.equal(s.hero.lives, 5);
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
    near(s.boss.hp, 260 * (1 - (i - 1) / 36));
    until(s, at);
    near(s.boss.hp, 260 * (1 - i / 36));
    assert.equal(extra.hp, 50 - 6 * i);
    assert.equal(s.super.active, true);
    near(s.super.x, s.super.k * s.W);
  }
  until(s, start + 4 * BEAT);
  assert.equal(s.super.active, false);
  assert.equal(s.hero.lives, 5);
  const list = s.drainEvents();
  assert.equal(list.filter(e => e.type === 'hit' && e.dmg === 22 && e.big).length, 3);
  assert.deepEqual(list.filter(e => e.type.startsWith('super')).map(e => e.type),
    ['superStart', 'superPulse', 'superPulse', 'superPulse', 'superEnd']);
});

test('Активная звезда не заряжается от своих импульсов, убийств и попаданий в такт', () => {
  const s = make();
  for (let i = 0; i < 4; i++) give(s, 'fish');
  until(s, BEAT);
  const victim = target(s, 60, 100, 2);
  s.advanceTo(s.t, { super: true });
  until(s, 2 * BEAT);
  assert.equal(s.super.active, true);
  assert.equal(victim.hp, 0);
  assert.equal(s.stats.kills, 1);
  assert.equal(s.super.meter, 0);

  target(s, 0, 100, 2);
  s.advanceTo(s.t, { fire: true });
  until(s, 2.5 * BEAT);
  assert.equal(s.super.active, true);
  assert.equal(s.stats.onBeat, 1);
  assert.equal(s.stats.hits, 1);
  assert.equal(s.stats.kills, 2);
  assert.equal(s.super.meter, 0);

  until(s, 5 * BEAT);
  assert.equal(s.super.active, false);
  assert.equal(s.super.meter, 0);
  target(s, 0, 100, 2);
  s.advanceTo(s.t, { fire: true });
  until(s, 5.5 * BEAT);
  assert.equal(s.stats.kills, 3);
  assert.equal(s.super.meter, 1 + 2);
});

test('Чашка меняет веер на колонну и кольцо, живой босс улетает на границе следующей части', () => {
  const s = make({ startBar: 46 });
  s.hero.inv = DURATION;
  assert.equal(s.boss.type, 'cup');
  assert.equal(s.boss.hp, 110);
  assert.equal(s.bolts.length, 3);
  assert.equal(events(s, 'bossIn')[0].id, 'cup');
  until(s, 46.5 * BAR - DT);
  assert.equal(s.bolts.length, 3);
  until(s, 46.5 * BAR);
  assert.equal(s.bolts.length, 6);
  until(s, 48 * BAR);
  assert.equal(s.beams[0].state, 'warn');
  assert.equal(s.beams[0].x, s.hero.x);
  until(s, 48.75 * BAR);
  assert.equal(s.beams[0].state, 'live');
  until(s, 50 * BAR);
  assert.equal(s.bolts.length, 10);
  assert.ok(s.bolts.some(b => b.vy < 0));
  until(s, 54 * BAR);
  assert.equal(s.boss, null);
  assert.equal(events(s, 'bossEscaped')[0].id, 'cup');
  assert.deepEqual(s.stats.bossesKilled, []);
});

test('Чайник стреляет по долям, затем даёт три колонны, выпускает чашки и оставляет проход в дожде', () => {
  for (const W of [195, 480]) {
    const s = make({ W, startBar: 82 });
    s.hero.inv = DURATION;
    assert.equal(s.boss.hp, 260);
    assert.equal(s.bolts.length, 1);
    near(s.bolts[0].x, s.boss.x - 53);
    near(s.bolts[0].y, s.boss.y - 25);
    until(s, 82 * BAR + BEAT - DT);
    assert.equal(s.bolts.length, 1);
    until(s, 82 * BAR + BEAT);
    assert.equal(s.bolts.length, 2);
    assert.notEqual(s.bolts[0].vx, s.bolts[1].vx);
    until(s, 84 * BAR);
    assert.equal(s.beams.length, 3);
    for (let i = 1; i < 3; i++) assert.ok(s.beams[i].x - s.beams[i - 1].x - 13 >= 34);
    until(s, 85.5 * BAR);
    assert.equal(s.beams.length, 0);
    until(s, 86 * BAR);
    const minis = s.enemies.filter(e => e.type === 'mini');
    assert.equal(minis.length, 3);
    assert.ok(minis.every(e => e.hp === 4));
    s.boss.hp = 60;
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

test('Во время передышки после удара чайник пропускает залп чашками', () => {
  const s = make({ startBar: 85.5 });
  bolt(s);
  until(s, 86 * BAR);
  assert.equal(s.stats.damageTaken, 1);
  assert.ok(!s.enemies.some(e => e.type === 'mini'));
});

test('Урон ограничен с первого выстрела, попадание в такт даёт комбо и заряд', () => {
  const s = make({ startBar: 46 });
  s.advanceTo(s.t, { fire: true });
  until(s, s.t + BEAT);
  assert.equal(s.stats.hits, 1);
  assert.equal(s.combo, 1);
  assert.equal(s.super.meter, 1);
  const hits = events(s, 'hit');
  const loss = s.boss.maxHp - s.boss.hp;
  assert.ok(loss > 0 && loss <= s.boss.maxHp / 20);
  assert.ok(hits.reduce((sum, e) => sum + e.dmg, 0) > loss);
});

test('Последний удар убивает босса ровно на границе фразы, за шаг до неё ещё рано', () => {
  for (const [hard, startBar, bars, hp] of [
    [false, 46, 5, 110], [false, 82, 9, 260], [true, 46, 5, 82], [true, 82, 9, 220],
  ]) {
    const s = make({ startBar, hard }), boss = s.boss;
    const end = (startBar + bars) * BAR;
    s.hero.inv = DURATION;
    assert.equal(boss.maxHp, hp);
    until(s, end - 2 * DT);
    function hit(count) {
      for (let i = 0; i < count; i++) {
        s.bolts.push({ x: boss.x, y: boss.y, vx: 0, vy: 0, own: true });
      }
      s.advanceTo(s.t + DT);
    }
    hit(Math.ceil(hp / 5));
    near(boss.hp, hp * DT / (bars * BAR));
    assert.deepEqual(s.stats.bossesKilled, []);
    hit(1);
    near(s.t, end);
    assert.equal(boss.hp, 0);
    assert.deepEqual(s.stats.bossesKilled, [boss.type]);
  }
});

test('У каждого босса три фазы. Смерть убирает снаряды, цепочка взрывов длится четыре доли', () => {
  for (const [startBar, id, bars] of [[46, 'cup', 5], [82, 'pot', 9]]) {
    const s = make({ startBar, hard: true });
    s.hero.inv = DURATION;
    const boss = s.boss;
    for (let i = 0; i < 13 * BAR / DT && boss.hp > 0; i++) {
      const before = boss.hp;
      const dx = boss.x - s.hero.x;
      s.advanceTo(startBar * BAR + i * DT, { move: Math.abs(dx) > 3 ? Math.sign(dx) : 0, fire: i % 48 === 0 });
      assert.ok(boss.hp <= before);
      assert.ok(boss.hp >= boss.maxHp * (1 - i * DT / (bars * BAR)) - 1e-7);
      assert.equal(boss.phase, boss.hp <= boss.maxHp / 3 ? 3 : boss.hp <= boss.maxHp * 2 / 3 ? 2 : 1);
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
  near(Math.hypot(b.vx, b.vy), 72 + 18 * normal.section.energy);
  until(encore, start + 5.3 * BEAT);
  const fast = encore.bolts[0];
  near(Math.hypot(fast.vx, fast.vy), Math.hypot(b.vx, b.vy) * 1.15);
  until(normal, 10 * BAR);
  assert.equal(normal.enemies.length, 15);
});

const saucers = s => s.enemies.filter(e => e.type === 'saucer' && e.hp > 0 && !e.leaving);
function clearSaucers(s, keep = 0) {
  for (const e of saucers(s).slice(keep)) e.hp = 0;
}

test('Когда осталось не больше двух тарелок, подкрепление ждёт границы полутакта и хотя бы одну долю', () => {
  for (const [left, late] of [[0, 0], [0, DT], [1, 0], [2, 0], [2, DT]]) {
    const s = make({ startBar: 6, W: 480, H: 270 });
    clearSaucers(s, 3);
    until(s, 7 * BAR - BEAT + late);
    assert.equal(saucers(s).length, 3);
    clearSaucers(s, left);
    const survivors = saucers(s);
    const at = (late ? 7.5 : 7) * BAR;
    until(s, at - DT);
    assert.deepEqual(saucers(s), survivors);
    until(s, at);
    const fresh = saucers(s).filter(e => !survivors.includes(e));
    assert.equal(saucers(s).length, left + 6);
    assert.equal(fresh.length, 6);
    assert.ok(fresh.every(e => e.x < 0));
    clearSaucers(s);
    until(s, at + 2 * BEAT - DT);
    assert.equal(saucers(s).length, 0);
    until(s, at + 2 * BEAT);
    assert.equal(saucers(s).length, 6);
    assert.ok(saucers(s).every(e => e.row === 0));
  }
});

test('У всех тарелок подкрепления обычная прочность, включая крайние в обоих рядах и на бис', () => {
  for (const loop of [0, 1]) {
    const s = make({ startBar: 30, W: 480, H: 270, loop });
    const hp = 2 * (1 + .35 * loop);
    for (const [bar, count] of [[31, 7], [31.5, 14]]) {
      clearSaucers(s);
      until(s, bar * BAR);
      const line = saucers(s);
      assert.equal(line.length, count);
      for (const e of line) {
        near(e.hp, hp);
        near(e.maxHp, hp);
      }
    }
  }
});

test('Во вступлении четыре тарелки подкрепления не стреляют', () => {
  const s = make({ startBar: 2.5 });
  until(s, 3 * BAR);
  const line = saucers(s);
  assert.equal(line.length, 4);
  until(s, 4 * BAR);
  for (const e of saucers(s)) if (!line.includes(e)) e.hp = 0;
  until(s, 6 * BAR - DT);
  assert.deepEqual(saucers(s), line);
  assert.equal(events(s, 'enemyFire').length, 0);
});

test('Подкрепление уступает сценарию, не приходит на паузах и при боссах', () => {
  for (const [bar, count] of [[4, 4], [6, 10], [10, 5], [13, 15], [38, 20], [59, 5], [71, 20]]) {
    const s = make({ startBar: bar - .5 });
    clearSaucers(s);
    until(s, bar * BAR);
    assert.equal(saucers(s).length, count);
  }
  for (const [from, to] of [[20.5, 30], [44.5, 56], [77.5, 95]]) {
    const s = make({ startBar: from });
    s.hero.inv = DURATION;
    clearSaucers(s);
    for (let bar = Math.ceil(from); bar < to; bar++) {
      until(s, bar * BAR);
      assert.equal(saucers(s).length, 0, 'Такт ' + bar);
      if (bar === 46 || bar === 82) assert.ok(s.boss);
    }
  }
});

test('Быстрая зачистка даёт два ряда. Стороны входа и высоты чередуются', () => {
  const s = make({ startBar: 30, W: 480, H: 270 });
  for (let i = 0; i < 4; i++) {
    clearSaucers(s);
    const at = (31 + i) * BAR;
    until(s, at);
    const line = saucers(s);
    assert.equal(line.length, i ? 14 : 7);
    assert.ok(line.every(e => i === 3 ? e.y < 0 : i === 1 ? e.x > s.W : e.x < 0));
    const y = [.20, .32, .26, .20][i] * s.H;
    until(s, at + BEAT);
    if (i === 2) assert.ok(line[0].y > y);
    until(s, at + 2 * BEAT);
    near(line[0].y, y);
    if (i) near(line[7].y, y + 17);
  }
  until(s, 36 * BAR);
  clearSaucers(s);
  until(s, 37 * BAR);
  assert.equal(saucers(s).length, 7);
});

test('Зачистка за шаг до паузы даёт второй ряд, уход уцелевших тарелок — нет', () => {
  for (const cleared of [true, false]) {
    const s = make({ startBar: 19.5, W: 480, H: 270 });
    clearSaucers(s);
    until(s, 22 * BAR - DT);
    assert.equal(saucers(s).length, 6);
    if (cleared) clearSaucers(s);
    until(s, 22 * BAR);
    s.advanceTo(30 * BAR);
    clearSaucers(s);
    until(s, 31 * BAR);
    assert.equal(saucers(s).length, cleared ? 14 : 7);
  }
});

test('Подкрепление учитывает поворот и пропуск времени, не догоняет игрока на паузе', () => {
  const s = make({ startBar: 13, W: 480, H: 270 });
  clearSaucers(s);
  s.resize(195, 310);
  s.advanceTo(14.5 * BAR);
  assert.equal(saucers(s).length, 5);
  for (const e of saucers(s)) {
    assert.ok(e.x > 0 && e.x < s.W);
    near(e.born * DT, 13.5 * BAR);
  }
  clearSaucers(s);
  s.advanceTo(23 * BAR);
  assert.equal(saucers(s).length, 0);
  s.advanceTo(47 * BAR);
  assert.equal(s.boss.type, 'cup');
  assert.equal(saucers(s).length, 0);
});

test('Подкрепление ждёт четыре доли после входа. Накал и бис учащают огонь, полный накал даёт второй ряд', () => {
  for (const [startBar, loop, beats, rows] of [
    [13, 0, 8, 1], [13, 1, 8, 1], [5.5, 0, 4.75, 1], [1.5, 0, 1.5, 2],
  ]) {
    const s = make({ startBar, loop });
    s.hero.inv = DURATION;
    // Одна и та же волна на 13,5 такта при нулевом, половинном и полном накале.
    until(s, 13.25 * BAR);
    clearSaucers(s);
    s.drainEvents();
    until(s, 13.5 * BAR);
    assert.equal(saucers(s).length, 5 * rows);
    const first = 13.5 * BAR + 6 * BEAT;
    const period = Math.round(beats * BEAT * .8 ** loop / DT) * DT;
    for (const at of [first, first + period]) {
      until(s, at - DT);
      assert.equal(events(s, 'enemyFire').length, 0);
      until(s, at);
      assert.equal(events(s, 'enemyFire').length, 1);
    }
  }
  const s = make({ startBar: 13 });
  clearSaucers(s);
  until(s, 14 * BAR);
  bolt(s);
  until(s, 16 * BAR);
  assert.equal(s.stats.damageTaken, 1);
  assert.equal(events(s, 'enemyFire').length, 0);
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
  assert.equal(s.hero.inv, 2);
  assert.equal(s.hero.state, 'hurt');
  bolt(s);
  s.advanceTo(s.t + DT);
  assert.equal(s.hero.lives, 4);
  for (let i = 0; i < 4; i++) {
    until(s, s.t + 2);
    bolt(s);
    s.advanceTo(s.t + DT);
  }
  assert.equal(s.status, 'dead');
  assert.equal(s.hero.state, 'dead');
  assert.equal(s.stats.damageTaken, 5);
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
  until(s, 17.25 * BAR);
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

test('startBar пропускает прошлые события, восстанавливает действующий строй или босса', () => {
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
  for (const bar of [46, 82]) {
    const mid = make({ startBar: bar + 1 });
    near(mid.boss.born * DT, bar * BAR);
    assert.equal(mid.boss.hp, mid.boss.maxHp);
    assert.equal(saucers(mid).length, 0);
  }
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
  assert.equal(s.boss.hp, 260);
  s.advanceTo(DURATION + 1);
  assert.equal(s.status, 'won');
  assert.equal(s.t, DURATION);
  const beam = make({ startBar: 16 });
  until(beam, beam.t + 2 * BEAT);
  assert.equal(beam.beams[0].state, 'warn');
  beam.advanceTo(beam.t + 5 * BEAT);
  assert.equal(beam.beams.length, 0);
  assert.equal(beam.hero.lives, 5);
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
    // На этом сиде герой не подбирает зонт и не прореживает строй отражениями.
    const s = make({ W, H, seed: 3 });
    s.hero.inv = DURATION + 1;
    const seen = new WeakSet(), sections = [];
    let peak = 0, beats = 0, closest = Infinity, gap = Infinity;
    for (let i = 0; i <= DURATION * 120; i++) {
      s.advanceTo(i / 120, { jump: i % 120 < 55 });
      for (const e of s.drainEvents()) {
        if (e.type === 'section') sections.push(e.section);
        if (e.type === 'beat') assert.equal(e.n, beats++);
        if (e.type === 'pickup') assert.notEqual(e.kind, 'umbrella');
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
    assert.equal(s.stats.reflected, 0);
    assert.equal(peak, 40);
    assert.ok(Number.isFinite(closest) && closest >= 60);
    assert.ok(Number.isFinite(gap) && gap >= 34);
  }
});

test('На узком поле зонт отражает выстрелы строя без помощи игрока', () => {
  const s = make({ W: 190, H: 250 });
  s.hero.inv = DURATION;
  for (let i = 0; i <= 71 * BAR / DT; i++) s.advanceTo(i * DT, { jump: i % 120 < 55 });
  assert.ok(s.stats.reflected > 0);
  assert.ok(s.stats.kills > 0);
  assert.ok(s.enemies.filter(e => e.type === 'saucer').length < 40);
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
      near(p.life * 640, range);
      const e = target(s, 0, s.GROUND - p.y + distance + 5, 50, 2);
      until(s, s.t + range / 640 + DT);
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
    const s = make({ W, H, startBar: 6, hard: true });
    const start = s.t, upper = s.enemies[Math.floor(s.enemies.length / 4)];
    assert.equal(upper.row, 0);
    for (let beat = 2; beat <= 6; beat++) {
      until(s, start + beat * BEAT);
      s.advanceTo(s.t, { fire: true });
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
    until(s, 35 * BAR - DT);
    near(pair[0].y, Math.round(Math.max(0, H - 300) * .6) + .28 * Math.min(H, 300));
    until(s, 35.5 * BAR);
    near(pair[0].y, bottom() + 24);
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

test('До 20-й секунды двух розовых выстрелов недостаточно, чтобы отнять все пять жизней', () => {
  for (const [W, H] of [[195, 310], [225, 356], [480, 270], [633, 293]]) {
    const s = make({ W, H });
    until(s, 20);
    assert.equal(s.status, 'play');
    assert.equal(s.hero.lives + s.stats.damageTaken, 5);
    assert.equal(events(s, 'enemyFire').length, 2);
  }
});
