// Build-time rasterizer for the native lobby's primary brush CTA and four Qilu
// mode banners plus hover/press/shimmer feedback overlays.
// - apps/rust-mac/art/home-motifs.png (1448x1086, 4 equal quadrants)
// - apps/rust-mac/art/home-primary.png (1983x793, day top / night bottom)

export const HOME_MOTIF_RECTS = [
  ['lan', 0, 0, 724, 543, 'rgba(176, 208, 196, 0.16)', 'rgba(32, 92, 86, 0.34)'],
  ['arena', 724, 0, 724, 543, 'rgba(226, 178, 134, 0.14)', 'rgba(112, 46, 32, 0.24)'],
  ['journey', 0, 543, 724, 543, 'rgba(182, 206, 194, 0.15)', 'rgba(34, 86, 82, 0.32)'],
  ['challenges', 724, 543, 724, 543, 'rgba(224, 194, 146, 0.15)', 'rgba(72, 64, 40, 0.26)'],
];

export const HOME_PRIMARY_RECTS = [
  ['day', 0, 48, 1983, 340],
  ['night', 0, 411, 1983, 340],
];

export async function homeButtons({ atlasData, rects, primaryAtlasData, primaryRects }) {
  const out = {};
  const atlas = new Image();
  atlas.src = 'data:image/png;base64,' + atlasData;
  await atlas.decode();
  const primaryAtlas = primaryAtlasData ? new Image() : null;
  if (primaryAtlas) {
    primaryAtlas.src = 'data:image/png;base64,' + primaryAtlasData;
    await primaryAtlas.decode();
  }

  // Logical card 212x66 inside a 228x80 sprite canvas (bleed L=10 T=8 R=6 B=6) at 3x DPR.
  const DPR = 3;
  const SW = 228;
  const SH = 80;
  const CX = 10;
  const CY = 8;
  const CW = 212;
  const CH = 66;
  const CUT = 7.5;

  const c = document.createElement('canvas');
  const g = c.getContext('2d');

  function reset(w, h) {
    c.width = w * DPR;
    c.height = h * DPR;
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.clearRect(0, 0, w, h);
  }

  function save(name) {
    out[name + '.png'] = c.toDataURL('image/png').split(',')[1];
  }

  function chamfer(x, y, w, h, cut) {
    g.beginPath();
    g.moveTo(x + cut, y);
    g.lineTo(x + w - cut, y);
    g.lineTo(x + w, y + cut);
    g.lineTo(x + w, y + h - cut);
    g.lineTo(x + w - cut, y + h);
    g.lineTo(x + cut, y + h);
    g.lineTo(x, y + h - cut);
    g.lineTo(x, y + cut);
    g.closePath();
  }

  function drawFretCorner(x, y, sx, sy, color) {
    g.save();
    g.translate(x, y);
    g.scale(sx, sy);
    g.strokeStyle = color;
    g.lineWidth = 0.85;
    g.lineCap = 'square';
    g.lineJoin = 'miter';
    g.beginPath();
    g.moveTo(0, 9.5);
    g.lineTo(0, 4.2);
    g.lineTo(4.2, 0);
    g.lineTo(12.5, 0);
    g.moveTo(3.2, 8.2);
    g.lineTo(3.2, 5.2);
    g.lineTo(5.2, 3.2);
    g.lineTo(9.2, 3.2);
    g.stroke();
    g.restore();
  }

  function drawCloudScroll(x, y, color) {
    g.save();
    g.translate(x, y);
    g.strokeStyle = color;
    g.lineWidth = 0.8;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-18, 5);
    g.bezierCurveTo(-13, 5, -12, -1, -6, -1);
    g.bezierCurveTo(-2, -1, -1, 2, -4, 3);
    g.moveTo(-12, 8.5);
    g.bezierCurveTo(-6, 8.5, -3, 4, 4, 4);
    g.bezierCurveTo(8, 4, 9, 7, 5.5, 8);
    g.stroke();
    g.restore();
  }

  function drawDiamond(x, y, r, fill) {
    g.save();
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(x, y - r);
    g.lineTo(x + r * 0.85, y);
    g.lineTo(x, y + r);
    g.lineTo(x - r * 0.85, y);
    g.closePath();
    g.fill();
    g.restore();
  }

  const themes = [
    {
      name: 'day',
      shadow: 'rgba(18, 44, 40, 0.16)',
      shadowBlur: 5,
      shadowDy: 2.2,
      bgStops: [
        [0, '#FFFDF7'],
        [0.42, '#FAF3E2'],
        [0.82, '#F3E7CE'],
        [1, '#EDDEC0'],
      ],
      topSheen: 'rgba(255, 255, 255, 0.58)',
      outerGrad: ['#C89B52', '#E4C27B', '#AE813C'],
      innerLine: 'rgba(178, 134, 64, 0.44)',
      fretColor: 'rgba(174, 128, 56, 0.62)',
      cloudColor: 'rgba(182, 138, 66, 0.16)',
      diamondColor: 'rgba(186, 140, 62, 0.78)',
      motifShadow: 'rgba(28, 44, 38, 0.16)',
    },
    {
      name: 'night',
      shadow: 'rgba(1, 10, 12, 0.46)',
      shadowBlur: 6,
      shadowDy: 2.4,
      bgStops: [
        [0, '#14393B'],
        [0.46, '#0D2A2D'],
        [0.84, '#092023'],
        [1, '#07191C'],
      ],
      topSheen: 'rgba(246, 214, 148, 0.08)',
      outerGrad: ['#D1A65B', '#F0D28B', '#9C753A'],
      innerLine: 'rgba(232, 194, 120, 0.34)',
      fretColor: 'rgba(236, 198, 124, 0.52)',
      cloudColor: 'rgba(236, 198, 124, 0.12)',
      diamondColor: 'rgba(242, 206, 132, 0.78)',
      motifShadow: 'rgba(0, 8, 10, 0.44)',
    },
  ];

  // Destination rect for the 4:3 motif: breaks out subtly past top/left/bottom border
  // while leaving generous clean paper on the right for the 4-character label.
  const motifH = 74;
  const motifW = (motifH * 724) / 543; // ~98.67 logical px
  const motifX = 3.5;
  const motifY = 3.0;

  for (const theme of themes) {
    const isNight = theme.name === 'night';
    for (const [key, sx, sy, sw, sh, dayWash, nightWash] of rects) {
      reset(SW, SH);

      // 1. Soft shadow + chamfered stationery fill
      g.save();
      g.shadowColor = theme.shadow;
      g.shadowBlur = theme.shadowBlur;
      g.shadowOffsetX = 0;
      g.shadowOffsetY = theme.shadowDy;
      chamfer(CX, CY, CW, CH, CUT);
      const bg = g.createLinearGradient(CX, CY, CX + CW, CY + CH);
      for (const [stop, col] of theme.bgStops) bg.addColorStop(stop, col);
      g.fillStyle = bg;
      g.fill();
      g.restore();

      // 2. Interior washes & subtle cloud scroll (clipped inside card)
      g.save();
      chamfer(CX, CY, CW, CH, CUT);
      g.clip();

      // Top paper sheen
      const sheen = g.createLinearGradient(CX, CY, CX, CY + 16);
      sheen.addColorStop(0, theme.topSheen);
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sheen;
      g.fillRect(CX, CY, CW, 16);

      // Watercolor grounding behind the left vignette so it blends into the paper
      const aura = g.createRadialGradient(CX + 44, CY + CH * 0.52, 4, CX + 44, CY + CH * 0.52, 62);
      aura.addColorStop(0, isNight ? nightWash : dayWash);
      if (isNight) aura.addColorStop(0.55, 'rgba(246, 208, 128, 0.05)');
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = aura;
      g.fillRect(CX, CY, CW, CH);

      // Subtle cloud scroll tucked in lower-right corner
      drawCloudScroll(CX + CW - 20, CY + CH - 13, theme.cloudColor);
      g.restore();

      // 3. Outer & inner fine gold borders
      chamfer(CX + 0.6, CY + 0.6, CW - 1.2, CH - 1.2, CUT - 0.3);
      const borderGrad = g.createLinearGradient(CX, CY, CX + CW, CY + CH);
      borderGrad.addColorStop(0, theme.outerGrad[0]);
      borderGrad.addColorStop(0.5, theme.outerGrad[1]);
      borderGrad.addColorStop(1, theme.outerGrad[2]);
      g.strokeStyle = borderGrad;
      g.lineWidth = 1.25;
      g.stroke();

      chamfer(CX + 3.4, CY + 3.4, CW - 6.8, CH - 6.8, CUT - 1.8);
      g.strokeStyle = theme.innerLine;
      g.lineWidth = 0.65;
      g.stroke();

      // 4. Restrained chamfered fretwork corners & tiny gold diamond accent
      drawFretCorner(CX + CW - 3.4, CY + 3.4, -1, 1, theme.fretColor);
      drawFretCorner(CX + CW - 3.4, CY + CH - 3.4, -1, -1, theme.fretColor);
      drawFretCorner(CX + 3.4, CY + 3.4, 1, 1, theme.fretColor);
      drawFretCorner(CX + 3.4, CY + CH - 3.4, 1, -1, theme.fretColor);
      drawDiamond(CX + CW - 3.4, CY + CH / 2, 2.2, theme.diamondColor);

      // 5. Left vignette sampled directly from home-motifs.png via 9-arg drawImage
      g.save();
      g.shadowColor = theme.motifShadow;
      g.shadowBlur = 3.5;
      g.shadowOffsetX = 0;
      g.shadowOffsetY = 1.4;
      g.drawImage(atlas, sx, sy, sw, sh, motifX, motifY, motifW, motifH);
      g.restore();

      save('home-mode-' + key + '-' + theme.name);
    }

    // Hover overlay: crisp luminous gold rim + gentle top sheen (same 228x80 geometry)
    reset(SW, SH);
    g.save();
    chamfer(CX, CY, CW, CH, CUT);
    g.clip();
    const hSheen = g.createLinearGradient(CX, CY, CX, CY + CH * 0.65);
    hSheen.addColorStop(0, isNight ? 'rgba(255, 236, 178, 0.12)' : 'rgba(255, 253, 240, 0.24)');
    hSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = hSheen;
    g.fillRect(CX, CY, CW, CH);
    g.restore();

    g.save();
    g.shadowColor = isNight ? 'rgba(255, 224, 140, 0.55)' : 'rgba(226, 180, 88, 0.48)';
    g.shadowBlur = 4.5;
    chamfer(CX + 0.6, CY + 0.6, CW - 1.2, CH - 1.2, CUT - 0.3);
    g.strokeStyle = isNight ? '#FFE59E' : '#E7BC66';
    g.lineWidth = 1.7;
    g.stroke();
    g.restore();

    chamfer(CX + 3.4, CY + 3.4, CW - 6.8, CH - 6.8, CUT - 1.8);
    g.strokeStyle = isNight ? 'rgba(255, 238, 186, 0.56)' : 'rgba(214, 164, 72, 0.58)';
    g.lineWidth = 0.85;
    g.stroke();
    save('home-mode-hover-' + theme.name);

    // Press overlay: subtle tactile depress shade + bronze inner rim
    reset(SW, SH);
    chamfer(CX + 0.6, CY + 0.6, CW - 1.2, CH - 1.2, CUT - 0.3);
    g.fillStyle = isNight ? 'rgba(2, 10, 12, 0.20)' : 'rgba(18, 46, 42, 0.08)';
    g.fill();
    g.strokeStyle = isNight ? 'rgba(216, 174, 96, 0.58)' : 'rgba(154, 108, 44, 0.58)';
    g.lineWidth = 1.3;
    g.stroke();
    save('home-mode-press-' + theme.name);
  }

  // Primary brush button artwork (444x88 logical) sampled from home-primary.png
  const PW = 444;
  const PH = 88;
  if (primaryAtlas && primaryRects) {
    for (const [name, sx, sy, sw, sh] of primaryRects) {
      const isNight = name === 'night';
      reset(PW, PH);
      g.save();
      g.shadowColor = isNight ? 'rgba(0, 8, 12, 0.44)' : 'rgba(12, 34, 30, 0.22)';
      g.shadowBlur = isNight ? 5 : 4;
      g.shadowOffsetX = 0;
      g.shadowOffsetY = 2;
      g.drawImage(primaryAtlas, sx, sy, sw, sh, 0, 0, PW, PH);
      g.restore();
      save('home-primary-' + name);
    }
  }

  // Primary brush button hover overlay: soft borderless warm-gold aura (no ellipse stroke or hard edge)
  reset(PW, PH);
  g.save();
  const hGrad = g.createRadialGradient(PW * 0.49, PH * 0.50, 12, PW * 0.49, PH * 0.50, PW * 0.43);
  hGrad.addColorStop(0, 'rgba(255, 236, 178, 0.15)');
  hGrad.addColorStop(0.52, 'rgba(248, 212, 132, 0.08)');
  hGrad.addColorStop(0.82, 'rgba(246, 206, 122, 0.025)');
  hGrad.addColorStop(1, 'rgba(246, 206, 122, 0)');
  g.fillStyle = hGrad;
  g.save();
  g.translate(PW * 0.49, PH * 0.50);
  g.scale(1, (PH * 0.34) / (PW * 0.43));
  g.beginPath();
  g.arc(0, 0, PW * 0.43, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.restore();
  save('home-primary-hover');

  // Primary brush button press overlay: soft borderless inner shading
  reset(PW, PH);
  g.save();
  const pShade = g.createRadialGradient(PW * 0.50, PH * 0.50, 10, PW * 0.50, PH * 0.50, PW * 0.42);
  pShade.addColorStop(0, 'rgba(3, 16, 18, 0.22)');
  pShade.addColorStop(0.65, 'rgba(3, 16, 18, 0.11)');
  pShade.addColorStop(1, 'rgba(3, 16, 18, 0)');
  g.fillStyle = pShade;
  g.save();
  g.translate(PW * 0.50, PH * 0.50);
  g.scale(1, (PH * 0.35) / (PW * 0.42));
  g.beginPath();
  g.arc(0, 0, PW * 0.42, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.restore();
  save('home-primary-press');

  // Refined gold silk glint + dust sprite for the one-shot hover sweep (160x64 logical)
  const GW = 160;
  const GH = 64;
  reset(GW, GH);
  g.save();
  // Soft warm golden haze behind the silk streak, feathered smoothly to 0 at edges
  const haze = g.createRadialGradient(GW * 0.54, GH * 0.50, 2, GW * 0.54, GH * 0.50, GW * 0.44);
  haze.addColorStop(0, 'rgba(255, 240, 182, 0.52)');
  haze.addColorStop(0.42, 'rgba(248, 210, 118, 0.22)');
  haze.addColorStop(1, 'rgba(246, 204, 108, 0)');
  g.fillStyle = haze;
  g.save();
  g.translate(GW * 0.54, GH * 0.50);
  g.scale(1, 0.44);
  g.beginPath();
  g.arc(0, 0, GW * 0.44, 0, Math.PI * 2);
  g.fill();
  g.restore();

  // Slender slanted silk ribbon along the brushstroke/waterline
  g.save();
  g.translate(GW * 0.55, GH * 0.50);
  g.rotate(-0.16);
  const silk = g.createLinearGradient(-58, 0, 56, 0);
  silk.addColorStop(0, 'rgba(255, 224, 138, 0)');
  silk.addColorStop(0.32, 'rgba(255, 238, 178, 0.62)');
  silk.addColorStop(0.56, 'rgba(255, 252, 226, 0.96)');
  silk.addColorStop(0.76, 'rgba(255, 228, 148, 0.56)');
  silk.addColorStop(1, 'rgba(255, 216, 122, 0)');
  g.strokeStyle = silk;
  g.lineWidth = 3.2;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-56, 4);
  g.quadraticCurveTo(0, -4, 54, 2);
  g.stroke();

  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(-44, 11);
  g.quadraticCurveTo(4, 3, 44, 8);
  g.stroke();
  g.restore();

  // Fine trailing gold dust motes
  for (const [mx, my, r, a] of [
    [46, 37, 1.7, 0.78],
    [60, 26, 2.2, 0.88],
    [76, 40, 1.6, 0.74],
    [88, 29, 2.5, 0.95],
    [100, 36, 1.8, 0.84],
    [112, 28, 1.6, 0.70],
  ]) {
    const dust = g.createRadialGradient(mx, my, 0, mx, my, r * 2.4);
    dust.addColorStop(0, `rgba(255, 249, 222, ${a})`);
    dust.addColorStop(0.45, `rgba(255, 222, 134, ${a * 0.55})`);
    dust.addColorStop(1, 'rgba(255, 214, 114, 0)');
    g.fillStyle = dust;
    g.beginPath();
    g.arc(mx, my, r * 2.4, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
  save('home-primary-shimmer');

  return out;
}
