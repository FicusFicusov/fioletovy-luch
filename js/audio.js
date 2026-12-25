import { BAR, BEAT, SECTIONS } from './song.js';

const CHORUS = SECTIONS.find(s => s.id === 'chorus1').bar * BAR;
const BRAKE = 0.9;
const MIN_RATE = 0.35;
const DUCK = 10 ** (-4 / 20);
const MAX_VOICES = 24;
const clamp = x => Math.max(0, Math.min(1, x));

let ctx, track, loading, song, onEnd;
let master, music, dry, wet, lowpass, duck, effects, analyser, bins;
let pulse, noise;
const voices = new Set();
const levels = { bass: 0, mid: 0, high: 0 };
const settings = { music: 1, sfx: 1, muted: false };
try {
  const saved = JSON.parse(localStorage.getItem('luch.audio'));
  if (Number.isFinite(saved?.music)) settings.music = clamp(saved.music);
  if (Number.isFinite(saved?.sfx)) settings.sfx = clamp(saved.sfx);
  settings.muted = saved?.muted === true;
} catch { /* Хранилище может быть недоступно. */ }

function setVolume(key, value) {
  if (key !== 'muted' && !Number.isFinite(value)) return;
  settings[key] = key === 'muted' ? !!value : clamp(value);
  if (ctx) {
    const now = ctx.currentTime;
    master.gain.setTargetAtTime(settings.muted ? 0 : 1, now, 0.004);
    music.gain.setTargetAtTime(0.82 * settings.music, now, 0.004);
    effects.gain.setTargetAtTime(settings.sfx, now, 0.004);
  }
  try { localStorage.setItem('luch.audio', JSON.stringify(settings)); } catch { /* Без сохранения. */ }
}

async function download(file, report) {
  const response = await fetch(new URL('../assets/' + file, import.meta.url));
  if (!response.ok) throw new Error('Не удалось загрузить песню (' + response.status + ')');
  const size = Number(response.headers.get('Content-Length'));
  if (!size || !response.body?.getReader) return response.arrayBuffer();

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    report(clamp(total / size));
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

async function decode(report) {
  // До первого касания декодируем без запуска аудиовыхода.
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  const decoder = ctx || (Offline ? new Offline(2, 1, 48000) : context());
  let progress = 0;
  report(0);
  for (const file of ['luch.ogg', 'luch.m4a']) {
    const base = progress;
    const update = fraction => {
      const value = base + (1 - base) * 0.9 * fraction;
      if (value <= progress) return;
      progress = value;
      report(value);
    };
    try {
      const data = await download(file, update);
      update(1);
      track = await decoder.decodeAudioData(data);
      break;
    } catch (error) {
      if (file === 'luch.m4a') throw error;
    }
  }
  report(1);
}

async function load(onProgress = () => {}) {
  if (track) return onProgress(1);
  if (!loading) loading = decode(onProgress).finally(() => { loading = null; });
  return loading;
}

function gain(value, output) {
  const node = ctx.createGain();
  node.gain.value = value;
  node.connect(output);
  return node;
}

function context() {
  if (ctx) return ctx;
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  ctx = new Audio({ latencyHint: 'interactive' });
  master = gain(settings.muted ? 0 : 1, ctx.destination);
  music = gain(0.82 * settings.music, master);
  duck = gain(1, music);
  analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.72;
  analyser.maxDecibels = -12;
  bins = new Uint8Array(analyser.frequencyBinCount);
  analyser.connect(duck);

  // Визуализация слышит только песню, даже при выключенном звуке.
  dry = gain(1, analyser);
  lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 420;
  lowpass.Q.value = -3;
  lowpass.connect(gain(0.28, analyser));
  wet = gain(0, lowpass);

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -17;
  compressor.knee.value = 16;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.12;
  compressor.connect(master);
  effects = gain(settings.sfx, compressor);

  ctx.onstatechange = () => {
    if (ctx.state === 'running') sync();
    else if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      freeze();
      if (song && !song.paused && !hidden()) wake();
    }
  };
  globalThis.document?.addEventListener('visibilitychange', () => {
    if (hidden()) freeze();
    else if (song && !song.paused) wake();
  });
  return ctx;
}

