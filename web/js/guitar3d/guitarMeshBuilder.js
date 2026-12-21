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
 */

import {
  computeTunerLayout,
  fretToPhysicalMm,
  getFretboardSurfaceZ,
  getGuitarModel,
  getHeadstockZ,
  getModelContours,
  getNeckHalfW,
  getStringYMm
} from './guitarBlueprints.js';

export const VERTEX_STRIDE = 12;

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

function norm3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Buduje wspólną macierz widoku-projekcji (WebGL2 + nakładka 2D):
 * punkt wyjścia (tilt=0) to ukośny widok 3D, a tilt=1 przechodzi do widoku z ręki grającego.
 */
export function buildCameraMatrices({
  camCenterMm = 185,
  tilt = 0.0,
  zoom = 1.0,
  width = 960,
  height = 540,
  tabBottom = 0,
  scaleLenMm = 648
}) {
  const t = Math.max(0, Math.min(1, Number(tilt) || 0));
  const z = Math.max(0.55, Math.min(1.65, Number(zoom) || 1.0));
  const w = Math.max(100, Number(width) || 960);
  const h = Math.max(100, Number(height) || 540);
  const aspect = w / h;

  // Domyślny kąt (tilt=0) to dawne maksimum 3D po skosie (yaw=26°, pitch=30°, roll=38°);
  // suwak Kąt 3D (0 -> 1) pogłębia perspektywę do widoku z ręki grającego (yaw=58°, pitch=56°, roll=72°).
  const yawRad = ((26 + t * 32) * Math.PI) / 180;
  const pitchRad = ((30 + t * 26) * Math.PI) / 180;
  const rollRad = ((38 + t * 34) * Math.PI) / 180;

  const camDist = 475 / z;
  const stageH = Math.max(200, h - tabBottom);
  const focalPx = Math.min(w * 0.58, stageH) * 2.45;
  const f = (2.0 * focalPx) / h;
  const fovYRad = 2.0 * Math.atan(1.0 / f);

  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const dir = [sinY * cosP, sinP, cosY * cosP];

  const target = [camCenterMm, 0, 0];
  const eye = [
    target[0] + camDist * dir[0],
    target[1] + camDist * dir[1],
    target[2] + camDist * dir[2]
  ];
  const fwd = [-dir[0], -dir[1], -dir[2]];
  const r0 = norm3([-fwd[2], 0, fwd[0]]);
  const d0 = cross3(r0, fwd);

  const cosR = Math.cos(rollRad);
  const sinR = Math.sin(rollRad);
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

  void scaleLenMm;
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
    yawRad,
    pitchRad,
    rollRad,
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

// =========================================================
// Próbkowanie krzywych i triangulacja 2D (ear-clipping)
// =========================================================

export function samplePathCmds(cmds, curveSteps = 14) {
  const pts = [];
  let cur = [0, 0];
  let start = [0, 0];

  const pushPt = (x, y) => {
    if (pts.length > 0) {
      const prev = pts[pts.length - 1];
      if (Math.hypot(x - prev[0], y - prev[1]) < 0.08) return;
    }
    pts.push([x, y]);
  };

  for (const cmd of cmds) {
    const op = cmd[0];
    if (op === 'M') {
      cur = [cmd[1], cmd[2]];
      start = [cmd[1], cmd[2]];
      pushPt(cur[0], cur[1]);
    } else if (op === 'L') {
      cur = [cmd[1], cmd[2]];
      pushPt(cur[0], cur[1]);
    } else if (op === 'Q') {
      const [x1, y1, x2, y2] = [cmd[1], cmd[2], cmd[3], cmd[4]];
      for (let i = 1; i <= curveSteps; i++) {
        const t = i / curveSteps;
        const mt = 1 - t;
        pushPt(
          mt * mt * cur[0] + 2 * mt * t * x1 + t * t * x2,
          mt * mt * cur[1] + 2 * mt * t * y1 + t * t * y2
        );
      }
      cur = [x2, y2];
    } else if (op === 'C') {
      const [x1, y1, x2, y2, x3, y3] = [cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]];
      for (let i = 1; i <= curveSteps; i++) {
        const t = i / curveSteps;
        const mt = 1 - t;
        const mt2 = mt * mt;
        const t2 = t * t;
        pushPt(
          mt2 * mt * cur[0] + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3,
          mt2 * mt * cur[1] + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3
        );
      }
      cur = [x3, y3];
    } else if (op === 'Z') {
      if (pts.length > 2) {
        const first = pts[0];
        const last = pts[pts.length - 1];
        if (Math.hypot(last[0] - first[0], last[1] - first[1]) < 0.15) {
          pts.pop();
        }
      }
      cur = [start[0], start[1]];
    }
  }
  return pts;
}

