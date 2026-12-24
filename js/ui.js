import { TRACK } from './song.js';

export function formatScore(value) {
  return String(Math.floor(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
}

export function createUI(art, actions) {
  const el = id => document.getElementById(id);
  const picker = el('heroes');
  const choices = [...picker.querySelectorAll('[data-hero]')];
  const portraits = choices.map(button => button.querySelector('canvas').getContext('2d'));
  const star = el('star'), play = el('play'), score = el('score'), result = el('result');
  const count = el('count'), superButton = el('super');
  const fireButton = el('deck').querySelector('[data-action="fire"]');
  let selected = 0, swipe = null, suppressUntil = 0;
  let titleStart = null, lastBob = -1, lastProgress = -1;
  let unlockTime = 0, finalScore = 0, scoreStart = 0, toastTimer;

  // Если вырез или панели браузера оставили меньше места, чем нужно двум колонкам.
  new ResizeObserver(([{ contentRect: { width, height } }]) => {
    if (!width || !height) return;
    result.style.setProperty('--result-fit', Math.min(1, width / 616, height / 275));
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
    choices.forEach((button, index) => {
      const active = button.dataset.hero === kind;
      button.setAttribute('aria-checked', String(active));
      button.tabIndex = active ? 0 : -1;
      if (active) selected = index;
    });
    el('perk').textContent = choices[selected].getAttribute('aria-label');
  }

  function step(delta, focus = true) {
    const next = choices[(selected + delta + choices.length) % choices.length];
    actions.hero(next.dataset.hero);
    if (focus) next.focus({ preventScroll: true });
  }

  picker.addEventListener('click', event => {
    const option = event.target.closest('[data-hero]');
    if (option && (!event.detail || performance.now() >= suppressUntil)) actions.hero(option.dataset.hero);
  });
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
      step(dx < 0 ? 1 : -1, false);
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
      art.hero(ctx, null, choices[index].dataset.hero, {
        x: 18, y: 35, face: 1, state: 'idle', runPhase: 0, aim: .65,
        recoil: 0, pump: 0, batT: -1, beat, blink: false, shield: 0, t: time,
      });
    });
  }

  function showResult(sim, record) {
    const won = sim.status === 'won', saved = sim.stats.bossesKilled.includes('pot');
    el('outcome').textContent = !won ? 'ПИТЕР ЕЩЁ СТОИТ' : saved ? 'ПИТЕР СПАСЁН' : 'РАССВЕТ';
    el('subtitle').textContent = !won ? 'Тарелки пока сильнее'
      : saved ? 'Сервиз разбит. На счастье' : 'Чайник улетел остывать';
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
    show, progress, loaded, options, setHero, step, drawTitle, showResult, drawResult, countdown, toast,
    best(value) {
      el('best').hidden = value === 0;
      el('best').textContent = 'Рекорд ' + formatScore(value);
    },
    firePulse(on) { fireButton.classList.toggle('on-beat', on); },
    superReady(ready) { if (superButton.hidden === ready) superButton.hidden = !ready; },
    unlocked() { return performance.now() >= unlockTime; },
  };
}
