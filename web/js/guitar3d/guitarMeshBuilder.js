/**
 * Generator siatki 3D gitar (Float32Array dla WebGL2) oraz wspólna matematyka kamery/projekcji.
 * Czysty moduł ES bez zależności DOM (współdzielony przez renderer WebGL2, nakładkę 2D i testy).
 *
 * Format wierzchołka (stride = 12 floatów):
 *   [px, py, pz, nx, ny, nz, u, v, r, g, b, matId]
 * matId:
 *   0 = lakier korpusu (clearcoat/metallic)
 *   1 = podstrunnica (palisander/heban)
 *   2 = świerk top akustyka
 *   3 = drewno mahoń/klon (boki i szyjka)
 *   4 = metal (chrom/nikiel/progi)
 *   5 = masa perłowa (inkrustacje)
 *   6 = tworzywo/kość/pickguard/tortoise
 *   7 = mat (taśma uzwojeń, wnętrza frezów)
 */

import {
  SHARKTOOTH_OUTLINE_UV,
  SHARKTOOTH_SOLID_UV,
  computeTunerLayout,
  fretToPhysicalMm,
  getFretboardSurfaceZ,
  getGuitarModel,
  LES_PAUL_TOP_Z,
  getLesPaulTopZ,
  getHeadstockZ,
  getModelContours,
  getNeckDepthMm,
  getNeckHalfW,
  getStringRestZ,
  getStringYMm
} from './guitarBlueprints.js';
import { buildHardware, buildLockingNut, buildStringRetainer, getSuperstratLayout } from './guitarHardware.js';
import {
  MeshWriter,
  VERTEX_STRIDE,
  clipPolyX,
  cross3,
  dot3,
  ensureCCW,
  lerp,
  norm3,
  outlineNormals,
  cleanInsetPoly,
  roundedRect,
  samplePathCmds,
  smooth01,
  triangulatePolyWithCircularHole,
  triangulateSimplePoly
} from './meshWriter.js';

// Narzędzia siatki pozostają dostępne pod dotychczasową ścieżką importu
export {
  VERTEX_STRIDE,
  cleanInsetPoly,
  ensureCCW,
  samplePathCmds,
  signedPolygonArea,
  triangulatePolyWithCircularHole,
  triangulateSimplePoly
} from './meshWriter.js';

export function mat4Identity() {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
  ]);
}

export function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

export function mat4Perspective(fovYRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovYRad * 0.5);
  const nf = 1.0 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / Math.max(0.1, aspect);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

const DEG = Math.PI / 180;

/** Kąt pochylenia widoku: 0 = prosto na front gryfu, większy = kamera schodzi w stronę gracza. */
export const VIEW_ANGLE_MIN_DEG = 0;
export const VIEW_ANGLE_MAX_DEG = 75;
export const VIEW_ANGLE_DEFAULT_DEG = 45;
const VIEW_AZIMUTH_DEG = 30;

export function clampViewAngle(deg) {
  const v = Number(deg);
  return Number.isFinite(v) ? Math.max(VIEW_ANGLE_MIN_DEG, Math.min(VIEW_ANGLE_MAX_DEG, v)) : VIEW_ANGLE_DEFAULT_DEG;
}

/** Opadanie gryfu na ekranie: przy 0° gryf leży poziomo, przy domyślnym kącie biegnie po skosie. */
function neckSlopeDeg(angleDeg) {
  return angleDeg <= 45 ? 23 * smooth01(angleDeg / 45) : 23 - 7 * smooth01((angleDeg - 45) / 30);
}

/** Zakres przesuwania kamery wzdłuż gitary: od główki po koniec korpusu. */
export function clampPanMm(xMm, scaleLenMm = 648) {
  return Math.max(-150, Math.min(scaleLenMm + 110, Number(xMm) || 0));
}

/** Przelicza poziome przeciągnięcie (px) na przesunięcie kamery w mm tak, by gitara podążała za kursorem. */
export function panFromDrag(camState, dxPx) {
  const [x, y, z] = camState.target;
  const pxPerMm = projectWorldPoint(camState, x + 0.5, y, z).x - projectWorldPoint(camState, x - 0.5, y, z).x;
  return -dxPx / Math.max(0.05, pxPerMm);
}

/**
 * Buduje wspólną macierz widoku-projekcji (WebGL2 + nakładka 2D).
 * angleDeg to dokładny kąt między osią kamery a normalną podstrunnicy, ograniczony do 0..75°,
 * więc kamera zawsze zostaje przed frontem gitary, a strona basowa zawsze jest na dole ekranu.
 */
export function buildCameraMatrices({
  camCenterMm = 185,
  angleDeg = VIEW_ANGLE_DEFAULT_DEG,
  zoom = 1.0,
  width = 960,
  height = 540,
  tabBottom = 0
}) {
  const z = Math.max(0.55, Math.min(1.65, Number(zoom) || 1.0));
  const w = Math.max(100, Number(width) || 960);
  const h = Math.max(100, Number(height) || 540);
  const aspect = w / h;
  const angle = clampViewAngle(angleDeg);

  const camDist = 475 / z;
  const stageH = Math.max(200, h - tabBottom);
  const focalPx = Math.min(w * 0.58, stageH) * 2.45;
  const f = (2.0 * focalPx) / h;
  const fovYRad = 2.0 * Math.atan(1.0 / f);

  const sinA = Math.sin(angle * DEG);
  const dir = [
    sinA * Math.sin(VIEW_AZIMUTH_DEG * DEG),
    sinA * Math.cos(VIEW_AZIMUTH_DEG * DEG),
    Math.cos(angle * DEG)
  ];

  const target = [camCenterMm, 0, 0];
  const eye = target.map((v, i) => v + camDist * dir[i]);
  const fwd = [-dir[0], -dir[1], -dir[2]];
  // Oś gryfu rzutowana na ekran jest punktem odniesienia dla przechyłu
  const r0 = norm3([1 - fwd[0] * fwd[0], -fwd[0] * fwd[1], -fwd[0] * fwd[2]]);
  const d0 = cross3(r0, fwd);
  const slopeRad = neckSlopeDeg(angle) * DEG;

  const cosR = Math.cos(slopeRad);
  const sinR = Math.sin(slopeRad);
  const rightVec = [
    r0[0] * cosR - d0[0] * sinR,
    r0[1] * cosR - d0[1] * sinR,
    r0[2] * cosR - d0[2] * sinR
  ];
  const downVec = [
    r0[0] * sinR + d0[0] * cosR,
    r0[1] * sinR + d0[1] * cosR,
    r0[2] * sinR + d0[2] * cosR
  ];
  const upVec = [-downVec[0], -downVec[1], -downVec[2]];
  const backVec = [-fwd[0], -fwd[1], -fwd[2]];

  const view = new Float32Array([
    rightVec[0], upVec[0], backVec[0], 0,
    rightVec[1], upVec[1], backVec[1], 0,
    rightVec[2], upVec[2], backVec[2], 0,
    -dot3(rightVec, eye), -dot3(upVec, eye), -dot3(backVec, eye), 1
  ]);
  const proj = mat4Perspective(fovYRad, aspect, 35, 3500);
  const viewProj = mat4Multiply(proj, view);

  // Centrowanie sceny w obszarze (tabBottom .. h) identyczne z centerY = tabBottom + stageH * 0.50
  const targetCenterY = tabBottom + stageH * 0.50;
  const offsetPx = targetCenterY - h * 0.50;
  const shiftNdcY = -(2.0 * offsetPx) / h;
  viewProj[1]  += shiftNdcY * viewProj[3];
  viewProj[5]  += shiftNdcY * viewProj[7];
  viewProj[9]  += shiftNdcY * viewProj[11];
  viewProj[13] += shiftNdcY * viewProj[15];

  return {
    viewProj,
    view,
    proj,
    eye,
    target,
    fwd,
    fovYRad,
    f,
    focalPx,
    stageH,
    angleDeg: angle,
    slopeRad,
    camDist,
    aspect,
    width: w,
    height: h
  };
}