export function signedPolygonArea(pts) {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

export function ensureCCW(pts) {
  const copy = pts.map(p => [p[0], p[1]]);
  if (signedPolygonArea(copy) < 0) copy.reverse();
  return copy;
}

function cross2(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function pointInTriangle2D(p, a, b, c) {
  const c1 = cross2(a, b, p);
  const c2 = cross2(b, c, p);
  const c3 = cross2(c, a, p);
  return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
}

function segmentsIntersect2D(a, b, c, d) {
  const ccw = (p1, p2, p3) => (p3[1] - p1[1]) * (p2[0] - p1[0]) > (p2[1] - p1[1]) * (p3[0] - p1[0]);
  return (ccw(a, c, d) !== ccw(b, c, d)) && (ccw(a, b, c) !== ccw(a, b, d));
}

export function triangulateSimplePoly(rawPts) {
  const pts = ensureCCW(rawPts);
  const n = pts.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];

  const indices = [];
  for (let i = 0; i < n; i++) indices.push(i);
  const tris = [];
  let guard = 0;
  let i = 0;

  while (indices.length > 3 && guard < n * n + 64) {
    guard++;
    const m = indices.length;
    const prevIdx = indices[(i - 1 + m) % m];
    const currIdx = indices[i % m];
    const nextIdx = indices[(i + 1) % m];
    const a = pts[prevIdx];
    const b = pts[currIdx];
    const c = pts[nextIdx];

    const area2 = cross2(a, b, c);
    if (area2 > 1e-6) {
      let hasInside = false;
      for (let k = 0; k < m; k++) {
        const testIdx = indices[k];
        if (testIdx === prevIdx || testIdx === currIdx || testIdx === nextIdx) continue;
        if (pointInTriangle2D(pts[testIdx], a, b, c)) {
          hasInside = true;
          break;
        }
      }
      if (!hasInside) {
        tris.push([prevIdx, currIdx, nextIdx]);
        indices.splice(i % m, 1);
        i = i % indices.length;
        continue;
      }
    }
    i = (i + 1) % indices.length;
  }

  if (indices.length === 3) {
    tris.push([indices[0], indices[1], indices[2]]);
  }
  return tris;
}

/**
 * Trianguluje wielokąt CCW z wyciętym okrągłym otworem (otwór rezonansowy akustyka)
 * za pomocą mostka łączącego widoczną krawędź otworu z zewnętrznym konturem.
 */
export function triangulatePolyWithCircularHole(rawOuterPts, holeCx, holeCy, holeR, holeSegs = 40) {
  const outer = ensureCCW(rawOuterPts);
  const hole = [];
  for (let i = 0; i < holeSegs; i++) {
    // CW w układzie XY (ponieważ otwór jest wewnętrzny dla CCW outer)
    const ang = -(i / holeSegs) * Math.PI * 2;
    hole.push([holeCx + holeR * Math.cos(ang), holeCy + holeR * Math.sin(ang)]);
  }

  const hIdx = 0; // punkt skrajnie prawy (holeCx + holeR, holeCy)
  const hPt = hole[hIdx];

  // Znajdź widoczny wierzchołek zewnętrzny po prawej stronie otworu, żeby mostek nie przeciął krawędzi
  let bestOIdx = -1;
  let bestDist = Infinity;
  for (let oi = 0; oi < outer.length; oi++) {
    const oPt = outer[oi];
    if (oPt[0] <= hPt[0] + 4) continue;
    const d = Math.hypot(oPt[0] - hPt[0], oPt[1] - hPt[1]);
    if (d >= bestDist) continue;
    let blocked = false;
    for (let e = 0; e < outer.length; e++) {
      const e2 = (e + 1) % outer.length;
      if (e === oi || e2 === oi) continue;
      if (segmentsIntersect2D(hPt, oPt, outer[e], outer[e2])) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      for (let e = 0; e < hole.length; e++) {
        const e2 = (e + 1) % hole.length;
        if (e === hIdx || e2 === hIdx) continue;
        if (segmentsIntersect2D(hPt, oPt, hole[e], hole[e2])) {
          blocked = true;
          break;
        }
      }
    }
    if (!blocked) {
      bestDist = d;
      bestOIdx = oi;
    }
  }
  if (bestOIdx === -1) bestOIdx = 0;

  // Złóż połączony prosty wielokąt (z drobnym rozchyleniem mostka ±0.02 mm, żeby ear-clipping miał czyste pole)
  const combined = [];
  for (let i = 0; i <= bestOIdx; i++) {
    combined.push(outer[i]);
  }
  const bridgeEnd = outer[bestOIdx];
  const dirX = bridgeEnd[0] - hPt[0];
  const dirY = bridgeEnd[1] - hPt[1];
  const len = Math.hypot(dirX, dirY) || 1;
  const px = (-dirY / len) * 0.02;
  const py = (dirX / len) * 0.02;

  for (let i = 0; i < hole.length; i++) {
    const pt = hole[(hIdx + i) % hole.length];
    if (i === 0) combined.push([pt[0] - px, pt[1] - py]);
    else combined.push(pt);
  }
  combined.push([hPt[0] + px, hPt[1] + py]);
  combined.push([bridgeEnd[0] + px, bridgeEnd[1] + py]);
  for (let i = bestOIdx + 1; i < outer.length; i++) {
    combined.push(outer[i]);
  }

  // Zachowujemy dokładną kolejność (combined ma już gwarantowaną orientację CCW)
  const n = combined.length;
  const indices = [];
  for (let i = 0; i < n; i++) indices.push(i);
  const tris = [];
  let guard = 0;
  let i = 0;
  while (indices.length > 3 && guard < n * n + 120) {
    guard++;
    const m = indices.length;
    const prevIdx = indices[(i - 1 + m) % m];
    const currIdx = indices[i % m];
    const nextIdx = indices[(i + 1) % m];
    const a = combined[prevIdx];
    const b = combined[currIdx];
    const c = combined[nextIdx];
    if (cross2(a, b, c) > 1e-6) {
      let hasInside = false;
      for (let k = 0; k < m; k++) {
        const tIdx = indices[k];
        if (tIdx === prevIdx || tIdx === currIdx || tIdx === nextIdx) continue;
        if (pointInTriangle2D(combined[tIdx], a, b, c)) {
          hasInside = true;
          break;
        }
      }
      if (!hasInside) {
        tris.push([prevIdx, currIdx, nextIdx]);
        indices.splice(i % m, 1);
        i = i % indices.length;
        continue;
      }
    }
    i = (i + 1) % indices.length;
  }
  if (indices.length === 3) {
    tris.push([indices[0], indices[1], indices[2]]);
  }
  return { pts: combined, tris };
}

// =========================================================
// Konstruktor geometrii 3D instrumentu
// =========================================================

class MeshWriter {
  constructor() {
    this.data = [];
  }

  pushVertex(p, n, uv, col, matId) {
    this.data.push(
      p[0], p[1], p[2],
      n[0], n[1], n[2],
      uv[0], uv[1],
      col[0], col[1], col[2],
      matId
    );
  }

  pushTri(a, b, c, nA, nB, nC, uvA, uvB, uvC, col, matId) {
    this.pushVertex(a, nA, uvA, col, matId);
    this.pushVertex(b, nB, uvB, col, matId);
    this.pushVertex(c, nC, uvC, col, matId);
  }

  pushFlatTri(a, b, c, col, matId, uvScale = 0.01) {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = norm3(cross3(ab, ac));
    this.pushTri(
      a, b, c,
      n, n, n,
      [a[0] * uvScale, a[1] * uvScale],
      [b[0] * uvScale, b[1] * uvScale],
      [c[0] * uvScale, c[1] * uvScale],
      col, matId
    );
  }

  pushQuad(a, b, c, d, col, matId, nOverride = null) {
    if (nOverride) {
      this.pushTri(a, b, c, nOverride, nOverride, nOverride, [0, 0], [1, 0], [1, 1], col, matId);
      this.pushTri(a, c, d, nOverride, nOverride, nOverride, [0, 0], [1, 1], [0, 1], col, matId);
    } else {
      this.pushFlatTri(a, b, c, col, matId);
      this.pushFlatTri(a, c, d, col, matId);
    }
  }

  pushBox(x1, y1, x2, y2, zBot, zTop, col, matId, topCol = col) {
    // Górna ściana (+Z)
    this.pushQuad([x1, y1, zTop], [x2, y1, zTop], [x2, y2, zTop], [x1, y2, zTop], topCol, matId, [0, 0, 1]);
    // Dolna ściana (-Z)
    this.pushQuad([x1, y2, zBot], [x2, y2, zBot], [x2, y1, zBot], [x1, y1, zBot], col, matId, [0, 0, -1]);
    // Ściana -Y
    this.pushQuad([x1, y1, zTop], [x1, y1, zBot], [x2, y1, zBot], [x2, y1, zTop], col, matId, [0, -1, 0]);
    // Ściana +Y
    this.pushQuad([x2, y2, zTop], [x2, y2, zBot], [x1, y2, zBot], [x1, y2, zTop], col, matId, [0, 1, 0]);
    // Ściana -X
    this.pushQuad([x1, y2, zTop], [x1, y2, zBot], [x1, y1, zBot], [x1, y1, zTop], col, matId, [-1, 0, 0]);
    // Ściana +X
    this.pushQuad([x2, y1, zTop], [x2, y1, zBot], [x2, y2, zBot], [x2, y2, zTop], col, matId, [1, 0, 0]);
  }

  pushCylinderZ(cx, cy, zBot, zTop, rBot, rTop, segs, col, matId, capTopCol = col) {
    const topPts = [];
    const botPts = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      topPts.push([cx + rTop * ca, cy + rTop * sa, zTop, ca, sa]);
      botPts.push([cx + rBot * ca, cy + rBot * sa, zBot, ca, sa]);
    }
    for (let i = 0; i < segs; i++) {
      const ni = (i + 1) % segs;
      const t0 = topPts[i];
      const t1 = topPts[ni];
      const b0 = botPts[i];
      const b1 = botPts[ni];
      const n0 = norm3([t0[3], t0[4], 0.12]);
      const n1 = norm3([t1[3], t1[4], 0.12]);
      this.pushTri(t0, b0, b1, n0, n0, n1, [0, 0], [0, 1], [1, 1], col, matId);
      this.pushTri(t0, b1, t1, n0, n1, n1, [0, 0], [1, 1], [1, 0], col, matId);
      this.pushTri([cx, cy, zTop], t0, t1, [0, 0, 1], [0, 0, 1], [0, 0, 1], [0.5, 0.5], [0, 0], [1, 0], capTopCol, matId);
    }
  }

  pushCylinderAxis(pA, pB, radius, segs, col, matId) {
    const axis = [pB[0] - pA[0], pB[1] - pA[1], pB[2] - pA[2]];
    const dir = norm3(axis);
    const ref = Math.abs(dir[2]) < 0.85 ? [0, 0, 1] : [1, 0, 0];
    const u = norm3(cross3(dir, ref));
    const v = cross3(dir, u);
    const ringA = [];
    const ringB = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const nx = u[0] * ca + v[0] * sa;
      const ny = u[1] * ca + v[1] * sa;
      const nz = u[2] * ca + v[2] * sa;
      ringA.push([pA[0] + nx * radius, pA[1] + ny * radius, pA[2] + nz * radius, nx, ny, nz]);
      ringB.push([pB[0] + nx * radius, pB[1] + ny * radius, pB[2] + nz * radius, nx, ny, nz]);
    }
    for (let i = 0; i < segs; i++) {
      const ni = (i + 1) % segs;
      const a0 = ringA[i];
      const a1 = ringA[ni];
      const b0 = ringB[i];
      const b1 = ringB[ni];
      const n0 = [a0[3], a0[4], a0[5]];
      const n1 = [a1[3], a1[4], a1[5]];
      this.pushTri(a0, b0, b1, n0, n0, n1, [0, 0], [0, 1], [1, 1], col, matId);
      this.pushTri(a0, b1, a1, n0, n1, n1, [0, 0], [1, 1], [1, 0], col, matId);
      this.pushTri(pA, a1, a0, [-dir[0], -dir[1], -dir[2]], [-dir[0], -dir[1], -dir[2]], [-dir[0], -dir[1], -dir[2]], [0, 0], [1, 0], [0, 1], col, matId);
      this.pushTri(pB, b0, b1, dir, dir, dir, [0, 0], [1, 0], [0, 1], col, matId);
    }
  }

  pushExtrudedPoly(rawPts, zBot, zTop, bevelMm, topCol, sideCol, topMat, sideMat, zFn = null, domeFn = null) {
    const pts = ensureCCW(rawPts);
    const n = pts.length;
    if (n < 3) return;
    const tris = triangulateSimplePoly(pts);

    // Wyznacz środek i krawędziowy bevel dla wierzchołków
    const insetPts = [];
    for (let i = 0; i < n; i++) {
      const pPrev = pts[(i - 1 + n) % n];
      const pCurr = pts[i];
      const pNext = pts[(i + 1) % n];
      const e1 = norm3([pCurr[0] - pPrev[0], pCurr[1] - pPrev[1], 0]);
      const e2 = norm3([pNext[0] - pCurr[0], pNext[1] - pCurr[1], 0]);
      // Zewnętrzna normalna dla CCW w XY: (e.y, -e.x) -> wewnętrzna: (-e.y, e.x)
      const in1 = [-e1[1], e1[0]];
      const in2 = [-e2[1], e2[0]];
      const avgIn = norm3([in1[0] + in2[0], in1[1] + in2[1], 0]);
      insetPts.push([pCurr[0] + avgIn[0] * bevelMm, pCurr[1] + avgIn[1] * bevelMm]);
    }

    const evalZTop = (x, y, isInner) => {
      const base = zFn ? zFn(x, y) : zTop;
      if (!isInner) return base - bevelMm * 0.45;
      return base + (domeFn ? domeFn(x, y) : 0);
    };
    const evalZBot = (x, y) => (zFn ? zFn(x, y) : zTop) - (zTop - zBot);

    const innerTop = insetPts.map(p => [p[0], p[1], evalZTop(p[0], p[1], true)]);
    const outerTop = pts.map(p => [p[0], p[1], evalZTop(p[0], p[1], false)]);
    const outerBot = pts.map(p => [p[0], p[1], evalZBot(p[0], p[1])]);

    // Płaszczyzna górna
    for (const [ia, ib, ic] of tris) {
      const a = innerTop[ia];
      const b = innerTop[ib];
      const c = innerTop[ic];
      this.pushFlatTri(a, b, c, topCol, topMat);
    }

    // Faza (bevel) + ścianki boczne + spód
    for (let i = 0; i < n; i++) {
      const ni = (i + 1) % n;
      if (bevelMm > 0.1) {
        this.pushFlatTri(outerTop[i], outerTop[ni], innerTop[ni], topCol, topMat);
        this.pushFlatTri(outerTop[i], innerTop[ni], innerTop[i], topCol, topMat);
      }
      this.pushFlatTri(outerTop[i], outerBot[i], outerBot[ni], sideCol, sideMat);
      this.pushFlatTri(outerTop[i], outerBot[ni], outerTop[ni], sideCol, sideMat);
    }
    for (const [ia, ib, ic] of tris) {
      this.pushFlatTri(outerBot[ia], outerBot[ic], outerBot[ib], sideCol, sideMat);
    }
  }
}

