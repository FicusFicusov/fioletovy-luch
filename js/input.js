const keys = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  KeyW: 'jump', ArrowUp: 'jump', Space: 'jump',
  KeyJ: 'fire', KeyX: 'fire', KeyK: 'bat', KeyC: 'bat',
  KeyL: 'super', KeyV: 'super', Enter: 'super',
};

export const hints = {
  touch: {
    move: 'Веди пальцем по стрелкам — уходи от розовых лучей',
    fire: 'Жми ОГОНЬ в такт музыке: в бит — двойной урон',
    bat: 'БИТА отбивает луч обратно. Отбитый луч — фиолетовый',
    super: 'Звезда полная — жми!',
    jump: 'Искры по земле — прыгай',
  },
  keyboard: {
    move: '← → или A D — бегать',
    fire: 'X или J — огонь, целится сам. Мышь — целишься ты',
    bat: 'C, K или правая кнопка — бита. Отбивает лучи',
    super: 'V, L или Enter — фиолетовый луч',
    jump: 'Пробел — прыжок через искры',
  },
};

export const hardHints = {
  touch: { ...hints.touch, fire: 'Вставай под тарелку и жми ОГОНЬ в такт' },
  keyboard: { ...hints.keyboard, fire: 'X, J или мышь — огонь вверх. В такт — двойной урон' },
};

