import { BAR, BEAT, BARS, DURATION, sectionAt } from './song.js';
import { audio } from './audio.js';
import { createSim, WARN_BEATS } from './sim.js';
import { createGfx, createQuality } from './gfx.js';
import { createView } from './view.js';
import { buildArt } from './art.js';
import { createInput, hints, hardHints } from './input.js';
import { createUI, withFps } from './ui.js';
import { sharePostcard } from './share.js';

function get(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function save(key, value) {
  try { localStorage.setItem(key, String(value)); } catch { /* Приватный режим. */ }
}

const query = new URLSearchParams(location.search);
const auto = query.get('auto') === '1';
const god = query.get('god') === '1';
const initialBar = Math.min(BARS, Math.max(0, Number(query.get('bar')) || 0));
const shot = query.get('shot');
const kinds = ['speed', 'rhythm', 'reach'];
const touch = matchMedia('(pointer: coarse)');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let hero = [query.get('hero'), get('luch.hero'), 'speed'].find(kind => kinds.includes(kind));
let lessFx = get('luch.fx') === '1';
const bestKeys = { normal: 'luch.best', hard: 'luch.best.hard' };
const best = {};
for (const [mode, key] of Object.entries(bestKeys)) {
  const value = Number(get(key));
  best[mode] = Number.isSafeInteger(value) && value > 0 ? value : 0;
}
let mode = [query.get('mode'), get('luch.mode'), 'normal'].find(value => Object.hasOwn(bestKeys, value));

// Отладочная тишина действует только до закрытия страницы.
if ((auto || query.get('mute') === '1') && !audio.muted) {
  const saved = get('luch.audio');
  audio.muted = true;
  try {
    if (saved === null) localStorage.removeItem('luch.audio');
    else localStorage.setItem('luch.audio', saved);
  } catch { /* Звук уже выключен. */ }
}

const arena = document.getElementById('arena');
const canvas = document.getElementById('game');
const gfx = createGfx(canvas, touch);
const quality = createQuality();
const view = createView(gfx);
const art = buildArt();
let state = 'loading', sim = null, sample = false;
let clockStart = 0, ended = false, pausedAt = 0, pauseDuration = 0;
let resumeAt = 0, count = 0, loading = false;
let lastBeat = -1, pulseUntil = 0;
const frame = {
  time: 0, songT: 0, beat: 0, level: audio.level(),
  reducedFx: false, attract: true, hud: false, paused: false,
};

const ui = createUI(art, {
  play, sound, pause, resume, repeat,
  effects() {
    lessFx = !lessFx;
    save('luch.fx', Number(lessFx));
    preferences();
    uiSound('ui');
  },
  hero(kind) {
    if (hero === kind) return;
    hero = kind;
    save('luch.hero', hero);
    ui.setHero(hero);
    view.setHero(hero);
    uiSound('ui');
  },
  mode(value) {
    if (mode === value) return;
    mode = value;
    save('luch.mode', mode);
    showMode();
    uiSound('ui');
  },
  restart: () => start(0),
  checkpoint: () => start(sectionAt(sim.bar).bar),
  share: () => sharePostcard(art, sim, Math.max(best[mode], sim.score), ui.toast),
  change() {
    audio.stop();
    uiSound('uiBack');
    sim = null;
    sample = false;
    if (auto || audio.ready) show('title');
    else loadSong();
  },
});
const input = createInput(canvas, document.getElementById('deck'), {
  state: () => state, sound, step: ui.step, stepMode: ui.stepMode, play, repeat,
  pause: () => state === 'pause' ? resume() : pause(),
});

window.__luch = { get sim() { return sim; }, view, audio, gfx, get state() { return state; } };

function showMode() {
  ui.setMode(mode);
  // Если у одного режима ещё нет рекорда, оставляем место, чтобы кнопки не сдвигались.
  ui.best(best[mode], best.normal || best.hard);
}

function updateHints() {
  const texts = mode === 'hard' ? hardHints : hints;
  view.hintText = touch.matches ? texts.touch : texts.keyboard;
}

function preferences() {
  frame.reducedFx = motion.matches || lessFx;
  ui.options(audio.muted, frame.reducedFx);
}

function sound() {
  if (auto) return;
  audio.muted = !audio.muted;
  preferences();
  if (!audio.muted) uiSound('ui');
}

function uiSound(name) {
  if (auto || audio.muted) return;
  audio.unlock();
  audio.sfx(name);
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  gfx.resize(Math.round(rect.width * dpr), Math.round(rect.height * dpr));
  const unit = dpr / gfx.scale;
  const css = getComputedStyle(document.documentElement);
  const inset = side => parseFloat(css.getPropertyValue('--' + side)) || 0;
  view.insets = {
    l: Math.ceil(inset('left') * unit),
    r: Math.ceil((inset('right') + 54) * unit),
    t: Math.ceil(inset('top') * unit),
  };
  updateHints();
  input.resize(rect, unit);
  sim?.resize(gfx.W, gfx.H);
  view.resize();
}

function show(next) {
  const previous = state;
  state = next;
  input.clear();
  canvas.classList.remove('aiming');
  if (pulseUntil) {
    ui.firePulse(false);
    pulseUntil = 0;
  }
  ui.show(next);
  // В портретной ориентации пульт занимает часть высоты холста.
  if ((next === 'play' && previous !== 'pause') || (next === 'result' && previous === 'play')) resize();
}

async function registerWorker() {
  if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    await navigator.serviceWorker.register('./sw.js');
  }
}

