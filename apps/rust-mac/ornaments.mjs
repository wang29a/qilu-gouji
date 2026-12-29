import { createRequire } from 'node:module';
const fromWeb = createRequire(new URL('../web/package.json', import.meta.url));
const { createElement } = fromWeb('react');
const { renderToStaticMarkup } = fromWeb('react-dom/server');
const icons = fromWeb('lucide-react');

export function glyphs() {
  const names = [
    'Users',
    'Trophy',
    'BookOpen',
    'SlidersHorizontal',
    'Volume2',
    'VolumeX',
    'Images',
    'Layers',
    'History',
    'Pause',
    'LogOut',
    'UserRoundPen',
    'RotateCcw',
    'Undo2',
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
    ['ink', '7,32,33'],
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
    ['night', '#082224', '#123334', '#b79459'],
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
  // Rasterise chamfered, double-ruled plaques for the native painters. Select
  // the nearest aspect at runtime so bronze corners keep their shape.
  for (const [theme, base, highlight, edge] of [
    ['paper', '#f4ebd7', '#fffaef', '#ab8141'],
    ['ink', '#091f21', '#103232', '#b19056'],
    ['alert', '#952e22', '#be5140', '#e2ad5f'],
    ['focus', '#e9b460', '#fff1bb', '#ad752e'],
  ]) {
    for (const ratio of [1, 2, 4, 6, 9, 12]) {
      const h = 108,
        w = ratio * h;
      size(w, h);
      const octagon = (m, k) => {
        g.beginPath();
        for (const [x, y] of [
          [m + k, m],
          [w - m - k, m],
          [w - m, m + k],
          [w - m, h - m - k],
          [w - m - k, h - m],
          [m + k, h - m],
          [m, h - m - k],
          [m, m + k],
        ])
          g.lineTo(x, y);
        g.closePath();
      };
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, highlight);
      grad.addColorStop(0.82, base);
      grad.addColorStop(1, base);
      octagon(2, 14);
      g.fillStyle = grad;
      g.fill();
      g.strokeStyle = edge;
      g.lineWidth = 3;
      g.stroke();
      octagon(8, 11);
      g.strokeStyle = '#ffffff47';
      g.lineWidth = 1.2;
      g.stroke();
      save(theme + '-plaque-' + ratio);
    }
  }
  // Light only. Keep the original unmodified card underneath this thin ring.
  size(222, 312);
  g.beginPath();
  g.roundRect(6, 6, 210, 300, 15);
  g.fillStyle = '#fbf0d129';
  g.fill();
  g.strokeStyle = '#f3bf59';
  g.lineWidth = 6;
  g.stroke();
  g.beginPath();
  g.roundRect(10, 10, 202, 292, 11);
  g.strokeStyle = '#fff5cc';
  g.lineWidth = 2;
  g.stroke();
  save('pick-ring');
  size(840, 688);
  const bg = g.createLinearGradient(0, 0, 0, 688);
  bg.addColorStop(0, '#fffaf0');
  bg.addColorStop(1, '#f3e7d0');
  g.beginPath();
  g.roundRect(2, 2, 836, 684, 21);
  g.fillStyle = bg;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = '#a4793b';
  g.stroke();
  g.beginPath();
  g.roundRect(10, 10, 820, 668, 14);
  g.lineWidth = 1;
  g.strokeStyle = '#ba9857bb';
  g.stroke();
  for (const [x, y, sx, sy] of [
    [17, 17, 1, 1],
    [823, 17, -1, 1],
    [17, 671, 1, -1],
    [823, 671, -1, -1],
  ]) {
    g.save();
    g.translate(x, y);
    g.scale(sx, sy);
    g.lineWidth = 2;
    g.strokeStyle = '#ab7b39ad';
    g.beginPath();
    g.moveTo(40, 0);
    g.lineTo(0, 0);
    g.lineTo(0, 40);
    g.moveTo(27, 0);
    g.lineTo(27, 11);
    g.lineTo(11, 11);
    g.lineTo(11, 27);
    g.lineTo(0, 27);
    g.stroke();
    g.restore();
  }
  save('ledger');
  size(160, 92);
  g.strokeStyle = '#203e43';
  g.lineCap = 'round';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(6, 16);
  g.quadraticCurveTo(58, 4, 80, 65);
  g.quadraticCurveTo(107, 13, 154, 27);
  g.stroke();
  save('bird');
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#fffef2';
  g.fillRect(0, 0, 160, 92);
  save('gull');
  size(84, 420);
  g.strokeStyle = '#76802c';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(42, 0);
  g.quadraticCurveTo(18, 180, 48, 360);
  g.stroke();
  for (let i = 1; i < 13; i++) {
    const u = i / 13,
      x = 42 + 6 * (-7 * u + 8 * u * u),
      y = 360 * u,
      dir = i % 2 ? 6 : -6;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + dir * 4, y + 6, x + dir * 1.8, y + 42);
    g.quadraticCurveTo(x + dir * 0.7, y + 18, x, y);
    g.fillStyle = i % 2 ? '#789c32' : '#92b937';
    g.fill();
  }
  save('willow');
  size(240, 74);
  g.beginPath();
  g.ellipse(120, 37, 116, 31, 0, 0, Math.PI * 2);
  g.strokeStyle = '#fffbdc';
  g.lineWidth = 3;
  g.stroke();
  save('wake');
  return out;
}