const hidden = () => globalThis.document?.hidden === true;

async function wake() {
  if (ctx.state !== 'running') {
    // После системного прерывания iOS иногда требует ещё одно касание.
    try { await ctx.resume(); } catch { return; }
  }
  sync();
}

function unlock() {
  try {
    if (globalThis.navigator?.audioSession) navigator.audioSession.type = 'playback';
  } catch { /* У некоторых версий Safari свойство доступно только для чтения. */ }
  context();
  return wake();
}

function band(lo, hi) {
  const scale = analyser.fftSize / ctx.sampleRate;
  const start = Math.max(1, Math.ceil(lo * scale));
  const end = Math.min(bins.length, Math.ceil(hi * scale));
  let sum = 0;
  for (let i = start; i < end; i++) sum += bins[i] * bins[i];
  return Math.sqrt(sum / Math.max(1, end - start)) / 255;
}

function level() {
  if (song && song.anchor !== null) {
    analyser.getByteFrequencyData(bins);
    levels.bass = band(20, 180);
    levels.mid = band(180, 2000);
    levels.high = band(2000, 12000);
  } else {
    levels.bass = levels.mid = levels.high = 0;
  }
  return levels;
}

// elapsed — сколько секунд отработал выход без пауз.
// При линейном торможении пройденный путь — интеграл скорости.
function position(s, elapsed) {
  const k = clamp((elapsed - s.brake) / BRAKE);
  return s.from + elapsed - 0.5 * BRAKE * (1 - MIN_RATE) * k * k;
}

function latency() {
  return Math.max(0, ctx.outputLatency || ctx.baseLatency || 0);
}

function heardAt(s, now) {
  if (s.anchor === null) return s.heard;
  const elapsed = now - s.anchor;
  // Смена аудиовыхода не должна сдвигать игру рывком или назад.
  const step = Math.max(0, elapsed - s.lastRead) * 0.05;
  s.lag += Math.max(-step, Math.min(step, latency() - s.lag));
  s.lastRead = elapsed;
  const heard = position(s, Math.max(0, elapsed - s.lag));
  s.heard = Math.max(s.heard, s.won ? heard : Math.min(heard, track.duration));
  return s.heard;
}

function songTime() {
  return song ? heardAt(song, ctx.currentTime) : 0;
}

function reset(param, value, now) {
  param.cancelScheduledValues(now);
  param.setValueAtTime(value, now);
}

function duckMusic(now, remaining) {
  const param = duck.gain;
  const attack = 0.008, release = 0.08;
  const depth = clamp(Math.min((1 - remaining) / attack, remaining / release));
  reset(param, 1 - depth * (1 - DUCK), now);
  if (remaining <= 0) return;
  const end = now + remaining;
  if (remaining > 1 - attack) {
    param.linearRampToValueAtTime(DUCK, end - 1 + attack);
  }
  if (remaining > release) param.setValueAtTime(DUCK, end - release);
  param.linearRampToValueAtTime(1, end);
}

function applyBrake(s, now, elapsed) {
  const k = clamp((elapsed - s.brake) / BRAKE);
  reset(dry.gain, 1 - k, now);
  reset(wet.gain, k, now);
  if (!s.source || s.brake === Infinity || k === 1) return;

  const end = now + (1 - k) * BRAKE;
  const rate = s.source.playbackRate;
  reset(rate, 1 - (1 - MIN_RATE) * k, now);
  rate.linearRampToValueAtTime(MIN_RATE, end);
  rate.setValueAtTime(1, end + 1 / ctx.sampleRate);
  dry.gain.linearRampToValueAtTime(0, end);
  wet.gain.linearRampToValueAtTime(1, end);
}

function scheduleRepeat(s, now, offset) {
  // Первый проход доигрывает хвост. Повтор ставим заранее, без таймера и зазора.
  const start = track.duration > CHORUS ? CHORUS : 0;
  const extra = Math.max(0, offset - track.duration);
  const repeat = ctx.createBufferSource();
  repeat.buffer = track;
  repeat.loop = true;
  repeat.loopStart = start;
  repeat.loopEnd = track.duration;
  repeat.connect(lowpass);
  repeat.start(now + Math.max(0, track.duration - offset), start + extra % (track.duration - start));
  s.repeat = repeat;
}

