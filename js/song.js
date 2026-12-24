// Разметка песни «фиолетовый луч»: 150 ударов в минуту, такт — 1,6 секунды.
export const BPM = 150;
export const BEAT = 0.4;
export const BAR = 1.6;
export const BARS = 95;
export const DURATION = BARS * BAR;

// energy: 0..1 — насколько густо играет песня. scene: какой Петербург на фоне.
export const SECTIONS = [
  { id: 'intro',   bar: 0,  scene: 'fortress', energy: 0.25, title: 'НАБЕРЕЖНАЯ' },
  { id: 'wave1',   bar: 6,  scene: 'fortress', energy: 0.5,  title: 'ТАРЕЛКИ НАД ПИТЕРОМ' },
  { id: 'break1',  bar: 22, scene: 'bridge',   energy: 0.15, title: 'МОСТЫ РАЗВЕЛИ' },
  { id: 'gulls',   bar: 26, scene: 'bridge',   energy: 0.55, title: 'ЧАЙКИ С НИМИ ЗАОДНО' },
  { id: 'chorus1', bar: 30, scene: 'bridge',   energy: 0.8,  title: 'ПРИПЕВ' },
  { id: 'boss1',   bar: 46, scene: 'bridge',   energy: 0.85, title: 'ЛЕТАЮЩАЯ ТАРЕЛКА' },
  { id: 'break2',  bar: 54, scene: 'isaac',    energy: 0.1,  title: '' },
  { id: 'comets',  bar: 56, scene: 'isaac',    energy: 0.7,  title: 'КОМЕТЫ' },
  { id: 'chorus2', bar: 63, scene: 'isaac',    energy: 0.95, title: 'ПРИПЕВ' },
  { id: 'dawn',    bar: 79, scene: 'dawn',     energy: 0.35, title: 'СВЕТАЕТ' },
  { id: 'final',   bar: 82, scene: 'dawn',     energy: 1.0,  title: 'ВЕСЬ СЕРВИЗ' },
];

// Сценарий врагов. bar может быть дробным: 0.25 такта — это один удар.
export const SCRIPT = [
  { bar: 0,    type: 'hint', key: 'move' },
  { bar: 1.5,  type: 'line', count: 3, enter: 'left', y: 0.30, fire: 0 },
  { bar: 2,    type: 'hint', key: 'fire' },
  { bar: 4,    type: 'line', count: 4, enter: 'right', y: 0.36, fire: 4 },
  { bar: 4.25, type: 'hint', key: 'bat' },

  { bar: 6,    type: 'formation', rows: 2, y: 0.20, fire: 4, enter: 'top' },
  { bar: 10,   type: 'line', count: 5, enter: 'left', y: 0.44, fire: 4 },
  { bar: 11,   type: 'pickup', kind: 'shells' },
  { bar: 13,   type: 'formation', rows: 3, y: 0.18, fire: 3, enter: 'left' },
  { bar: 16,   type: 'projectors', count: 1, pattern: 'aim', every: 8, lives: 4 },
  { bar: 18,   type: 'gulls', count: 3, every: 4 },
  { bar: 19.5, type: 'pickup', kind: 'shawarma' },

  { bar: 22,   type: 'leave' },
  { bar: 22.5, type: 'projectors', count: 2, pattern: 'spread', every: 8, lives: 3.5 },

  { bar: 26,   type: 'gulls', count: 10, every: 1.5 },
  { bar: 28,   type: 'pickup', kind: 'umbrella' },

  { bar: 30,   type: 'formation', rows: 3, y: 0.17, fire: 2, enter: 'arc' },
  { bar: 34,   type: 'projectors', count: 2, pattern: 'aim', every: 8, lives: 4 },
  { bar: 36,   type: 'gulls', count: 4, every: 3 },
  { bar: 38,   type: 'formation', rows: 4, y: 0.15, fire: 2, enter: 'right' },
  { bar: 40,   type: 'pickup', kind: 'shells' },
  { bar: 42,   type: 'projectors', count: 3, pattern: 'spread', every: 6, lives: 4 },
  { bar: 45,   type: 'pickup', kind: 'shawarma' },

  { bar: 46,   type: 'leave' },
  { bar: 46,   type: 'boss', id: 'cup', until: 54 },
  { bar: 50,   type: 'pickup', kind: 'fish' },

  { bar: 54,   type: 'pickup', kind: 'fish' },
  { bar: 54.5, type: 'pickup', kind: 'fish' },

  { bar: 56,   type: 'comets', count: 14, every: 2 },
  { bar: 56,   type: 'line', count: 5, enter: 'left', y: 0.24, fire: 4 },
  { bar: 59,   type: 'line', count: 5, enter: 'right', y: 0.34, fire: 4 },
  { bar: 61,   type: 'pickup', kind: 'umbrella' },

  { bar: 63,   type: 'formation', rows: 4, y: 0.15, fire: 1.5, enter: 'arc' },
  { bar: 66,   type: 'projectors', count: 2, pattern: 'aim', every: 6, lives: 5 },
  { bar: 68,   type: 'comets', count: 8, every: 3 },
  { bar: 70,   type: 'pickup', kind: 'shells' },
  { bar: 71,   type: 'formation', rows: 4, y: 0.15, fire: 1.5, enter: 'left' },
  { bar: 73,   type: 'gulls', count: 8, every: 2 },
  { bar: 75,   type: 'projectors', count: 3, pattern: 'spread', every: 6, lives: 4 },
  { bar: 77.5, type: 'pickup', kind: 'shawarma' },

  { bar: 79,   type: 'leave' },
  { bar: 80,   type: 'pickup', kind: 'fish' },
  { bar: 82,   type: 'boss', id: 'pot', until: 95 },
  { bar: 86,   type: 'pickup', kind: 'umbrella' },
  { bar: 90,   type: 'pickup', kind: 'shells' },
];

export const sectionAt = (bar) => {
  let s = SECTIONS[0];
  for (const x of SECTIONS) if (x.bar <= bar) s = x;
  return s;
};

export const TRACK = {
  title: 'фиолетовый луч',
  artist: 'chaoswife feat. лун-лун',
  links: [
    { id: 'all',     name: 'Все площадки',  url: 'https://band.link/bDeHr' },
    { id: 'yandex',  name: 'Яндекс Музыка', url: 'https://music.yandex.ru/album/45362345/track/159328861' },
    { id: 'apple',   name: 'Apple Music',   url: 'https://music.apple.com/ru/album/6848730862?i=6848730863' },
    { id: 'youtube', name: 'YouTube',       url: 'https://www.youtube.com/watch?v=Uq7MFbKBQRo' },
    { id: 'deezer',  name: 'Deezer',        url: 'https://www.deezer.com/track/4486563462' },
    { id: 'tidal',   name: 'TIDAL',         url: 'https://tidal.com/browse/track/588897875' },
    { id: 'amazon',  name: 'Amazon Music',  url: 'https://music.amazon.com/albums/B0HX2L6Y1S?trackAsin=B0HX2M51H5' },
  ],
};