export function projectWorldPoint(camState, x, y, z = 0) {
  const vp = camState.viewProj || camState;
  const w = camState.width || 960;
  const h = camState.height || 540;
  const f = camState.f || (1.0 / Math.tan((32 * Math.PI) / 360));

  const cx = vp[0] * x + vp[4] * y + vp[8]  * z + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[9]  * z + vp[13];
  const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  const behind = cw <= 35;
  const depth = Math.max(35, cw);
  const invW = 1.0 / depth;
  const ndcX = cx * invW;
  const ndcY = cy * invW;

  return {
    x: (ndcX * 0.5 + 0.5) * w,
    y: (0.5 - ndcY * 0.5) * h,
    depth,
    pxPerMm: 0.5 * h * f * invW,
    behind
  };
}

function buildDreadnoughtBody(mw, model, contours, colTop, colSide, colBinding) {
  const { bodyCmds, bridgeX, soundholeX } = contours;
  const outer = ensureCCW(samplePathCmds(bodyCmds, 20));
  const holeR = model.soundholeRadiusMm || 49.0;
  const zTop = 0.0;
  const zBot = -model.bodyThicknessMm;

  // Górna płyta z otworem rezonansowym
  const { pts, tris } = triangulatePolyWithCircularHole(outer, soundholeX, 0, holeR, 38);
  for (const [ia, ib, ic] of tris) {
    const a = [pts[ia][0], pts[ia][1], zTop];
    const b = [pts[ib][0], pts[ib][1], zTop];
    const c = [pts[ic][0], pts[ic][1], zTop];
    mw.pushTri(a, b, c, [0, 0, 1], [0, 0, 1], [0, 0, 1], [a[0] * 0.01, a[1] * 0.01], [b[0] * 0.01, b[1] * 0.01], [c[0] * 0.01, c[1] * 0.01], colTop, 2);
  }

  // Ścianki boczne + kremowy binding na obwodzie + dno
  const bindH = 3.2;
  mw.pushWall(outer, () => zTop, () => zTop - bindH, colBinding, 6);
  mw.pushWall(outer, () => zTop - bindH, () => zBot, colSide, 3);
  const outerTris = triangulateSimplePoly(outer);
  for (const [ia, ib, ic] of outerTris) {
    mw.pushFlatTri([outer[ia][0], outer[ia][1], zBot], [outer[ic][0], outer[ic][1], zBot], [outer[ib][0], outer[ib][1], zBot], colSide, 3);
  }

  // Ciemne wnętrze pudła + drewniane żebrowanie X-bracing + kołnierz otworu
  const boxZ = -52;
  const darkInner = [0.032, 0.018, 0.012];
  const braceCol = [0.30, 0.19, 0.10];
  mw.pushQuad([soundholeX - 105, -95, boxZ], [soundholeX + 120, -95, boxZ], [soundholeX + 120, 95, boxZ], [soundholeX - 105, 95, boxZ], darkInner, 3, [0, 0, 1]);
  mw.pushQuad([soundholeX - 10, -45, boxZ + 2], [soundholeX + 65, 38, boxZ + 2], [soundholeX + 58, 45, boxZ + 2], [soundholeX - 17, -38, boxZ + 2], braceCol, 3, [0, 0, 1]);
  mw.pushQuad([soundholeX - 17, 38, boxZ + 2], [soundholeX + 58, -45, boxZ + 2], [soundholeX + 65, -38, boxZ + 2], [soundholeX - 10, 45, boxZ + 2], braceCol, 3, [0, 0, 1]);

  // Kołnierz ścianki otworu (drewno świerkowe widoczne w przekroju)
  const holeSegs = 38;
  for (let i = 0; i < holeSegs; i++) {
    const a0 = (i / holeSegs) * Math.PI * 2;
    const a1 = ((i + 1) / holeSegs) * Math.PI * 2;
    const p0 = [soundholeX + holeR * Math.cos(a0), holeR * Math.sin(a0)];
    const p1 = [soundholeX + holeR * Math.cos(a1), holeR * Math.sin(a1)];
    const n0 = norm3([-Math.cos(a0), -Math.sin(a0), 0]);
    const n1 = norm3([-Math.cos(a1), -Math.sin(a1), 0]);
    mw.pushTri([p0[0], p0[1], zTop], [p1[0], p1[1], zTop], [p1[0], p1[1], -3.2], n0, n1, n1, [0, 0], [1, 0], [1, 1], [0.58, 0.41, 0.24], 2);
    mw.pushTri([p0[0], p0[1], zTop], [p1[0], p1[1], -3.2], [p0[0], p0[1], -3.2], n0, n1, n0, [0, 0], [1, 1], [0, 1], [0.58, 0.41, 0.24], 2);
  }

  // Wielopierścieniowa rozeta wokół otworu
  const rosetteRings = [
    [holeR + 2.2, holeR + 4.4, [0.88, 0.81, 0.69], 6],
    [holeR + 5.2, holeR + 8.6, [0.16, 0.11, 0.08], 6],
    [holeR + 6.3, holeR + 7.4, [0.85, 0.77, 0.62], 5],
    [holeR + 9.4, holeR + 11.2, [0.88, 0.81, 0.69], 6]
  ];
  for (const [rIn, rOut, rCol, rMat] of rosetteRings) {
    const zR = 0.24;
    for (let i = 0; i < 40; i++) {
      const a0 = (i / 40) * Math.PI * 2;
      const a1 = ((i + 1) / 40) * Math.PI * 2;
      const i0 = [soundholeX + rIn * Math.cos(a0), rIn * Math.sin(a0), zR];
      const i1 = [soundholeX + rIn * Math.cos(a1), rIn * Math.sin(a1), zR];
      const o0 = [soundholeX + rOut * Math.cos(a0), rOut * Math.sin(a0), zR];
      const o1 = [soundholeX + rOut * Math.cos(a1), rOut * Math.sin(a1), zR];
      mw.pushQuad(o0, i0, i1, o1, rCol, rMat, [0, 0, 1]);
    }
  }

  // Łezkowaty pickguard tortoise poniżej otworu
  const pgPts = samplePathCmds([
    ['M', soundholeX - 4, -holeR - 4],
    ['C', soundholeX + 44, -holeR - 2, soundholeX + 82, -92, soundholeX + 52, -128],
    ['C', soundholeX + 26, -138, soundholeX - 10, -112, soundholeX - 18, -74],
    ['Q', soundholeX - 18, -55, soundholeX - 4, -holeR - 4],
    ['Z']
  ], 10);
  const pgTris = triangulateSimplePoly(ensureCCW(pgPts));
  const pgOrdered = ensureCCW(pgPts);
  for (const [ia, ib, ic] of pgTris) {
    mw.pushFlatTri([pgOrdered[ia][0], pgOrdered[ia][1], 0.55], [pgOrdered[ib][0], pgOrdered[ib][1], 0.55], [pgOrdered[ic][0], pgOrdered[ic][1], 0.55], model.colors.pickguard, 6);
  }

}

