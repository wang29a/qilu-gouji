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
export async function ornaments({ icons, brush, stageBrush }) {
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
  // A landscape inscription, with the margins painted separately so the view
  // can narrow without squeezing the type. Measurements here are in table units.
  document.fonts.add(await new FontFace('StageBrush', 'url(data:font/ttf;base64,' + stageBrush + ')').load());
  for (const night of [false, true]) {
    const theme = night ? 'night' : 'day';
    const paint = (path, color) => {
      g.fillStyle = color;
      g.fill(new Path2D(path));
    };
    const vertical = (top, bottom, y1, y2) => {
      const fill = g.createLinearGradient(0, y1, 0, y2);
      fill.addColorStop(0, top);
      fill.addColorStop(1, bottom);
      return fill;
    };
    for (const [mode, text] of [['4', '四户乱缠'], ['3', '三户乱缠']]) {
      size(600, 144);
      g.scale(4, 4);
      g.font = '28px StageBrush';
      g.textAlign = 'center';
      const metrics = g.measureText(text);
      const baseline = 18 + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
      g.fillStyle = night ? vertical('#fff3ce', '#efbc68', 7, 32) : '#113d37';
      g.shadowColor = night ? '#051c1c' : '#fff9e7';
      g.shadowBlur = 9;
      [...text].forEach((glyph, i) => g.fillText(glyph, 75 + (i - 1.5) * 31, baseline));
      save('luanchan-' + mode + '-' + theme);
    }

    // A vermilion sun over the lake by day, a pale moon at night. Stagger
    // the ridges and let each wash dissolve into the table sky at the waterline.
    const mist = night ? '#b3cfbb' : '#2a5e59';
    const pine = night ? '#69b6ab' : '#124942';
    const glint = night ? '#f6cf87' : '#b07835';
    for (const side of ['left', 'right']) {
      size(396, 144);
      g.scale(4, 4);
      const left = side === 'left';
      if (left) {
        g.fillStyle = vertical(night ? '#fff2c5' : '#c53920', night ? '#ffd99633' : '#ea613512', 7, 22);
        g.beginPath();
        g.arc(72, 14.5, 7.5, 0, Math.PI * 2);
        g.fill();
      } else {
        // Two swallows in the open space above the far bank.
        paint('M9 10Q13 9 15 12Q17 8 23 8Q18 9.6 15 14Q13 11 9 10Z M23 15Q26 14 28 16Q30 13 34 13Q30 14.4 28 18Q26 16 23 15Z', night ? '#efd399' : '#17413d');
      }
      paint(left
        ? 'M0 26Q19 22 25 17L28 18L36 13L37 14L41 11L43 11L46 8L47 9L50 6L52 9L54 9L55 12L57 12Q61 17 65 17L70 21L81 16Q84 21 99 26Z'
        : 'M0 26Q28 23 40 16L44 12L48 14L51 11L53 12L57 9L58 6L60 7L62 5L64 6L65 9L67 10L68 13L72 12L73 15L78 17L83 16Q89 23 99 26Z',
        vertical(mist + '98', mist + '00', 7, 26));
      paint(left
        ? 'M50 6L46 13L47 12L42 18L43 14L38 16L42 11L43 11L46 8L47 9Z M55 11L58 18L60 19L62 21L60 15Z'
        : 'M62 5L60 10L58 11L57 15L55 13L49 18L56 9L57 9L58 6L60 7Z M64 7L64 11L68 16L65 10Z',
        mist + '40');
      paint(left
        ? 'M1 27L16 24L24 19L27 20L34 16L39 18L43 16L49 20L53 20L62 24L74 20L77 21L83 18L91 24L99 27Z'
        : 'M0 27L13 24L23 18L29 21L36 20L43 15L47 16L49 14L54 17L59 17L67 22L72 19L77 21L80 20L89 24L99 27Z',
        vertical(pine + 'd6', pine + '00', 15, 27));
      paint(left
        ? 'M0 27Q20 26 32 21L36 22L40 19L53 25L60 26L90 27Z M53 27L68 25L77 22L80 23L85 21L97 27Z'
        : 'M0 27L11 24L16 21L21 23L27 22L35 26L44 27Z M20 27L45 25L55 20L58 21L64 18L76 24Q83 26 99 27Z',
        vertical(pine, pine + '15', 19, 28));
      paint(left
        ? 'M1 28Q36 26 87 28Q38 28.6 1 28 M61 29.5L97 29L81 30Z M21 31L42 30L70 31Z'
        : 'M98 28Q60 26 11 28Q60 28.6 98 28 M6 30L43 29L27 30.4Z M35 31L61 30L87 31Z', glint);
      save('luanchan-' + side + '-' + theme);
    }
  }
  // Inset strip with the same clipped corners as the portrait, day and night.
  size(252, 54);
  g.scale(3, 3);
  const warning = g.createLinearGradient(0, 0, 0, 18);
  warning.addColorStop(0, '#ae402b');
  warning.addColorStop(1, '#85271c');
  g.fillStyle = warning;
  g.fill(new Path2D('M0 0H84V11L77 18H7L0 11Z'));
  g.fillStyle = '#e7be78';
  g.fillRect(0, 0, 84, 0.8);
  save('luanchan-urgency');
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
  for (const [name, top, bottom, border, rule, corner] of [
    ['ledger', '#fffaf0', '#f3e7d0', '#a4793b', '#ba9857bb', '#ab7b39ad'],
    ['ledger-night', '#103736', '#082223', '#c8984e', '#d5a25370', '#e3b565bc'],
  ]) {
    size(840, 688);
    const bg = g.createLinearGradient(0, 0, 0, 688);
    bg.addColorStop(0, top);
    bg.addColorStop(1, bottom);
    g.beginPath();
    g.roundRect(2, 2, 836, 684, 21);
    g.fillStyle = bg;
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = border;
    g.stroke();
    g.beginPath();
    g.roundRect(10, 10, 820, 668, 14);
    g.lineWidth = 1;
    g.strokeStyle = rule;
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
      g.strokeStyle = corner;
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
    save(name);
  }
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
