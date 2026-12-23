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
  FRETBOARD_END_CORNER_R,
  SHARKTOOTH_OUTLINE_UV,
  SHARKTOOTH_SOLID_UV,
  computeTunerLayout,
  fretToPhysicalMm,
  getFretboardEndX,
  getFretboardPlanHalfW,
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
/** Średnica okrągłej kropki znacznika na boku gryfu (mm). */
export const SIDE_MARKER_MM = 1.4;
/** Szerokość sfazowanej (zrolowanej) krawędzi podstrunnicy. */
const BOARD_ROLL_MM = 0.9;

/** Przekrój boku i zrolowanej krawędzi podstrunnicy: [odległość od zewnątrz, z, składowa normalnej outward, nz]. */
function boardProfileAt(model, x, y, nx, ny, bindW, nStr) {
  const dIn = bindW;
  const xIn = x - nx * dIn;
  const yIn = y - ny * dIn;
  const zIn = getFretboardSurfaceZ(model, xIn, yIn, nStr);
  const drop = BOARD_ROLL_MM / Math.tan(FRET_BEVEL_DEG * DEG);
  const nbO = Math.cos(FRET_BEVEL_DEG * DEG);
  const nbZ = Math.sin(FRET_BEVEL_DEG * DEG);
  const n1 = norm3([nbO + 1, nbZ, 0]);
  const n2 = norm3([nbO, nbZ + 1, 0]);
  const rows = [
    [0, 0, 1, 0],
    [0, zIn - drop - 0.25, 1, 0],
    [0.10, zIn - drop + 0.12, n1[0], n1[1]],
    [BOARD_ROLL_MM - 0.18, zIn - 0.24, n2[0], n2[1]],
    [BOARD_ROLL_MM + 0.12, zIn, 0, 1]
  ];
  if (model.hasBinding) {
    const px = x - nx * dIn;
    const py = y - ny * dIn;
    const dz = (getFretboardSurfaceZ(model, px - nx * 0.2, py - ny * 0.2, nStr) -
                getFretboardSurfaceZ(model, px + nx * 0.2, py + ny * 0.2, nStr)) / 0.4;
    const nInner = norm3([-dz, 1, 0]);
    rows.push([dIn, zIn, nInner[0], nInner[1]]);
  }
  return rows;
}