function buildDreadnoughtBody(mw, model, contours, colTop, colSide, colBinding) {
  const { bodyCmds, bridgeX, soundholeX } = contours;
  const outer = ensureCCW(samplePathCmds(bodyCmds, 12));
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
  const n = outer.length;
  const bindH = 3.2;
  for (let i = 0; i < n; i++) {
    const ni = (i + 1) % n;
    const p0 = outer[i];
    const p1 = outer[ni];
    mw.pushFlatTri([p0[0], p0[1], zTop], [p0[0], p0[1], zTop - bindH], [p1[0], p1[1], zTop - bindH], colBinding, 6);
    mw.pushFlatTri([p0[0], p0[1], zTop], [p1[0], p1[1], zTop - bindH], [p1[0], p1[1], zTop], colBinding, 6);
    mw.pushFlatTri([p0[0], p0[1], zTop - bindH], [p0[0], p0[1], zBot], [p1[0], p1[1], zBot], colSide, 3);
    mw.pushFlatTri([p0[0], p0[1], zTop - bindH], [p1[0], p1[1], zBot], [p1[0], p1[1], zTop - bindH], colSide, 3);
  }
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
    ['M', soundholeX - 4, holeR + 4],
    ['C', soundholeX + 44, holeR + 2, soundholeX + 82, 92, soundholeX + 52, 128],
    ['C', soundholeX + 26, 138, soundholeX - 10, 112, soundholeX - 18, 74],
    ['Q', soundholeX - 18, 55, soundholeX - 4, holeR + 4],
    ['Z']
  ], 10);
  const pgTris = triangulateSimplePoly(ensureCCW(pgPts));
  const pgOrdered = ensureCCW(pgPts);
  for (const [ia, ib, ic] of pgTris) {
    mw.pushFlatTri([pgOrdered[ia][0], pgOrdered[ia][1], 0.55], [pgOrdered[ib][0], pgOrdered[ib][1], 0.55], [pgOrdered[ic][0], pgOrdered[ic][1], 0.55], model.colors.pickguard, 6);
  }

  // Hebanowy mostek belly-bridge z siodełkiem i kołkami
  const brPts = ensureCCW(samplePathCmds([
    ['M', bridgeX - 13, -64],
    ['L', bridgeX + 9, -64],
    ['C', bridgeX + 22, -40, bridgeX + 26, 0, bridgeX + 22, 0],
    ['C', bridgeX + 26, 0, bridgeX + 22, 40, bridgeX + 9, 64],
    ['L', bridgeX - 13, 64],
    ['Z']
  ], 8));
  mw.pushExtrudedPoly(brPts, 0.0, 4.6, 0.8, [0.11, 0.08, 0.06], [0.08, 0.06, 0.05], 1, 1);
  // Białe kościane siodełko
  mw.pushBox(bridgeX - 2.0, -38, bridgeX + 2.0, 38, 4.2, 6.4, model.colors.nut, 6);
  return { bridgeX };
}

function evalLesPaulTopZ(model, contours, x, y) {
  const baseTop = -5.0;
  const cx = (contours.joinX + contours.bridgeX) * 0.48;
  const dx = (x - cx) / 180;
  const dy = y / 145;
  const r2 = Math.min(1, dx * dx + dy * dy);
  const dome = (model.archtopDomeMm || 8.5) * Math.pow(Math.max(0, 1 - r2), 1.35);
  return baseTop + dome;
}

