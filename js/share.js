import { PAL } from './art.js';
import { buildScene } from './scenes.js';
import { drawText, textWidth } from './font.js';
import { BARS, TRACK } from './song.js';
import { formatScore } from './ui.js';

const W = 180, H = 320, GROUND = H - 26, SCALE = 6;
const scenes = new Map();

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function background(art, kind, won) {
  const id = won ? 'dawn' : 'fortress';
  if (!scenes.has(id)) scenes.set(id, buildScene(id, W, H, GROUND));
  const scene = scenes.get(id);
  const city = canvas(W, H);
  const ctx = city.getContext('2d');
  const anim = { t: 1, beat: 2.5, bar: won ? BARS : 0, level: { bass: 0, mid: 0, high: 0 }, W, H };
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scene.sky, 0, 0);
  scene.animBack(ctx, null, anim);
  ctx.drawImage(scene.city, 0, 0);
  scene.animFront(ctx, null, anim);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = .55;
  ctx.drawImage(scene.cityGlow, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  const horizon = scene.horizonY;
  for (let y = 0; y < scene.waterBottom - horizon; y++) {
    const shift = Math.round(Math.sin(y * .9 + 2.2) * (1 + y * .08));
    ctx.drawImage(city, 0, horizon - 1 - 2 * y, W, 1, shift, horizon + y, W, 1);
  }
  ctx.globalAlpha = 1;
  ctx.drawImage(scene.ground, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = .6;
  ctx.drawImage(scene.groundGlow, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  art.draw(ctx, 'saucer', 0, 23, 61);
  art.draw(ctx, 'saucer', 1, W - 23, 84);
  ctx.translate(W / 2, GROUND);
  ctx.scale(2, 2);
  art.hero(ctx, null, kind, {
    x: 0, y: 0, face: 1, state: won ? 'win' : 'idle', runPhase: 0, aim: .68,
    recoil: 0, pump: 0, batT: -1, beat: anim.beat, blink: false, shield: 0, t: anim.t,
  });
  return city;
}

function logo(ctx) {
  // Контуры берём прямо из заставки, включая звезду.
  ctx.save();
  ctx.translate(540, 360);
  ctx.scale(.52, .52);
  ctx.translate(-470, -525);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const element of document.querySelectorAll('#ray path')) {
    const path = new Path2D(element.getAttribute('d'));
    ctx.lineWidth = 40;
    ctx.strokeStyle = PAL.violet;
    ctx.stroke(path);
    ctx.lineWidth = 24;
    ctx.strokeStyle = PAL.paper;
    ctx.stroke(path);
  }
  ctx.restore();
}

export function drawPostcard(art, sim, best, url) {
  const postcard = canvas(W * SCALE, H * SCALE);
  const ctx = postcard.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(background(art, sim.hero.kind, sim.status === 'won'), 0, 0, postcard.width, postcard.height);
  function line(text, y, size, color = PAL.paper) {
    const scale = Math.max(1, Math.min(size, Math.floor((postcard.width - 72) / textWidth(text))));
    const x = postcard.width / 2;
    // На обоих фонах сквозь счёт проходит золотой шпиль.
    if (size >= 8) {
      const edge = Math.ceil(scale / 2);
      const outline = { scale, align: 'center', color: PAL.ink };
      drawText(ctx, text, x - edge, y, outline);
      drawText(ctx, text, x, y - edge, outline);
    }
    drawText(ctx, text, x, y, { scale, align: 'center', color, shadow: PAL.ink });
  }
  line('ФИОЛЕТОВЫЙ', 60, 9, PAL.lilac);
  logo(ctx);
  line(formatScore(sim.score), 660, 18);
  let y = 864;
  if (sim.hard) {
    line('СЛОЖНАЯ', y, 8);
    y += 96;
  }
  line('Сбито тарелок: ' + sim.stats.kills, y, 8);
  line('Рекорд: ' + formatScore(best), y + 96, 8, PAL.goldL);
  ctx.fillStyle = 'rgb(11 4 32 / 88%)';
  ctx.fillRect(0, 1788, postcard.width, 132);
  line(TRACK.title + ' — ' + TRACK.artist, 1806, 5);
  line(url.replace(/^https?:\/\//, ''), 1860, 5, PAL.lilac);
  return postcard;
}

// До вызова share не отдаём управление браузеру, чтобы сохранить жест в Safari.
function pngFile(postcard) {
  const binary = atob(postcard.toDataURL('image/png').split(',')[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], 'luch.png', { type: 'image/png' });
}

export async function sharePostcard(art, sim, best, toast) {
  const url = location.origin + location.pathname;
  let file;
  try {
    file = pngFile(drawPostcard(art, sim, best, url));
  } catch {
    toast('Не удалось создать открытку');
    return;
  }
  const files = [file];
  try {
    if (navigator.share && navigator.canShare?.({ files })) {
      await navigator.share({ files, title: 'Фиолетовый луч', url });
      toast('Открытка отправлена');
      return;
    }
  } catch (error) {
    if (error.name === 'AbortError') return;
  }

  const link = document.createElement('a');
  link.download = file.name;
  link.href = URL.createObjectURL(file);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  try {
    await navigator.clipboard.writeText(url);
    toast('Открытка скачана, ссылка скопирована');
  } catch {
    toast('Открытка скачана. Скопируй ссылку из адресной строки');
  }
}
