/**
 * Parametryczne plany lutnicze (CAD w mm) dla modeli gitar 3D.
 * Czysty moduł ES bez zależności DOM (współdzielony przez mesh builder, renderer i testy).
 *
 * Układ współrzędnych (w mm):
 *  - X: 0 = siodełko (nut), +X = strona mostka (bridge), -X = główka (headstock)
 *  - Y: -Y = strona wiolinowa (struna e1), +Y = strona basowa (struna E6)
 *       Superstraty (wg zdjęć 2-6): klucze i dłuższy róg po +Y, gałki, wajcha i krótszy róg po -Y
 *  - Z: +Z = w stronę gracza (korona podstrunnicy, progi, struny), -Z = grubość korpusu i szyjki
 */

/*
 * Wymiary gryfów (połówki szerokości, grubość całkowita [1. próg, 12. próg], promień podstrunnicy):
 *  - superstrat*: Ibanez RG550, profil Super Wizard - siodełko 43, 24. próg 58, grubość 17/19, R430 (dane Ibanez)
 *  - lespaul:     Les Paul Standard '60s SlimTaper - siodełko 42,7, 12. próg 52,4, grubość 20,3/23, R305 (pomiar Guitarist 2019)
 *  - acoustic:    Martin D-28 - siodełko 44,5, 12. próg 54, R406; grubość 1./9. próg ok. 21/23 (pomiary egzemplarzy)
 *  - bass:        Fender Player Jazz Bass - siodełko 38,1, grubość 20,3/22,9, R241 (dane Fender)
 * neckShape: wykładniki przekroju tyłu szyjki (1 = elipsa "C", mniej = płaskie "D" z barkami jak w Wizardzie).
 * boardEdgeMm: wysokość boku podstrunnicy, bodyTopZ: płyta korpusu względem spodu podstrunnicy.
 */