function buildHardware(mw, model, contours, nStr) {
  const { joinX, bridgeX } = contours;
  const hwCol = model.colors.hardware;

  if (model.bodyStyle === 'dreadnought') {
    for (let s = 0; s < nStr; s++) {
      const sy = getStringYMm(model, bridgeX, s, nStr);
      mw.pushCylinderZ(bridgeX + 12, sy, 4.5, 6.2, 2.3, 1.9, 10, [0.92, 0.88, 0.78], 6, [0.15, 0.14, 0.12]);
      mw.pushCylinderZ(bridgeX + 12, sy, 6.1, 6.5, 0.9, 0.8, 8, [0.85, 0.83, 0.78], 5);
    }
    return;
  }

  if (model.bodyStyle === 'singlecut') {
    const neckPuX = Math.max(fretToPhysicalMm(24.35, model.scaleLenMm) + 22, joinX + 58);
    const bridgePuX = bridgeX - 50;
    const zAt = (px, py) => evalLesPaulTopZ(model, contours, px, py);

    // Kremowy pickguard Les Paul (podniesiony lekko nad wyprofilowaną płytę)
    const pgZ = zAt(bridgePuX, 60) + 1.0;
    const pgPts = ensureCCW(samplePathCmds([
      ['M', neckPuX - 28, 36],
      ['L', bridgeX - 28, 36],
      ['Q', bridgeX - 24, 74, joinX + 104, 104],
      ['C', joinX + 76, 110, joinX + 52, 92, joinX + 42, 66],
      ['Q', joinX + 36, 48, neckPuX - 28, 36],
      ['Z']
    ], 10));
    mw.pushExtrudedPoly(pgPts, pgZ - 2.2, pgZ + 1.2, 0.4, model.colors.pickguard, [0.76, 0.72, 0.63], 6, 6);

    // Przełącznik 3-poz. na górnym barku
    const swZ = zAt(joinX + 58, -86);
    mw.pushCylinderZ(joinX + 58, -86, swZ - 1.5, swZ + 1.3, 11.5, 11.0, 20, model.colors.pickguard, 6);
    mw.pushCylinderZ(joinX + 58, -86, swZ + 1.3, swZ + 4.8, 3.2, 2.4, 12, hwCol, 4);
    mw.pushCylinderZ(joinX + 58, -86, swZ + 4.8, swZ + 8.8, 3.6, 3.0, 12, model.colors.pickguard, 6);

    // 2 chromowane humbuckery w kremowych ramkach
    [neckPuX, bridgePuX].forEach(px => {
      const puZ = zAt(px, 0);
      mw.pushBox(px - 22, -43, px + 22, 43, puZ - 2.5, puZ + 1.8, model.colors.pickguard, 6);
      mw.pushBox(px - 17, -35, px + 17, 35, puZ + 0.8, puZ + 4.5, hwCol, 4);
      for (let s = 0; s < nStr; s++) {
        const sy = getStringYMm(model, px, s, nStr);
        mw.pushCylinderZ(px + 6, sy, puZ + 4.4, puZ + 5.3, 1.8, 1.8, 10, [0.88, 0.89, 0.92], 4);
      }
    });

    // Mostek Tune-O-Matic + osobny strunociąg Stopbar
    const brZ = zAt(bridgeX, 0);
    mw.pushBox(bridgeX - 7, -42, bridgeX + 7, 42, brZ - 2.0, brZ + 4.2, hwCol, 4);
    mw.pushCylinderZ(bridgeX, -37, brZ + 4.0, brZ + 5.4, 3.2, 3.2, 12, hwCol, 4);
    mw.pushCylinderZ(bridgeX, 37, brZ + 4.0, brZ + 5.4, 3.2, 3.2, 12, hwCol, 4);
    const sbZ = zAt(bridgeX + 38, 0);
    mw.pushBox(bridgeX + 32, -46, bridgeX + 44, 46, sbZ - 2.0, sbZ + 3.4, hwCol, 4);
    mw.pushCylinderZ(bridgeX + 38, -40, sbZ + 3.2, sbZ + 5.0, 4.4, 4.4, 12, hwCol, 4);
    mw.pushCylinderZ(bridgeX + 38, 40, sbZ + 3.2, sbZ + 5.0, 4.4, 4.4, 12, hwCol, 4);

    // 4 złoto-bursztynowe pokrętła top-hat osadzone dokładnie na wypukłym topie
    [[bridgeX - 20, 86], [bridgeX + 20, 78], [bridgeX - 28, 120], [bridgeX + 16, 112]].forEach(([kx, ky]) => {
      const kz = zAt(kx, ky);
      mw.pushCylinderZ(kx, ky, kz - 1.5, kz + 2.4, 10.5, 9.5, 18, [0.78, 0.48, 0.12], 6);
      mw.pushCylinderZ(kx, ky, kz + 2.4, kz + 8.6, 7.6, 6.8, 18, [0.88, 0.56, 0.15], 6, [0.95, 0.72, 0.25]);
    });
    return;
  }

  if (model.bodyStyle === 'offsetbass') {
    const neckPuX = Math.max(fretToPhysicalMm(24.35, model.scaleLenMm) + 26, joinX + 86);
    const bridgePuX = bridgeX - 64;

    // Charakterystyczny pickguard Jazz Bass (ciemny tortoise)
    const pgPts = ensureCCW(samplePathCmds([
      ['M', joinX - 24, -42],
      ['C', joinX + 8, -74, joinX + 58, -78, joinX + 94, -56],
      ['L', neckPuX + 18, -50],
      ['L', neckPuX + 18, 52],
      ['Q', joinX + 84, 86, joinX + 40, 86],
      ['Q', joinX - 4, 84, joinX - 22, 54],
      ['Q', joinX - 10, 12, joinX - 24, -42],
      ['Z']
    ], 10));
    mw.pushExtrudedPoly(pgPts, 0.0, 2.2, 0.4, model.colors.pickguard, [0.90, 0.87, 0.80], 6, 6);

    // 2 przetworniki J-style (po 2 nabiegunniki na każdą strunę)
    [neckPuX, bridgePuX].forEach(px => {
      mw.pushBox(px - 10, -48, px + 10, 48, 0.0, 6.0, [0.11, 0.11, 0.13], 6);
      for (let s = 0; s < nStr; s++) {
        const sy = getStringYMm(model, px, s, nStr);
        mw.pushCylinderZ(px, sy - 2.2, 5.8, 6.6, 1.7, 1.7, 10, hwCol, 4);
        mw.pushCylinderZ(px, sy + 2.2, 5.8, 6.6, 1.7, 1.7, 10, hwCol, 4);
      }
    });

    // Chromowana wygięta płytka potencjometrów Jazz Bass
    const platePts = ensureCCW(samplePathCmds([
      ['M', bridgeX - 72, 70],
      ['Q', bridgeX - 12, 56, bridgeX + 44, 72],
      ['Q', bridgeX + 50, 90, bridgeX + 38, 106],
      ['Q', bridgeX - 14, 96, bridgeX - 70, 100],
      ['Z']
    ], 8));
    mw.pushExtrudedPoly(platePts, 0.0, 2.0, 0.4, hwCol, [0.58, 0.60, 0.64], 4, 4);

    // 3 czarne gałki + gniazdo jack
    [[bridgeX - 48, 84], [bridgeX - 14, 79], [bridgeX + 18, 84]].forEach(([kx, ky]) => {
      mw.pushCylinderZ(kx, ky, 2.0, 10.5, 7.2, 6.5, 16, [0.10, 0.10, 0.12], 6);
      mw.pushCylinderZ(kx, ky, 10.4, 11.0, 4.0, 4.0, 12, hwCol, 4);
    });
    mw.pushCylinderZ(bridgeX + 36, 92, 2.0, 4.2, 4.8, 4.5, 12, hwCol, 4);

    // Ciężki chromowany mostek basowy + siodełka
    mw.pushBox(bridgeX - 14, -44, bridgeX + 20, 44, 0.0, 3.2, hwCol, 4);
    for (let s = 0; s < nStr; s++) {
      const sy = getStringYMm(model, bridgeX, s, nStr);
      mw.pushBox(bridgeX - 6, sy - 4.5, bridgeX + 8, sy + 4.5, 3.2, 6.4, [0.70, 0.72, 0.76], 4);
    }
    return;
  }

  // Ibanez RG Superstrat: HH (hardtail) lub HSH + mostek Floyd Rose (superstrat_fr)
  const isFloyd = (model.bridgeStyle === 'floyd');
  const neckPuX = Math.max(fretToPhysicalMm(24.35, model.scaleLenMm) + 20, joinX + 54);
  const bridgePuX = bridgeX - 48;
  const humPositions = [neckPuX, bridgePuX];
  humPositions.forEach(px => {
    mw.pushBox(px - 19, -40, px + 19, 40, 0.0, 2.4, [0.05, 0.05, 0.06], 6);
    mw.pushBox(px - 17, -36, px - 1, 36, 2.4, 6.0, [0.09, 0.09, 0.11], 6);
    mw.pushBox(px + 1, -36, px + 17, 36, 2.4, 6.0, [0.09, 0.09, 0.11], 6);
    for (let s = 0; s < nStr; s++) {
      const sy = getStringYMm(model, px, s, nStr);
      mw.pushCylinderZ(px - 9, sy, 5.9, 6.7, 1.8, 1.8, 10, hwCol, 4);
      mw.pushCylinderZ(px + 9, sy, 5.9, 6.7, 1.8, 1.8, 10, hwCol, 4);
    }
  });
  if (isFloyd) {
    // Środkowy single-coil (konfiguracja HSH w RG Prestige)
    const midPuX = (neckPuX + bridgePuX) * 0.5;
    mw.pushBox(midPuX - 10, -39, midPuX + 10, 39, 0.0, 5.6, [0.07, 0.07, 0.08], 6);
    for (let s = 0; s < nStr; s++) {
      const sy = getStringYMm(model, midPuX, s, nStr);
      mw.pushCylinderZ(midPuX, sy, 5.5, 6.4, 1.85, 1.85, 10, [0.76, 0.78, 0.82], 4);
    }

    // Frezowana komora + dwupunktowy mostek Floyd Rose (siodełka blokowane, mikrostroiki, wajcha)
    mw.pushBox(bridgeX - 19, -47, bridgeX + 46, 47, -2.0, 0.25, [0.025, 0.026, 0.032], 6);
    mw.pushCylinderZ(bridgeX - 11, -38, 0.0, 4.6, 3.6, 3.6, 14, hwCol, 4);
    mw.pushCylinderZ(bridgeX - 11, 38, 0.0, 4.6, 3.6, 3.6, 14, hwCol, 4);
    mw.pushBox(bridgeX - 12, -42, bridgeX + 35, 42, 1.2, 3.8, hwCol, 4);
    mw.pushBox(bridgeX + 14, -40, bridgeX + 35, 40, 3.8, 5.6, hwCol, 4);
    for (let s = 0; s < nStr; s++) {
      const sy = getStringYMm(model, bridgeX, s, nStr);
      // Siodełko + blok struny
      mw.pushBox(bridgeX - 7, sy - 3.6, bridgeX + 12, sy + 3.6, 3.8, 7.2, [0.16, 0.17, 0.20], 4);
      // Śruba zaciskowa + radełkowany mikrostroik
      mw.pushCylinderZ(bridgeX + 17, sy, 5.5, 7.5, 2.2, 2.0, 10, [0.30, 0.32, 0.36], 4);
      mw.pushCylinderZ(bridgeX + 27, sy, 5.5, 9.2, 3.1, 3.1, 12, hwCol, 4);
    }
    // Gniazdo i ramię tremolo (wajcha)
    mw.pushCylinderZ(bridgeX + 2, 41, 3.6, 7.6, 3.2, 2.8, 12, hwCol, 4);
    mw.pushCylinderAxis([bridgeX + 2, 41, 7.2], [bridgeX + 28, 43, 13.5], 1.95, 10, [0.68, 0.71, 0.76], 4);
    mw.pushCylinderAxis([bridgeX + 28, 43, 13.5], [bridgeX + 94, 54, 15.5], 1.85, 10, [0.68, 0.71, 0.76], 4);
    mw.pushCylinderAxis([bridgeX + 92, 53.6, 15.4], [bridgeX + 106, 56, 15.9], 2.25, 10, [0.08, 0.08, 0.09], 6);
  } else {
    // Stały mostek hardtail z siodełkami (cosmo black)
    mw.pushBox(bridgeX - 13, -41, bridgeX + 19, 41, 0.0, 3.0, hwCol, 4);
    for (let s = 0; s < nStr; s++) {
      const sy = getStringYMm(model, bridgeX, s, nStr);
      mw.pushBox(bridgeX - 6, sy - 3.6, bridgeX + 7, sy + 3.6, 3.0, 5.6, [0.28, 0.29, 0.33], 4);
    }
  }
  // Szczelina przełącznika 5-poz. + 2 metalowe gałki
  mw.pushBox(bridgeX - 52, 54, bridgeX - 24, 59, 0.0, 1.4, [0.04, 0.04, 0.05], 6);
  mw.pushBox(bridgeX - 42, 54, bridgeX - 36, 59, 1.4, 7.0, [0.12, 0.12, 0.14], 6);
  [[bridgeX - 48, 86], [bridgeX + 14, 104]].forEach(([kx, ky]) => {
    mw.pushCylinderZ(kx, ky, 0.0, 9.5, 8.2, 7.8, 18, hwCol, 4);
  });
}