/** Maska miękkiego obszaru: 1 wewnątrz przedziału a..b, wygaszana na szerokości fade. */
function band(v, a, b, fade) {
  return smooth01((v - a + fade) / fade) * smooth01((b + fade - v) / fade);
}

/**
 * Modelowanie krawędzi korpusu RG (szerokość i głębokość ścięcia w danym punkcie konturu):
 * ścięcie pod przedramię, wybranie wyższych pozycji w dolnym wycięciu, wybranie pod brzuch
 * oraz ścieniona stopka gryfu. Przy samej szyjce faza zanika, więc korpus styka się z nią czysto.
 */
export function getRgContouring(model, bridgeX, nStr) {
  const off = bridgeX - 648;
  const nearNeck = (x, y) => (x - off > 505 ? 1 : smooth01((Math.abs(y) - getNeckHalfW(model, x, nStr) - 1.5) / 15));
  const arm = (x, y) => band(x - off, 650, 725, 65) * smooth01((y - 40) / 60);
  const access = (x, y) => band(x - off, 455, 488, 26) * band(y, -98, -42, 18);
  const belly = (x, y) => band(x - off, 560, 640, 60) * smooth01((y - 60) / 45);
  const heel = (x, y) => smooth01((474 + off - x) / 34) * smooth01((44 - Math.abs(y)) / 14);
  return {
    insetFn: (x, y) => 0.05 + nearNeck(x, y) * (model.bevelMm + 25 * arm(x, y) + 11 * access(x, y)),
    dropFn: (x, y) => 0.02 + nearNeck(x, y) * (model.edgeDropMm + 6 * arm(x, y) + 6 * access(x, y)),
    backInsetFn: (x, y) => model.bevelMm + 38 * belly(x, y) + 19 * heel(x, y),
    backDropFn: (x, y) => model.edgeDropMm + 13 * belly(x, y) + 11 * heel(x, y)
  };
}

/** Nachylenie czoła progów względem pionu: typowe ścięcie lutnicze, zgodne z fazą krawędzi podstrunnicy. */
export const FRET_BEVEL_DEG = 35;
/** Bok kwadratowego znacznika na boku gryfu. */
export const SIDE_MARKER_MM = 1.8;
/** Szerokość sfazowanej (zrolowanej) krawędzi podstrunnicy. */
const BOARD_ROLL_MM = 0.9;

/** Połówka przekroju podstrunnicy od spodu boku do osi: [y, z, ny, nz]; krawędź jest zrolowana, nie ostra. */
function boardEdgeProfile(model, x, nStr) {
  const hw = getNeckHalfW(model, x, nStr);
  const zIn = getFretboardSurfaceZ(model, x, hw - BOARD_ROLL_MM, nStr);
  const drop = BOARD_ROLL_MM / Math.tan(FRET_BEVEL_DEG * DEG);
  const nb = [Math.cos(FRET_BEVEL_DEG * DEG), Math.sin(FRET_BEVEL_DEG * DEG)];
  const n1 = norm3([0, nb[0] + 1, nb[1]]);
  const n2 = norm3([0, nb[0], nb[1] + 1]);
  return [
    [hw, 0, 1, 0],
    [hw, zIn - drop - 0.25, 1, 0],
    [hw - 0.10, zIn - drop + 0.12, n1[1], n1[2]],
    [hw - BOARD_ROLL_MM + 0.18, zIn - 0.24, n2[1], n2[2]],
    [hw - BOARD_ROLL_MM - 0.12, zIn, 0, 1]
  ];
}