export const GUITAR_MODELS = Object.freeze({
  superstrat: {
    id: 'superstrat',
    label: 'Elektryczna · Superstrat',
    bodyStyle: 'doublecut',
    headStyle: 'ibanez_inline',
    scaleLenMm: 648.0,
    nutHalfW: 21.5,
    heelHalfW: 29.0,
    fbRadiusMm: 430.0,
    boardEdgeMm: 4.4,
    neckThickMm: [17.0, 19.0],
    neckShape: { ey: 0.66, ez: 0.62 },
    bridgeHalfSpanMm: 27.0,
    bridgeStringZ: 8.4,
    bodyTopZ: -3.0,
    joinFret: 18.8,
    bodyThicknessMm: 44.0,
    bevelMm: 6.0,
    edgeDropMm: 5.5,
    roundBack: true,
    archtopDomeMm: 0.0,
    headTiltDeg: 12.0,
    headStepped: false,
    headStepMm: 0.0,
    headOffsetMm: 0.0,
    woodType: 'ebony',
    inlayShape: 'sharktooth_notched',
    inlayFrets: [1, 3, 5, 7, 9, 12, 15, 17, 19, 21, 24],
    hasSoundhole: false,
    soundholeRadiusMm: 0.0,
    hasBinding: true,
    hasHeadBinding: true,
    hasLockingNut: false,
    bridgeStyle: 'hardtail',
    colors: {
      bodyTop: [0.018, 0.020, 0.026],   // głęboka czerń fortepianowa / Obsidian Black Pearl
      bodyEdge: [0.024, 0.026, 0.034],  // ciemna krawędź pod grubym lakierem bezbarwnym
      bodySide: [0.015, 0.017, 0.022],  // głęboka czerń boków korpusu
      neckBack: [0.860, 0.780, 0.630],  // jasny naturalny klon (zdj. 1-2)
      headFace: [0.028, 0.030, 0.036],  // błyszczący czarny front główki bez logo
      headSide: [0.860, 0.780, 0.630],  // jasny naturalny klon z boku główki (zdj. 1-2)
      boardA: [0.072, 0.068, 0.070],    // ciemny heban (zdj. 1-2)
      boardB: [0.038, 0.036, 0.038],    // głębokie ciemne włókna hebanu
      binding: [0.955, 0.955, 0.960],   // czysty biały binding podstrunnicy i główki
      inlay: [0.94, 0.95, 0.97],        // jasna masa perłowa (zdj. 1-2)
      hardware: [0.20, 0.21, 0.24],     // cosmo black / black chrome (klucze, mostek)
      pickguard: [0.06, 0.06, 0.07],
      nut: [0.06, 0.06, 0.07]           // czarne siodełko
    }
  },

  superstrat_fr: {
    id: 'superstrat_fr',
    label: 'Elektryczna · Superstrat FR (Floyd Rose)',
    bodyStyle: 'doublecut',
    headStyle: 'ibanez_inline',
    scaleLenMm: 648.0,
    nutHalfW: 21.5,
    heelHalfW: 29.0,
    fbRadiusMm: 430.0,
    boardEdgeMm: 4.4,
    neckThickMm: [17.0, 19.0],
    neckShape: { ey: 0.66, ez: 0.62 },
    bridgeHalfSpanMm: 27.0,
    bridgeStringZ: 8.4,
    bodyTopZ: -3.0,
    joinFret: 18.8,
    bodyThicknessMm: 44.0,
    bevelMm: 6.0,
    edgeDropMm: 5.5,
    roundBack: true,
    archtopDomeMm: 0.0,
    headTiltDeg: 12.0,
    headStepped: false,
    headStepMm: 0.0,
    headOffsetMm: 14.0,               // półka pod blokadę siodełka przed załamaniem główki (zdj. 4)
    woodType: 'rosewood',
    inlayShape: 'sharktooth_outline',
    inlayFrets: [1, 3, 5, 7, 9, 12, 15, 17, 19, 21, 24],
    hasSoundhole: false,
    soundholeRadiusMm: 0.0,
    hasBinding: true,
    hasHeadBinding: false,
    hasLockingNut: true,
    bridgeStyle: 'floyd',
    colors: {
      bodyTop: [0.018, 0.020, 0.026],   // głęboka czerń fortepianowa / Obsidian Black Pearl
      bodyEdge: [0.024, 0.026, 0.034],  // ciemna krawędź pod grubym lakierem bezbarwnym
      bodySide: [0.015, 0.017, 0.022],  // głęboka czerń boków korpusu
      neckBack: [0.800, 0.620, 0.380],  // ciepły miodowy klon gryfu (zdj. 4)
      headFace: [0.024, 0.025, 0.030],  // błyszcząca czerń frontu główki (bez bindingu)
      headSide: [0.800, 0.620, 0.380],  // ciepły miodowy klon krawędzi główki (zdj. 4)
      boardA: [0.185, 0.125, 0.095],    // ciemny czekoladowy palisander (zdj. 3-4)
      boardB: [0.098, 0.064, 0.048],    // ciemne słoje palisandru
      binding: [0.915, 0.895, 0.840],   // jasny kremowo-biały binding podstrunnicy
      inlay: [0.89, 0.91, 0.94],        // ażurowe srebrzyste obrysy (zdj. 3-4)
      hardware: [0.22, 0.23, 0.27],     // cosmo black / gunmetal (Floyd, blokada, klucze)
      pickguard: [0.05, 0.05, 0.06],
      nut: [0.22, 0.23, 0.27]           // metalowa blokada siodełka
    }
  },
  lespaul: {
    id: 'lespaul',
    label: 'Elektryczna · Les Paul (Goldtop)',
    bodyStyle: 'singlecut',
    headStyle: 'openbook_3x3',
    scaleLenMm: 628.65,
    nutHalfW: 21.4,
    heelHalfW: 28.6,
    fbRadiusMm: 304.8,
    boardEdgeMm: 4.4,
    neckThickMm: [20.3, 23.0],
    neckShape: { ey: 0.92, ez: 0.86 },
    bridgeHalfSpanMm: 25.6,
    bridgeStringZ: 7.6,
    joinFret: 15.8,
    bodyThicknessMm: 48.0,
    bevelMm: 4.0,
    archtopDomeMm: 8.5,
    headTiltDeg: 13.0,
    headStepped: false,
    headStepMm: 0.0,
    woodType: 'rosewood',
    inlayShape: 'trapezoid',
    hasSoundhole: false,
    soundholeRadiusMm: 0.0,
    hasBinding: true,
    colors: {
      bodyTop: [0.776, 0.576, 0.169],   // #c6932b
      bodyEdge: [0.902, 0.788, 0.478],  // #e6c97a
      bodySide: [0.416, 0.278, 0.059],  // #6a470f
      neckBack: [0.420, 0.255, 0.148],  // ciepły mahoń
      headFace: [0.086, 0.051, 0.035],  // #160d09
      headSide: [0.260, 0.145, 0.078],
      boardA: [0.255, 0.112, 0.066],    // bogaty palisander
      boardB: [0.130, 0.055, 0.032],
      binding: [0.922, 0.878, 0.788],   // #ebe0c9
      inlay: [0.86, 0.84, 0.78],
      hardware: [0.82, 0.83, 0.85],
      pickguard: [0.922, 0.878, 0.788], // #ebe0c9
      nut: [0.93, 0.89, 0.80]
    }
  },
  acoustic: {
    id: 'acoustic',
    label: 'Akustyczna · Dreadnought',
    bodyStyle: 'dreadnought',
    headStyle: 'martin_3x3',
    scaleLenMm: 645.2,
    nutHalfW: 22.2,
    heelHalfW: 29.4,
    fbRadiusMm: 406.4,
    boardEdgeMm: 4.6,
    neckThickMm: [21.1, 23.5],
    neckShape: { ey: 0.96, ez: 0.92 },
    bridgeHalfSpanMm: 27.4,
    bridgeStringZ: 10.0,
    joinFret: 14.0,
    bodyThicknessMm: 86.0,
    bevelMm: 2.5,
    archtopDomeMm: 0.0,
    headTiltDeg: 12.0,
    headStepped: false,
    headStepMm: 0.0,
    woodType: 'rosewood',
    inlayShape: 'dot',
    hasSoundhole: true,
    soundholeRadiusMm: 49.0,
    hasBinding: true,
    colors: {
      bodyTop: [0.545, 0.369, 0.220],   // #8b5e38
      bodyEdge: [0.894, 0.827, 0.729],  // #e4d3ba
      bodySide: [0.220, 0.141, 0.078],  // #382414
      neckBack: [0.380, 0.235, 0.138],
      headFace: [0.135, 0.088, 0.064],
      headSide: [0.220, 0.135, 0.078],
      boardA: [0.225, 0.106, 0.064],
      boardB: [0.120, 0.054, 0.032],
      binding: [0.878, 0.820, 0.725],
      inlay: [0.88, 0.86, 0.80],
      hardware: [0.80, 0.81, 0.83],
      pickguard: [0.161, 0.082, 0.051], // #29150d
      nut: [0.94, 0.90, 0.82]
    }
  },
  bass: {
    id: 'bass',
    label: 'Bas 4-str. · Jazz Bass',
    bodyStyle: 'offsetbass',
    headStyle: 'fender_inline',
    scaleLenMm: 863.6,
    nutHalfW: 19.05,
    heelHalfW: 32.2,
    fbRadiusMm: 241.3,
    boardEdgeMm: 4.6,
    neckThickMm: [20.3, 22.9],
    neckShape: { ey: 0.90, ez: 0.84 },
    bridgeHalfSpanMm: 28.5,
    bridgeStringZ: 10.5,
    joinFret: 15.8,
    bodyThicknessMm: 44.0,
    bevelMm: 5.5,
    archtopDomeMm: 0.0,
    headTiltDeg: 0.0,
    headStepped: true,
    headStepMm: -7.5,
    woodType: 'rosewood',
    inlayShape: 'block',
    hasSoundhole: false,
    soundholeRadiusMm: 0.0,
    hasBinding: true,
    colors: {
      bodyTop: [0.153, 0.161, 0.180],   // #27292e
      bodyEdge: [0.306, 0.329, 0.373],  // #4e545f
      bodySide: [0.067, 0.075, 0.086],  // #111316
      neckBack: [0.580, 0.415, 0.225],  // klasyczny klonowy gryf
      headFace: [0.095, 0.102, 0.122],
      headSide: [0.520, 0.365, 0.195],
      boardA: [0.225, 0.108, 0.066],
      boardB: [0.120, 0.056, 0.034],
      binding: [0.860, 0.825, 0.755],
      inlay: [0.88, 0.88, 0.86],
      hardware: [0.82, 0.83, 0.86],
      pickguard: [0.078, 0.086, 0.102], // #14161a (ciemny matowy)
      nut: [0.88, 0.86, 0.80]
    }
  }
});