function buildNeckAndFretboard(mw, model, nStr) {
  const scaleLenMm = model.scaleLenMm;
  const joinX = fretToPhysicalMm(model.joinFret, scaleLenMm);
  const fMax = 24.35;
  const xEnd = fretToPhysicalMm(fMax, scaleLenMm);
  const segsY = 8;

  const colA = model.colors.boardA;
  const colB = model.colors.boardB;
  const colNeckBack = model.colors.neckBack;
  const colBind = model.colors.binding;

  // 1. Zakrzywiona (radius) powierzchnia podstrunnicy + binding + boki i spód szyjki
  const fretStops = [];
  for (let f = 0; f <= 24; f += 0.5) {
    fretStops.push(f);
  }
  fretStops.push(fMax);
  const segsX = fretStops.length - 1;

  for (let ix = 0; ix < segsX; ix++) {
    const fv0 = fretStops[ix];
    const fv1 = fretStops[ix + 1];
    const x0 = fretToPhysicalMm(fv0, scaleLenMm);
    const x1 = fretToPhysicalMm(fv1, scaleLenMm);
    const hw0 = getNeckHalfW(model, x0, nStr);
    const hw1 = getNeckHalfW(model, x1, nStr);

    // Paski podstrunnicy z gładkimi normalnymi radiusa + dokładne UV (fretFloat, yNorm)
    for (let iy = 0; iy < segsY; iy++) {
      const f0 = -1 + (2 * iy) / segsY;
      const f1 = -1 + (2 * (iy + 1)) / segsY;
      const y00 = hw0 * f0;
      const y01 = hw0 * f1;
      const y10 = hw1 * f0;
      const y11 = hw1 * f1;

      const z00 = getFretboardSurfaceZ(model, x0, y00, nStr);
      const z01 = getFretboardSurfaceZ(model, x0, y01, nStr);
      const z10 = getFretboardSurfaceZ(model, x1, y10, nStr);
      const z11 = getFretboardSurfaceZ(model, x1, y11, nStr);

      const n00 = norm3([0, y00 / model.fbRadiusMm, 1]);
      const n01 = norm3([0, y01 / model.fbRadiusMm, 1]);
      const n10 = norm3([0, y10 / model.fbRadiusMm, 1]);
      const n11 = norm3([0, y11 / model.fbRadiusMm, 1]);

      const tShade = 0.5 + 0.5 * ((iy + 0.5) / segsY);
      const c = [
        colA[0] * tShade + colB[0] * (1 - tShade),
        colA[1] * tShade + colB[1] * (1 - tShade),
        colA[2] * tShade + colB[2] * (1 - tShade)
      ];

      mw.pushTri(
        [x0, y00, z00], [x1, y10, z10], [x1, y11, z11],
        n00, n10, n11,
        [fv0, f0], [fv1, f0], [fv1, f1],
        c, 1
      );
      mw.pushTri(
        [x0, y00, z00], [x1, y11, z11], [x0, y01, z01],
        n00, n11, n01,
        [fv0, f0], [fv1, f1], [fv0, f1],
        c, 1
      );
    }

    // Boczne ścianki podstrunnicy (z=0 .. z=2.7) z wyraźnym kremowym bindingiem lub drewnem
    const zEdge = 2.7;
    const wallMat = model.hasBinding ? 6 : 1;
    const wallCol = model.hasBinding ? colBind : colB;
    mw.pushFlatTri([x0, -hw0, zEdge], [x0, -hw0, 0], [x1, -hw1, 0], wallCol, wallMat);
    mw.pushFlatTri([x0, -hw0, zEdge], [x1, -hw1, 0], [x1, -hw1, zEdge], wallCol, wallMat);
    mw.pushFlatTri([x1, hw1, zEdge], [x1, hw1, 0], [x0, hw0, 0], wallCol, wallMat);
    mw.pushFlatTri([x1, hw1, zEdge], [x0, hw0, 0], [x0, hw0, zEdge], wallCol, wallMat);
    if (model.hasBinding) {
      const bw = 1.05;
      const ztTop0 = getFretboardSurfaceZ(model, x0, -hw0, nStr) + 0.06;
      const ztIn0 = getFretboardSurfaceZ(model, x0, -hw0 + bw, nStr) + 0.06;
      const ztTop1 = getFretboardSurfaceZ(model, x1, -hw1, nStr) + 0.06;
      const ztIn1 = getFretboardSurfaceZ(model, x1, -hw1 + bw, nStr) + 0.06;
      mw.pushQuad([x0, -hw0, ztTop0], [x1, -hw1, ztTop1], [x1, -hw1 + bw, ztIn1], [x0, -hw0 + bw, ztIn0], colBind, 6);
      const zbTop0 = getFretboardSurfaceZ(model, x0, hw0, nStr) + 0.06;
      const zbIn0 = getFretboardSurfaceZ(model, x0, hw0 - bw, nStr) + 0.06;
      const zbTop1 = getFretboardSurfaceZ(model, x1, hw1, nStr) + 0.06;
      const zbIn1 = getFretboardSurfaceZ(model, x1, hw1 - bw, nStr) + 0.06;
      mw.pushQuad([x0, hw0 - bw, zbIn0], [x1, hw1 - bw, zbIn1], [x1, hw1, zbTop1], [x0, hw0, zbTop0], colBind, 6);
    }

    // Gładki 12-segmentowy profil szyjki Modern C z analitycznymi normalnymi
    if (x0 < joinX + 8) {
      const depth0 = 16.2 + (x0 / Math.max(1, joinX)) * 2.4;
      const depth1 = 16.2 + (x1 / Math.max(1, joinX)) * 2.4;
      const neckProfilePts = 12;
      const evalModernCNormal = (a, hw, depth) => {
        if (a <= 1e-4) return [0, -1, 0];
        if (a >= Math.PI - 1e-4) return [0, 1, 0];
        const sinA = Math.sin(a);
        const cosA = Math.cos(a);
        const dy = hw * sinA;
        const dz = -depth * 0.88 * Math.pow(Math.max(1e-4, sinA), -0.12) * cosA;
        return norm3([0, dz, -dy]);
      };
      for (let ip = 0; ip < neckProfilePts; ip++) {
        const a0 = (ip / neckProfilePts) * Math.PI;
        const a1 = ((ip + 1) / neckProfilePts) * Math.PI;
        const py00 = -hw0 * Math.cos(a0);
        const pz00 = -depth0 * Math.pow(Math.max(0, Math.sin(a0)), 0.88);
        const py01 = -hw0 * Math.cos(a1);
        const pz01 = -depth0 * Math.pow(Math.max(0, Math.sin(a1)), 0.88);

        const py10 = -hw1 * Math.cos(a0);
        const pz10 = -depth1 * Math.pow(Math.max(0, Math.sin(a0)), 0.88);
        const py11 = -hw1 * Math.cos(a1);
        const pz11 = -depth1 * Math.pow(Math.max(0, Math.sin(a1)), 0.88);

        const n00 = evalModernCNormal(a0, hw0, depth0);
        const n01 = evalModernCNormal(a1, hw0, depth0);
        const n10 = evalModernCNormal(a0, hw1, depth1);
        const n11 = evalModernCNormal(a1, hw1, depth1);

        mw.pushTri(
          [x0, py00, pz00], [x0, py01, pz01], [x1, py11, pz11],
          n00, n01, n11,
          [x0 * 0.01, a0], [x0 * 0.01, a1], [x1 * 0.01, a1],
          colNeckBack, 3
        );
        mw.pushTri(
          [x0, py00, pz00], [x1, py11, pz11], [x1, py10, pz10],
          n00, n11, n10,
          [x0 * 0.01, a0], [x1 * 0.01, a1], [x1 * 0.01, a0],
          colNeckBack, 3
        );
      }
    }
  }
  // Zaślepka końca podstrunnicy (próg 24)
  const hwEnd = getNeckHalfW(model, xEnd, nStr);
  const zMidEnd = getFretboardSurfaceZ(model, xEnd, 0, nStr);
  mw.pushQuad([xEnd, -hwEnd, 2.6], [xEnd, -hwEnd, 0], [xEnd, hwEnd, 0], [xEnd, hwEnd, zMidEnd], colB, 1);

  // 2. Side dots na dolnej bocznej ściance gryfu (+Y)
  const INLAY_FRETS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];
  for (const f of INLAY_FRETS) {
    const mx = fretToPhysicalMm(f - 0.5, scaleLenMm);
    const hwM = getNeckHalfW(model, mx, nStr);
    const sideDotCol = model.id === 'superstrat' ? [0.85, 0.85, 0.88] : [0.92, 0.90, 0.84];
    const sz = 1.1;
    const zC = 1.3;
    mw.pushQuad(
      [mx - sz, hwM + 0.14, zC + sz],
      [mx + sz, hwM + 0.14, zC + sz],
      [mx + sz, hwM + 0.14, zC - sz],
      [mx - sz, hwM + 0.14, zC - sz],
      sideDotCol, 5, [0, 1, 0]
    );
  }

  // 3. Subtelne inkrustacje perłowe osadzone na zakrzywionej powierzchni podstrunnicy
  const inlayCol = model.colors.inlay;
  const inlayList = Array.isArray(model.inlayFrets) ? model.inlayFrets : INLAY_FRETS;
  for (const f of inlayList) {
    const fA = f - 0.72;
    const fB = f - 0.28;
    const xA = fretToPhysicalMm(fA, scaleLenMm);
    const xB = fretToPhysicalMm(fB, scaleLenMm);

    if (model.inlayShape === 'trapezoid' || model.inlayShape === 'block') {
      const inset = model.inlayShape === 'block' ? 0.55 : 0.72;
      const yTopA = getStringYMm(model, xA, nStr - 1 - inset, nStr);
      const yBotA = getStringYMm(model, xA, inset, nStr);
      const yTopB = getStringYMm(model, xB, nStr - 1 - inset - 0.08, nStr);
      const yBotB = getStringYMm(model, xB, inset + 0.08, nStr);
      // Podzielony na 2 pasy wzdłuż Y, żeby dokładnie leżał na zakrzywieniu radiusa
      const yMidA = (yTopA + yBotA) * 0.5;
      const yMidB = (yTopB + yBotB) * 0.5;
      const pushInlayStrip = (ya0, ya1, yb0, yb1) => {
        const z0 = getFretboardSurfaceZ(model, xA, ya0, nStr) + 0.12;
        const z1 = getFretboardSurfaceZ(model, xA, ya1, nStr) + 0.12;
        const z2 = getFretboardSurfaceZ(model, xB, yb1, nStr) + 0.12;
        const z3 = getFretboardSurfaceZ(model, xB, yb0, nStr) + 0.12;
        mw.pushQuad([xA, ya0, z0], [xB, yb0, z3], [xB, yb1, z2], [xA, ya1, z1], inlayCol, 5);
      };
      pushInlayStrip(yTopA, yMidA, yTopB, yMidB);
      pushInlayStrip(yMidA, yBotA, yMidB, yBotB);
    } else if (model.inlayShape === 'sharktooth_notched' || model.inlayShape === 'sharktooth') {
      const xNutSide = fretToPhysicalMm(f - 0.88, scaleLenMm);
      const xFretSide = fretToPhysicalMm(f - 0.14, scaleLenMm);
      const sStart = nStr - 0.68;
      const sEnd = 0.65;
      const spanX = xFretSide - xNutSide;
      const txBaseNut = 0.08;
      const txBaseFret = 0.80;
      const txTip = 0.90;
      const pushNotchedBand = (vMin, vMax, segs, nutFn, fretFn) => {
        for (let k = 0; k < segs; k++) {
          const v0 = vMin + (vMax - vMin) * (k / segs);
          const v1 = vMin + (vMax - vMin) * ((k + 1) / segs);
          const s0 = sStart + (sEnd - sStart) * v0;
          const s1 = sStart + (sEnd - sStart) * v1;
          const xn0 = xNutSide + spanX * nutFn(v0);
          const xf0 = xNutSide + spanX * fretFn(v0);
          const xn1 = xNutSide + spanX * nutFn(v1);
          const xf1 = xNutSide + spanX * fretFn(v1);
          const yn0 = getStringYMm(model, xn0, s0, nStr);
          const yf0 = getStringYMm(model, xf0, s0, nStr);
          const yn1 = getStringYMm(model, xn1, s1, nStr);
          const yf1 = getStringYMm(model, xf1, s1, nStr);
          const zn0 = getFretboardSurfaceZ(model, xn0, yn0, nStr) + 0.18;
          const zf0 = getFretboardSurfaceZ(model, xf0, yf0, nStr) + 0.18;
          const zn1 = getFretboardSurfaceZ(model, xn1, yn1, nStr) + 0.18;
          const zf1 = getFretboardSurfaceZ(model, xf1, yf1, nStr) + 0.18;
          mw.pushQuad([xn0, yn0, zn0], [xf0, yf0, zf0], [xf1, yf1, zf1], [xn1, yn1, zn1], inlayCol, 5);
        }
      };
      const fretEdge = (v) => txBaseFret + (txTip - txBaseFret) * Math.min(1, Math.max(0, (v - 0.02) / 0.90));
      pushNotchedBand(0.02, 0.40, 3, (v) => txBaseNut + 0.08 * ((v - 0.02) / 0.38), fretEdge);
      pushNotchedBand(0.40, 0.92, 5, (v) => 0.44 + (txTip - 0.44) * ((v - 0.40) / 0.52), fretEdge);
    } else if (model.inlayShape === 'sharktooth_outline') {
      const xNutSide = fretToPhysicalMm(f - 0.88, scaleLenMm);
      const xFretSide = fretToPhysicalMm(f - 0.14, scaleLenMm);
      const sStart = nStr - 0.68;
      const sEnd = 0.62;
      const spanX = xFretSide - xNutSide;
      const halfStrokeMm = Math.max(0.40, Math.min(0.80, spanX * 0.044));
      const ptAt = ([tx, v]) => {
        const px = xNutSide + spanX * tx;
        const py = getStringYMm(model, px, sStart + (sEnd - sStart) * v, nStr);
        return [px, py];
      };
      // Charakterystyczny ażurowy kontur "piorunowego" zęba Ibanez RG Prestige (zdj. 3-4)
      const poly = [
        [0.68, 0.12],
        [0.16, 0.24],
        [0.50, 0.48],
        [0.36, 0.50],
        [0.82, 0.92],
        [0.70, 0.28]
      ].map(ptAt);
      for (let i = 0; i < poly.length - 1; i++) {
        const pA = poly[i];
        const pB = poly[i + 1];
        const dx = pB[0] - pA[0];
        const dy = pB[1] - pA[1];
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * halfStrokeMm;
        const ny = (dx / len) * halfStrokeMm;
        const subSegs = 2;
        for (let k = 0; k < subSegs; k++) {
          const u0 = k / subSegs;
          const u1 = (k + 1) / subSegs;
          const x0 = pA[0] + dx * u0;
          const y0 = pA[1] + dy * u0;
          const x1 = pA[0] + dx * u1;
          const y1 = pA[1] + dy * u1;
          const a0 = [x0 + nx, y0 + ny, getFretboardSurfaceZ(model, x0 + nx, y0 + ny, nStr) + 0.19];
          const b0 = [x0 - nx, y0 - ny, getFretboardSurfaceZ(model, x0 - nx, y0 - ny, nStr) + 0.19];
          const a1 = [x1 + nx, y1 + ny, getFretboardSurfaceZ(model, x1 + nx, y1 + ny, nStr) + 0.19];
          const b1 = [x1 - nx, y1 - ny, getFretboardSurfaceZ(model, x1 - nx, y1 - ny, nStr) + 0.19];
          mw.pushQuad(a0, a1, b1, b0, inlayCol, 5);
        }
      }
    } else {
      const mx = fretToPhysicalMm(f - 0.5, scaleLenMm);
      const targets = (f === 12 || f === 24) ? [1.25, nStr - 2.25] : [(nStr - 1) * 0.5];
      targets.forEach(sm => {
        const my = getStringYMm(model, mx, sm, nStr);
        const mz = getFretboardSurfaceZ(model, mx, my, nStr) + 0.14;
        mw.pushCylinderZ(mx, my, mz - 0.1, mz, 2.7, 2.7, 12, inlayCol, 5);
      });
    }
  }

  // 4. 3D siodełko na x = 0 (standardowe lub metalowa blokada Floyd Rose z 3 klockami i śrubami imbusowymi)
  const hwNut = getNeckHalfW(model, 0, nStr);
  const nutSegs = 6;
  if (model.hasLockingNut) {
    const lockW = 6.8;
    const hwCol = model.colors.hardware;
    for (let iy = 0; iy < nutSegs; iy++) {
      const f0 = -1 + (2 * iy) / nutSegs;
      const f1 = -1 + (2 * (iy + 1)) / nutSegs;
      const y0 = hwNut * f0;
      const y1 = hwNut * f1;
      const z0 = getFretboardSurfaceZ(model, 0, y0, nStr) + 2.0;
      const z1 = getFretboardSurfaceZ(model, 0, y1, nStr) + 2.0;
      const zb0 = getFretboardSurfaceZ(model, 0, y0, nStr) - 0.2;
      const zb1 = getFretboardSurfaceZ(model, 0, y1, nStr) - 0.2;
      mw.pushQuad([-lockW, y0, z0], [0, y0, z0], [0, y1, z1], [-lockW, y1, z1], hwCol, 4);
      mw.pushQuad([-lockW, y1, z1], [-lockW, y1, zb1], [-lockW, y0, zb0], [-lockW, y0, z0], hwCol, 4);
      mw.pushQuad([0, y0, z0], [0, y0, zb0], [0, y1, zb1], [0, y1, z1], hwCol, 4);
    }
    const pairs = [[0, 1], [Math.floor(nStr * 0.5) - 1, Math.floor(nStr * 0.5)], [nStr - 2, nStr - 1]];
    pairs.forEach(([sa, sb]) => {
      const ya = getStringYMm(model, 0, sa, nStr);
      const yb = getStringYMm(model, 0, sb, nStr);
      const yMid = (ya + yb) * 0.5;
      const halfPadY = Math.max(4.5, Math.abs(ya - yb) * 0.65);
      const zBase = getFretboardSurfaceZ(model, 0, yMid, nStr) + 2.0;
      mw.pushBox(-5.6, yMid - halfPadY, -1.0, yMid + halfPadY, zBase, zBase + 1.85, [0.16, 0.17, 0.20], 4);
      mw.pushCylinderZ(-3.3, yMid, zBase + 1.85, zBase + 3.25, 2.2, 2.1, 10, [0.34, 0.36, 0.42], 4);
    });
  } else {
    const nutW = 4.2;
    for (let iy = 0; iy < nutSegs; iy++) {
      const f0 = -1 + (2 * iy) / nutSegs;
      const f1 = -1 + (2 * (iy + 1)) / nutSegs;
      const y0 = hwNut * f0;
      const y1 = hwNut * f1;
      const z0 = getFretboardSurfaceZ(model, 0, y0, nStr) + 1.65;
      const z1 = getFretboardSurfaceZ(model, 0, y1, nStr) + 1.65;
      const zb0 = getFretboardSurfaceZ(model, 0, y0, nStr) - 0.1;
      const zb1 = getFretboardSurfaceZ(model, 0, y1, nStr) - 0.1;
      mw.pushQuad([-nutW, y0, z0], [0, y0, z0], [0, y1, z1], [-nutW, y1, z1], model.colors.nut, 6);
      mw.pushQuad([-nutW, y1, z1], [-nutW, y1, zb1], [-nutW, y0, zb0], [-nutW, y0, z0], model.colors.nut, 6);
      mw.pushQuad([0, y0, z0], [0, y0, zb0], [0, y1, zb1], [0, y1, z1], model.colors.nut, 6);
    }
  }

  // 5. 24 prawdziwe zaokrąglone progi (smukły profil 6-segmentowy z gładką koroną chrom-nikiel)
  const fretCol = [0.86, 0.88, 0.92];
  const halfFw = 0.70;
  const fretH = 1.28;
  const fretYSegs = 6;
  const fretCrossSegs = 6;
  for (let f = 1; f <= 24; f++) {
    const fx = fretToPhysicalMm(f, scaleLenMm);
    const hwF = getNeckHalfW(model, fx, nStr) - 0.5;
    for (let iy = 0; iy < fretYSegs; iy++) {
      const a0 = -1 + (2 * iy) / fretYSegs;
      const a1 = -1 + (2 * (iy + 1)) / fretYSegs;
      const y0 = hwF * a0;
      const y1 = hwF * a1;
      const zb0 = getFretboardSurfaceZ(model, fx, y0, nStr) - 0.06;
      const zb1 = getFretboardSurfaceZ(model, fx, y1, nStr) - 0.06;
      for (let ic = 0; ic < fretCrossSegs; ic++) {
        const ang0 = (-0.48 + (0.96 * ic) / fretCrossSegs) * Math.PI;
        const ang1 = (-0.48 + (0.96 * (ic + 1)) / fretCrossSegs) * Math.PI;
        const dx0 = Math.sin(ang0) * halfFw;
        const dz0 = Math.cos(ang0) * fretH;
        const dx1 = Math.sin(ang1) * halfFw;
        const dz1 = Math.cos(ang1) * fretH;
        const n00 = norm3([Math.sin(ang0), y0 / model.fbRadiusMm, Math.cos(ang0)]);
        const n10 = norm3([Math.sin(ang1), y0 / model.fbRadiusMm, Math.cos(ang1)]);
        const n01 = norm3([Math.sin(ang0), y1 / model.fbRadiusMm, Math.cos(ang0)]);
        const n11 = norm3([Math.sin(ang1), y1 / model.fbRadiusMm, Math.cos(ang1)]);
        mw.pushTri(
          [fx + dx0, y0, zb0 + dz0], [fx + dx1, y0, zb0 + dz1], [fx + dx1, y1, zb1 + dz1],
          n00, n10, n11, [0, 0], [0, 0], [0, 0], fretCol, 4
        );
        mw.pushTri(
          [fx + dx0, y0, zb0 + dz0], [fx + dx1, y1, zb1 + dz1], [fx + dx0, y1, zb1 + dz0],
          n00, n11, n01, [0, 0], [0, 0], [0, 0], fretCol, 4
        );
      }
    }
  }
}