function buildNeckAndFretboard(mw, model, nStr) {
  const scaleLenMm = model.scaleLenMm;
  const fMax = 24.35;
  const xEnd = fretToPhysicalMm(fMax, scaleLenMm);
  const segsY = 12;
  const { boardA: colA, boardB: colB, binding: colBind } = model.colors;

  // 1. Podstrunnica: wypukły wierzch, zrolowane krawędzie i boki (binding albo lite drewno)
  const fretStops = [];
  for (let f = 0; f <= 24; f += 0.5) fretStops.push(f);
  fretStops.push(fMax);
  const bindW = model.hasBinding ? 1.6 : BOARD_ROLL_MM + 0.12;
  const crownN = (y) => norm3([0, y / model.fbRadiusMm, 1]);

  for (let ix = 0; ix < fretStops.length - 1; ix++) {
    const fv = [fretStops[ix], fretStops[ix + 1]];
    const xs = fv.map(f => fretToPhysicalMm(f, scaleLenMm));
    const inner = xs.map(x => getNeckHalfW(model, x, nStr) - bindW);

    for (let iy = 0; iy < segsY; iy++) {
      const f0 = -1 + (2 * iy) / segsY;
      const f1 = -1 + (2 * (iy + 1)) / segsY;
      const at = (k, f) => [xs[k], inner[k] * f, getFretboardSurfaceZ(model, xs[k], inner[k] * f, nStr)];
      const [p00, p10, p11, p01] = [at(0, f0), at(1, f0), at(1, f1), at(0, f1)];
      const tShade = 0.5 + 0.5 * ((iy + 0.5) / segsY);
      const c = [0, 1, 2].map(i => lerp(colB[i], colA[i], tShade));
      mw.pushTri(p00, p10, p11, crownN(p00[1]), crownN(p10[1]), crownN(p11[1]), [fv[0], f0], [fv[1], f0], [fv[1], f1], c, 1);
      mw.pushTri(p00, p11, p01, crownN(p00[1]), crownN(p11[1]), crownN(p01[1]), [fv[0], f0], [fv[1], f1], [fv[0], f1], c, 1);
    }

    const edgeCol = model.hasBinding ? colBind : colB;
    const edgeMat = model.hasBinding ? 6 : 1;
    const rows = xs.map((x, k) => {
      const row = boardEdgeProfile(model, x, nStr);
      const nTop = crownN(inner[k]);
      row[row.length - 1][2] = nTop[1];
      row[row.length - 1][3] = nTop[2];
      if (model.hasBinding) row.push([inner[k], getFretboardSurfaceZ(model, x, inner[k], nStr), nTop[1], nTop[2]]);
      return row;
    });
    for (const sg of [-1, 1]) {
      const pt = (k, j) => [xs[k], sg * rows[k][j][0], rows[k][j][1]];
      const nr = (k, j) => [0, sg * rows[k][j][2], rows[k][j][3]];
      for (let j = 0; j < rows[0].length - 1; j++) {
        mw.pushTri(pt(0, j), pt(1, j), pt(1, j + 1), nr(0, j), nr(1, j), nr(1, j + 1), [fv[0], sg], [fv[1], sg], [fv[1], sg], edgeCol, edgeMat);
        mw.pushTri(pt(0, j), pt(1, j + 1), pt(0, j + 1), nr(0, j), nr(1, j + 1), nr(0, j + 1), [fv[0], sg], [fv[1], sg], [fv[0], sg], edgeCol, edgeMat);
      }
    }
  }
  // Zaślepka końca podstrunnicy z pełnym profilem krawędzi
  {
    const edge = boardEdgeProfile(model, xEnd, nStr).map(([y, z]) => [y, z]);
    const hwIn = edge[edge.length - 1][0];
    const top = [];
    for (let k = 1; k < 12; k++) {
      const y = lerp(hwIn, -hwIn, k / 12);
      top.push([y, getFretboardSurfaceZ(model, xEnd, y, nStr)]);
    }
    const poly = [...edge, ...top, ...edge.map(([y, z]) => [-y, z]).reverse()];
    const n = [1, 0, 0];
    for (const t of triangulateSimplePoly(poly)) {
      const [a, b, c] = t.map(i => [xEnd, ensureCCW(poly)[i][0], ensureCCW(poly)[i][1]]);
      mw.pushTri(a, b, c, n, n, n, [fMax, 0], [fMax, 0], [fMax, 0], model.hasBinding ? colBind : colB, model.hasBinding ? 6 : 1);
    }
  }

  // 2. Boczne znaczniki progów: małe kwadraciki wpuszczone w bok podstrunnicy od strony gracza (12 i 24 podwójne)
  const INLAY_FRETS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];
  const markCol = model.hasBinding ? [0.05, 0.05, 0.055] : [0.92, 0.90, 0.84];
  const half = SIDE_MARKER_MM * 0.5;
  const zMark = (boardEdgeProfile(model, 0, nStr)[1][1]) * 0.5;
  for (const f of INLAY_FRETS) {
    const mid = fretToPhysicalMm(f - 0.5, scaleLenMm);
    for (const mx of (f % 12 === 0 ? [mid - 2.4, mid + 2.4] : [mid])) {
      const at = (dx, dz) => [mx + dx, getNeckHalfW(model, mx + dx, nStr) + 0.04, zMark + dz];
      mw.pushQuad(at(-half, half), at(half, half), at(half, -half), at(-half, -half), markCol, model.hasBinding ? 6 : 5, [0, 1, 0]);
    }
  }

  // 3. Inkrustacje perłowe osadzone na zakrzywionej powierzchni podstrunnicy
  const inlayCol = model.colors.inlay;
  const inlayList = Array.isArray(model.inlayFrets) ? model.inlayFrets : INLAY_FRETS;
  for (const f of inlayList) {
    const xA = fretToPhysicalMm(f - 0.72, scaleLenMm);
    const xB = fretToPhysicalMm(f - 0.28, scaleLenMm);

    if (model.inlayShape === 'trapezoid' || model.inlayShape === 'block') {
      const inset = model.inlayShape === 'block' ? 0.55 : 0.72;
      const yTopA = getStringYMm(model, xA, nStr - 1 - inset, nStr);
      const yBotA = getStringYMm(model, xA, inset, nStr);
      const yTopB = getStringYMm(model, xB, nStr - 1 - inset - 0.08, nStr);
      const yBotB = getStringYMm(model, xB, inset + 0.08, nStr);
      mw.pushSurfacePoly([[xA, yTopA], [xB, yTopB], [xB, yBotB], [xA, yBotA]], model, nStr, 0.05, inlayCol, 5);
    } else if (model.inlayShape === 'sharktooth_notched' || model.inlayShape === 'sharktooth_outline') {
      const uv = model.inlayShape === 'sharktooth_notched' ? SHARKTOOTH_SOLID_UV : SHARKTOOTH_OUTLINE_UV;
      const xNutWire = fretToPhysicalMm(f - 1, scaleLenMm);
      const xBridgeWire = fretToPhysicalMm(f, scaleLenMm);
      const poly = uv.map(([u, v]) => {
        const px = lerp(xNutWire, xBridgeWire, u);
        return [px, getNeckHalfW(model, px, nStr) * (1 - 2 * v)];
      });
      mw.pushSurfacePoly(poly, model, nStr, 0.05, inlayCol, 5);
    } else {
      const mx = fretToPhysicalMm(f - 0.5, scaleLenMm);
      const targets = (f === 12 || f === 24) ? [1.25, nStr - 2.25] : [(nStr - 1) * 0.5];
      targets.forEach(sm => {
        const my = getStringYMm(model, mx, sm, nStr);
        mw.pushSurfacePoly(roundedRect(mx, my, 5.6, 5.6, 2.8, 6), model, nStr, 0.05, inlayCol, 5);
      });
    }
  }

  // 4. Siodełko na x = 0: kościane/grafitowe albo blokada Floyd Rose
  const hwNut = getNeckHalfW(model, 0, nStr);
  if (model.hasLockingNut) {
    buildLockingNut(mw, model, nStr);
  } else {
    // Przekrój siodełka przeciągnięty po promieniu podstrunnicy, z pełnymi bokami
    const nutW = 4.2;
    const rows = [];
    for (let iy = 0; iy <= 16; iy++) {
      const y = lerp(-hwNut, hwNut, iy / 16);
      const zt = getFretboardSurfaceZ(model, 0, y, nStr) + 2.3 - 0.7 * smooth01((Math.abs(y) - hwNut + 1.6) / 1.6);
      rows.push([
        [0, y, -0.6], [0, y, zt - 0.5], [-0.25, y, zt - 0.12], [-0.7, y, zt],
        [-nutW + 1.2, y, zt - 0.35], [-nutW + 0.4, y, zt - 0.8], [-nutW, y, zt - 1.4], [-nutW, y, -1.6]
      ]);
    }
    mw.pushGrid(rows, () => model.colors.nut, 6);
    for (const [row, ny] of [[rows[0], -1], [rows[rows.length - 1], 1]]) {
      for (let k = 1; k < row.length - 1; k++) {
        mw.pushTri(row[0], row[k], row[k + 1], [0, ny, 0], [0, ny, 0], [0, ny, 0], [0, 0], [1, 0], [1, 1], model.colors.nut, 6);
      }
    }
  }

  // 5. Progi: korona na promieniu podstrunnicy, czoła ścięte jedną płaszczyzną pod FRET_BEVEL_DEG
  const fretCol = [0.86, 0.88, 0.92];
  const halfFw = 1.05;
  const fretH = 1.28;
  const ySegs = 10;
  const cross = 10;
  const tanB = Math.tan(FRET_BEVEL_DEG * DEG);
  const capN = [0, Math.cos(FRET_BEVEL_DEG * DEG), Math.sin(FRET_BEVEL_DEG * DEG)];
  const ang = (ic) => (-0.5 + ic / cross) * Math.PI;
  for (let f = 1; f <= 24; f++) {
    const fx = fretToPhysicalMm(f, scaleLenMm);
    const yFoot = getNeckHalfW(model, fx, nStr) - BOARD_ROLL_MM + 0.05;
    const yFlat = yFoot - fretH * tanB - 0.5;
    const crown = (y) => getFretboardSurfaceZ(model, fx, y, nStr) - 0.04;
    const ptAt = (y, ic, k = 1) => [fx + Math.sin(ang(ic)) * halfFw * k, y, crown(y) + Math.cos(ang(ic)) * fretH * k];
    const nAt = (y, ic) => norm3([Math.sin(ang(ic)) / halfFw, y / model.fbRadiusMm, Math.cos(ang(ic)) / fretH]);
    for (let ic = 0; ic < cross; ic++) {
      for (let iy = 0; iy < ySegs; iy++) {
        const y0 = lerp(-yFlat, yFlat, iy / ySegs);
        const y1 = lerp(-yFlat, yFlat, (iy + 1) / ySegs);
        mw.pushTri(ptAt(y0, ic), ptAt(y0, ic + 1), ptAt(y1, ic + 1), nAt(y0, ic), nAt(y0, ic + 1), nAt(y1, ic + 1), [0, 0], [0, 0], [0, 0], fretCol, 4);
        mw.pushTri(ptAt(y0, ic), ptAt(y1, ic + 1), ptAt(y1, ic), nAt(y0, ic), nAt(y1, ic + 1), nAt(y1, ic), [0, 0], [0, 0], [0, 0], fretCol, 4);
      }
      for (const sg of [-1, 1]) {
        // Punkt przecięcia korony z płaszczyzną ścięcia: im wyżej, tym bliżej osi gryfu
        const zb = crown(yFoot);
        const rim = (i, k) => {
          const h = Math.max(0, Math.cos(ang(i))) * fretH * k;
          return [fx + Math.sin(ang(i)) * halfFw * k, sg * (yFoot - h * tanB), zb + h];
        };
        const soft = (i) => {
          const [nx, ny, nz] = nAt(sg * yFoot, i);
          return norm3([nx, ny + sg * capN[1], nz + capN[2]]);
        };
        const cap = [0, sg * capN[1], capN[2]];
        const inA = ptAt(sg * yFlat, ic);
        const inB = ptAt(sg * yFlat, ic + 1);
        // Delikatnie zaokrąglone przejście korona -> czoło
        const back = (i) => {
          const p = rim(i, 1);
          return [p[0], p[1] - sg * 0.16, p[2]];
        };
        mw.pushTri(inA, inB, back(ic + 1), nAt(sg * yFlat, ic), nAt(sg * yFlat, ic + 1), nAt(sg * yFoot, ic + 1), [0, 0], [0, 0], [0, 0], fretCol, 4);
        mw.pushTri(inA, back(ic + 1), back(ic), nAt(sg * yFlat, ic), nAt(sg * yFoot, ic + 1), nAt(sg * yFoot, ic), [0, 0], [0, 0], [0, 0], fretCol, 4);
        mw.pushTri(back(ic), back(ic + 1), rim(ic + 1, 0.9), nAt(sg * yFoot, ic), nAt(sg * yFoot, ic + 1), soft(ic + 1), [0, 0], [0, 0], [0, 0], fretCol, 4);
        mw.pushTri(back(ic), rim(ic + 1, 0.9), rim(ic, 0.9), nAt(sg * yFoot, ic), soft(ic + 1), soft(ic), [0, 0], [0, 0], [0, 0], fretCol, 4);
        mw.pushTri([fx, sg * yFoot, zb], rim(ic, 0.9), rim(ic + 1, 0.9), cap, cap, cap, [0, 0], [0, 0], [0, 0], fretCol, 4);
      }
    }
  }
}