export function getGuitarModel(modelId) {
  return GUITAR_MODELS[modelId] || GUITAR_MODELS.superstrat;
}

export function fretToPhysicalMm(fretFloat, scaleLenMm = 648.0) {
  const clamped = Math.max(-8, Math.min(36, Number(fretFloat) || 0));
  if (clamped >= 0) {
    return scaleLenMm * (1 - Math.pow(2, -clamped / 12));
  }
  return clamped * (scaleLenMm * (Math.LN2 / 12));
}

export function getNutHalfW(model, nStr = 6) {
  if (model.id === 'bass') {
    if (nStr <= 4) return model.nutHalfW;
    return nStr === 5 ? 23.8 : 27.0;
  }
  if (nStr >= 7) return model.nutHalfW + (nStr - 6) * 2.4;
  return model.nutHalfW;
}

export function getHeelHalfW(model, nStr = 6) {
  if (model.id === 'bass') {
    if (nStr <= 4) return model.heelHalfW;
    return nStr === 5 ? 37.0 : 42.0;
  }
  if (nStr >= 7) return model.heelHalfW + (nStr - 6) * 4.6;
  return model.heelHalfW;
}

export const FRETBOARD_END_FRET = 25.10;
export const FRETBOARD_END_CORNER_R = 1.85;

export function getFretboardEndX(model) {
  return fretToPhysicalMm(FRETBOARD_END_FRET, model.scaleLenMm);
}

export function getNeckHalfW(model, xMm, nStr = 6) {
  const nutHw = getNutHalfW(model, nStr);
  const heelHw = getHeelHalfW(model, nStr);
  const refX = fretToPhysicalMm(24, model.scaleLenMm);
  const t = Math.max(0, Math.min(1.06, xMm / Math.max(1, refX)));
  return nutHw + (heelHw - nutHw) * t;
}