function sync() {
  const s = song;
  if (!s || s.paused || s.anchor !== null || hidden() || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  if (!s.elapsed) s.lag = latency();
  s.anchor = now - s.elapsed;
  const offset = position(s, s.elapsed);
  duckMusic(now, s.duckUntil - s.elapsed);
  if (offset < track.duration) {
    const source = ctx.createBufferSource();
    source.buffer = track;
    source.connect(dry);
    source.connect(wet);
    source.onended = () => {
      if (song !== s || s.source !== source) return;
      s.source = null;
      source.disconnect();
      onEnd?.();
    };
    s.source = source;
    applyBrake(s, now, s.elapsed);
    source.start(now, offset);
  }
  if (s.won) scheduleRepeat(s, now, offset);
}

function silence(node, now) {
  if (!node) return;
  node.onended = null;
  node.stop(now);
  node.disconnect();
}

function freeze() {
  const now = ctx.currentTime;
  const s = song;
  if (s && s.anchor !== null) {
    heardAt(s, now);
    // Запоминаем следующий сэмпл без вычета задержки. Она уже учтена в heardAt.
    s.elapsed = now - s.anchor;
    s.anchor = null;
    silence(s.source, now);
    silence(s.repeat, now);
    s.source = s.repeat = null;
  }
  for (const voice of voices) silence(voice.source, now);
  voices.clear();
}

function stop() {
  if (ctx) freeze();
  song = null;
}

function play(fromBar = 0) {
  if (!track) return;
  stop();
  context();
  const from = Math.min(track.duration, Math.max(0, fromBar * BAR || 0));
  song = {
    from, heard: from, elapsed: 0, lastRead: 0, lag: latency(), anchor: null,
    paused: false, won: false, brake: Infinity, duckUntil: 0, source: null, repeat: null,
  };
  if (!hidden()) return wake();
}

function pause() {
  if (!song || song.paused) return;
  song.paused = true;
  freeze();
}

function resume() {
  if (!song) return;
  song.paused = false;
  if (!hidden()) return wake();
}

function tapeStop() {
  const s = song;
  if (!s || s.won || s.brake !== Infinity) return;
  const now = ctx.currentTime;
  s.brake = s.anchor === null ? s.elapsed : now - s.anchor;
  if (s.anchor !== null) applyBrake(s, now, s.brake);
}

function victory() {
  const s = song;
  if (!s || s.won || s.brake !== Infinity) return;
  s.won = true;
  if (s.anchor !== null) {
    const now = ctx.currentTime;
    scheduleRepeat(s, now, position(s, now - s.anchor));
  }
}

// Ступени от ля первой октавы. Сдвиг на пять ступеней даёт октаву.
const SCALE = [0, 3, 5, 7, 10];
const A1 = -15, A2 = -10, E3 = -7, A3 = -5, C4 = -4, D4 = -3, E4 = -2;
const A4 = 0, C5 = 1, D5 = 2, E5 = 3, G5 = 4, A5 = 5, E6 = 8, A6 = 10;

function hz(step) {
  const octave = Math.floor(step / 5);
  return 440 * 2 ** (octave + SCALE[step - octave * 5] / 12);
}

function pulseWave() {
  if (!pulse) {
    const real = new Float32Array(65);
    const imag = new Float32Array(65);
    // Прямоугольник со скважностью 4, без постоянной составляющей.
    for (let i = 1; i < real.length; i++) real[i] = 2 * Math.sin(Math.PI * i / 4) / (Math.PI * i);
    pulse = ctx.createPeriodicWave(real, imag);
  }
  return pulse;
}

function noiseBuffer() {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    const step = Math.max(1, Math.round(ctx.sampleRate / 12000));
    for (let i = 0; i < data.length; i += step) {
      data.fill(Math.random() < 0.5 ? -1 : 1, i, i + step);
    }
  }
  return noise;
}

