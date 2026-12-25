import { TRACK } from './song.js';
import { context2d } from './gfx.js';
import { drawText, textWidth } from './font.js';

// Отдельно от камеры: строка шире игрового поля на узких экранах.
export function withFps(tick, canvas, gfx) {
  const line = document.createElement('canvas');
  const ctx = context2d(line);
  line.height = 11;
  line.hidden = true;
  Object.assign(line.style, {
    position: 'absolute', left: 'calc(var(--left) + 3px)', bottom: '3px', zIndex: 1,
    height: 'min(22px, 4vw)', maxWidth: 'calc(100% - var(--left) - var(--right) - 6px)',
    imageRendering: 'pixelated', background: 'var(--ink)', pointerEvents: 'none'
  });
  canvas.after(line);

  let since = null, frames = 0, work = 0;
  document.addEventListener('visibilitychange', () => { since = null; });
  return now => {
    const start = performance.now();
    tick(now);
    const elapsed = performance.now() - start;
    if (since === null) {
      since = now;
      frames = work = 0;
      return;
    }
    frames++;
    work += elapsed;
    if (now - since < 500) return;
    const interval = (now - since) / frames;
    const text = `${Math.round(1000 / interval)} к/с · ${interval.toFixed(1)} мс · работа ${(work / frames).toFixed(1)} мс` +
      ` · ${canvas.width}×${canvas.height} · ст. ${gfx.quality}`;
    line.width = textWidth(text) + 4;
    drawText(ctx, text, 2, 2);
    line.hidden = false;
    since = now;
    frames = work = 0;
  };
}