/** Połowa szerokości obrysu podstrunnicy z zaokrąglonymi narożnikami za 24. progiem. */
export function getFretboardPlanHalfW(model, xMm, nStr = 6) {
  const xEnd = getFretboardEndX(model);
  const hw = getNeckHalfW(model, xMm, nStr);
  const r = FRETBOARD_END_CORNER_R;
  const xArc = xEnd - r;
  if (xMm <= xArc) return hw;
  if (xMm >= xEnd) return Math.max(0, hw - r);
  const u = Math.min(1, Math.max(0, (xMm - xArc) / r));
  return Math.max(0, hw - r * (1 - Math.sqrt(Math.max(0, 1 - u * u))));
}

/** Połowa rozstawu skrajnych strun na mostku (rozstaw 10,8 mm Floyd Rose, 19 mm Jazz Bass). */
export function getBridgeHalfSpan(model, nStr = 6) {
  const base = model.bridgeHalfSpanMm;
  if (model.id === 'bass') return nStr <= 4 ? base : (nStr === 5 ? 36.0 : 42.0);
  return nStr >= 7 ? base * (nStr - 1) / 5 : base;
}

/** Struny biegną po liniach prostych od siodełka do mostka; sFloat 0 = najgrubsza. */
export function getStringYMm(model, xMm, sFloat, nStr = 6) {
  const nutSpan = getNutHalfW(model, nStr) - 3.6;
  const t = Math.max(0, Math.min(1.1, xMm / model.scaleLenMm));
  const span = nutSpan + (getBridgeHalfSpan(model, nStr) - nutSpan) * t;
  return (1 - 2 * (sFloat / Math.max(1, nStr - 1))) * span;
}

export function getFretboardCrownDropMm(model, yMm) {
  const r = Math.max(120, model.fbRadiusMm || 350);
  return r - Math.sqrt(Math.max(1, r * r - yMm * yMm));
}

export function getFretboardSurfaceZ(model, xMm, yMm, nStr = 6) {
  const hw = getNeckHalfW(model, xMm, nStr);
  const edgeDrop = getFretboardCrownDropMm(model, hw);
  const yDrop = getFretboardCrownDropMm(model, Math.min(Math.abs(yMm), hw));
  return model.boardEdgeMm + Math.max(0, edgeDrop - yDrop);
}

/** Całkowita grubość gryfu z podstrunnicą (bez progów) na osi, liniowo między 1. a 12. progiem. */
export function getNeckThicknessMm(model, xMm) {
  const x1 = fretToPhysicalMm(1, model.scaleLenMm);
  const x12 = fretToPhysicalMm(12, model.scaleLenMm);
  const [t1, t12] = model.neckThickMm;
  return t1 + (t12 - t1) * Math.max(-0.12, (xMm - x1) / (x12 - x1));
}

/** Głębokość drewna szyjki pod spodem podstrunnicy (z = 0). */
export function getNeckDepthMm(model, xMm, nStr = 6) {
  return getNeckThicknessMm(model, xMm) - getFretboardSurfaceZ(model, Math.max(0, xMm), 0, nStr);
}

export const STRING_LIFT_MM = 2.15;

/** Wysokość osi struny w spoczynku: nad podstrunnicą stała akcja, dalej prosto do siodełka mostka. */
export function getStringRestZ(model, xMm, yMm, nStr = 6) {
  const endX = getFretboardEndX(model);
  if (xMm <= endX) return getFretboardSurfaceZ(model, xMm, yMm, nStr) + STRING_LIFT_MM;
  const zEnd = getFretboardSurfaceZ(model, endX, yMm, nStr) + STRING_LIFT_MM;
  const span = getBridgeHalfSpan(model, nStr);
  const zBridge = model.bridgeStringZ + getFretboardCrownDropMm(model, span) - getFretboardCrownDropMm(model, Math.min(span, Math.abs(yMm)));
  const u = Math.max(0, Math.min(1, (xMm - endX) / Math.max(1, model.scaleLenMm - endX)));
  return zEnd + (zBridge - zEnd) * u;
}

// Najwyższy punkt wypukłego topu (baza + kopuła 8.5 mm) zostaje tuż pod podstrunnicą
export const LES_PAUL_TOP_Z = -8.7;

export function getLesPaulTopZ(model, contours, x, y) {
  const cx = (contours.joinX + contours.bridgeX) * 0.48;
  const dx = (x - cx) / 180;
  const dy = y / 145;
  const r2 = Math.min(1, dx * dx + dy * dy);
  return LES_PAUL_TOP_Z + (model.archtopDomeMm || 8.5) * Math.pow(Math.max(0, 1 - r2), 1.35);
}

export function getHeadstockZ(model, xMm) {
  if (xMm >= 0) return 0;
  if (model.headStepped) {
    if (xMm >= -2) return 0;
    if (xMm <= -22) return model.headStepMm;
    const t = (-2 - xMm) / 20;
    const smooth = t * t * (3 - 2 * t);
    return model.headStepMm * smooth;
  }
  const tiltRad = ((model.headTiltDeg || 12) * Math.PI) / 180;
  return Math.min(0, xMm + (model.headOffsetMm || 0)) * Math.tan(tiltRad);
}