function reserveVoice(now, peak) {
  if (voices.size < MAX_VOICES) return true;
  let quietest;
  for (const v of voices) {
    const decay = clamp((now - v.release) / (v.end - v.release));
    const volume = v.peak * 0.001 ** decay;
    if (volume <= peak) {
      peak = volume;
      quietest = v;
    }
  }
  if (!quietest) return false;
  silence(quietest.source, now);
  voices.delete(quietest);
  return true;
}

function voice(now, wave, note, duration, peak, {
  to = note, delay = 0, attack = 0.002, hold = 0.25, filter,
} = {}) {
  if (!reserveVoice(now, peak)) return;
  const start = now + delay;
  const end = start + duration;
  const release = start + Math.max(attack, duration * hold);
  let source;
  if (wave === 'noise') {
    source = ctx.createBufferSource();
    source.buffer = noiseBuffer();
    source.loop = true;
  } else {
    source = ctx.createOscillator();
    if (wave === 'pulse') source.setPeriodicWave(pulseWave());
    else source.type = wave;
    source.frequency.setValueAtTime(hz(note), start);
    if (to !== note) source.frequency.exponentialRampToValueAtTime(hz(to), release);
  }

  const envelope = gain(0, effects);
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(peak, start + attack);
  envelope.gain.setValueAtTime(peak, release);
  envelope.gain.exponentialRampToValueAtTime(peak * 0.001, end);
  if (filter) {
    const [type, low, high] = filter;
    const color = ctx.createBiquadFilter();
    color.type = type;
    color.frequency.setValueAtTime(low, start);
    color.frequency.exponentialRampToValueAtTime(high, end);
    source.connect(color);
    color.connect(envelope);
  } else {
    source.connect(envelope);
  }

  const v = { source, peak, release, end };
  voices.add(v);
  source.onended = () => {
    voices.delete(v);
    source.disconnect();
    envelope.disconnect();
  };
  if (wave === 'noise') source.start(start, Math.random() * 0.5);
  else source.start(start);
  source.stop(end);
}

