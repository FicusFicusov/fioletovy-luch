// В WebKit держим все рабочие холсты в памяти без обмена с GPU между ними.
export function context2d(canvas, options = {}) {
  if (/Apple/.test(globalThis.navigator?.vendor)) options = { ...options, willReadFrequently: true };
  return canvas.getContext('2d', options);
}

// Последняя ступень требует целого масштаба после деления на два.
const maxLevel = scale => scale % 2 === 0 ? 2 : 1;

export function createQuality() {
  const times = new Float64Array(120);
  let level = 0, baseline = 0, locked = false;
  let last = null, warmup = 60, count = 0, slow = 0;

  function pause() {
    last = null;
  }

  function start() {
    pause();
    warmup = 60;
    count = slow = 0;
    // В новую партию переносим только проверенную ступень.
    if (baseline) level--;
    baseline = 0;
  }

  function frame(now, playing, baseScale) {
    if (!playing) {
      pause();
      return 0;
    }
    const limit = maxLevel(baseScale);
    if (level > limit) {
      level = limit;
      baseline = count = slow = 0;
    }
    if (locked) return level;
    const dt = last === null ? 0 : now - last;
    last = now;
    if (warmup) {
      warmup--;
      return level;
    }
    if (level === limit && !baseline) {
      count = slow = 0;
      return level;
    }
    if (dt <= 0 || dt > 250) return level;
    times[count++] = dt;
    if (count < times.length) return level;
    count = 0;
    times.sort();
    const mid = times.length / 2;
    const median = (times[mid - 1] + times[mid]) / 2;

    // Первое окно после переключения проверяет, есть ли выигрыш.
    if (baseline && median > baseline * .9) {
      locked = true;
      baseline = 0;
      level--;
      return level;
    }
    baseline = 0;
    slow = median > 21 ? slow + 1 : 0;
    if (slow === 2) {
      slow = 0;
      baseline = median;
      level++;
    }
    return level;
  }
  return { start, pause, frame };
}

// Холсты загружаются верхней строкой вперёд. Переворачиваем Y только при выводе.
const VERTEX = `
attribute vec2 position;
varying mediump vec2 uv;
void main() {
  uv = position * .5 + .5;
  gl_Position = vec4(position, 0., 1.);
}`;

const PRECISION = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

// Девять отсчётов Гаусса. Во второй проход идёт уже размытый малый ореол.
const BLUR = PRECISION + `
varying mediump vec2 uv;
uniform sampler2D src;
uniform vec2 stepUV;
void main() {
  vec3 c = texture2D(src, uv).rgb * .204164;
  c += (texture2D(src, uv + stepUV).rgb + texture2D(src, uv - stepUV).rgb) * .180174;
  c += (texture2D(src, uv + 2.*stepUV).rgb + texture2D(src, uv - 2.*stepUV).rgb) * .123832;
  c += (texture2D(src, uv + 3.*stepUV).rgb + texture2D(src, uv - 3.*stepUV).rgb) * .066282;
  c += (texture2D(src, uv + 4.*stepUV).rgb + texture2D(src, uv - 4.*stepUV).rgb) * .027631;
  gl_FragColor = vec4(c, 1.);
}`;

const COMPOSITE = PRECISION + `
uniform sampler2D scene, glow, smallBlur, largeBlur;
uniform vec2 size, screen, shake, origin;
uniform float scale, scanline, bloom, split, flash, gray, wave;
uniform bool blurEnabled;
void main() {
  vec2 d = vec2(gl_FragCoord.x, screen.y - gl_FragCoord.y);
  vec2 p = floor(d / scale) + .5 - shake;
  if (wave > 0. && wave < 1.) {
    vec2 v = p - origin;
    float r = length(v);
    float front = wave * length(max(origin, size - origin));
    float k = 1. - smoothstep(0., 10., abs(r - front));
    p -= floor(.5 + 5. * (1. - wave) * k * v / max(r, 1.));
  }
  vec2 st = p / size;
  vec3 c = texture2D(scene, st).rgb;
  if (split > 0.) {
    vec2 dx = vec2(split / size.x, 0.);
    c.r = texture2D(scene, st + dx).r;
    c.b = texture2D(scene, st - dx).b;
  }
  vec3 light = texture2D(glow, st).rgb;
  if (blurEnabled) {
    c += .55 * light;
    c += bloom * (.75 * texture2D(smallBlur, st).rgb + .6 * texture2D(largeBlur, st).rgb);
  } else {
    c += (.55 + .45 * bloom) * light;
  }
  if (scale >= 3. && mod(d.y, scale) >= scale - 1.) c *= scanline;
  vec2 edge = 2. * d / screen - 1.;
  float vignette = .5 * dot(edge, edge);
  c = mix(c, vec3(.086, .039, .227), .12 * vignette * vignette);
  c = mix(c, vec3(.80, .69, 1.), flash);
  float luma = dot(clamp(c, 0., 1.), vec3(.2126, .7152, .0722));
  vec3 duo = mix(vec3(22., 10., 58.), vec3(205., 176., 255.), luma) / 255.;
  gl_FragColor = vec4(mix(c, duo, gray), 1.);
}`;