/** Skrajne Y konturu główki dla danego x (obie krawędzie). */
function headSpanAt(pts, x) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if ((a[0] - x) * (b[0] - x) > 0) continue;
    const dx = b[0] - a[0];
    const ys = Math.abs(dx) < 1e-9 ? [a[1], b[1]] : [lerp(a[1], b[1], (x - a[0]) / dx)];
    for (const y of ys) {
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
  }
  return [lo, hi];
}

/**
 * Tył szyjki i główki jako JEDNA ciągła powierzchnia: profil C szyjki płynnie rozszerza się
 * i spłaszcza (przejście za siodełkiem), aż staje się płytą główki. Dzięki wspólnym
 * przekrojom i normalnym nie ma szczeliny ani uskoku między gryfem a główką.
 */
function buildNeckBackAndHead(mw, model, contours, nStr) {
  const headOff = model.headOffsetMm || 0;
  const isRg = (model.headStyle === 'ibanez_inline');
  const thick = isRg ? 13.5 : 14.0;
  const edgeR = 0.7;                      // zaokrąglenie krawędzi frontu
  const xBlend = -(headOff + 44);         // od tego miejsca główka jest zwykłą płytą
  // Gryf korpusów pełnych sięga końca podstrunnicy (klocek w kieszeni), akustyk kończy się stopą przy pudle
  const isAcoustic = model.bodyStyle === 'dreadnought';
  const xEnd = fretToPhysicalMm(24.35, model.scaleLenMm);
  const xHeel = isAcoustic ? contours.joinX + 1 : xEnd;
  const glued = isAcoustic || model.bodyStyle === 'singlecut';
  const heelLen = isAcoustic ? 35 : 30;
  const heelDepth = isAcoustic ? 78 : 42;
  const heelAt = (x) => (glued ? Math.pow(smooth01((x - contours.joinX + heelLen) / heelLen), 1.5) : 0);
  const neckDepth = (x) => lerp(getNeckDepthMm(model, x, nStr), heelDepth, heelAt(x));
  const headZ = (x) => getHeadstockZ(model, x);

  // Kontur z dodatkowymi punktami w miejscach załamania płaszczyzny frontu
  const kinks = model.headStepped
    ? [-2, -5, -8, -11, -14, -17, -20, -22]
    : (headOff > 0 ? [-headOff] : []);
  const cuts = [...kinks, xBlend];
  const raw = ensureCCW(samplePathCmds(contours.headCmds, isRg ? 10 : 14));
  const pts = [];
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    const b = raw[(i + 1) % raw.length];
    pts.push(a);
    cuts
      .map(x => (x - a[0]) / (b[0] - a[0]))
      .filter(t => t > 1e-3 && t < 1 - 1e-3)
      .sort((p, q) => p - q)
      .forEach(t => pts.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]));
  }

  // --- Loft szyjka -> główka
  const stations = [];
  const fine = [contours.joinX - 50, contours.joinX + 20];
  for (let x = xHeel; x > 0.5; x -= (x > fine[0] && x < fine[1] ? 3 : 14)) stations.push(x);
  const outlineXs = pts.map(p => p[0]).filter(x => x < 0 && x > xBlend);
  for (let x = 0; x > xBlend; x -= 1.5) outlineXs.push(x);
  outlineXs.push(xBlend);
  outlineXs.sort((a, b) => b - a);
  for (const x of outlineXs) {
    if (stations.length === 0 || stations[stations.length - 1] - x > 0.35 || x === xBlend) stations.push(x);
  }
  const zEnd = headZ(xBlend) - thick;
  const slope = model.headStepped ? 0 : Math.tan(((model.headTiltDeg || 12) * Math.PI) / 180);
  const backZ = (x) => {
    if (x >= 0) return -neckDepth(x);
    const t = x / xBlend;
    const h1 = 2 * t ** 3 - 3 * t ** 2 + 1;
    const h2 = -2 * t ** 3 + 3 * t ** 2;
    const h3 = t ** 3 - t ** 2;
    return h1 * -neckDepth(0) + h2 * zEnd + h3 * slope * xBlend;
  };
  const K = 28;
  const loft = stations.map(x => {
    const flat = smooth01((-x - headOff * 0.7) / (-xBlend - headOff * 0.7 - 10));
    let [lo, hi] = x >= 0 ? [-getNeckHalfW(model, x, nStr), getNeckHalfW(model, x, nStr)] : headSpanAt(pts, x);
    if (x === xBlend) [lo, hi] = headSpanAt(pts, x + 1e-4);
    const zTop = x >= 0 ? 0 : headZ(x) - edgeR;
    const zBack = backZ(x);
    const zSide = lerp(zTop - 0.6, zBack + 0.8, flat);
    const shape = model.neckShape;
    const block = glued ? 0 : smooth01((x - contours.joinX + 22) / 30);
    const ey = lerp(lerp(shape.ey, 0.12, block), 0.05, flat);
    const ez = lerp(lerp(shape.ez, 0.12, block), 0.05, flat);
    const taper = heelAt(x) * (isAcoustic ? 0.62 : 0.30);
    const row = [[x, lo, zTop]];
    for (let k = 0; k <= K; k++) {
      const a = (k / K) * Math.PI;
      const ca = Math.cos(a);
      const y = -Math.sign(ca) * Math.pow(Math.abs(ca), ey);
      const dz = (k === 0 || k === K) ? 0 : Math.pow(Math.sin(a), ez);
      row.push([x, lerp(lo, hi, (y + 1) * 0.5) * (1 - taper * dz), lerp(zSide, zBack, dz)]);
    }
    row.push([x, hi, zTop]);
    return row;
  });
  const { neckBack, headSide, binding, headFace } = model.colors;
  mw.pushGrid(loft, (x) => {
    const t = smooth01(-x / 24);
    return [0, 1, 2].map(i => lerp(neckBack[i], headSide[i], t));
  }, 3);

  if (!isAcoustic) {
    // Czoło klocka szyjki pod końcem podstrunnicy
    const row = loft[0];
    for (let k = 1; k < row.length - 1; k++) {
      mw.pushTri(row[0], row[k], row[k + 1], [1, 0, 0], [1, 0, 0], [1, 0, 0], [0, 0], [0, 0], [0, 0], neckBack, 3);
    }
  }

  // --- Dalsza część główki: pionowe boki + płaski tył
  const isCutEdge = (a, b) => Math.abs(a[0] - xBlend) < 1e-4 && Math.abs(b[0] - xBlend) < 1e-4;
  const slab = ensureCCW(clipPolyX(pts, xBlend, false));
  mw.pushWall(slab, (x) => headZ(x) - edgeR, (x) => headZ(x) - thick, headSide, 3, { skip: isCutEdge });
  const down = norm3([slope, 0, -1]);
  for (const [a, b, c] of triangulateSimplePoly(slab)) {
    const q = [a, c, b].map(i => [slab[i][0], slab[i][1], headZ(slab[i][0]) - thick]);
    mw.pushTri(q[0], q[1], q[2], down, down, down, [0, 0], [1, 0], [0, 1], headSide, 3);
  }

  // --- Front: zaokrąglona krawędź, opcjonalny binding i lakierowana płaszczyzna (bez nakładania się)
  const { avg, start, end } = outlineNormals(pts);
  const faceMat = model.id === 'acoustic' ? 1 : 0;
  const isNutEdge = (a, b) => a[0] > -0.05 && b[0] > -0.05;
  const miter = avg.map((a, i) => 1 / Math.max(0.5, a[0] * start[i][0] + a[1] * start[i][1]));
  const inset = (i, d) => [pts[i][0] - avg[i][0] * d * miter[i], pts[i][1] - avg[i][1] * d * miter[i]];
  const rimCol = model.hasHeadBinding ? binding : headFace;
  const rimMat = model.hasHeadBinding ? 6 : faceMat;
  const rimSteps = 3;
  for (let i = 0; i < pts.length; i++) {
    const ni = (i + 1) % pts.length;
    if (isNutEdge(pts[i], pts[ni])) continue;
    const at = (idx, k) => {
      const a = (k / rimSteps) * Math.PI * 0.5;
      const [x, y] = inset(idx, edgeR * (1 - Math.cos(a)));
      return [x, y, headZ(x) - edgeR * (1 - Math.sin(a))];
    };
    const nAt = (nrm, k) => {
      const a = (k / rimSteps) * Math.PI * 0.5;
      return norm3([nrm[0] * Math.cos(a), nrm[1] * Math.cos(a), Math.sin(a)]);
    };
    for (let k = 0; k < rimSteps; k++) {
      mw.pushTri(at(i, k), at(ni, k), at(ni, k + 1), nAt(start[i], k), nAt(end[i], k), nAt(end[i], k + 1), [0, 0], [1, 0], [1, 1], rimCol, rimMat);
      mw.pushTri(at(i, k), at(ni, k + 1), at(i, k + 1), nAt(start[i], k), nAt(end[i], k + 1), nAt(start[i], k + 1), [0, 0], [1, 1], [0, 1], rimCol, rimMat);
    }
    if (model.hasHeadBinding) {
      const q = [[i, edgeR], [ni, edgeR], [ni, 2.1], [i, 2.1]].map(([idx, d]) => {
        const [x, y] = inset(idx, d);
        return [x, y, headZ(x) + 0.05];
      });
      mw.pushQuad(q[0], q[1], q[2], q[3], binding, 6, [0, 0, 1]);
    }
  }
  if (model.hasHeadBinding) {
    mw.pushWall(pts, (x) => headZ(x) - edgeR, (x) => headZ(x) - 2.6, binding, 6, { offset: 0.06, skip: isNutEdge });
  }
  const faceIn = model.hasHeadBinding ? 1.4 : edgeR; // pod bindingiem lakier kończy się schowany
  const facePoly = cleanInsetPoly(pts, pts.map((_, i) => inset(i, faceIn)), pts.map(() => faceIn));
  const strips = [Infinity, ...kinks, -Infinity];
  for (let k = 0; k < strips.length - 1; k++) {
    let part = facePoly;
    if (Number.isFinite(strips[k])) part = clipPolyX(part, strips[k], false);
    if (Number.isFinite(strips[k + 1])) part = clipPolyX(part, strips[k + 1], true);
    if (part.length < 3) continue;
    part = ensureCCW(part);
    for (const [a, b, c] of triangulateSimplePoly(part)) {
      const q = [a, b, c].map(i => [part[i][0], part[i][1], headZ(part[i][0])]);
      const xm = (q[0][0] + q[1][0] + q[2][0]) / 3;
      const nrm = norm3([(headZ(xm - 0.2) - headZ(xm + 0.2)) / 0.4, 0, 1]);
      mw.pushTri(q[0], q[1], q[2], nrm, nrm, nrm, [0, 0], [1, 0], [0, 1], headFace, faceMat);
    }
  }
}

