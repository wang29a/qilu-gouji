import { createRequire } from 'node:module';
const fromWeb = createRequire(new URL('../web/package.json', import.meta.url));
const { createElement } = fromWeb('react');
const { renderToStaticMarkup } = fromWeb('react-dom/server');
const icons = fromWeb('lucide-react');

export function glyphs() {
  const names = [
    'BookOpen',
    'SlidersHorizontal',
    'Volume2',
    'VolumeX',
    'Images',
    'History',
    'Pause',
    'LogOut',
    'UserRoundPen',
    'RotateCcw',
  ];
  return Object.fromEntries(
    names.flatMap((key) =>
      [
        ['', '#183731'],
        ['-night', '#FFE5A9'],
      ].map(([suffix, color]) => [
        key + suffix,
        renderToStaticMarkup(createElement(icons[key], { color, size: 72, strokeWidth: 1.8 })),
      ])
    )
  );
}

// Render decorative game UI at build time alongside the shared textures.
export async function ornaments({ icons, brush }) {
  const out = {};
  const c = document.createElement('canvas'),
    g = c.getContext('2d');
  const size = (w, h) => {
    c.width = w;
    c.height = h;
  };
  const save = (name) => {
    out[name + '.png'] = c.toDataURL('image/png').split(',')[1];
  };
  for (const [name, svg] of Object.entries(icons)) {
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    size(72, 72);
    g.drawImage(image, 0, 0, 72, 72);
    save(name);
  }
  document.fonts.add(await new FontFace('Qilu', 'url(data:font/woff2;base64,' + brush + ')').load());
  for (const [key, text] of [
    ['quick', '快速开局'],
    ['resume', '继续比赛'],
  ]) {
    size(640, 164);
    g.fillStyle = '#ffe0a1';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '130px Qilu, Kaiti SC, STKaiti, serif';
    g.fillText(text, 320, 85);
    save(key);
  }
  for (const [name, rgb] of [
    ['paper', '250,245,225'],
    ['ink', '9,25,43'],
  ]) {
    size(768, 768);
    const grd = g.createRadialGradient(384, 384, 0, 384, 384, 384);
    for (const [where, a] of [
      [0, 0.98],
      [0.3, 0.91],
      [0.57, 0.72],
      [0.81, 0.32],
      [1, 0],
    ])
      grd.addColorStop(where, 'rgba(' + rgb + ',' + a + ')');
    g.fillStyle = grd;
    g.fillRect(0, 0, 768, 768);
    save(name + '-wash');
    size(16, 190);
    const horizon = g.createLinearGradient(0, 0, 0, 190);
    horizon.addColorStop(0, 'rgba(' + rgb + ',.95)');
    horizon.addColorStop(0.54, 'rgba(' + rgb + ',.66)');
    horizon.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = horizon;
    g.fillRect(0, 0, 16, 190);
    save(name + '-top');
  }
  for (const [key, fill, light, line] of [
    ['paper', '#f8f1df', '#fff9ec', '#b28a4f'],
    ['night', '#0c2132', '#18354b', '#b79459'],
    ['gold', '#daa54e', '#ffdf94', '#855724'],
    ['dark', '#0c3532', '#234d44', '#c19c64'],
    ['seal', '#93291b', '#b84b35', '#842319'],
  ]) {
    size(384, 140);
    const shape = (m, cut) => {
      g.beginPath();
      for (const [x, y] of [
        [m + cut, m],
        [384 - m - cut, m],
        [384 - m, m + cut],
        [384 - m, 140 - m - cut],
        [384 - m - cut, 140 - m],
        [m + cut, 140 - m],
        [m, 140 - m - cut],
        [m, m + cut],
      ])
        g.lineTo(x, y);
      g.closePath();
    };
    shape(2, 16);
    const grad = g.createLinearGradient(0, 0, 0, 140);
    grad.addColorStop(0, light);
    grad.addColorStop(0.74, fill);
    grad.addColorStop(1, fill);
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = line;
    g.lineWidth = 3;
    g.stroke();
    shape(9, 13);
    g.strokeStyle = '#ffffff57';
    g.lineWidth = 1.5;
    g.stroke();
    save(key + '-button');
  }
  return out;
}