async function loadSong(afterLoad) {
  if (loading) return;
  loading = true;
  sim = null;
  sample = false;
  show('loading');
  ui.progress(0);
  try {
    await audio.load(ui.progress);
  } catch {
    ui.loaded(false);
    ui.toast('Не удалось загрузить песню');
    return;
  } finally {
    loading = false;
  }
  registerWorker().catch(() => {});
  if (afterLoad) afterLoad();
  else show('title');
}

function play() {
  if (state === 'loading') loadSong();
  else if (state === 'title') start(initialBar);
}

function start(startBar, loop = 0, score = 0) {
  if (!auto) audio.unlock();
  // Из отладочной карточки можно начать игру до загрузки песни.
  if (!auto && !audio.ready) return loadSong(() => beginRun(startBar, loop, score));
  beginRun(startBar, loop, score);
}

function beginRun(startBar, loop, score) {
  sample = ended = false;
  sim = null;
  lastBeat = -1;
  quality.start();
  updateHints();
  show('play');
  sim = createSim({ W: gfx.W, H: gfx.H, hero, loop, startBar, hard: mode === 'hard' });
  sim.score = score;
  if (auto) clockStart = performance.now() - startBar * BAR * 1000;
  else audio.play(startBar);
  if (document.hidden) pause();
}

function repeat() {
  if (state !== 'result' || !ui.unlocked()) return;
  if (sim.status === 'won') start(0, sim.loop + 1, sim.score);
  else start(0);
}

function pause() {
  if (state !== 'play') return;
  pausedAt = performance.now();
  if (!auto) audio.pause();
  resumeAt = count = 0;
  show('pause');
}

function resume() {
  if (state !== 'pause' || resumeAt || document.hidden) return;
  if (!auto) audio.unlock();
  resumeAt = performance.now() + 4000 * BEAT;
  count = 4;
  ui.countdown(count);
}

function tickPause(now) {
  if (!resumeAt) return;
  if (now < resumeAt) {
    const next = Math.min(4, Math.ceil((resumeAt - now) / (1000 * BEAT)));
    if (count !== next) ui.countdown(count = next);
    return;
  }
  pauseDuration += now - pausedAt;
  resumeAt = 0;
  if (auto) clockStart += now - pausedAt;
  else audio.resume();
  show('play');
}

function interrupt() {
  if (auto) return;
  if (state === 'play') pause();
  else if (state === 'pause' && resumeAt) {
    resumeAt = count = 0;
    ui.countdown(0);
  }
}

function finish() {
  if (!sample && !auto) {
    if (sim.status === 'won') audio.victory();
    else audio.tapeStop();
  }
  const record = sim.score > best[mode];
  if (record && !sample && !auto && !god) {
    best[mode] = sim.score;
    save(bestKeys[mode], sim.score);
    showMode();
  }
  show('result');
  ui.showResult(sim, record);
}

function preview(won) {
  sample = true;
  sim = createSim({ W: gfx.W, H: gfx.H, hero, startBar: won ? BARS : 34, hard: mode === 'hard' });
  sim.drainEvents();
  sim.score = 12400;
  sim.status = won ? 'won' : 'dead';
  sim.hero.state = won ? 'win' : 'dead';
  if (!won) sim.hero.lives = 0;
  Object.assign(sim.stats, {
    kills: 87, reflected: 23, shots: 100, onBeat: 61, accuracyOnBeat: .61,
    bossesKilled: won ? ['cup', 'pot'] : [],
  });
  view.onEvents([{ type: won ? 'won' : 'death', x: sim.hero.x, y: sim.hero.y }], sim);
  clockStart = performance.now() - sim.t * 1000;
  finish();
}