function buildHeadstockAndTuners(mw, model, contours, nStr) {
  buildNeckBackAndHead(mw, model, contours, nStr);
  const headZFn = (x) => getHeadstockZ(model, x);
  const isRg = (model.headStyle === 'ibanez_inline');
  const headOff = model.headOffsetMm || 0;
  const hwCol = model.colors.hardware;

  const retainer = model.hasLockingNut ? buildStringRetainer(mw, model, nStr, headZFn) : null;

  if (isRg) {
    // Osłona pręta: ścięty czworokąt przykręcony 3 wkrętami (zdj. 3-4)
    const d0 = headOff + (headOff > 0 ? 1.5 : 4.6);
    const cover = [[d0, 12.5], [d0, -15.5], [headOff + 47, -15.0], [headOff + 47, -7.0], [headOff + 27, 4.5]]
      .map(([d, y]) => [-d, y]);
    mw.pushExtrudedPoly(cover, 0.0, 1.5, 0.5, [0.045, 0.045, 0.05], [0.03, 0.03, 0.035], 6, 6, (x) => headZFn(x) + 1.5);
    [[headOff + 11, 8.0], [headOff + 11, -12.4], [headOff + 43.5, -11.4]].forEach(([d, y]) => {
      const z = headZFn(-d) + 1.45;
      mw.pushCylinderZ(-d, y, z, z + 0.7, 1.7, 1.3, 14, hwCol, 4);
    });
  } else if (!model.headStepped) {
    // Dzwonek / osłona pręta regulacyjnego
    const trPts = ensureCCW(samplePathCmds([
      ['M', -4.5, -8.0],
      ['Q', -20.1, -4.8, -32.0, 0],
      ['Q', -20.1, 4.8, -4.5, 8.0],
      ['Z']
    ], 8));
    mw.pushExtrudedPoly(trPts, 0.0, 1.35, 0.4, [0.05, 0.05, 0.065], [0.13, 0.13, 0.16], 6, 6, (x) => headZFn(x) + 1.35, null);
  } else {
    // Drzewko dociskowe Fender Jazz Bass
    const stX = -62;
    const stY = 8.5;
    const stZ = getHeadstockZ(model, stX);
    mw.pushCylinderZ(stX, stY, stZ, stZ + 4.8, 1.8, 1.8, 10, hwCol, 4);
    mw.pushCylinderZ(stX, stY, stZ + 4.4, stZ + 5.6, 5.2, 5.0, 14, hwCol, 4);
  }

  // Kompaktowe precyzyjne klucze Gotoh/Ibanez 3D obrócone wzdłuż krawędzi główki
  const tuners = computeTunerLayout(model, nStr);
  const keyMat = model.id === 'lespaul' ? 6 : 4;
  const keyCol = model.id === 'lespaul' ? [0.91, 0.86, 0.72] : hwCol;

  for (const t of tuners) {
    const sc = t.keyScale || 1.0;
    const rg = (t.keyStyle === 'rg');
    const rPost = (rg ? 2.7 : 2.4) * sc;
    // Podkładka, nakrętka i kołek nawijający z przewężeniem na zwoje i zaokrągloną główką
    mw.pushCylinderZ(t.postX, t.postY, t.postZ - 0.4, t.postZ + 0.9, 5.4 * sc, 5.1 * sc, 28, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 0.9, t.postZ + 2.3, 4.3 * sc, 3.9 * sc, rg ? 28 : 6, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 2.2, t.postZ + 6.4, rPost, rPost * 0.86, 20, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 6.4, t.postZ + 8.6, rPost * 0.86, rPost, 20, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 8.6, t.postZ + 9.4, rPost, rPost * 0.6, 20, hwCol, 4);
    pushHeadString(mw, model, t, rPost, nStr, retainer);

    if (rg) {
      // Obudowa przekładni na tylnej płaszczyźnie główki, trzpień i owalny motylek
      const nx = t.dirX;
      const ny = t.dirY;
      const at = (along, out) => [t.postX - ny * along + nx * out, t.postY + nx * along + ny * out];
      const box = [[-7, -6.5], [7, -6.5], [7, 9], [-7, 9]].map(([a, o]) => at(a * sc, o * sc));
      mw.pushExtrudedPoly(box, t.edgeZ - 4.5, t.postZ - 13.2, 1.2, hwCol, hwCol, 4, 4, null, null, { roundBack: true, drop: 1.2 });
      const s0 = at(0, 8 * sc);
      const s1 = [t.edgeX + nx * 6 * sc, t.edgeY + ny * 6 * sc];
      mw.pushCylinderAxis([s0[0], s0[1], t.edgeZ], [s1[0], s1[1], t.edgeZ], 2.5 * sc, 16, hwCol, 4);
      const btn = [];
      for (let k = 0; k < 36; k++) {
        const a = (k / 36) * Math.PI * 2;
        const e = 0.72;                    // superelipsa: zaokrąglony prostokąt jak na zdj. 3
        const la = 6.9 * sc * Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), e);
        const lo = 5.9 * sc * Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), e);
        btn.push([s1[0] - ny * la + nx * (lo + 5.2 * sc), s1[1] + nx * la + ny * (lo + 5.2 * sc)]);
      }
      mw.pushExtrudedPoly(btn, t.edgeZ - 3.6 * sc, t.edgeZ + 3.6 * sc, 2.6 * sc, keyCol, keyCol, keyMat, keyMat, null, null, { roundBack: true, drop: 2.2 * sc });
      continue;
    }

    // Puszka mechanizmu z tyłu główki + krótki trzpień z kołnierzem przy krawędzi
    mw.pushCylinderZ(t.postX, t.postY, t.postZ - 14.0, t.postZ - 9.8, 5.0 * sc, 5.0 * sc, 12, hwCol, 4);
    const shaftStart = [t.postX, t.postY, t.edgeZ];
    const shaftLen = (t.keyStyle === 'clover' ? 11.0 : (t.keyStyle === 'sharp' ? 6.4 : 8.2)) * sc;
    const shaftEnd = [
      t.edgeX + t.dirX * shaftLen,
      t.edgeY + t.dirY * shaftLen,
      t.edgeZ
    ];
    mw.pushCylinderAxis(shaftStart, [t.edgeX, t.edgeY, t.edgeZ], 2.2 * sc, 10, hwCol, 4);
    mw.pushCylinderAxis([t.edgeX, t.edgeY, t.edgeZ], shaftEnd, 1.35 * sc, 8, hwCol, 4);

    // Motylek klucza zorientowany dokładnie prostopadle do osi trzpienia (układ równoległy do krawędzi)
    const nLen = Math.hypot(t.dirX, t.dirY) || 1;
    const ux = t.dirX / nLen;
    const uy = t.dirY / nLen;
    const tx = -uy;
    const ty = ux;
    const btnPos = [
      shaftEnd[0] + ux * 2.5 * sc,
      shaftEnd[1] + uy * 2.5 * sc,
      t.edgeZ
    ];
    const btnTan = (t.keyStyle === 'clover' ? 7.4 : (t.keyStyle === 'tulip' ? 5.8 : 5.0)) * sc;
    const btnAx = (t.keyStyle === 'clover' ? 5.2 : (t.keyStyle === 'sharp' ? 2.9 : 3.6)) * sc;
    const btnPts = [];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      let rTan = btnTan;
      let rAx = btnAx;
      if (t.keyStyle === 'clover') {
        const lobe = 1 + 0.16 * Math.cos(4 * a);
        rTan *= lobe;
        rAx *= lobe;
      } else if (t.keyStyle === 'tulip') {
        rTan *= (1 + 0.16 * Math.cos(2 * a));
      }
      const lx = rTan * Math.cos(a);
      const ly = rAx * Math.sin(a);
      btnPts.push([
        btnPos[0] + tx * lx + ux * ly,
        btnPos[1] + ty * lx + uy * ly
      ]);
    }
    mw.pushExtrudedPoly(btnPts, btnPos[2] - 1.9 * sc, btnPos[2] + 1.9 * sc, 0.65 * sc, keyCol, keyCol, keyMat, keyMat);
  }
  return tuners;
}