function buildNeckAndFretboard(mw, model, nStr) {
  const scaleLenMm = model.scaleLenMm;
  const xEnd = getFretboardEndX(model);
  const rEnd = FRETBOARD_END_CORNER_R;
  const xArc = xEnd - rEnd;
  const hwArc = getNeckHalfW(model, xArc, nStr);
  const yRear = Math.max(2, hwArc - rEnd);
  const bindW = model.hasBinding ? 1.6 : BOARD_ROLL_MM + 0.12;
  const rIn = Math.max(0.2, rEnd - bindW);
  const xWoodEnd = xArc + rIn;
  const segsY = 12;
  const arcSegs = 8;
  const { boardA: colA, boardB: colB, binding: colBind } = model.colors;
  const crownN = (y) => norm3([0, y / model.fbRadiusMm, 1]);
  const xToFretFloat = (x) => (x < scaleLenMm ? -12 * Math.log2(Math.max(1e-4, 1 - x / scaleLenMm)) : 26);

  // 1. Drewno podstrunnicy (matId = 1): prosta część do xArc + zaokrąglone narożniki do xWoodEnd
  const straightXs = [];
  for (let f = 0; f <= 24; f += 0.5) {
    const fx = fretToPhysicalMm(f, scaleLenMm);
    if (fx < xArc - 0.15) straightXs.push(fx);
  }
  straightXs.push(xArc);

  const woodStations = straightXs.map(x => ({
    x,
    hw: getNeckHalfW(model, x, nStr) - bindW
  }));
  for (let k = 1; k <= arcSegs; k++) {
    const a = (k / arcSegs) * Math.PI * 0.5;
    woodStations.push({
      x: xArc + rIn * Math.sin(a),
      hw: yRear + rIn * Math.cos(a)
    });
  }

  for (let ix = 0; ix < woodStations.length - 1; ix++) {
    const s0 = woodStations[ix];
    const s1 = woodStations[ix + 1];
    const f0x = xToFretFloat(s0.x);
    const f1x = xToFretFloat(s1.x);
    for (let iy = 0; iy < segsY; iy++) {
      const f0 = -1 + (2 * iy) / segsY;
      const f1 = -1 + (2 * (iy + 1)) / segsY;
      const at = (st, f) => [st.x, st.hw * f, getFretboardSurfaceZ(model, st.x, st.hw * f, nStr)];
      const [p00, p10, p11, p01] = [at(s0, f0), at(s1, f0), at(s1, f1), at(s0, f1)];
      const tShade = 0.5 + 0.5 * ((iy + 0.5) / segsY);
      const c = [0, 1, 2].map(i => lerp(colB[i], colA[i], tShade));
      mw.pushTri(p00, p10, p11, crownN(p00[1]), crownN(p10[1]), crownN(p11[1]), [f0x, f0], [f1x, f0], [f1x, f1], c, 1);
      mw.pushTri(p00, p11, p01, crownN(p00[1]), crownN(p11[1]), crownN(p01[1]), [f0x, f0], [f1x, f1], [f0x, f1], c, 1);
    }
  }

  // Ciągły U-kształtny pasek zrolowanego rantu/bindingu (strona wiolinowa -> łuk -> koniec -> łuk -> basowa)
  const edgeCol = model.hasBinding ? colBind : colB;
  const edgeMat = model.hasBinding ? 6 : 1;
  const uPath = [];
  for (let i = 0; i < straightXs.length; i++) {
    const x = straightXs[i];
    uPath.push([x, -getNeckHalfW(model, x, nStr), 0, -1]);
  }
  for (let k = 1; k <= arcSegs; k++) {
    const a = (k / arcSegs) * Math.PI * 0.5;
    uPath.push([xArc + rEnd * Math.sin(a), -(yRear + rEnd * Math.cos(a)), Math.sin(a), -Math.cos(a)]);
  }
  for (let iy = 1; iy < segsY; iy++) {
    const f = -1 + (2 * iy) / segsY;
    uPath.push([xEnd, yRear * f, 1, 0]);
  }
  for (let k = arcSegs; k >= 0; k--) {
    const a = (k / arcSegs) * Math.PI * 0.5;
    uPath.push([xArc + rEnd * Math.sin(a), yRear + rEnd * Math.cos(a), Math.sin(a), Math.cos(a)]);
  }
  for (let i = straightXs.length - 2; i >= 0; i--) {
    const x = straightXs[i];
    uPath.push([x, getNeckHalfW(model, x, nStr), 0, 1]);
  }

  const profiles = uPath.map(([px, py, nx, ny]) => {
    const prof = boardProfileAt(model, px, py, nx, ny, bindW, nStr);
    const fu = xToFretFloat(px);
    return prof.map(([d, z, nOut, nZ]) => ({
      p: [px - nx * d, py - ny * d, z],
      n: norm3([nx * nOut, ny * nOut, nZ]),
      uv: [fu, 0]
    }));
  });
  for (let i = 0; i < profiles.length - 1; i++) {
    const r0 = profiles[i];
    const r1 = profiles[i + 1];
    for (let j = 0; j < r0.length - 1; j++) {
      mw.pushTri(r0[j].p, r1[j].p, r1[j + 1].p, r0[j].n, r1[j].n, r1[j + 1].n, r0[j].uv, r1[j].uv, r1[j + 1].uv, edgeCol, edgeMat);
      mw.pushTri(r0[j].p, r1[j + 1].p, r0[j + 1].p, r0[j].n, r1[j + 1].n, r0[j + 1].n, r0[j].uv, r1[j + 1].uv, r0[j + 1].uv, edgeCol, edgeMat);
    }
  }
  // Upewnienie się, że koniec podstrunnicy nie zostawia szwu z xWoodEnd przy non-binding
  void xWoodEnd;

  // 2. Boczne znaczniki progów: małe okrągłe kropki wpuszczone w bok podstrunnicy od strony gracza (12 i 24 podwójne)
  const INLAY_FRETS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];
  const markCol = model.hasBinding ? [0.05, 0.05, 0.055] : [0.92, 0.90, 0.84];
  const markMat = model.hasBinding ? 6 : 5;
  const rMark = SIDE_MARKER_MM * 0.5;
  const segsDot = 16;
  const nSide = [0, 1, 0];
  const zMark = boardProfileAt(model, 0, getNeckHalfW(model, 0, nStr), 0, 1, bindW, nStr)[1][1] * 0.5;
  for (const f of INLAY_FRETS) {
    const mid = fretToPhysicalMm(f - 0.5, scaleLenMm);
    for (const mx of (f % 12 === 0 ? [mid - 2.2, mid + 2.2] : [mid])) {
      const at = (dx, dz) => [mx + dx, getNeckHalfW(model, mx + dx, nStr) + 0.04, zMark + dz];
      const center = at(0, 0);
      for (let k = 0; k < segsDot; k++) {
        const a0 = (k / segsDot) * Math.PI * 2;
        const a1 = ((k + 1) / segsDot) * Math.PI * 2;
        const p0 = at(rMark * Math.cos(a0), rMark * Math.sin(a0));
        const p1 = at(rMark * Math.cos(a1), rMark * Math.sin(a1));
        mw.pushTri(center, p1, p0, nSide, nSide, nSide, [0.5, 0.5], [0, 0], [1, 0], markCol, markMat);
      }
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
  const xEnd = getFretboardEndX(model);
  const xArcEnd = xEnd - FRETBOARD_END_CORNER_R;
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
  if (!isAcoustic) {
    for (let k = 0; k <= 4; k++) {
      stations.push(lerp(xEnd, xArcEnd, k / 4));
    }
  }
  const fine = [contours.joinX - 50, contours.joinX + 20];
  for (let x = isAcoustic ? xHeel : xArcEnd - 3; x > 0.5; x -= (x > fine[0] && x < fine[1] ? 3 : 14)) stations.push(x);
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
    let [lo, hi] = x >= 0
      ? (() => {
          const hw = (!isAcoustic && x > xArcEnd)
            ? Math.max(2, getFretboardPlanHalfW(model, x, nStr) - 0.06)
            : getNeckHalfW(model, x, nStr);
          return [-hw, hw];
        })()
      : headSpanAt(pts, x);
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
    const rPost = (rg ? 2.95 : 2.4) * sc;
    if (rg) {
      // Klucz Ibanez RG / Gotoh SG381 1:1 osadzony w prawoskrętnym układzie pochylonej główki (12°):
      //   +u = wzdłuż krawędzi ku siodełku, +v = na zewnątrz krawędzi basowej, +w = front główki
      const tilt = (model.headTiltDeg || 12) * DEG;
      const wHead = [-Math.sin(tilt), 0, Math.cos(tilt)];
      const outVec = norm3([t.dirX, t.dirY, t.dirX * Math.tan(tilt)]);
      const alongVec = norm3(cross3(outVec, wHead));
      const dEdge = (t.edgeX - t.postX) * outVec[0] + (t.edgeY - t.postY) * outVec[1];
      const hwBright = hwCol.map(v => Math.min(1, v * 1.20));
      const hwDark = hwCol.map(v => v * 0.76);

      mw.withTransform({ o: [t.postX, t.postY, t.postZ], u: alongVec, v: outVec, w: wHead }, () => {
        // 1. Front główki: podkładka, 6-kątna nakrętka 10 mm, tuleja i klepsydrowy kołek Ø6 mm z otworem
        mw.pushRevolve(0, 0, [[6.35 * sc, -0.15], [6.35 * sc, 0.65], [5.85 * sc, 0.72], [0, 0.72]], 28, hwBright, 4);
        mw.pushCylinderZ(0, 0, 0.65, 2.55, 5.55 * sc, 5.55 * sc, 6, hwCol, 4);
        mw.pushCylinderZ(0, 0, 2.55, 2.90, 5.55 * sc, 4.65 * sc, 6, hwBright, 4);
        mw.pushRevolve(0, 0, [[3.70 * sc, 2.80], [3.70 * sc, 3.40], [3.40 * sc, 3.55], [0, 3.55]], 24, hwDark, 4);
        mw.pushRevolve(0, 0, [
          [2.95 * sc, 3.40], [2.95 * sc, 4.20], [2.38 * sc, 5.20], [2.38 * sc, 6.80],
          [2.85 * sc, 7.60], [2.85 * sc, 9.60], [2.35 * sc, 10.20], [0, 10.25]
        ], 24, hwBright, 4);
        mw.withTransform({ o: [0, 0, 7.8], u: [1, 0, 0], v: [0, 0, -1], w: [0, 1, 0] }, () => {
          mw.pushCylinderZ(0, 0, -2.92 * sc, 2.92 * sc, 0.85 * sc, 0.85 * sc, 12, [0.015, 0.015, 0.018], 7);
        });

        // 2. Tył główki: kompaktowa obudowa przekładni U-stadium (okrągły bęben + krótki prosty nos
        //    tuż przy krawędzi główki) oraz koncentryczny okrągły dekielek z tyłu puszki (wg zdj. ref.)
        const wWoodBack = -13.10;
        const wHousingBot = wWoodBack - 7.20 * sc;
        const rDrum = 6.75 * sc;
        const vFront = Math.max(7.9 * sc, dEdge - 1.15 * sc);
        const rFrontC = 1.55 * sc;
        const uStadium = [];
        for (let k = 0; k <= 16; k++) {
          const a = Math.PI + (k / 16) * Math.PI;
          uStadium.push([rDrum * Math.cos(a), rDrum * Math.sin(a)]);
        }
        for (let k = 0; k <= 5; k++) {
          const a = (k / 5) * Math.PI * 0.5;
          uStadium.push([(rDrum - rFrontC) + rFrontC * Math.cos(a), (vFront - rFrontC) + rFrontC * Math.sin(a)]);
        }
        for (let k = 0; k <= 5; k++) {
          const a = Math.PI * 0.5 + (k / 5) * Math.PI * 0.5;
          uStadium.push([(-rDrum + rFrontC) + rFrontC * Math.cos(a), (vFront - rFrontC) + rFrontC * Math.sin(a)]);
        }
        mw.pushExtrudedPoly(
          uStadium, wHousingBot, wWoodBack, 0.82 * sc, hwCol, hwCol, 4, 4, null, null,
          { roundBack: true, drop: 0.76 * sc, steps: 3 }
        );

        // Okrągły pierścień bębna + lekko wpuszczony satynowy dekielek na tyle obudowy (-w)
        mw.withTransform({ o: [0, 0, wHousingBot + 0.05 * sc], u: [1, 0, 0], v: [0, -1, 0], w: [0, 0, -1] }, () => {
          mw.pushRevolve(0, 0, [
            [6.32 * sc, 0.0],
            [6.06 * sc, 0.48 * sc],
            [5.26 * sc, 0.54 * sc],
            [5.08 * sc, 0.20 * sc]
          ], 32, hwBright, 4);
          mw.pushRevolve(0, 0, [
            [5.08 * sc, 0.20 * sc],
            [0.0, 0.20 * sc]
          ], 32, [0.062, 0.064, 0.074], 6);
        });

        // 3. Kroplowe ucho montażowe skierowane pod kątem 45° do wnętrza główki i w stronę siodełka (+u, -v)
        const uLug = 6.30 * sc;
        const vLug = -6.30 * sc;
        const lugDist = Math.hypot(uLug, vLug);
        const rBase = 4.65 * sc;
        const rTip = 2.45 * sc;
        const th0 = Math.atan2(vLug, uLug);
        const alpha = Math.acos(Math.max(-0.95, Math.min(0.95, (rBase - rTip) / lugDist)));
        const lugPoly = [];
        for (let k = 0; k <= 10; k++) {
          const a = (th0 - alpha) + (k / 10) * (2 * alpha);
          lugPoly.push([uLug + rTip * Math.cos(a), vLug + rTip * Math.sin(a)]);
        }
        for (let k = 0; k <= 10; k++) {
          const a = (th0 + alpha) + (k / 10) * (2 * Math.PI - 2 * alpha);
          lugPoly.push([rBase * Math.cos(a), rBase * Math.sin(a)]);
        }
        const wLugBot = wWoodBack - 1.70 * sc;
        mw.pushExtrudedPoly(
          lugPoly, wLugBot, wWoodBack, 0.34 * sc, hwCol, hwCol, 4, 4, null, null,
          { roundBack: true, drop: 0.28 * sc, steps: 2 }
        );
        mw.withTransform({ o: [uLug, vLug, wLugBot], u: [1, 0, 0], v: [0, -1, 0], w: [0, 0, -1] }, () => {
          mw.pushRevolve(0, 0, [[1.80 * sc, -0.04], [1.80 * sc, 0.16 * sc], [0, 0.16 * sc]], 18, hwDark, 4);
          mw.pushScrew(0, 0, 0.14 * sc, 1.40 * sc, 0.85 * sc, hwBright, 4, { drive: 'cross' });
        });

        // 4. Smukły trzpień ślimaka: krótki kołnierz obudowy, jasny pierścień oporowy, cylindryczny wałek i stożkowa szyjka
        const wShaft = wWoodBack - 3.65 * sc;
        mw.withTransform({ o: [0, vFront, wShaft], u: [1, 0, 0], v: [0, 0, -1], w: [0, 1, 0] }, () => {
          mw.pushRevolve(0, 0, [
            [3.32 * sc, -0.30 * sc],
            [3.32 * sc, 0.52 * sc],
            [3.02 * sc, 0.72 * sc],
            [1.96 * sc, 0.72 * sc]
          ], 24, hwDark, 4);
          // Jasny srebrno-biały pierścień podkładki oporowej przy wyjściu z obudowy
          mw.pushRevolve(0, 0, [
            [1.96 * sc, 0.72 * sc],
            [2.86 * sc, 0.76 * sc],
            [2.86 * sc, 1.32 * sc],
            [1.96 * sc, 1.36 * sc]
          ], 24, [0.82, 0.84, 0.88], 6);
          // Smukły cylindryczny wałek trzpienia
          mw.pushRevolve(0, 0, [
            [1.96 * sc, 1.36 * sc],
            [1.96 * sc, 6.85 * sc]
          ], 24, hwBright, 4);
          // Rozszerzająca się stożkowa szyjka + cienki jasny pierścień u nasady główki klucza
          mw.pushRevolve(0, 0, [
            [1.96 * sc, 6.85 * sc],
            [2.38 * sc, 7.65 * sc],
            [3.02 * sc, 8.52 * sc]
          ], 24, hwCol, 4);
          mw.pushRevolve(0, 0, [
            [3.02 * sc, 8.52 * sc],
            [3.14 * sc, 8.58 * sc],
            [3.14 * sc, 8.78 * sc],
            [2.60 * sc, 8.88 * sc]
          ], 24, [0.56, 0.58, 0.64], 4);
        });

        // 5. Główka klucza Ibanez / Gotoh SG381 (17.8 × 10.20 mm): płaskie szerokie lica z zaokrąglonym
        //    rantem, ukośne dolne policzki ~40°, pełne zaokrąglone górne narożniki i łagodny łuk szczytu
        const outBtn0 = vFront + 8.74 * sc;
        const btn2D = ensureCCW(samplePathCmds([
          ['M', -2.85 * sc, outBtn0],
          ['L', 2.85 * sc, outBtn0],
          ['Q', 3.30 * sc, outBtn0, 3.72 * sc, outBtn0 + 0.35 * sc],
          ['L', 8.25 * sc, outBtn0 + 4.05 * sc],
          ['C', 8.78 * sc, outBtn0 + 4.48 * sc, 8.92 * sc, outBtn0 + 5.25 * sc, 8.90 * sc, outBtn0 + 6.20 * sc],
          ['C', 8.88 * sc, outBtn0 + 7.35 * sc, 8.68 * sc, outBtn0 + 8.25 * sc, 8.05 * sc, outBtn0 + 8.95 * sc],
          ['C', 7.35 * sc, outBtn0 + 9.72 * sc, 4.40 * sc, outBtn0 + 10.20 * sc, 0.0, outBtn0 + 10.20 * sc],
          ['C', -4.40 * sc, outBtn0 + 10.20 * sc, -7.35 * sc, outBtn0 + 9.72 * sc, -8.05 * sc, outBtn0 + 8.95 * sc],
          ['C', -8.68 * sc, outBtn0 + 8.25 * sc, -8.88 * sc, outBtn0 + 7.35 * sc, -8.90 * sc, outBtn0 + 6.20 * sc],
          ['C', -8.92 * sc, outBtn0 + 5.25 * sc, -8.78 * sc, outBtn0 + 4.48 * sc, -8.25 * sc, outBtn0 + 4.05 * sc],
          ['L', -3.72 * sc, outBtn0 + 0.35 * sc],
          ['Q', -3.30 * sc, outBtn0, -2.85 * sc, outBtn0],
          ['Z']
        ], 7));

        const cU = 0.0;
        const cV = outBtn0 + 5.30 * sc;
        const nB = btn2D.length;
        const nrm2D = btn2D.map((_, i) => {
          const prev = btn2D[(i - 1 + nB) % nB];
          const next = btn2D[(i + 1) % nB];
          const du = next[0] - prev[0];
          const dv = next[1] - prev[1];
          const l = Math.hypot(du, dv) || 1;
          return [dv / l, -du / l];
        });

        const invU2 = 1 / ((9.00 * sc) * (9.00 * sc));
        const invV2 = 1 / ((5.50 * sc) * (5.50 * sc));
        const halfThick = (u, v) => {
          const dv = v - cV;
          return Math.max(0.85 * sc, (2.06 - 0.24 * sc * sc * u * u * invU2 - 0.14 * sc * sc * dv * dv * invV2) * sc);
        };
        const faceNrm = (u, v, sg) => {
          const dwDu = -2 * 0.24 * (sc ** 3) * u * invU2;
          const dwDv = -2 * 0.14 * (sc ** 3) * (v - cV) * invV2;
          return norm3([-sg * dwDu, -sg * dwDv, sg]);
        };

        const sEdge = 0.89;
        const rings = [];
        for (const s of [0.30, 0.62]) {
          rings.push(btn2D.map(([pu, pv]) => {
            const uu = lerp(cU, pu, s);
            const vv = lerp(cV, pv, s);
            return { p: [uu, vv, wShaft + halfThick(uu, vv)], n: faceNrm(uu, vv, 1) };
          }));
        }
        const rimStepsB = 6;
        for (let k = 0; k <= rimStepsB; k++) {
          const phi = (0.5 - k / rimStepsB) * Math.PI;
          const cp = Math.cos(phi);
          const sp = Math.sin(phi);
          const tRad = lerp(sEdge, 1.0, cp);
          rings.push(btn2D.map(([pu, pv], i) => {
            const uu = lerp(cU, pu, tRad);
            const vv = lerp(cV, pv, tRad);
            const uIn = lerp(cU, pu, sEdge);
            const vIn = lerp(cV, pv, sEdge);
            const hEdge = halfThick(uIn, vIn);
            const fn = faceNrm(uIn, vIn, sp >= 0 ? 1 : -1);
            const en = nrm2D[i];
            const n = k === 0 ? fn : (k === rimStepsB ? fn : norm3([
              en[0] * cp * 1.15 + fn[0] * Math.abs(sp) * 0.35,
              en[1] * cp * 1.15 + fn[1] * Math.abs(sp) * 0.35,
              sp
            ]));
            return { p: [uu, vv, wShaft + sp * hEdge], n };
          }));
        }
        for (const s of [0.62, 0.30]) {
          rings.push(btn2D.map(([pu, pv]) => {
            const uu = lerp(cU, pu, s);
            const vv = lerp(cV, pv, s);
            return { p: [uu, vv, wShaft - halfThick(uu, vv)], n: faceNrm(uu, vv, -1) };
          }));
        }

        const polePos = [cU, cV, wShaft + halfThick(cU, cV)];
        const poleNeg = [cU, cV, wShaft - halfThick(cU, cV)];
        const nPos = [0, 0, 1];
        const nNeg = [0, 0, -1];
        const firstRing = rings[0];
        const lastRing = rings[rings.length - 1];
        for (let i = 0; i < nB; i++) {
          const ni = (i + 1) % nB;
          mw.pushTri(polePos, firstRing[i].p, firstRing[ni].p, nPos, firstRing[i].n, firstRing[ni].n, [0.5, 0.5], [0, 0], [1, 0], keyCol, keyMat);
          mw.pushTri(poleNeg, lastRing[ni].p, lastRing[i].p, nNeg, lastRing[ni].n, lastRing[i].n, [0.5, 0.5], [0, 0], [1, 0], keyCol, keyMat);
        }
        for (let r = 0; r < rings.length - 1; r++) {
          const rA = rings[r];
          const rB = rings[r + 1];
          for (let i = 0; i < nB; i++) {
            const ni = (i + 1) % nB;
            mw.pushTri(rA[i].p, rB[i].p, rB[ni].p, rA[i].n, rB[i].n, rB[ni].n, [0, 0], [0, 1], [1, 1], keyCol, keyMat);
            mw.pushTri(rA[i].p, rB[ni].p, rA[ni].p, rA[i].n, rB[ni].n, rA[ni].n, [0, 0], [1, 1], [1, 0], keyCol, keyMat);
          }
        }
      });

      pushHeadString(mw, model, t, rPost, nStr, retainer);
      continue;
    }

    // Podkładka, nakrętka i kołek nawijający z przewężeniem na zwoje i zaokrągloną główką
    mw.pushCylinderZ(t.postX, t.postY, t.postZ - 0.4, t.postZ + 0.9, 5.4 * sc, 5.1 * sc, 28, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 0.9, t.postZ + 2.3, 4.3 * sc, 3.9 * sc, 6, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 2.2, t.postZ + 6.4, rPost, rPost * 0.86, 20, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 6.4, t.postZ + 8.6, rPost * 0.86, rPost, 20, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 8.6, t.postZ + 9.4, rPost, rPost * 0.6, 20, hwCol, 4);
    pushHeadString(mw, model, t, rPost, nStr, retainer);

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
    path.push([-model.headOffsetMm, lerp(y0, t.postY, 0.02), z0 - 0.55], [retainer.x + 1.6, yr, retainer.z], [retainer.x - 1.6, yr, retainer.z]);
  } else {
    path.push([-4.0, lerp(y0, t.postY, 0.03), z0 - 0.5]);
  }
  const turns = 3;
  const steps = turns * 14;
  const pitch = Math.min(1.3, r * 2.05);
  if (t.keyStyle === 'rg') {
    // Zwoje dokładnie wokół osi pochylonego o 12° kołka Gotoh SG381
    const tilt = (model.headTiltDeg || 12) * DEG;
    const uPost = [Math.cos(tilt), 0, Math.sin(tilt)];
    const vPost = [0, 1, 0];
    const wHead = [-Math.sin(tilt), 0, Math.cos(tilt)];
    const rgWrapR = rPost * 0.84 + r;
    const wBase = 5.8;
    const from = path[path.length - 1];
    const rel = [from[0] - t.postX, from[1] - t.postY, from[2] - t.postZ];
    const fu = dot3(rel, uPost);
    const fv = dot3(rel, vPost);
    const side = t.dirY > 0 ? -1 : 1;
    const base = Math.atan2(fv, fu);
    const dist = Math.hypot(fu, fv);
    const a0 = base + side * Math.acos(Math.min(1, rgWrapR / Math.max(rgWrapR, dist)));
    for (let k = 0; k <= steps; k++) {
      const a = a0 + side * (k / steps) * turns * Math.PI * 2;
      const wOff = wBase - (k / steps) * pitch * (turns - 1) * 0.65;
      path.push([
        t.postX + uPost[0] * rgWrapR * Math.cos(a) + vPost[0] * rgWrapR * Math.sin(a) + wHead[0] * wOff,
        t.postY + uPost[1] * rgWrapR * Math.cos(a) + vPost[1] * rgWrapR * Math.sin(a) + wHead[1] * wOff,
        t.postZ + uPost[2] * rgWrapR * Math.cos(a) + vPost[2] * rgWrapR * Math.sin(a) + wHead[2] * wOff
      ]);
    }
    mw.pushTube(path, r, 7, col, 4);
    return;
  }
  // Styczna do kołka od strony osi gryfu (tak nawija się strunę w układzie 6-w-rzędzie)
  const from = path[path.length - 1];
  const side = t.dirY > 0 ? -1 : 1;
  const base = Math.atan2(from[1] - t.postY, from[0] - t.postX);
  const dist = Math.hypot(from[0] - t.postX, from[1] - t.postY);
  const a0 = base + side * Math.acos(Math.min(1, wrapR / dist));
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
