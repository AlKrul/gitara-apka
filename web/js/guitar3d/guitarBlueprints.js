/**
 * Parametryczne plany lutnicze (CAD w mm) dla modeli gitar 3D.
 * Czysty moduł ES bez zależności DOM (współdzielony przez mesh builder, renderer i testy).
 *
 * Układ współrzędnych (w mm):
 *  - X: 0 = siodełko (nut), +X = strona mostka (bridge), -X = główka (headstock)
 *  - Y: -Y = górna krawędź (wiolin w układzie TAB / górny róg korpusu), +Y = dolna krawędź (bas / wycięcie dolne)
 *  - Z: +Z = w stronę gracza (korona podstrunnicy, progi, struny), -Z = grubość korpusu i szyjki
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
    fbRadiusMm: 406.4,
    joinFret: 17.5,
    bodyThicknessMm: 44.0,
    bevelMm: 6.0,
    archtopDomeMm: 0.0,
    headTiltDeg: 12.0,
    headStepped: false,
    headStepMm: 0.0,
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
      bodyTop: [0.062, 0.064, 0.076],   // głęboki grafitowo-czarny korpus
      bodyEdge: [0.165, 0.172, 0.195],  // satynowa fazowana krawędź
      bodySide: [0.036, 0.038, 0.046],  // ciemny bok korpusu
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
    fbRadiusMm: 406.4,
    joinFret: 17.5,
    bodyThicknessMm: 44.0,
    bevelMm: 6.0,
    archtopDomeMm: 0.0,
    headTiltDeg: 12.0,
    headStepped: false,
    headStepMm: 0.0,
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
      bodyTop: [0.035, 0.036, 0.042],   // głęboka fortepianowa czerń korpusu (zdj. 3)
      bodyEdge: [0.130, 0.134, 0.150],
      bodySide: [0.022, 0.024, 0.030],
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
    nutHalfW: 21.5,
    heelHalfW: 28.5,
    fbRadiusMm: 304.8,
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
    nutHalfW: 22.25,
    heelHalfW: 28.5,
    fbRadiusMm: 406.4,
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
    nutHalfW: 19.2,
    heelHalfW: 30.5,
    fbRadiusMm: 241.3,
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
    if (nStr <= 4) return 19.2;
    if (nStr === 5) return 21.5;
    return 23.0;
  }
  if (nStr >= 7) return model.nutHalfW + (nStr - 6) * 2.4;
  return model.nutHalfW;
}

export function getHeelHalfW(model, nStr = 6) {
  if (model.id === 'bass') {
    if (nStr <= 4) return 30.5;
    if (nStr === 5) return 32.5;
    return 34.0;
  }
  if (nStr >= 7) return model.heelHalfW + (nStr - 6) * 2.6;
  return model.heelHalfW;
}

export function getNeckHalfW(model, xMm, nStr = 6) {
  const nutHw = getNutHalfW(model, nStr);
  const heelHw = getHeelHalfW(model, nStr);
  const endX = fretToPhysicalMm(24.35, model.scaleLenMm);
  const t = Math.max(0, Math.min(1.06, xMm / Math.max(1, endX)));
  return nutHw + (heelHw - nutHw) * t;
}

export function getStringYMm(model, xMm, sFloat, nStr = 6) {
  const hw = getNeckHalfW(model, xMm, nStr);
  const usable = Math.max(8.0, hw - 3.6);
  const norm = 1 - 2 * (sFloat / Math.max(1, nStr - 1));
  return norm * usable;
}

export function getFretboardCrownDropMm(model, yMm) {
  const r = Math.max(120, model.fbRadiusMm || 350);
  return r - Math.sqrt(Math.max(1, r * r - yMm * yMm));
}

export function getFretboardSurfaceZ(model, xMm, yMm, nStr = 6) {
  const hw = getNeckHalfW(model, xMm, nStr);
  const edgeDrop = getFretboardCrownDropMm(model, hw);
  const yDrop = getFretboardCrownDropMm(model, Math.min(Math.abs(yMm), hw));
  const baseZ = 2.6; // smukła krawędź podstrunnicy Modern C
  return baseZ + Math.max(0, edgeDrop - yDrop);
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
  return xMm * Math.tan(tiltRad);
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
    bodyCmds = [
      ['M', joinX, -29],
      ['C', joinX - 16, -46, joinX - 44, -84, joinX - 78, -106],
      ['Q', joinX - 92, -115, joinX - 74, -121],
      ['C', joinX - 38, -128, joinX + 12, -74, joinX + 56, -98],
      ['C', joinX + 116, -128, joinX + 186, -156, bridgeX + 38, -156],
      ['C', bridgeX + 102, -156, bridgeX + 118, -80, bridgeX + 118, 0],
      ['C', bridgeX + 118, 82, bridgeX + 100, 156, bridgeX + 36, 156],
      ['C', joinX + 184, 156, joinX + 114, 126, joinX + 58, 98],
      ['C', joinX + 16, 76, joinX - 24, 114, joinX - 48, 102],
      ['Q', joinX - 58, 96, joinX - 44, 82],
      ['Q', joinX - 10, 50, joinX, 29],
      ['Z']
    ];
  }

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
  } else {
    // Smukły, autentyczny kontur główki Ibanez RG / Prestige (wg zdjęć 1-2 i 4, bez logo):
    // wyraźne rozszerzenie za siodełkiem, prosta krawędź 6 kluczy, charakterystyczny górny haczyk,
    // ostry ścięty dziób oraz smukła wklęsła dolna krawędź do wyostrzonego dolnego rogu.
    const topY0 = -Math.max(29.5, nutHw + 7.5);
    const chinY = Math.max(31.5, nutHw + 9.5);
    headCmds = [
      ['M', 0, -nutHw],
      ['Q', -10, -nutHw - 1.8, -22, topY0],
      ['L', -158, -12.0],
      ['Q', -168, -10.5, -178, -14.8],
      ['L', -202, 2.0],
      ['C', -148, 5.5, -84, 15.0, -40, chinY],
      ['Q', -24, chinY - 0.8, -14, nutHw + 3.0],
      ['Q', -6, nutHw + 0.5, 0, nutHw],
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
    const yStartEdge = -27.5;
    const yEndEdge = -34.0;
    const keyScale = nStr <= 4 ? 1.0 : 0.72;
    for (let s = 0; s < nStr; s++) {
      const idx = nStr - 1 - s;
      const t = nStr <= 1 ? 0 : idx / (nStr - 1);
      const kx = xStart + (xEnd - xStart) * t;
      const uEdge = Math.max(0, Math.min(1, (kx - xMinEdge) / (xMaxEdge - xMinEdge)));
      const edgeY = yStartEdge + (yEndEdge - yStartEdge) * uEdge;
      const postY = edgeY + 11.5;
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
        dirY: -0.998,
        keyStyle: 'clover',
        keyScale
      });
    }
    return tuners;
  }

  // Autentyczny Ibanez RG / Prestige inline: prosta górna krawędź (-22, topY0) -> (-158, -12.0)
  const topY0 = -Math.max(29.5, getNutHalfW(model, nStr) + 7.5);
  const xStart = -36;
  const xEnd = -146;
  const xMinEdge = -22;
  const xMaxEdge = -158;
  const yStartEdge = topY0;
  const yEndEdge = -12.0;
  const edgeDx = xMaxEdge - xMinEdge;
  const edgeDy = yEndEdge - yStartEdge;
  const edgeLen = Math.hypot(edgeDx, edgeDy) || 1;
  const dirX = -edgeDy / edgeLen;
  const dirY = edgeDx / edgeLen;
  const keyScale = nStr <= 6 ? 0.88 : 0.76;
  for (let s = 0; s < nStr; s++) {
    const idx = nStr - 1 - s;
    const t = nStr <= 1 ? 0 : idx / (nStr - 1);
    const kx = xStart + (xEnd - xStart) * t;
    const uEdge = Math.max(0, Math.min(1, (kx - xMinEdge) / (xMaxEdge - xMinEdge)));
    const edgeY = yStartEdge + (yEndEdge - yStartEdge) * uEdge;
    const postY = edgeY + 8.8;
    const hz = getHeadstockZ(model, kx);
    tuners.push({
      stringIdx: s,
      postX: kx,
      postY,
      postZ: hz,
      edgeX: kx,
      edgeY,
      edgeZ: hz - 4.4,
      dirX,
      dirY,
      keyStyle: 'sharp',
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