/**
 * Zamienia punkty zmierzone ze zdjęć na gładkie krzywe Béziera (styczne jak w Catmull-Rom,
 * uchwyty = 1/3 cięciwy). Punkt z trzecim elementem `true` jest ostrym narożnikiem.
 */
export function splineToCmds(points, closed = false) {
  const n = points.length;
  const tangent = (i) => {
    const a = closed ? points[(i - 1 + n) % n] : points[Math.max(0, i - 1)];
    const b = closed ? points[(i + 1) % n] : points[Math.min(n - 1, i + 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  };
  const cmds = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p = points[i];
    const q = points[(i + 1) % n];
    const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const dir = [(q[0] - p[0]) / (chord || 1), (q[1] - p[1]) / (chord || 1)];
    const tp = ((i === 0 && !closed) || p[2]) ? dir : tangent(i);
    const tq = ((i + 1 === n - 1 && !closed) || q[2]) ? dir : tangent((i + 1) % n);
    const h = chord / 3;
    cmds.push(['C', p[0] + tp[0] * h, p[1] + tp[1] * h, q[0] - tq[0] * h, q[1] - tq[1] * h, q[0], q[1]]);
  }
  return cmds;
}

// Pierwsze i ostatnie punkty to stopka gryfu w stylu AANJ: węższa od szyjki, z miękkim przejściem w wycięcia.
// Obrys korpusu RG zdjęty z reference/6.jpg (skala z odległości siodełko - koniec podstrunnicy), menzura 648 mm.
const RG_BODY_PTS = [
  [406, 8], [409, 17], [415.5, 23.2], [424, 27], [433, 32.2], [441, 40.5], [445.6, 52], [443.8, 66.5], [436.8, 80], [424.5, 90.8], [407, 98.5],
  [385, 102.8], [362, 104], [343, 103.4], [332.5, 106], [338.5, 113.5], [350.5, 122.2], [366.6, 129.4],
  [386.5, 133.9], [407, 134.8], [430, 131.9], [453, 126.6], [474, 120.6], [493.8, 115.6], [512, 112.8],
  [529, 112.6], [550.4, 116.2], [577, 125.3], [608, 137.4], [635, 147], [662, 154], [689, 156.4],
  [715, 151.4], [738, 138], [756, 118.8], [769, 95.7], [777.6, 71], [782.2, 42], [783.6, 11],
  [782.8, -19], [780.2, -49.8], [775.6, -78.5], [768, -103.5], [757, -123], [742.5, -137], [725, -146],
  [704, -150.7], [680.5, -151], [658, -147], [635.5, -139], [612, -128], [589.3, -116.4], [568, -107.2],
  [549, -103.4], [531, -105.2], [514, -111.3], [495, -120], [472, -128.2], [446.5, -130.8], [423, -126.8],
  [408, -120], [399, -112.6], [411, -112.4], [428.5, -110.8], [446.3, -106.6], [462, -99.8], [475, -89.6],
  [484, -75], [487.6, -58], [485, -43], [477, -33], [465, -27.2], [450, -23.6], [433, -20], [418, -13], [408, -3]
];

// Główka RG: [odległość za załamaniem główki, przesunięcie w stronę wiolinową] - średnia z 3.jpg i 6.jpg.
const RG_HEAD_BASS_SIDE = [[0, -21.5], [7, -20.9], [13, -21.8], [18.8, -25.4], [22.2, -30.6], [23.8, -36.5, true]];
const RG_HEAD_HOOK = [[23.8, -36.5, true], [165.6, 7.4], [168.4, 10.4], [167.6, 16.4], [169.6, 22.6], [173.6, 29.8], [177.6, 36], [177.2, 38.8]];
const RG_HEAD_TREBLE_SIDE = [
  [177.2, 38.8], [158, 35.4], [138, 33.4], [118, 32.6], [98, 32.8], [78, 33.8], [58, 36], [37, 40.5, true],
  [30.8, 33.6], [24.4, 27.8], [17.4, 23.8], [9.5, 21.9], [0, 21.5]
];
const RG_TUNER_EDGE = Object.freeze({ d0: 23.8, t0: -36.5, d1: 165.6, t1: 7.4 });

/** Odbicie względem osi gryfu: plany LP i Jazz Bassa są narysowane stroną wiolinową po +Y. */
function mirrorCmds(cmds) {
  return cmds.map(cmd => cmd.map((v, i) => (i > 0 && i % 2 === 0 ? -v : v)));
}

export function getModelContours(model, nStr = 6) {
  const scaleLenMm = model.scaleLenMm;
  const joinX = fretToPhysicalMm(model.joinFret, scaleLenMm);
  const bridgeX = scaleLenMm;
  const nutHw = getNutHalfW(model, nStr);

  let bodyCmds = [];
  let headCmds = [];
  let soundholeX = 0;

  if (model.bodyStyle === 'dreadnought') {
    const bEnd = joinX + 508;
    soundholeX = joinX + 124;
    bodyCmds = [
      ['M', joinX, -44],
      ['C', joinX + 14, -108, joinX + 54, -146, joinX + 114, -146],
      ['C', joinX + 158, -146, joinX + 186, -135, joinX + 216, -136],
      ['C', joinX + 258, -137, joinX + 306, -198, bridgeX + 64, -198],
      ['C', bEnd - 62, -198, bEnd, -144, bEnd, -60],
      ['L', bEnd, 60],
      ['C', bEnd, 144, bEnd - 62, 198, bridgeX + 64, 198],
      ['C', joinX + 306, 198, joinX + 258, 137, joinX + 216, 136],
      ['C', joinX + 186, 135, joinX + 158, 146, joinX + 114, 146],
      ['C', joinX + 54, 146, joinX + 14, 108, joinX, 44],
      ['Z']
    ];
  } else if (model.bodyStyle === 'singlecut') {
    bodyCmds = [
      ['M', joinX + 4, -30],
      ['C', joinX - 8, -76, joinX + 16, -120, joinX + 58, -120],
      ['C', joinX + 94, -120, joinX + 110, -96, joinX + 140, -105],
      ['C', joinX + 180, -118, joinX + 218, -168, bridgeX + 44, -168],
      ['C', bridgeX + 114, -168, bridgeX + 134, -92, bridgeX + 134, 0],
      ['C', bridgeX + 134, 96, bridgeX + 112, 168, bridgeX + 40, 168],
      ['C', joinX + 214, 168, joinX + 174, 114, joinX + 134, 103],
      ['C', joinX + 102, 93, joinX + 78, 120, joinX + 48, 117],
      ['Q', joinX + 26, 115, joinX + 33, 92],
      ['Q', joinX + 39, 62, joinX + 12, 42],
      ['L', joinX + 4, 30],
      ['Z']
    ];
  } else if (model.bodyStyle === 'offsetbass') {
    bodyCmds = [
      ['M', joinX, -32],
      ['C', joinX - 24, -44, joinX - 66, -84, joinX - 96, -102],
      ['Q', joinX - 110, -111, joinX - 90, -118],
      ['C', joinX - 48, -126, joinX + 14, -76, joinX + 56, -98],
      ['C', joinX + 116, -130, joinX + 190, -160, bridgeX + 48, -160],
      ['C', bridgeX + 118, -160, bridgeX + 132, -72, bridgeX + 122, 16],
      ['C', bridgeX + 112, 106, bridgeX + 88, 166, bridgeX + 16, 162],
      ['C', joinX + 172, 152, joinX + 112, 98, joinX + 60, 106],
      ['C', joinX + 22, 112, joinX - 20, 110, joinX - 42, 92],
      ['Q', joinX - 50, 84, joinX - 32, 70],
      ['Q', joinX + 2, 46, joinX, 32],
      ['Z']
    ];
  } else {
    const pts = RG_BODY_PTS.map(([x, y]) => [x + (scaleLenMm - 648), y]);
    bodyCmds = [['M', pts[0][0], pts[0][1]], ...splineToCmds(pts, true), ['Z']];
  }

  // Wycięcie Les Paula po stronie wiolinowej, długi róg Jazz Bassa po basowej
  if (model.bodyStyle === 'singlecut' || model.bodyStyle === 'offsetbass') bodyCmds = mirrorCmds(bodyCmds);

  if (model.headStyle === 'openbook_3x3') {
    headCmds = [
      ['M', 0, -nutHw],
      ['Q', -18, -24, -34, -33],
      ['L', -150, -39],
      ['Q', -158, -18, -147, 0],
      ['Q', -158, 18, -150, 39],
      ['L', -34, 33],
      ['Q', -18, 24, 0, nutHw],
      ['Z']
    ];
  } else if (model.headStyle === 'martin_3x3') {
    headCmds = [
      ['M', 0, -nutHw],
      ['Q', -12, -24, -22, -26.5],
      ['L', -154, -36.5],
      ['Q', -160, -36.5, -161, -30],
      ['L', -161, 30],
      ['Q', -160, 36.5, -154, 36.5],
      ['L', -22, 26.5],
      ['Q', -12, 24, 0, nutHw],
      ['Z']
    ];
  } else if (model.headStyle === 'fender_inline') {
    headCmds = [
      ['M', 0, -nutHw],
      ['Q', -16, -22, -34, -27.5],
      ['L', -146, -34.0],
      ['C', -172, -35.5, -198, -22, -198, 6],
      ['C', -198, 28, -172, 34, -148, 20],
      ['C', -122, 5, -90, 4, -56, 12],
      ['Q', -24, 19, 0, nutHw],
      ['Z']
    ];
    headCmds = mirrorCmds(headCmds);
  } else {
    // Główka RG: klucze po stronie basowej, haczyk i dziób uciekający na stronę wiolinową
    const off = model.headOffsetMm || 0;
    const grow = nutHw - 21.5;
    // Szersza szyjka (7-8 strun) rozsuwa krawędzie tylko przy siodełku; dziób zostaje na miejscu
    const toWorld = ([d, t, corner]) => {
      const k = Math.max(0, 1 - d / 165);
      return [-(d + off), -(t + Math.sign(t) * grow * k), corner];
    };
    const bass = RG_HEAD_BASS_SIDE.map(toWorld);
    const hook = RG_HEAD_HOOK.map(toWorld);
    const treble = RG_HEAD_TREBLE_SIDE.map(toWorld);
    headCmds = [
      ['M', 0, nutHw],
      ['L', bass[0][0], bass[0][1]],
      ...splineToCmds(bass),
      ['L', hook[1][0], hook[1][1]],
      ...splineToCmds(hook.slice(1)),
      ...splineToCmds(treble),
      ['L', 0, -nutHw],
      ['Z']
    ];
  }

  return { bodyCmds, headCmds, joinX, bridgeX, soundholeX };
}

/**
 * Parametryczny układ kluczy dopasowany do liczby strun (4..8) tak,
 * aby żaden klucz nigdy nie wystawał poza krawędź główki i struny się nie krzyżowały.
 */
export function computeTunerLayout(model, nStr = 6) {
  const tuners = [];
  if (model.headStyle === 'openbook_3x3' || model.headStyle === 'martin_3x3') {
    const topCount = Math.ceil(nStr / 2);
    const botCount = nStr - topCount;
    const isMartin = (model.headStyle === 'martin_3x3');
    for (let s = 0; s < nStr; s++) {
      const isTopSide = s >= botCount;
      const idxSide = isTopSide ? (nStr - 1 - s) : s;
      const sideTotal = isTopSide ? topCount : botCount;
      const t = sideTotal <= 1 ? 0.5 : idxSide / (sideTotal - 1);
      const kx = -40 - t * 82;
      const tEdge = isMartin
        ? (Math.abs(kx) - 22) / (154 - 22)
        : (Math.abs(kx) - 34) / (150 - 34);
      const baseEdge = isMartin ? (26.5 + tEdge * 10.0) : (33.0 + tEdge * 6.0);
      const edgeY = (isTopSide ? -1 : 1) * baseEdge;
      const postY = (isTopSide ? -1 : 1) * Math.max(12, baseEdge - 12.5);
      const hz = getHeadstockZ(model, kx);
      tuners.push({
        stringIdx: s,
        postX: kx,
        postY,
        postZ: hz,
        edgeX: kx,
        edgeY,
        edgeZ: hz - 4.8,
        dirX: 0,
        dirY: isTopSide ? -1 : 1,
        keyStyle: model.id === 'lespaul' ? 'tulip' : 'oval',
        keyScale: nStr > 6 ? 0.85 : 1.0
      });
    }
    return tuners;
  }

  if (model.headStyle === 'fender_inline') {
    const xStart = -40;
    const xEnd = -140;
    const xMinEdge = -34;
    const xMaxEdge = -146;
    const yStartEdge = 27.5;
    const yEndEdge = 34.0;
    const keyScale = nStr <= 4 ? 1.0 : 0.72;
    for (let s = 0; s < nStr; s++) {
      const idx = s;                       // struna E najbliżej siodełka
      const t = nStr <= 1 ? 0 : idx / (nStr - 1);
      const kx = xStart + (xEnd - xStart) * t;
      const uEdge = Math.max(0, Math.min(1, (kx - xMinEdge) / (xMaxEdge - xMinEdge)));
      const edgeY = yStartEdge + (yEndEdge - yStartEdge) * uEdge;
      const postY = edgeY - 11.5;
      const hz = getHeadstockZ(model, kx);
      tuners.push({
        stringIdx: s,
        postX: kx,
        postY,
        postZ: hz,
        edgeX: kx,
        edgeY,
        edgeZ: hz - 5.0,
        dirX: -0.06,
        dirY: 0.998,
        keyStyle: 'clover',
        keyScale
      });
    }
    return tuners;
  }

  // RG inline: klucze równolegle do prostej krawędzi basowej, struna E6 najbliżej siodełka (zdj. 3-4, 6)
  const off = model.headOffsetMm || 0;
  const grow = getNutHalfW(model, nStr) - 21.5;
  const { d0, t0, d1, t1 } = RG_TUNER_EDGE;
  const edgeT = (d) => {
    const t = t0 + (t1 - t0) * ((d - d0) / (d1 - d0));
    return t + Math.sign(t) * grow * Math.max(0, 1 - d / 165);
  };
  const edgeLen = Math.hypot(d1 - d0, t1 - t0);
  const nd = (t1 - t0) / edgeLen;          // normalna na zewnątrz krawędzi w układzie (d, t)
  const nt = -(d1 - d0) / edgeLen;
  const first = 39.0;
  const pitch = Math.min(21.8, 109 / Math.max(1, nStr - 1));
  const keyScale = Math.min(1, pitch / 21.8);
  for (let s = 0; s < nStr; s++) {
    const d = first + pitch * s;
    const t = edgeT(d);
    const postX = -(d - nd * 10.2 + off);
    const postY = -(t - nt * 10.2);
    tuners.push({
      stringIdx: s,
      postX,
      postY,
      postZ: getHeadstockZ(model, postX),
      edgeX: -(d + off),
      edgeY: -t,
      edgeZ: getHeadstockZ(model, -(d + off)) - 17.0,
      dirX: -nd,
      dirY: -nt,
      keyStyle: 'rg',
      keyScale
    });
  }
  return tuners;
}

/**
 * Konwertuje dowolną sekwencję (także 6/7-strunową) na 4-strunowy bas (struny 0..3, progi 0..24),
 * zachowując linię basu z najniższych 4 strun lub przenosząc wyższe struny w rejestr basowy.
 */
export function adaptSequenceForBass4(seq) {
  if (!seq || !Array.isArray(seq.events)) return seq;
  const srcOpen = Array.isArray(seq.openMidis) && seq.openMidis.length >= 4
    ? seq.openMidis
    : [40, 45, 50, 55, 59, 64];

  if (srcOpen.length === 4) {
    return {
      ...seq,
      openMidis: srcOpen.slice(0, 4),
      isBass: true
    };
  }

  const shiftOctave = (Number(srcOpen[0]) || 40) > 35 ? -12 : 0;
  const bassOpen = srcOpen.slice(0, 4).map(m => {
    let bm = (Number(m) || 40) + shiftOctave;
    while (bm > 45) bm -= 12;
    return Math.max(21, bm);
  });

  const mappedEvents = seq.events.map(ev => {
    const seen = new Set();
    const mappedNotes = [];
    for (const n of ev.notes || []) {
      const sSrc = Math.max(0, Math.min(srcOpen.length - 1, Number(n.string) || 0));
      const fSrc = Math.max(0, Math.min(24, Number(n.fret) || 0));

      let bestS = sSrc;
      let bestF = fSrc;
      if (sSrc >= 4) {
        const origMidi = (srcOpen[sSrc] ?? 40) + fSrc;
        let targetMidi = origMidi - 12;
        while (targetMidi > bassOpen[3] + 20) targetMidi -= 12;
        while (targetMidi < bassOpen[0]) targetMidi += 12;

        let bestScore = Infinity;
        for (let s = 0; s < 4; s++) {
          for (const shift of [0, -12, 12]) {
            const f = (targetMidi + shift) - bassOpen[s];
            if (f < 0 || f > 24) continue;
            const score = Math.abs(f - (ev.anchorFret || 5)) + (shift !== 0 ? 4 : 0) + (3 - s) * 0.2;
            if (score < bestScore) {
              bestScore = score;
              bestS = s;
              bestF = f;
            }
          }
        }
        bestS = Math.max(0, Math.min(3, bestS));
        bestF = Math.max(0, Math.min(24, bestF));
      }

      const key = `${bestS}:${bestF}`;
      if (seen.has(key)) continue;
      seen.add(key);
      mappedNotes.push({
        ...n,
        string: bestS,
        fret: bestF
      });
    }

    const fretted = mappedNotes.filter(x => x.fret > 0).map(x => x.fret);
    const anchor = fretted.length > 0 ? Math.min(...fretted) : 1;
    return {
      ...ev,
      notes: mappedNotes,
      anchorFret: anchor
    };
  });

  return {
    ...seq,
    openMidis: bassOpen,
    isBass: true,
    events: mappedEvents
  };
}

/**
 * Inkrustacje "zęby rekina" we współrzędnych pola progowego:
 *   u = 0 (drut bliżej siodełka) .. 1 (drut bliżej mostka), v = 0 (krawędź basowa) .. 1 (wiolinowa).
 * Odczytane z reference/3.jpg (pełne) i reference/5.jpg (ażurowe).
 */
export const SHARKTOOTH_SOLID_UV = Object.freeze([
  [0.15, 0.075], [0.255, 0.21], [0.385, 0.385], [0.45, 0.265], [0.56, 0.385], [0.66, 0.51],
  [0.75, 0.645], [0.82, 0.76], [0.875, 0.87], [0.865, 0.47], [0.85, 0.075]
]);
export const SHARKTOOTH_OUTLINE_UV = Object.freeze([
  [0.145, 0.075], [0.294, 0.205], [0.393, 0.33], [0.462, 0.445], [0.512, 0.345], [0.60, 0.45],
  [0.725, 0.62], [0.812, 0.765], [0.882, 0.91], [0.889, 0.649], [0.889, 0.387], [0.888, 0.075],
  [0.850, 0.348], [0.818, 0.566], [0.744, 0.470], [0.645, 0.355], [0.512, 0.228], [0.462, 0.322], [0.33, 0.205]
]);