export function createInput(canvas, deck, actions) {
  const keyboard = new Set(), fingers = new Map(), taps = new Set();
  const aim = { x: 0, y: 0 };
  const controls = { move: 0, jump: false, fire: false, bat: false, super: false, aim: null };
  const path = [];
  let mouse = 0, aiming = false, startHeld = false, padFireHeld = false, quickMove = 0;
  let lastFire = -Infinity;
  let left = 0, top = 0, units = 1;

  function auto() {
    aiming = false;
    controls.aim = null;
    path.length = 0;
  }

  function resize(rect, unitsPerPixel) {
    left = rect.left;
    top = rect.top;
    units = unitsPerPixel;
    auto();
  }

  function tap(action) {
    if (action === 'left') quickMove = -1;
    else if (action === 'right') quickMove = 1;
    else taps.add(action);
  }

  // В раскладке ЙЦУКЕН физическая клавиша та же.
  window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const code = event.code, state = actions.state();
    const interactive = event.target.closest?.('button, a');
    if (code === 'KeyM') {
      if (!event.repeat) actions.sound();
    } else if ((code === 'Escape' || code === 'KeyP') && (state === 'play' || state === 'pause')) {
      if (!event.repeat) actions.pause();
    } else if (state === 'play' && keys[code]) {
      if (!event.repeat) {
        if (keys[code] === 'fire') {
          lastFire = event.timeStamp ?? performance.now();
          auto();
        }
        keyboard.add(code);
        tap(keys[code]);
      }
    } else if ((state === 'title' || state === 'loading') && code.startsWith('Arrow')) {
      if (!event.repeat) {
        const inMode = !!interactive?.dataset.mode;
        const delta = code === 'ArrowLeft' || code === 'ArrowUp' ? -1 : 1;
        if (inMode || code === 'ArrowUp' || code === 'ArrowDown') actions.stepMode(delta, inMode);
        else actions.step(delta);
      }
    } else if (state === 'title' && (code === 'Enter' || code === 'Space') &&
        (!interactive || interactive.dataset.hero || interactive.dataset.mode)) {
      if (!event.repeat) actions.play();
    } else if (state === 'result' && (code === 'KeyR' || (code === 'Enter' && !interactive))) {
      if (!event.repeat) actions.repeat();
    } else if (state === 'pause' && !interactive && code === 'Enter') {
      if (!event.repeat) actions.pause();
    } else {
      return;
    }
    event.preventDefault();
  });
  window.addEventListener('keyup', event => keyboard.delete(event.code));

  function point(event) {
    aim.x = (event.clientX - left) * units;
    aim.y = (event.clientY - top) * units;
  }

  // mousedown приходит и для второй одновременно нажатой кнопки мыши.
  canvas.addEventListener('mousedown', event => {
    if (actions.state() !== 'play') return;
    point(event);
    aiming = true;
    if (event.button !== 0 && event.button !== 2) return;
    event.preventDefault();
    mouse |= event.button === 0 ? 1 : 2;
    tap(event.button === 0 ? 'fire' : 'bat');
  });
  window.addEventListener('mouseup', event => {
    mouse &= event.buttons;
    if (!mouse && event.target !== canvas) auto();
  });
  window.addEventListener('mousemove', event => {
    if (actions.state() !== 'play') return;
    mouse &= event.buttons;
    point(event);
    if (!mouse && event.target !== canvas) return auto();
    if (aiming) return;
    // Путь в CSS-пикселях, без учёта масштаба поля.
    const x = event.clientX, y = event.clientY, t = event.timeStamp ?? performance.now();
    while (path.length && t - path[0].t > 350) path.shift();
    const prev = path.at(-1);
    const length = prev ? prev.length + Math.hypot(x - prev.x, y - prev.y) : 0;
    path.push({ x, y, t, length });
    if (length - path[0].length > 48 && t - lastFire > 1500) aiming = true;
  });
  canvas.addEventListener('mouseleave', () => { if (!mouse) auto(); });
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  deck.addEventListener('contextmenu', event => event.preventDefault());

  function setFinger(id, target) {
    const old = fingers.get(id);
    if (old === target) return;
    fingers.set(id, target);
    if (old && ![...fingers.values()].includes(old)) old.classList.remove('held');
    if (target) {
      target.classList.add('held');
      tap(target.dataset.action);
    }
  }

  deck.addEventListener('pointerdown', event => {
    if (actions.state() !== 'play') return;
    event.preventDefault();
    auto();
    setFinger(event.pointerId, event.target.closest('[data-action]'));
  });
  window.addEventListener('pointermove', event => {
    if (!fingers.has(event.pointerId)) return;
    // Даже при неявном захвате iOS проверяем кнопку под самим пальцем.
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    setFinger(event.pointerId, hit?.closest('[data-action]') ?? null);
  });
  function release(event) {
    if (!fingers.has(event.pointerId)) return;
    setFinger(event.pointerId, null);
    fingers.delete(event.pointerId);
  }
  window.addEventListener('pointercancel', release);
  window.addEventListener('pointerup', release);

  function clear() {
    for (const button of fingers.values()) button?.classList.remove('held');
    fingers.clear();
    keyboard.clear();
    taps.clear();
    quickMove = 0;
    auto();
    lastFire = -Infinity;
    padFireHeld = false;
    mouse = 0;
  }
  window.addEventListener('blur', clear);

  let gamepads = !!navigator.getGamepads;
  function read() {
    // Короткое касание между двумя кадрами должно попасть в симуляцию хотя бы раз.
    let l = false, r = false, stick = 0, start = false, padFire = false;
    controls.jump = taps.has('jump');
    controls.fire = taps.has('fire') || !!(mouse & 1);
    controls.bat = taps.has('bat') || !!(mouse & 2);
    controls.super = taps.has('super');
    taps.clear();
    for (const code of keyboard) {
      const action = keys[code];
      if (action === 'left') l = true;
      else if (action === 'right') r = true;
      else controls[action] = true;
    }
    for (const button of fingers.values()) {
      if (!button || button.hidden) continue;
      const action = button.dataset.action;
      if (action === 'left') l = true;
      else if (action === 'right') r = true;
      else controls[action] = true;
    }
    if (gamepads) {
      let pads;
      try { pads = navigator.getGamepads(); } catch { gamepads = false; }
      if (pads) for (const pad of pads) {
        if (!pad?.connected) continue;
        const b = pad.buttons, x = pad.axes[0] || 0;
        if (Math.abs(x) > .18) stick = x;
        if (b[14]?.pressed) l = true;
        if (b[15]?.pressed) r = true;
        if (b[0]?.pressed) controls.jump = true;
        if (b[2]?.pressed || b[7]?.pressed) padFire = true;
        if (b[1]?.pressed || b[5]?.pressed) controls.bat = true;
        if (b[3]?.pressed) controls.super = true;
        if (b[9]?.pressed) start = true;
      }
    }
    if (padFire && !padFireHeld) auto();
    padFireHeld = padFire;
    if (padFire) controls.fire = true;
    controls.aim = aiming ? aim : null;
    // При скольжении важнее та стрелка, на которой палец сейчас.
    controls.move = l || r ? Number(r) - Number(l) : quickMove || stick;
    quickMove = 0;
    if (start && !startHeld) actions.pause();
    startHeld = start;
    return controls;
  }

  return { read, clear, resize };
}