function sfx(name, opts = {}) {
  if (!ctx || hidden() || ctx.state === 'interrupted') return;
  const now = ctx.currentTime;
  if (name === 'superStart' && song && song.anchor !== null) {
    song.duckUntil = now - song.anchor + 1;
    duckMusic(now, 1);
  }
  if (settings.muted || !settings.sfx) return;
  const tone = (wave, note, len, peak, options) => voice(now, wave, note, len, peak, options);
  const burst = (from, to, len, peak, options) =>
    voice(now, 'noise', 0, len, peak, { ...options, filter: ['bandpass', from, to] });

  switch (name) {
    case 'shot': {
      const len = opts.shells ? 0.24 : 0.16;
      burst(4700, 260, len, 0.27, { hold: 0.16 });
      tone('square', A2, len, 0.112, { to: A1, hold: 0.42 });
      if (opts.onBeat) {
        tone('pulse', E5, 0.038, 0.09, { hold: 0.7 });
        tone('pulse', A5, 0.075, 0.082, { delay: 0.035 });
      }
      break;
    }
    case 'pump':
      burst(2700, 900, 0.032, 0.152);
      burst(4200, 1350, 0.045, 0.136, { delay: 0.06 });
      break;
    case 'bat':
      burst(520, 4400, 0.18, 0.24, { attack: 0.053, hold: 0.45 });
      break;
    case 'reflect': {
      const lift = Math.min(8, Math.floor(Math.log2(1 + Math.max(0, opts.combo || 0))));
      for (const [i, note] of [A4, E5, A5].entries()) {
        tone('pulse', note + lift, 0.025, 0.135, { delay: i * 0.025, hold: 0.78 });
      }
      break;
    }
    case 'parry':
      for (const note of [A3, C4, E4, A4]) tone('square', note, 0.32, 0.09);
      burst(3700, 11000, 0.42, 0.18);
      tone('pulse', E6, 0.25, 0.067, { delay: 0.04 });
      break;
    case 'kill': {
      const note = A4 + Math.floor(Math.random() * 5);
      tone('pulse', note, 0.085, 0.11, { to: note - 3, hold: 0.55 });
      break;
    }
    case 'bigKill':
      burst(2100, 150, 0.27, 0.26);
      tone('square', E4, 0.23, 0.12, { to: A2, hold: 0.48 });
      break;
    case 'enemyFire':
      tone('triangle', A5, 0.09, 0.046, { to: A4, hold: 0.52 });
      break;
    case 'beamWarn':
      for (let i = 0; i < 4; i++) {
        tone('pulse', E5, 0.075, 0.042, { delay: i * BEAT / 2, attack: 0.008 });
      }
      break;
    case 'beamLive':
      tone('sawtooth', A2, BEAT * 1.25, 0.16, { hold: 0.8, filter: ['lowpass', 4600, 280] });
      burst(5600, 630, 0.18, 0.13);
      break;
    case 'hurt':
      tone('square', D4, 0.2, 0.14, { to: E3, hold: 0.5 });
      burst(1900, 480, 0.14, 0.16);
      break;
    case 'death':
      tone('pulse', A4, 0.78, 0.14, { to: A1, hold: 0.76 });
      burst(2800, 130, 0.46, 0.2);
      break;
    case 'jump':
      tone('triangle', A3, 0.13, 0.14, { to: E5, hold: 0.63 });
      break;
    case 'land':
      burst(650, 150, 0.082, 0.14);
      tone('triangle', A2, 0.07, 0.13, { to: A1 });
      break;
    case 'pickup':
      tone('pulse', E5, 0.13, 0.09, { to: E6, hold: 0.45 });
      break;
    case 'superReady':
      tone('pulse', A5, 0.22, 0.095);
      tone('triangle', E6, 0.29, 0.13);
      break;
    case 'superStart':
      burst(300, 9000, 0.48, 0.28, { attack: 0.28, hold: 0.73 });
      tone('pulse', A3, 0.41, 0.13, { to: A6, attack: 0.22, hold: 0.78 });
      tone('triangle', A3, 0.65, 0.31, { to: A1, hold: 0.45 });
      break;
    case 'superPulse':
      tone('square', E4, 0.21, 0.11, { to: A2 });
      burst(1100, 6200, 0.19, 0.23);
      break;
    case 'bossIn':
      tone('square', A3, 0.34, 0.11, { attack: 0.025, hold: 0.68 });
      tone('square', E4, 0.41, 0.11, { delay: 0.29, attack: 0.025, hold: 0.64 });
      break;
    case 'bossKill':
      for (let i = 0; i < 4; i++) {
        burst(3200 - i * 630, 110, 0.42, 0.31, { delay: i * BEAT });
        tone('triangle', A2, 0.38, 0.25, { to: A1, delay: i * BEAT });
      }
      break;
    case 'ui':
      tone('pulse', E5, 0.056, 0.073);
      break;
    case 'uiBack':
      tone('pulse', E4, 0.072, 0.07, { to: A3 });
      break;
    case 'comboUp':
      tone('triangle', G5, 0.115, 0.13, { to: A5, hold: 0.45 });
      break;
    case 'comboLost':
      tone('triangle', C5, 0.15, 0.1, { to: C4, hold: 0.55 });
      break;
    case 'gull':
      tone('pulse', D5, 0.12, 0.068, { to: E6, hold: 0.65 });
      tone('pulse', A5, 0.16, 0.063, { to: E5, delay: 0.105, hold: 0.6 });
      break;
    case 'won':
      burst(2100, 9200, 0.45, 0.16, { attack: 0.065 });
      for (const note of [A4, C5, E5, A5]) tone('triangle', note, 0.6, 0.11);
      break;
  }
}

export const audio = {
  load, unlock, play, pause, resume, stop, songTime, tapeStop, victory,
  sfx, level,
  setMusicVolume(value) { setVolume('music', value); },
  setSfxVolume(value) { setVolume('sfx', value); },
  get muted() { return settings.muted; },
  set muted(value) { setVolume('muted', value); },
  onended(cb) { onEnd = typeof cb === 'function' ? cb : null; },
  get ready() { return !!track; },
};