function buildHeadstockAndTuners(mw, model, contours, nStr) {
  const { headCmds } = contours;
  const headPts = ensureCCW(samplePathCmds(headCmds, 16));
  const headZFn = (x) => getHeadstockZ(model, x);
  const isIbanez = (model.headStyle === 'ibanez_inline');
  const headThickZ = isIbanez ? -11.5 : -13.0;
  const headBevel = isIbanez ? 1.2 : 1.1;
  const headSideMat = 3; // naturalne drewno boku główki (klon/mahoń)

  // Główka 3D (pochylona pod kątem 11-13° lub schodkowana Fender)
  mw.pushExtrudedPoly(
    headPts,
    headThickZ,
    0.0,
    headBevel,
    model.colors.headFace,
    model.colors.headSide,
    model.id === 'acoustic' ? 1 : 0,
    headSideMat,
    headZFn,
    null
  );

  // Wyraźny biały binding wokół czarnego frontu główki (Superstrat wg zdj. 1-2)
  if (model.hasHeadBinding) {
    const N = headPts.length;
    const outDirs = [];
    for (let i = 0; i < N; i++) {
      const pPrev = headPts[(i - 1 + N) % N];
      const pCurr = headPts[i];
      const pNext = headPts[(i + 1) % N];
      const e1x = pCurr[0] - pPrev[0];
      const e1y = pCurr[1] - pPrev[1];
      const l1 = Math.hypot(e1x, e1y) || 1;
      const e2x = pNext[0] - pCurr[0];
      const e2y = pNext[1] - pCurr[1];
      const l2 = Math.hypot(e2x, e2y) || 1;
      const n1x = e1y / l1;
      const n1y = -e1x / l1;
      const n2x = e2y / l2;
      const n2y = -e2x / l2;
      let ax = n1x + n2x;
      let ay = n1y + n2y;
      const al = Math.hypot(ax, ay) || 1;
      ax /= al;
      ay /= al;
      const miter = Math.min(1.65, 1 / Math.max(0.45, ax * n1x + ay * n1y));
      outDirs.push([ax * miter, ay * miter]);
    }
    const bCol = model.colors.binding;
    for (let i = 0; i < N; i++) {
      const ni = (i + 1) % N;
      // Pomijamy krawędź styku z siodełkiem (x ≈ 0)
      if (Math.abs(headPts[i][0]) < 1.0 && Math.abs(headPts[ni][0]) < 1.0) continue;
      const p0 = headPts[i];
      const p1 = headPts[ni];
      const d0 = outDirs[i];
      const d1 = outDirs[ni];
      const in0 = [p0[0] - d0[0] * 1.45, p0[1] - d0[1] * 1.45];
      const in1 = [p1[0] - d1[0] * 1.45, p1[1] - d1[1] * 1.45];
      const out0 = [p0[0] + d0[0] * 0.22, p0[1] + d0[1] * 0.22];
      const out1 = [p1[0] + d1[0] * 0.22, p1[1] + d1[1] * 0.22];
      const zi0 = headZFn(in0[0]);
      const zi1 = headZFn(in1[0]);
      const zo0 = headZFn(out0[0]);
      const zo1 = headZFn(out1[0]);
      // Górna faza/rant bindingu na froncie
      mw.pushFlatTri([in0[0], in0[1], zi0 + 0.14], [out0[0], out0[1], zo0 - 1.1], [out1[0], out1[1], zo1 - 1.1], bCol, 6);
      mw.pushFlatTri([in0[0], in0[1], zi0 + 0.14], [out1[0], out1[1], zo1 - 1.1], [in1[0], in1[1], zi1 + 0.14], bCol, 6);
      // Boczny pasek bindingu oddzielający czarny front od jasnego klonu
      mw.pushFlatTri([out0[0], out0[1], zo0 - 1.1], [out0[0], out0[1], zo0 - 1.55], [out1[0], out1[1], zo1 - 1.55], bCol, 6);
      mw.pushFlatTri([out0[0], out0[1], zo0 - 1.1], [out1[0], out1[1], zo1 - 1.55], [out1[0], out1[1], zo1 - 1.1], bCol, 6);
    }
  }

  // Belka dociskowa strun (string retainer bar) przy Floyd Rose + osłona pręta
  const hwCol = model.colors.hardware;
  if (model.hasLockingNut) {
    const retX = -14.5;
    const hwRet = getNeckHalfW(model, 0, nStr) - 2.2;
    const retZ = getHeadstockZ(model, retX);
    mw.pushCylinderAxis([retX, -hwRet, retZ + 3.8], [retX, hwRet, retZ + 3.8], 1.15, 10, hwCol, 4);
    mw.pushCylinderZ(retX, -hwRet * 0.46, retZ, retZ + 4.3, 1.3, 1.3, 8, hwCol, 4);
    mw.pushCylinderZ(retX, hwRet * 0.46, retZ, retZ + 4.3, 1.3, 1.3, 8, hwCol, 4);
  }

  // Dzwonek / osłona pręta regulacyjnego (wyraźnie uniesiona ponad z=0.0 bez Z-fightingu)
  if (!model.headStepped) {
    const trStart = model.hasLockingNut ? -17.5 : -4.5;
    const trTip = model.hasLockingNut ? -43.0 : -32.0;
    const trPts = ensureCCW(samplePathCmds([
      ['M', trStart, -8.0],
      ['Q', (trStart + trTip) * 0.55, -4.8, trTip, 0],
      ['Q', (trStart + trTip) * 0.55, 4.8, trStart, 8.0],
      ['Z']
    ], 8));
    mw.pushExtrudedPoly(trPts, 0.25, 1.35, 0.28, [0.05, 0.05, 0.065], [0.13, 0.13, 0.16], 6, 6, headZFn, null);
  } else {
    // Drzewko dociskowe Fender Jazz Bass
    const stX = -62;
    const stY = -8.5;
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
    // Sześciokątna nakrętka/tulejka + smukły kołek nawijający z główką
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 0.1, t.postZ + 1.4, 3.5 * sc, 3.2 * sc, 6, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 1.3, t.postZ + 7.4, 1.65 * sc, 1.55 * sc, 12, hwCol, 4);
    mw.pushCylinderZ(t.postX, t.postY, t.postZ + 7.1, t.postZ + 8.0, 1.95 * sc, 1.65 * sc, 12, hwCol, 4);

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
    const bodyPts = ensureCCW(samplePathCmds(contours.bodyCmds, 14));
    const isSinglecut = (model.bodyStyle === 'singlecut');
    const bodyTopBaseZ = isSinglecut ? -5.0 : 0.0;
    const archDome = (isSinglecut && model.archtopDomeMm > 0)
      ? (x, y) => evalLesPaulTopZ(model, contours, x, y) - bodyTopBaseZ
      : null;

    mw.pushExtrudedPoly(
      bodyPts,
      -model.bodyThicknessMm,
      bodyTopBaseZ,
      model.bevelMm || 4.0,
      model.colors.bodyTop,
      model.colors.bodySide,
      0,
      model.id === 'lespaul' ? 3 : 0,
      null,
      archDome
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