/** Odcinek struny za siodełkiem: siodełko -> (belka) -> kołek, z trzema zwojami wokół kołka. */
function pushHeadString(mw, model, t, rPost, nStr, retainer) {
  const s = t.stringIdx;
  const u = s / Math.max(1, nStr - 1);
  const r = lerp(model.id === 'bass' ? 1.05 : 0.58, model.id === 'bass' ? 0.6 : 0.2, u);
  const wound = s < Math.ceil(nStr / 2);
  const col = wound ? (model.id === 'acoustic' ? [0.72, 0.52, 0.30] : [0.62, 0.60, 0.57]) : [0.82, 0.83, 0.86];
  const y0 = getStringYMm(model, 0, s, nStr);
  const z0 = getStringRestZ(model, 0, y0, nStr);
  const wrapR = rPost * 0.92 + r;
  const zWrap = t.postZ + 5.6;
  const path = [[0, y0, z0]];
  if (retainer) {
    const yr = lerp(y0, t.postY, (model.headOffsetMm + 10) / Math.abs(t.postX));
    path.push([-model.headOffsetMm + 1.5, lerp(y0, t.postY, 0.02), z0 - 0.1], [retainer.x + 1.6, yr, retainer.z], [retainer.x - 1.6, yr, retainer.z]);
  } else {
    path.push([-4.0, lerp(y0, t.postY, 0.03), z0 - 0.5]);
  }
  // Styczna do kołka od strony osi gryfu (tak nawija się strunę w układzie 6-w-rzędzie)
  const from = path[path.length - 1];
  const side = t.dirY > 0 ? -1 : 1;
  const base = Math.atan2(from[1] - t.postY, from[0] - t.postX);
  const dist = Math.hypot(from[0] - t.postX, from[1] - t.postY);
  const a0 = base + side * Math.acos(Math.min(1, wrapR / dist));
  const turns = 3;
  const steps = turns * 14;
  const pitch = Math.min(1.3, r * 2.05);
  for (let k = 0; k <= steps; k++) {
    const a = a0 + side * (k / steps) * turns * Math.PI * 2;
    path.push([t.postX + wrapR * Math.cos(a), t.postY + wrapR * Math.sin(a), zWrap - (k / steps) * pitch * turns]);
  }
  mw.pushTube(path, r, 7, col, 4);
}