export function formatScore(value) {
  return String(Math.floor(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
}

function radioGroup(group, key, choose) {
  const selector = '[data-' + key + ']';
  const buttons = [...group.querySelectorAll(selector)];
  let selected = 0;
  group.addEventListener('click', event => {
    const option = event.target.closest(selector);
    if (option) choose(option.dataset[key], event);
  });
  function set(value) {
    buttons.forEach((button, index) => {
      const active = button.dataset[key] === value;
      button.setAttribute('aria-checked', String(active));
      button.tabIndex = active ? 0 : -1;
      if (active) selected = index;
    });
    return buttons[selected];
  }
  function step(delta, focus = true) {
    const next = buttons[(selected + delta + buttons.length) % buttons.length];
    choose(next.dataset[key]);
    if (focus) next.focus({ preventScroll: true });
  }
  return { buttons, set, step };
}

export function createUI(art, actions) {
  const el = id => document.getElementById(id);
  const picker = el('heroes');
  let swipe = null, suppressUntil = 0;
  const heroes = radioGroup(picker, 'hero', (kind, event) => {
    if (!event?.detail || performance.now() >= suppressUntil) actions.hero(kind);
  });
  const modes = radioGroup(el('mode'), 'mode', actions.mode);
  const portraits = heroes.buttons.map(button => context2d(button.querySelector('canvas')));
  const star = el('star'), play = el('play'), score = el('score'), result = el('result');
  const count = el('count'), superButton = el('super');
  const fireButton = el('deck').querySelector('[data-action="fire"]');
  let titleStart = null, lastBob = -1, lastProgress = -1;
  let unlockTime = 0, finalScore = 0, scoreStart = 0, toastTimer;

  // Если вырез или панели браузера оставили меньше места, чем нужно двум колонкам.
  new ResizeObserver(([{ contentRect: { width, height } }]) => {
    if (!width || !height) return;
    result.style.setProperty('--result-fit', Math.min(1, width / 616, height / 321));
  }).observe(result);

  // Обе ссылки на песню берём из той же таблицы, что и остальные площадки.
  el('artist').textContent = TRACK.artist;
  el('track-artist').textContent = TRACK.artist.replace(' feat.', '\nfeat.');
  el('track-title').textContent = TRACK.title;
  for (const { id, name, url } of TRACK.links) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.className = 'btn';
    link.textContent = name;
    if (id === 'all') {
      el('artist').href = url;
      link.textContent = name.toUpperCase();
      link.classList.add('primary');
    }
    el('platforms').append(link);
  }

  for (const id of ['play', 'sound', 'effects', 'pause', 'resume', 'repeat', 'restart',
    'checkpoint', 'change', 'share']) {
    el(id).addEventListener('click', () => actions[id]());
  }
  el('pause-restart').addEventListener('click', actions.restart);
  el('pause-menu-exit').addEventListener('click', actions.change);
  result.addEventListener('click', event => {
    if (performance.now() < unlockTime) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  function setHero(kind) {
    el('perk').textContent = heroes.set(kind).getAttribute('aria-label');
  }

  picker.addEventListener('pointerdown', event => {
    if (event.isPrimary) {
      suppressUntil = 0;
      swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }
  });
  picker.addEventListener('pointercancel', () => { swipe = null; });
  picker.addEventListener('pointerup', event => {
    if (swipe?.id !== event.pointerId) return;
    const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > Math.max(28, Math.abs(dy))) {
      suppressUntil = performance.now() + 400;
      heroes.step(dx < 0 ? 1 : -1, false);
    }
  });

  function options(muted, reduced) {
    el('sound').setAttribute('aria-pressed', String(!muted));
    el('effects').setAttribute('aria-pressed', String(reduced));
    document.body.classList.toggle('reduced', reduced);
    if (reduced) star.style.transform = '';
  }

  function progress(value) {
    const pct = Math.round(100 * value);
    if (pct === lastProgress && play.disabled) return;
    lastProgress = pct;
    play.disabled = true;
    play.classList.remove('retry');
    play.textContent = 'ГРУЗИМ ПЕСНЮ ' + pct + ' %';
    play.style.setProperty('--progress', pct + '%');
  }

  function loaded(ok) {
    play.disabled = false;
    play.classList.toggle('retry', !ok);
    play.textContent = ok ? 'ИГРАТЬ' : 'ЗАГРУЗИТЬ СНОВА';
  }

  function countdown(number) {
    el('pause-menu').hidden = number > 0;
    count.hidden = !number;
    count.textContent = number || '';
  }

  function show(state) {
    document.body.dataset.state = state;
    const title = state === 'title' || state === 'loading';
    if (title && el('title').hidden) {
      titleStart = null;
      star.style.transform = '';
    }
    el('title').hidden = !title;
    el('pause').hidden = el('deck').hidden = state !== 'play';
    el('paused').hidden = state !== 'pause';
    result.hidden = state !== 'result';
    el('toast').hidden = true;
    if (state === 'pause') countdown(0);
    if (state !== 'play') superButton.hidden = true;
    if (state === 'title') loaded(true);
  }

  function drawTitle({ time, beat, level, reducedFx }) {
    titleStart ??= time;
    if (time - titleStart >= 1.4 && !reducedFx) {
      const pulse = (1 - beat % 1) ** 3;
      star.style.transform = 'scale(' + (1 + pulse * .035 + level.bass * .04).toFixed(3) + ')';
    }
    // У покоя два кадра. Перерисовываем только при смене позы.
    const bob = beat % 1 < .3 ? 1 : 0;
    if (bob === lastBob) return;
    lastBob = bob;
    portraits.forEach((ctx, index) => {
      ctx.clearRect(0, 0, 36, 38);
      art.hero(ctx, null, heroes.buttons[index].dataset.hero, {
        x: 18, y: 35, face: 1, state: 'idle', runPhase: 0, aim: .65,
        recoil: 0, pump: 0, batT: -1, beat, blink: false, shield: 0, t: time,
      });
    });
  }

  function showResult(sim, record) {
    const won = sim.status === 'won', saved = sim.stats.bossesKilled.includes('pot');
    el('outcome').textContent = !won ? 'ПИТЕР ЕЩЁ СТОИТ' : saved ? 'ПИТЕР СПАСЁН' : 'РАССВЕТ';
    const subtitle = !won ? 'Тарелки пока сильнее'
      : saved ? 'Сервиз разбит. На счастье' : 'Чайник улетел остывать';
    el('subtitle').textContent = (sim.hard ? 'Сложная. ' : '') + subtitle;
    el('subtitle').classList.toggle('hard', sim.hard);
    el('record').hidden = !record;
    el('repeat').textContent = won ? 'НА БИС' : 'ПОВТОРИТЬ';
    el('restart').hidden = !won;
    el('checkpoint').hidden = won || sim.bar < 22;
    el('kills').textContent = sim.stats.kills;
    el('reflected').textContent = sim.stats.reflected;
    el('accuracy').textContent = Math.round(100 * sim.stats.accuracyOnBeat) + ' %';
    finalScore = sim.score;
    score.classList.toggle('long', finalScore >= 10000000);
    score.textContent = '0';
    scoreStart = performance.now();
    unlockTime = scoreStart + 500;
    result.inert = true;
    result.scrollTop = 0;
  }

  function drawResult(now) {
    if (result.inert && now >= unlockTime) result.inert = false;
    if (scoreStart === null) return;
    const k = Math.max(0, Math.min(1, (now - scoreStart) / 800));
    score.textContent = formatScore(finalScore * (1 - (1 - k) ** 3));
    if (k === 1) scoreStart = null;
  }

  function toast(message) {
    clearTimeout(toastTimer);
    const box = el('toast');
    box.textContent = message;
    box.hidden = false;
    toastTimer = setTimeout(() => { box.hidden = true; }, 3000);
  }

  return {
    show, progress, loaded, options, setHero, drawTitle, showResult, drawResult, countdown, toast,
    step: heroes.step, setMode: modes.set, stepMode: modes.step,
    best(value, hasRecord) {
      el('best').hidden = !hasRecord;
      el('best').style.visibility = value ? '' : 'hidden';
      el('best').textContent = 'Рекорд ' + formatScore(value);
    },
    firePulse(on) { fireButton.classList.toggle('on-beat', on); },
    superReady(ready) { if (superButton.hidden === ready) superButton.hidden = !ready; },
    unlocked() { return performance.now() >= unlockTime; },
  };
}