const sounds = new Set([
  'shot', 'pump', 'reflect', 'parry', 'enemyFire', 'beamWarn', 'beamLive', 'hurt', 'death',
  'jump', 'land', 'pickup', 'superReady', 'superStart', 'superPulse', 'bossIn', 'bossKill',
  'comboUp', 'comboLost', 'won',
]);
function events() {
  const list = sim.drainEvents();
  if (!auto) for (const event of list) {
    let name = event.type;
    if (name === 'batSwing') name = 'bat';
    else if (name === 'kill') {
      if (event.enemy === 'cup' || event.enemy === 'pot') continue;
      name = event.enemy === 'projector' ? 'bigKill' : event.enemy === 'gull' ? 'gull' : 'kill';
    } else if (!sounds.has(name)) continue;
    audio.sfx(name, name === 'reflect' ? { combo: sim.combo } : event);
    if (touch.matches && navigator.vibrate) {
      if (name === 'hurt') navigator.vibrate(40);
      if (name === 'shot' && event.onBeat) navigator.vibrate(12);
    }
  }
  view.onEvents(list, sim);
}

// Бот нажимает те же кнопки, что и игрок. Часы независимы от аудиовыхода.
const bot = { move: 0, fire: false, bat: false, jump: false, super: false, aim: null };
function automate(t) {
  const h = sim.hero;
  let x = sim.boss?.x ?? sim.W * (.5 + .32 * Math.sin(t * 1.35));
  for (const p of sim.pickups) if (p.y > sim.GROUND - 56) x = p.x;
  bot.move = Math.abs(x - h.x) > 6 ? Math.sign(x - h.x) : 0;
  bot.fire = t % BEAT < .07;
  bot.jump = false;
  for (const wave of sim.waves) if (Math.abs(wave.x - h.x) < 28) bot.jump = true;
  let danger = false;
  for (const b of sim.bolts) if (!b.own && Math.hypot(b.x - h.x, b.y - h.y + 10) < 34) danger = true;
  for (const e of sim.enemies) if (Math.hypot(e.x - h.x, e.y - h.y + 10) < 34) danger = true;
  for (const b of sim.beams) {
    const soon = b.state === 'warn' && (1 - b.k) * WARN_BEATS < .3;
    if (Math.abs(b.x - h.x) < 13 && (b.state === 'live' || soon)) danger = true;
  }
  bot.bat = danger && !bot.bat;
  bot.super = sim.super.ready;
  return bot;
}

function pulseFire(now) {
  const beat = Math.floor(sim.beat);
  if (beat !== lastBeat) {
    lastBeat = beat;
    pulseUntil = now + 90;
    ui.firePulse(true);
  } else if (pulseUntil && now >= pulseUntil) {
    pulseUntil = 0;
    ui.firePulse(false);
  }
}

function tick(now) {
  if (state === 'play' || state === 'pause') {
    const controls = input.read();
    if (state === 'pause') tickPause(now);
    if (state === 'play') {
      const songT = auto ? (now - clockStart) / 1000 : ended ? DURATION : audio.songTime();
      frame.songT = Math.max(sim.t, songT);
      if (god) sim.hero.inv = Infinity;
      sim.advanceTo(frame.songT, auto ? automate(frame.songT) : controls);
      canvas.classList.toggle('aiming', !!sim.pointer);
      if (god) sim.hero.inv = 0;
      events();
      if (touch.matches) pulseFire(now);
      ui.superReady(sim.super.ready);
      if (sim.status !== 'play') finish();
    }
  }

  frame.time = ((state === 'pause' ? pausedAt : now) - pauseDuration) / 1000;
  frame.attract = !sim;
  frame.paused = state === 'pause';
  frame.hud = state === 'play' || frame.paused;
  if (frame.attract) frame.songT = frame.time;
  if (state === 'result') {
    frame.songT = auto || sample ? (now - clockStart) / 1000 : audio.songTime();
    ui.drawResult(now);
  }
  frame.beat = frame.songT / BEAT;
  frame.level = audio.level();
  const level = quality.frame(now, state === 'play' && !document.hidden && gfx.webgl, gfx.baseScale);
  if (level !== gfx.quality) gfx.setQuality(level);
  gfx.begin();
  const fx = view.draw(sim, frame);
  gfx.present(fx);
  if (frame.attract) ui.drawTitle(frame);
  requestAnimationFrame(animate);
}

audio.onended(() => { if (state === 'play') ended = true; });
window.addEventListener('blur', interrupt);
window.addEventListener('pagehide', interrupt);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // В скрытой вкладке может не прийти ни одного кадра.
    quality.pause();
    interrupt();
  }
});
window.addEventListener('resize', resize);
new ResizeObserver(resize).observe(arena);
touch.addEventListener('change', resize);
motion.addEventListener('change', preferences);

resize();
ui.setHero(hero);
view.setHero(hero);
showMode();
preferences();
if (shot === 'result' || shot === 'won') preview(shot === 'won');
else if (auto) start(initialBar);
else loadSong();
const animate = query.get('fps') === '1' ? withFps(tick, canvas, gfx) : tick;
requestAnimationFrame(animate);