function program(gl, fragment, names) {
  const p = gl.createProgram();
  function attach(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    gl.attachShader(p, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, VERTEX);
  attach(gl.FRAGMENT_SHADER, fragment);
  gl.bindAttribLocation(p, 0, 'position');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const uniforms = {};
  for (const name of names.split(' ')) uniforms[name] = gl.getUniformLocation(p, name);
  return { p, uniforms };
}

function pipeline(gl) {
  const blur = program(gl, BLUR, 'src stepUV');
  const mix = program(gl, COMPOSITE,
    'scene glow smallBlur largeBlur size screen shake origin scale scanline bloom blurEnabled split flash gray wave');
  const u = mix.uniforms;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(blur.p);
  gl.uniform1i(blur.uniforms.src, 0);
  gl.useProgram(mix.p);
  gl.uniform1i(u.scene, 0);
  gl.uniform1i(u.glow, 1);
  gl.uniform1i(u.smallBlur, 2);
  gl.uniform1i(u.largeBlur, 3);

  function texture(filter) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }
  const scene = texture(gl.NEAREST), glow = texture(gl.NEAREST);
  function target() {
    const tex = texture(gl.LINEAR);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb };
  }
  const temp = target(), small = target(), half = target(), large = target();

  function allocate(tex, w, h) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }
  function resize(w, h) {
    gl.activeTexture(gl.TEXTURE0);
    allocate(scene, w, h);
    allocate(glow, w, h);
    for (const dst of [temp, small, half, large]) {
      const div = dst === temp || dst === small ? 1 : 2;
      dst.w = Math.ceil(w / div);
      dst.h = Math.ceil(h / div);
      allocate(dst.tex, dst.w, dst.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('Не удалось создать буфер свечения');
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function pass(src, dst, x, y) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, dst.w, dst.h);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform2f(blur.uniforms.stepUV, x, y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function bind(unit, tex, source) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (source) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }
  function draw(gfx, fx) {
    const { W, H, outputScale, ctx, glow: light } = gfx;
    bind(1, glow, light.canvas);
    bind(0, scene, ctx.canvas);
    const blurEnabled = gfx.quality === 0;
    if (blurEnabled) {
      gl.useProgram(blur.p);
      pass(glow, temp, 1 / W, 0);
      pass(temp.tex, small, 0, 1 / H);
      pass(small.tex, half, 3 / W, 0);
      pass(half.tex, large, 0, 3 / H);
      bind(0, scene);
    }

    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(mix.p);
    bind(2, small.tex);
    bind(3, large.tex);
    gl.uniform2f(u.size, W, H);
    gl.uniform2f(u.screen, w, h);
    gl.uniform1f(u.scale, outputScale);
    gl.uniform1f(u.scanline, outputScale < gfx.scale ? .96 : .92);
    gl.uniform2f(u.shake, Math.round(fx.shake?.x || 0), Math.round(fx.shake?.y || 0));
    gl.uniform2f(u.origin, fx.waveX ?? W / 2, fx.waveY ?? H / 2);
    gl.uniform1f(u.bloom, fx.bloom ?? 1);
    gl.uniform1i(u.blurEnabled, blurEnabled ? 1 : 0);
    gl.uniform1f(u.split, fx.aberration || 0);
    gl.uniform1f(u.flash, Math.min(.35, fx.flash || 0));
    gl.uniform1f(u.gray, fx.gray || 0);
    gl.uniform1f(u.wave, fx.wave || 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  return { resize, draw };
}

function layer() {
  return context2d(document.createElement('canvas'), { alpha: false });
}

function black(ctx) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

function present2d(out, gfx, fx) {
  const { W, H, outputScale: scale, ctx, glow } = gfx;
  const dx = Math.round(fx.shake?.x || 0) * scale;
  const dy = Math.round(fx.shake?.y || 0) * scale;
  const w = W * scale, h = H * scale;
  out.imageSmoothingEnabled = false;
  if (dx || dy) black(out);
  out.drawImage(ctx.canvas, dx, dy, w, h);
  out.globalCompositeOperation = 'lighter';
  out.globalAlpha = .55;
  out.drawImage(glow.canvas, dx, dy, w, h);
  out.globalCompositeOperation = 'source-over';
  if (fx.flash > 0) {
    out.globalAlpha = Math.min(.35, fx.flash);
    out.fillStyle = '#CCB0FF';
    out.fillRect(0, 0, w, h);
  }
  if (fx.gray > 0) {
    out.globalAlpha = fx.gray;
    out.globalCompositeOperation = 'saturation';
    out.fillStyle = '#888';
    out.fillRect(0, 0, w, h);
    out.globalCompositeOperation = 'multiply';
    out.fillStyle = '#B7A6C5';
    out.fillRect(0, 0, w, h);
    out.globalCompositeOperation = 'lighter';
    out.fillStyle = '#160A3A';
    out.fillRect(0, 0, w, h);
    out.globalCompositeOperation = 'source-over';
  }
  out.globalAlpha = 1;
}

export function createGfx(canvas, touch = globalThis.matchMedia?.('(pointer: coarse)')) {
  const ctx = layer(), glow = layer();
  const gfx = {
    W: 0, H: 0, scale: 1, baseScale: 1, outputScale: 1, quality: 0,
    ctx, glow, resize, setQuality, begin, present, webgl: false
  };
  let gl, gpu, out, w, h;
  try {
    gl = canvas.getContext('webgl', {
      alpha: false, antialias: false, depth: false, stencil: false
    });
  } catch { /* WebGL может быть отключён в браузере. */ }

  // На холсте с потерянным WebGL уже нельзя получить 2D. Оставляем ввод на нём.
  function fallback() {
    gpu = null;
    gfx.webgl = false;
    if (!out) out = (gl ? document.createElement('canvas') : canvas).getContext('2d', { alpha: false });
    if (!gl) return;
    const c = out.canvas;
    c.width = canvas.width;
    c.height = canvas.height;
    Object.assign(c.style, {
      position: 'absolute', pointerEvents: 'none', imageRendering: 'pixelated',
      left: canvas.offsetLeft + 'px', top: canvas.offsetTop + 'px',
      width: canvas.offsetWidth + 'px', height: canvas.offsetHeight + 'px'
    });
    if (!c.parentNode) canvas.after(c);
  }

  function restore() {
    try {
      gpu = pipeline(gl);
      gpu.resize(gfx.W, gfx.H);
      gfx.webgl = true;
      out?.canvas.remove();
      out = null;
    } catch { fallback(); }
  }

  function setQuality(level) {
    gfx.quality = Math.min(level, maxLevel(gfx.baseScale));
    gfx.outputScale = gfx.quality === 2 ? gfx.baseScale / 2 : gfx.baseScale;
    const div = gfx.scale / gfx.outputScale;
    const width = Math.round(w / div), height = Math.round(h / div);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    if (out && gl) fallback();
  }

  function resize(devW, devH) {
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    w = Math.max(1, Math.round(devW ?? canvas.clientWidth * dpr));
    h = Math.max(1, Math.round(devH ?? canvas.clientHeight * dpr));
    const scale = Math.max(1, Math.floor(Math.min(w / 190, h / 250)));
    const W = Math.ceil(w / scale), H = Math.ceil(h / scale);
    // Координаты поля и отступы всегда считаем в исходном масштабе.
    gfx.scale = scale;
    gfx.baseScale = touch?.matches && scale >= 6 && scale % 2 === 0 ? scale / 2 : scale;
    setQuality(gfx.quality);
    if (gfx.W !== W || gfx.H !== H) {
      gfx.W = W;
      gfx.H = H;
      for (const layer of [ctx, glow]) {
        layer.canvas.width = W;
        layer.canvas.height = H;
        layer.imageSmoothingEnabled = false;
      }
      if (gpu) {
        try { gpu.resize(W, H); } catch { fallback(); }
      }
    }
  }

  function begin() {
    black(ctx);
    black(glow);
  }
  function present(fx = {}) {
    if (gpu) gpu.draw(gfx, fx);
    else present2d(out, gfx, fx);
  }

  resize(canvas.width, canvas.height);
  if (gl) {
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      fallback();
    });
    canvas.addEventListener('webglcontextrestored', restore);
    restore();
  } else fallback();
  return gfx;
}