const meshCache = new Map();

export function buildGuitarMesh(modelId = 'superstrat', nStr = 6) {
  const model = getGuitarModel(modelId);
  const strCount = Math.max(4, Math.min(8, Number(nStr) || 6));
  const cacheKey = `${model.id}:${strCount}`;
  if (meshCache.has(cacheKey)) {
    return meshCache.get(cacheKey);
  }

  const contours = getModelContours(model, strCount);
  const mw = new MeshWriter();

  if (model.bodyStyle === 'dreadnought') {
    buildDreadnoughtBody(mw, model, contours, model.colors.bodyTop, model.colors.bodySide, model.colors.binding);
  } else {
    const isRgBody = (model.bodyStyle === 'doublecut');
    const bodyPts = ensureCCW(samplePathCmds(contours.bodyCmds, isRgBody ? 7 : 18));
    const isSinglecut = (model.bodyStyle === 'singlecut');
    const bodyTopBaseZ = isSinglecut ? LES_PAUL_TOP_Z : (model.bodyTopZ || 0);
    const archDome = (isSinglecut && model.archtopDomeMm > 0)
      ? (x, y) => getLesPaulTopZ(model, contours, x, y) - bodyTopBaseZ
      : null;

    mw.pushExtrudedPoly(
      bodyPts,
      bodyTopBaseZ - model.bodyThicknessMm,
      bodyTopBaseZ,
      model.bevelMm || 4.0,
      model.colors.bodyTop,
      model.colors.bodySide,
      0,
      model.id === 'lespaul' ? 3 : 0,
      null,
      archDome,
      isRgBody ? {
        roundBack: model.roundBack,
        steps: 8,
        holes: getSuperstratLayout(model, contours, strCount).holes,
        ...getRgContouring(model, contours.bridgeX, strCount)
      } : {
        roundBack: true,
        insetFn: (x, y) => (x > contours.joinX + 60 ? 1 : smooth01((Math.abs(y) - getNeckHalfW(model, x, strCount) - 1) / 12)) * model.bevelMm + 0.05,
        dropFn: (x, y) => (x > contours.joinX + 60 ? 1 : smooth01((Math.abs(y) - getNeckHalfW(model, x, strCount) - 1) / 12)) * model.bevelMm * 0.6 + 0.02,
        backInsetFn: () => model.bevelMm,
        backDropFn: () => model.bevelMm * 0.8
      }
    );

    // Kremowy binding wokół rantu korpusu Les Paul (lekko wysunięty o 0.15 mm bez Z-fightingu)
    if (model.hasBinding && isSinglecut) {
      const bindZTop = bodyTopBaseZ - (model.bevelMm || 4.0) * 0.45;
      const bindZBot = bindZTop - 3.6;
      for (let i = 0; i < bodyPts.length; i++) {
        const ni = (i + 1) % bodyPts.length;
        const p0 = bodyPts[i];
        const p1 = bodyPts[ni];
        const ex = p1[0] - p0[0];
        const ey = p1[1] - p0[1];
        const elen = Math.hypot(ex, ey) || 1;
        const ox = (ey / elen) * 0.15;
        const oy = (-ex / elen) * 0.15;
        mw.pushFlatTri([p0[0] + ox, p0[1] + oy, bindZTop], [p0[0] + ox, p0[1] + oy, bindZBot], [p1[0] + ox, p1[1] + oy, bindZBot], model.colors.binding, 6);
        mw.pushFlatTri([p0[0] + ox, p0[1] + oy, bindZTop], [p1[0] + ox, p1[1] + oy, bindZBot], [p1[0] + ox, p1[1] + oy, bindZTop], model.colors.binding, 6);
      }
    }
  }

  buildHardware(mw, model, contours, strCount);
  buildNeckAndFretboard(mw, model, strCount);
  const tunerLayout = buildHeadstockAndTuners(mw, model, contours, strCount);

  const vertices = new Float32Array(mw.data);
  const result = {
    vertices,
    vertexCount: vertices.length / VERTEX_STRIDE,
    model,
    nStr: strCount,
    scaleLenMm: model.scaleLenMm,
    joinX: contours.joinX,
    bridgeX: contours.bridgeX,
    tunerLayout,
    contours
  };
  meshCache.set(cacheKey, result);
  return result;
}
