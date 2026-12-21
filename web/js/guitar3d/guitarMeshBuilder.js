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
  SHARKTOOTH_OUTLINE_UV,
  SHARKTOOTH_SOLID_UV,
  computeTunerLayout,
  fretToPhysicalMm,
  getFretboardSurfaceZ,
  getGuitarModel,
  getFretboardCrownDropMm,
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

const DEG = Math.PI / 180;
// Kamera zostaje przed frontem gitary: nakładka 2D (struny, nuty) nie jest zasłaniana przez model
const ORBIT_LIMIT_DEG = 72;

function baseCameraAngles(tilt) {
  const t = Math.max(0, Math.min(1, Number(tilt) || 0));
  return { yaw: 26 + t * 32, pitch: 30 + t * 26, roll: 38 + t * 34 };
}

/** Ogranicza ręczny obrót (odchylenie w stopniach od kąta z suwaka) do dozwolonego zakresu. */
export function clampOrbit(tilt, orbitYaw = 0, orbitPitch = 0) {
  const base = baseCameraAngles(tilt);
  const lim = (v) => Math.max(-ORBIT_LIMIT_DEG, Math.min(ORBIT_LIMIT_DEG, v));
  return {
    yaw: lim(base.yaw + (Number(orbitYaw) || 0)) - base.yaw,
    pitch: lim(base.pitch + (Number(orbitPitch) || 0)) - base.pitch
  };
}

/**
 * Przelicza przeciągnięcie myszy (px ekranu) na nowy obrót. Kamera jest przechylona (roll),
 * więc ruch rzutujemy na jej osie - gitara obraca się zawsze w stronę, w którą idzie kursor.
 */
export function orbitFromDrag(tilt, start, dxPx, dyPx, degPerPx = 0.3) {
  const roll = baseCameraAngles(tilt).roll * DEG;
  const alongYaw = dxPx * Math.cos(roll) + dyPx * Math.sin(roll);
  const alongPitch = -dxPx * Math.sin(roll) + dyPx * Math.cos(roll);
  const from = clampOrbit(tilt, start.yaw, start.pitch); // suwak mógł w międzyczasie zmienić zakres
  return clampOrbit(tilt, from.yaw - alongYaw * degPerPx, from.pitch - alongPitch * degPerPx);
}

/**
 * Buduje wspólną macierz widoku-projekcji (WebGL2 + nakładka 2D):
 * punkt wyjścia (tilt=0) to ukośny widok 3D, a tilt=1 przechodzi do widoku z ręki grającego.
 */
export function buildCameraMatrices({
  camCenterMm = 185,
  tilt = 0.0,
  orbitYaw = 0,
  orbitPitch = 0,
  zoom = 1.0,
  width = 960,
  height = 540,
  tabBottom = 0,
  scaleLenMm = 648
}) {
  const z = Math.max(0.55, Math.min(1.65, Number(zoom) || 1.0));
  const w = Math.max(100, Number(width) || 960);
  const h = Math.max(100, Number(height) || 540);
  const aspect = w / h;

  // Domyślny kąt (tilt=0) to dawne maksimum 3D po skosie (yaw=26°, pitch=30°, roll=38°);
  // suwak Kąt 3D (0 -> 1) pogłębia perspektywę do widoku z ręki grającego (yaw=58°, pitch=56°, roll=72°).
  // Obrót środkowym przyciskiem myszy dodaje się do kąta z suwaka.
  const base = baseCameraAngles(tilt);
  const orbit = clampOrbit(tilt, orbitYaw, orbitPitch);
  const yawRad = (base.yaw + orbit.yaw) * DEG;
  const pitchRad = (base.pitch + orbit.pitch) * DEG;
  const rollRad = base.roll * DEG;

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

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smooth01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Dzieli trójkąty na mniejsze, bez pęknięć (o podziale krawędzi decyduje wyłącznie jej długość). */
function subdivideTris(pts, tris, maxLen) {
  const out = [];
  const stack = tris.map(([a, b, c]) => [pts[a], pts[b], pts[c]]);
  while (stack.length > 0) {
    const [a, b, c] = stack.pop();
    const ab = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const bc = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const ca = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const m = Math.max(ab, bc, ca);
    if (m <= maxLen) {
      out.push([a, b, c]);
    } else if (m === ab) {
      const q = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
      stack.push([a, q, c], [q, b, c]);
    } else if (m === bc) {
      const q = [(b[0] + c[0]) * 0.5, (b[1] + c[1]) * 0.5];
      stack.push([a, b, q], [a, q, c]);
    } else {
      const q = [(c[0] + a[0]) * 0.5, (c[1] + a[1]) * 0.5];
      stack.push([a, b, q], [q, b, c]);
    }
  }
  return out;
}

/** Przycina wielokąt do półpłaszczyzny x >= xCut (keepAbove) albo x <= xCut. */
function clipPolyX(pts, xCut, keepAbove) {
  const inside = (p) => (keepAbove ? p[0] >= xCut : p[0] <= xCut);
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(b)) {
      const t = (xCut - a[0]) / (b[0] - a[0]);
      out.push([xCut, lerp(a[1], b[1], t)]);
    }
  }
  return out.filter((p, i) => {
    const q = out[(i + 1) % out.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-5;
  });
}

/** Zewnętrzne normalne 2D konturu CCW: wygładzone na łukach, rozdzielone na ostrych narożnikach. */
function outlineNormals(pts, creaseCos = 0.86) {
  const n = pts.length;
  const edge = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    edge.push([(b[1] - a[1]) / l, -(b[0] - a[0]) / l]);
  }
  const avg = [];
  const start = []; // normalna na początku krawędzi i
  const end = [];   // normalna na końcu krawędzi i
  for (let i = 0; i < n; i++) {
    const e0 = edge[(i - 1 + n) % n];
    const e1 = edge[i];
    const l = Math.hypot(e0[0] + e1[0], e0[1] + e1[1]) || 1;
    avg.push([(e0[0] + e1[0]) / l, (e0[1] + e1[1]) / l]);
  }
  for (let i = 0; i < n; i++) {
    const ni = (i + 1) % n;
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1];
    start.push(dot(edge[(i - 1 + n) % n], edge[i]) > creaseCos ? avg[i] : edge[i]);
    end.push(dot(edge[i], edge[ni]) > creaseCos ? avg[ni] : edge[i]);
  }
  return { edge, avg, start, end };
}

/** Szerokość fazy ograniczona w wąskich miejscach (czubki rogów), żeby pierścienie się nie przecinały. */
function limitInsets(pts, avg, want) {
  const n = pts.length;
  const lim = want.map((w, i) => {
    if (w <= 1.5) return w;
    const o = pts[i];
    const d = [-avg[i][0], -avg[i][1]];
    let hit = Infinity;
    for (let k = 0; k < n; k++) {
      if (k === i || (k + 1) % n === i) continue;
      const a = pts[k];
      const b = pts[(k + 1) % n];
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const den = d[0] * ey - d[1] * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den;
      const u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
      if (t > 0.05 && u >= 0 && u <= 1 && t < hit) hit = t;
    }
    return Math.min(w, hit * 0.42);
  });
  let cur = lim;
  for (let pass = 0; pass < 6; pass++) {
    cur = cur.map((v, i) => Math.min(lim[i], (cur[(i - 1 + n) % n] + v + cur[(i + 1) % n]) / 3));
  }
  return cur;
}

/** Odsunięty kontur bez pętli: odrzuca punkty, które wypadły bliżej krawędzi niż zadane odsunięcie. */
export function cleanInsetPoly(pts, insetPts, insets) {
  const distToOutline = (p) => {
    let best = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)));
      best = Math.min(best, Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t));
    }
    return best;
  };
  return insetPts.filter((p, i) => distToOutline(p) > insets[i] * 0.9);
}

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

  /** Ściana boczna wzdłuż konturu CCW z gładkimi normalnymi; zA/zB to funkcje (x, y) -> z. */
  pushWall(pts, zA, zB, col, matId, { offset = 0, skip = null } = {}) {
    const { avg, start, end } = outlineNormals(pts);
    for (let i = 0; i < pts.length; i++) {
      const ni = (i + 1) % pts.length;
      if (skip && skip(pts[i], pts[ni])) continue;
      const p = [pts[i][0] + avg[i][0] * offset, pts[i][1] + avg[i][1] * offset];
      const q = [pts[ni][0] + avg[ni][0] * offset, pts[ni][1] + avg[ni][1] * offset];
      const n0 = [start[i][0], start[i][1], 0];
      const n1 = [end[i][0], end[i][1], 0];
      const pA = [p[0], p[1], zA(p[0], p[1])];
      const pB = [p[0], p[1], zB(p[0], p[1])];
      const qA = [q[0], q[1], zA(q[0], q[1])];
      const qB = [q[0], q[1], zB(q[0], q[1])];
      this.pushTri(pA, pB, qB, n0, n0, n1, [0, 0], [0, 1], [1, 1], col, matId);
      this.pushTri(pA, qB, qA, n0, n1, n1, [0, 0], [1, 1], [1, 0], col, matId);
    }
  }

  /**
   * Bryła z konturu: zaokrąglona krawędź (ćwierćelipsa) + gładkie boki + spód.
   * opts: drop - spadek krawędzi w Z, roundBack - zaokrąglenie również spodu,
   *       insetFn/dropFn - lokalna szerokość i spadek fazy (np. ścięcie pod przedramię).
   */
  pushExtrudedPoly(rawPts, zBot, zTop, bevelMm, topCol, sideCol, topMat, sideMat, zFn = null, domeFn = null, opts = {}) {
    const pts = ensureCCW(rawPts);
    const n = pts.length;
    if (n < 3) return;
    const tris = triangulateSimplePoly(pts);
    const { avg, start, end } = outlineNormals(pts);
    const height = zTop - zBot;
    const baseZ = (x, y) => (zFn ? zFn(x, y) : zTop);
    const topZ = (x, y) => baseZ(x, y) + (domeFn ? domeFn(x, y) : 0);
    const drops = pts.map(p => (opts.dropFn ? opts.dropFn(p[0], p[1]) : (opts.drop ?? bevelMm * 0.45)));
    const insets = limitInsets(pts, avg, pts.map(p => (opts.insetFn ? opts.insetFn(p[0], p[1]) : bevelMm)));
    // Na ostrych narożnikach dwusieczna jest dłuższa, żeby odsunięcie od obu krawędzi było równe
    const miter = avg.map((v, i) => 1 / Math.max(0.35, v[0] * start[i][0] + v[1] * start[i][1]));
    const steps = bevelMm > 0.1 ? (bevelMm >= 1.5 ? 5 : 2) : 0;

    const ringPt = (i, k, back) => {
      const a = (k / Math.max(1, steps)) * Math.PI * 0.5;
      const ins = steps ? insets[i] * miter[i] * (1 - Math.cos(a)) : 0;
      const x = pts[i][0] - avg[i][0] * ins;
      const y = pts[i][1] - avg[i][1] * ins;
      if (back) return [x, y, baseZ(pts[i][0], pts[i][1]) - height + drops[i] * (1 - Math.sin(a))];
      const dome = domeFn ? domeFn(x, y) * Math.sin(a) : 0;
      return [x, y, baseZ(x, y) + dome - (steps ? drops[i] * (1 - Math.sin(a)) : 0)];
    };
    const ringN = (nrm, i, k, back) => {
      const a = (k / Math.max(1, steps)) * Math.PI * 0.5;
      const o = Math.cos(a) * drops[i];
      return norm3([nrm[0] * o, nrm[1] * o, (back ? -1 : 1) * Math.sin(a) * insets[i] + 1e-6]);
    };
    const pushRounding = (back, col, matId) => {
      for (let i = 0; i < n; i++) {
        const ni = (i + 1) % n;
        for (let k = 0; k < steps; k++) {
          const a0 = ringPt(i, k, back);
          const b0 = ringPt(ni, k, back);
          const a1 = ringPt(i, k + 1, back);
          const b1 = ringPt(ni, k + 1, back);
          const na0 = ringN(start[i], i, k, back);
          const nb0 = ringN(end[i], ni, k, back);
          const na1 = ringN(start[i], i, k + 1, back);
          const nb1 = ringN(end[i], ni, k + 1, back);
          this.pushTri(a0, b0, b1, na0, nb0, nb1, [0, 0], [1, 0], [1, 1], col, matId);
          this.pushTri(a0, b1, a1, na0, nb1, na1, [0, 0], [1, 1], [0, 1], col, matId);
        }
      }
    };

    // Płaszczyzna górna (wypukły top jest zagęszczany, żeby kopuła była gładka)
    const flatPoly = (back) => {
      const ring = pts.map((_, i) => ringPt(i, steps, back));
      const poly = steps > 0 ? ensureCCW(cleanInsetPoly(pts, ring, insets)) : ring;
      const polyTris = triangulateSimplePoly(poly);
      // Ostre narożniki małych elementów (odsunięcie < 0.9) zostają przy triangulacji konturu
      return (poly.length >= 3 && polyTris.length === poly.length - 2 && poly.length > ring.length * 0.5)
        ? { ring: poly, tris: polyTris }
        : { ring, tris };
    };
    const top = flatPoly(false);
    const flatTris = domeFn ? subdivideTris(top.ring, top.tris, 26) : top.tris.map(t => t.map(i => top.ring[i]));
    const nrmAt = (x, y) => norm3([
      (topZ(x - 0.5, y) - topZ(x + 0.5, y)),
      (topZ(x, y - 0.5) - topZ(x, y + 0.5)),
      1
    ]);
    for (const t of flatTris) {
      const [a, b, c] = t.map(p => [p[0], p[1], topZ(p[0], p[1])]);
      this.pushTri(a, b, c, nrmAt(a[0], a[1]), nrmAt(b[0], b[1]), nrmAt(c[0], c[1]),
        [a[0] * 0.01, a[1] * 0.01], [b[0] * 0.01, b[1] * 0.01], [c[0] * 0.01, c[1] * 0.01], topCol, topMat);
    }
    pushRounding(false, topCol, topMat);

    const backRound = Boolean(opts.roundBack) && steps > 0;
    const outerTop = pts.map((_, i) => ringPt(i, 0, false));
    const outerBot = pts.map((p, i) => (backRound
      ? ringPt(i, 0, true)
      : [p[0], p[1], baseZ(p[0], p[1]) - height]));
    for (let i = 0; i < n; i++) {
      const ni = (i + 1) % n;
      const n0 = [start[i][0], start[i][1], 0];
      const n1 = [end[i][0], end[i][1], 0];
      this.pushTri(outerTop[i], outerBot[i], outerBot[ni], n0, n0, n1, [0, 0], [0, 1], [1, 1], sideCol, sideMat);
      this.pushTri(outerTop[i], outerBot[ni], outerTop[ni], n0, n1, n1, [0, 0], [1, 1], [1, 0], sideCol, sideMat);
    }
    if (backRound) pushRounding(true, sideCol, sideMat);
    const down = [0, 0, -1];
    const bottom = backRound ? flatPoly(true) : { ring: outerBot, tris };
    const zBack = backRound ? ringPt(0, steps, true)[2] : null;
    for (const [ia, ib, ic] of bottom.tris) {
      const [a, b, c] = [ia, ic, ib].map(i => [bottom.ring[i][0], bottom.ring[i][1], backRound ? zBack : bottom.ring[i][2]]);
      this.pushTri(a, b, c, down, down, down, [0, 0], [1, 0], [0, 1], sideCol, sideMat);
    }
  }

  /** Klocek z zaokrąglonymi górnymi krawędziami (siodełka, blokady, przystawki). */
  pushRoundedBox(x1, y1, x2, y2, zBot, zTop, r, col, matId, zFn = null) {
    const pts = [];
    const c = Math.min(r * 1.4, (x2 - x1) * 0.45, (y2 - y1) * 0.45);
    [[x2 - c, y1 + c, -0.5], [x2 - c, y2 - c, 0], [x1 + c, y2 - c, 0.5], [x1 + c, y1 + c, 1]].forEach(([cx, cy, a0]) => {
      for (let k = 0; k <= 3; k++) {
        const a = (a0 + k / 6) * Math.PI;
        pts.push([cx + c * Math.cos(a), cy + c * Math.sin(a)]);
      }
    });
    this.pushExtrudedPoly(pts, zBot, zTop, r, col, col, matId, matId, zFn, null, { drop: r });
  }

  /** Siatka [rząd][kolumna] punktów z normalnymi liczonymi z sąsiadów (gładkie przejścia lofta). */
  pushGrid(P, colFn, matId) {
    const R = P.length;
    const C = P[0].length;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const N = P.map((row, r) => row.map((_, c) => {
      const dr = sub(P[Math.min(R - 1, r + 1)][c], P[Math.max(0, r - 1)][c]);
      const dc = sub(P[r][Math.min(C - 1, c + 1)], P[r][Math.max(0, c - 1)]);
      return norm3(cross3(dr, dc));
    }));
    for (let r = 0; r < R - 1; r++) {
      for (let c = 0; c < C - 1; c++) {
        for (const [i, j] of [[r, c], [r + 1, c], [r + 1, c + 1], [r, c], [r + 1, c + 1], [r, c + 1]]) {
          this.pushVertex(P[i][j], N[i][j], [P[i][j][0] * 0.01, j / C], colFn(P[i][j][0]), matId);
        }
      }
    }
  }

  /** Rurka wzdłuż łamanej (struny na główce, zwoje na kołkach, wajcha). */
  pushTube(path, radius, segs, col, matId) {
    const P = path.map((p, i) => {
      const a = path[Math.max(0, i - 1)];
      const b = path[Math.min(path.length - 1, i + 1)];
      const dir = norm3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const ref = Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const u = norm3(cross3(dir, ref));
      const v = cross3(dir, u);
      const ring = [];
      for (let k = 0; k <= segs; k++) {
        const ang = (k / segs) * Math.PI * 2;
        const nrm = [0, 1, 2].map(j => u[j] * Math.cos(ang) + v[j] * Math.sin(ang));
        ring.push({ p: [0, 1, 2].map(j => p[j] + nrm[j] * radius), n: nrm });
      }
      return ring;
    });
    for (let r = 0; r < P.length - 1; r++) {
      for (let c = 0; c < segs; c++) {
        for (const q of [P[r][c], P[r + 1][c], P[r + 1][c + 1], P[r][c], P[r + 1][c + 1], P[r][c + 1]]) {
          this.pushVertex(q.p, q.n, [0, 0], col, matId);
        }
      }
    }
  }

  /** Płaski wzór (inkrustacja) ułożony dokładnie na promieniu podstrunnicy. */
  pushSurfacePoly(rawPts, model, nStr, lift, col, matId) {
    const pts = ensureCCW(rawPts);
    for (const tri of subdivideTris(pts, triangulateSimplePoly(pts), 6)) {
      for (const [x, y] of tri) {
        this.pushVertex(
          [x, y, getFretboardSurfaceZ(model, x, y, nStr) + lift],
          norm3([0, y / model.fbRadiusMm, 1]),
          [x * 0.01, y * 0.01], col, matId
        );
      }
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

// Najwyższy punkt wypukłego topu (baza + kopuła 8.5 mm) zostaje tuż pod podstrunnicą
const LES_PAUL_TOP_Z = -8.7;

function evalLesPaulTopZ(model, contours, x, y) {
  const baseTop = LES_PAUL_TOP_Z;
  const cx = (contours.joinX + contours.bridgeX) * 0.48;
  const dx = (x - cx) / 180;
  const dy = y / 145;
  const r2 = Math.min(1, dx * dx + dy * dy);
  const dome = (model.archtopDomeMm || 8.5) * Math.pow(Math.max(0, 1 - r2), 1.35);
  return baseTop + dome;
}

function armContour(x, y, bridgeX) {
  const d = x - (bridgeX - 648);
  return y > 0 ? smooth01((d - 590) / 70) * smooth01((790 - d) / 60) * smooth01((y - 40) / 60) : 0;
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

  // Superstrat RG: HH + hardtail (zdj. 6) albo HSH + Floyd Rose (superstrat_fr, zdj. 4-5)
  const isFloyd = (model.bridgeStyle === 'floyd');
  const black = [0.055, 0.055, 0.062];
  const pole = [0.62, 0.64, 0.68];
  const saddleCol = hwCol.map(v => Math.min(1, v * 1.35));
  const neckPuX = Math.max(fretToPhysicalMm(24.35, model.scaleLenMm) + 24, joinX + 54);
  const bridgePuX = bridgeX - 41;
  const halfSpan = (px) => Math.abs(getStringYMm(model, px, 0, nStr)) + 9;

  [neckPuX, bridgePuX].forEach(px => {
    const hs = halfSpan(px);
    // Uszy mocujące + dwie cewki z nabiegunnikami
    mw.pushRoundedBox(px - 8, -hs - 7, px + 8, hs + 7, -1.0, 1.6, 0.6, black, 6);
    [-1, 1].forEach(sg => mw.pushCylinderZ(px, sg * (hs + 3.8), 1.5, 2.3, 1.9, 1.7, 14, hwCol, 4));
    mw.pushRoundedBox(px - 18.5, -hs, px + 18.5, hs, -1.0, 3.2, 0.8, black, 6);
    [-9.2, 9.2].forEach(dx => {
      mw.pushRoundedBox(px + dx - 8.6, -hs + 1, px + dx + 8.6, hs - 1, 3.0, 5.4, 0.9, [0.075, 0.075, 0.085], 6);
      for (let s = 0; s < nStr; s++) {
        mw.pushCylinderZ(px + dx, getStringYMm(model, px, s, nStr), 5.3, 5.9, 2.3, 2.0, 16, pole, 4);
      }
    });
  });

  if (isFloyd) {
    // Środkowy single-coil (HSH)
    const midPuX = (neckPuX + bridgePuX) * 0.5;
    const hsm = halfSpan(midPuX);
    mw.pushRoundedBox(midPuX - 9, -hsm - 2, midPuX + 9, hsm + 2, -1.0, 5.0, 1.2, black, 6);
    for (let s = 0; s < nStr; s++) {
      mw.pushCylinderZ(midPuX, getStringYMm(model, midPuX, s, nStr), 4.9, 5.6, 2.3, 2.1, 16, pole, 4);
    }

    // Floyd Rose: wnęka, słupki, płyta, siodełka blokowane, śruby i mikrostroiki
    const hb = halfSpan(bridgeX);
    mw.pushRoundedBox(bridgeX - 20, -hb - 6, bridgeX + 50, hb + 6, -2.0, 0.12, 0.1, [0.012, 0.012, 0.015], 6);
    [-1, 1].forEach(sg => {
      mw.pushCylinderZ(bridgeX - 10, sg * (hb + 0.5), 0.0, 4.4, 4.8, 4.6, 24, hwCol, 4);
      mw.pushCylinderZ(bridgeX - 10, sg * (hb + 0.5), 4.3, 4.5, 2.4, 2.4, 6, black, 6);
    });
    mw.pushRoundedBox(bridgeX - 9, -hb, bridgeX + 24, hb, 0.8, 3.0, 0.8, hwCol, 4);
    mw.pushRoundedBox(bridgeX + 22, -hb + 2, bridgeX + 42, hb - 2, 0.8, 4.6, 1.4, hwCol, 4);
    for (let s = 0; s < nStr; s++) {
      const sy = getStringYMm(model, bridgeX, s, nStr);
      mw.pushRoundedBox(bridgeX - 5, sy - 4.0, bridgeX + 17, sy + 4.0, 2.9, 5.1, 0.7, saddleCol, 4);
      mw.pushRoundedBox(bridgeX + 5, sy - 3.2, bridgeX + 15, sy + 3.2, 5.0, 7.0, 0.8, hwCol, 4);
      mw.pushCylinderZ(bridgeX - 1.5, sy, 5.0, 5.8, 1.9, 1.7, 14, pole, 4);
      // Długa śruba blokująca + radełkowany mikrostroik
      mw.pushCylinderAxis([bridgeX + 15, sy, 5.4], [bridgeX + 47, sy, 6.4], 1.7, 12, saddleCol, 4);
      mw.pushCylinderZ(bridgeX + 34, sy, 4.4, 10.2, 3.5, 3.3, 20, saddleCol, 4);
    }
    // Wajcha po stronie wiolinowej
    const ay = -(hb - 2);
    mw.pushCylinderZ(bridgeX + 10, ay, 2.8, 8.0, 4.4, 4.0, 20, hwCol, 4);
    const arm = [];
    for (let k = 0; k <= 20; k++) {
      const t = k / 20;
      arm.push([bridgeX + 10 - 96 * smooth01(t * 0.62) * 1.25, ay - 16 * smooth01(t * 1.4) - 10 * t, 8 + 14 * smooth01(t * 2.2)]);
    }
    mw.pushTube(arm, 2.4, 14, saddleCol, 4);
    const e0 = arm[18];
    const e1 = arm[20];
    mw.pushTube([e0, e1, [e1[0] + (e1[0] - e0[0]) * 0.6, e1[1] + (e1[1] - e0[1]) * 0.6, e1[2]]], 3.3, 14, black, 6);
  } else {
    // Stały mostek z indywidualnymi siodełkami i śrubami menzury (zdj. 6)
    const hb = halfSpan(bridgeX);
    mw.pushRoundedBox(bridgeX - 11, -hb + 1, bridgeX + 31, hb - 1, 0.0, 2.6, 0.8, hwCol, 4);
    mw.pushRoundedBox(bridgeX + 27, -hb + 1, bridgeX + 31, hb - 1, 2.0, 7.4, 0.8, hwCol, 4);
    for (let s = 0; s < nStr; s++) {
      const sy = getStringYMm(model, bridgeX, s, nStr);
      mw.pushRoundedBox(bridgeX - 4, sy - 4.3, bridgeX + 14, sy + 4.3, 2.5, 5.0, 0.8, saddleCol, 4);
      [-2.7, 2.7].forEach(dy => mw.pushCylinderZ(bridgeX + 3, sy + dy, 4.9, 6.2, 1.0, 0.9, 8, pole, 4));
      mw.pushCylinderAxis([bridgeX + 13, sy, 4.4], [bridgeX + 28, sy, 4.4], 1.1, 8, pole, 4);
      mw.pushCylinderZ(bridgeX + 21, sy, 2.4, 2.75, 2.2, 2.2, 14, black, 6);
    }
  }

  // Sterowanie po stronie wiolinowej: 2 gałki, przełącznik 5-poz. i zaczepy paska
  [[618, -72], [669.5, -121]].forEach(([kx0, ky]) => {
    const kx = kx0 + bridgeX - 648;
    mw.pushCylinderZ(kx, ky, 0.0, 1.0, 10.2, 10.0, 32, hwCol, 4);
    mw.pushCylinderZ(kx, ky, 1.0, 14.5, 9.0, 8.5, 32, hwCol, 4);
    mw.pushCylinderZ(kx, ky, 14.5, 15.4, 8.5, 7.4, 32, hwCol, 4, saddleCol);
    mw.pushRoundedBox(kx - 7.4, ky - 0.5, kx - 1.5, ky + 0.5, 15.0, 15.6, 0.1, [0.9, 0.9, 0.9], 6);
  });
  const swX = bridgeX - 52;
  const slot = [[-19, -8.5], [-18.2, -10.4], [18.6, 6.6], [18, 8.6]].map(([dx, dy]) => [swX - dx, -104 + dy]);
  mw.pushExtrudedPoly(slot, -1.0, 0.25, 0.05, [0.01, 0.01, 0.012], [0.01, 0.01, 0.012], 6, 6);
  [-1, 1].forEach(sg => mw.pushCylinderZ(swX - sg * 23, -104 + sg * 10.8, 0.0, 1.2, 2.6, 2.2, 14, hwCol, 4));
  mw.pushCylinderAxis([swX + 9, -108.4, 0], [swX + 10, -108.8, 9], 1.6, 10, hwCol, 4);
  mw.pushCylinderAxis([swX + 10, -108.8, 6], [swX + 11, -109.2, 16], 3.4, 16, black, 6);
  const midZ = -model.bodyThicknessMm * 0.5;
  [[[334, 106], [-0.93, 0.36]], [[783, 6], [1, 0.05]]].forEach(([[bx0, by], [dx, dy]]) => {
    const bx = bx0 + bridgeX - 648;
    const at = (l) => [bx + dx * l, by + dy * l, midZ];
    mw.pushCylinderAxis(at(-1), at(9), 3.4, 16, hwCol, 4);
    mw.pushCylinderAxis(at(9), at(12.5), 6.6, 20, hwCol, 4);
  });
}

function buildNeckAndFretboard(mw, model, nStr) {
  const scaleLenMm = model.scaleLenMm;
  const fMax = 24.35;
  const xEnd = fretToPhysicalMm(fMax, scaleLenMm);
  const segsY = 12;

  const colA = model.colors.boardA;
  const colB = model.colors.boardB;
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

    // Boczne ścianki podstrunnicy (z=0 .. krawędź korony) z bindingiem lub drewnem
    const zEdge = 2.6;
    const wallMat = model.hasBinding ? 6 : 1;
    const wallCol = model.hasBinding ? colBind : colB;
    mw.pushFlatTri([x0, -hw0, zEdge], [x0, -hw0, 0], [x1, -hw1, 0], wallCol, wallMat);
    mw.pushFlatTri([x0, -hw0, zEdge], [x1, -hw1, 0], [x1, -hw1, zEdge], wallCol, wallMat);
    mw.pushFlatTri([x1, hw1, zEdge], [x1, hw1, 0], [x0, hw0, 0], wallCol, wallMat);
    mw.pushFlatTri([x1, hw1, zEdge], [x0, hw0, 0], [x0, hw0, zEdge], wallCol, wallMat);
    if (model.hasBinding) {
      const bw = 1.5;
      const ztTop0 = getFretboardSurfaceZ(model, x0, -hw0, nStr) + 0.05;
      const ztIn0 = getFretboardSurfaceZ(model, x0, -hw0 + bw, nStr) + 0.05;
      const ztTop1 = getFretboardSurfaceZ(model, x1, -hw1, nStr) + 0.05;
      const ztIn1 = getFretboardSurfaceZ(model, x1, -hw1 + bw, nStr) + 0.06;
      mw.pushQuad([x0, -hw0, ztTop0], [x1, -hw1, ztTop1], [x1, -hw1 + bw, ztIn1], [x0, -hw0 + bw, ztIn0], colBind, 6);
      const zbTop0 = getFretboardSurfaceZ(model, x0, hw0, nStr) + 0.05;
      const zbIn0 = getFretboardSurfaceZ(model, x0, hw0 - bw, nStr) + 0.05;
      const zbTop1 = getFretboardSurfaceZ(model, x1, hw1, nStr) + 0.05;
      const zbIn1 = getFretboardSurfaceZ(model, x1, hw1 - bw, nStr) + 0.06;
      mw.pushQuad([x0, hw0 - bw, zbIn0], [x1, hw1 - bw, zbIn1], [x1, hw1, zbTop1], [x0, hw0, zbTop0], colBind, 6);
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
    const sideDotCol = model.hasBinding ? [0.05, 0.05, 0.055] : [0.92, 0.90, 0.84]; // czarne kropki na jasnym bindingu
    const sz = 1.1;
    const zC = 1.3;
    mw.pushQuad(
      [mx - sz, hwM + 0.14, zC + sz],
      [mx + sz, hwM + 0.14, zC + sz],
      [mx + sz, hwM + 0.14, zC - sz],
      [mx - sz, hwM + 0.14, zC - sz],
      sideDotCol, model.hasBinding ? 6 : 5, [0, 1, 0]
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
        const mz = getFretboardSurfaceZ(model, mx, my, nStr) + 0.14;
        mw.pushCylinderZ(mx, my, mz - 0.1, mz, 2.7, 2.7, 12, inlayCol, 5);
      });
    }
  }

  // 4. Siodełko na x = 0: zwykłe albo blokada z 3 klockami i śrubami imbusowymi (zdj. 4)
  const hwNut = getNeckHalfW(model, 0, nStr);
  if (model.hasLockingNut) {
    const hwCol = model.colors.hardware;
    const shelf = model.headOffsetMm || 7;
    mw.pushRoundedBox(-shelf + 0.4, -hwNut - 0.4, 0.4, hwNut + 0.4, -0.4, 3.4, 0.6, hwCol, 4);
    const crown = getFretboardCrownDropMm(model, hwNut);
    for (let k = 0; k < 3; k++) {
      const sa = Math.round((k * nStr) / 3);
      const sb = Math.max(sa, Math.round(((k + 1) * nStr) / 3) - 1);
      const yMid = (getStringYMm(model, 0, sa, nStr) + getStringYMm(model, 0, sb, nStr)) * 0.5;
      const half = hwNut / 3 - 0.5;
      const zc = 3.3 + (k === 1 ? crown * 0.8 : crown * 0.3);
      mw.pushRoundedBox(-shelf + 1.0, yMid - half, -0.6, yMid + half, 3.0, zc + 4.0, 1.5, hwCol, 4);
      mw.pushCylinderZ(-shelf * 0.5, yMid, zc + 3.8, zc + 6.6, 3.5, 3.2, 24, hwCol, 4);
      mw.pushCylinderZ(-shelf * 0.5, yMid, zc + 6.55, zc + 6.75, 1.75, 1.75, 6, [0.01, 0.01, 0.012], 6);
    }
  } else {
    // Przekrój siodełka przeciągnięty po promieniu podstrunnicy, z pełnymi bokami
    const nutW = 4.2;
    const rows = [];
    for (let iy = 0; iy <= 16; iy++) {
      const y = lerp(-hwNut, hwNut, iy / 16);
      const zt = getFretboardSurfaceZ(model, 0, y, nStr) + 1.5;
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

  // 5. 24 prawdziwe zaokrąglone progi (smukły profil 6-segmentowy z gładką koroną chrom-nikiel)
  const fretCol = [0.86, 0.88, 0.92];
  const halfFw = 0.70;
  const fretH = 1.28;
  const fretYSegs = 10;
  const fretCrossSegs = 8;
  for (let f = 1; f <= 24; f++) {
    const fx = fretToPhysicalMm(f, scaleLenMm);
    const hwF = getNeckHalfW(model, fx, nStr) - 0.35;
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
    // Sfazowane końcówki progu
    for (const sg of [-1, 1]) {
      const zb = getFretboardSurfaceZ(model, fx, hwF, nStr) - 0.06;
      const nCap = norm3([0, sg, 0.45]);
      for (let ic = 0; ic < fretCrossSegs; ic++) {
        const at = (k) => {
          const a = (-0.48 + (0.96 * k) / fretCrossSegs) * Math.PI;
          return [fx + Math.sin(a) * halfFw, sg * hwF, zb + Math.cos(a) * fretH];
        };
        mw.pushTri([fx, sg * (hwF + 0.45), zb], at(ic), at(ic + 1), nCap, nCap, nCap, [0, 0], [0, 0], [0, 0], fretCol, 4);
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
  const xHeel = contours.joinX + (isRg ? 46 : 10);
  const neckDepth = (x) => 16.2 + (Math.max(0, x) / Math.max(1, contours.joinX)) * 2.4;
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
  for (let x = xHeel; x > 0.5; x -= 14) stations.push(x);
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
    const ey = lerp(1.0, 0.05, flat);
    const ez = lerp(0.88, 0.05, flat);
    const row = [[x, lo, zTop]];
    for (let k = 0; k <= K; k++) {
      const a = (k / K) * Math.PI;
      const ca = Math.cos(a);
      const y = -Math.sign(ca) * Math.pow(Math.abs(ca), ey);
      const dz = (k === 0 || k === K) ? 0 : Math.pow(Math.sin(a), ez);
      row.push([x, lerp(lo, hi, (y + 1) * 0.5), lerp(zSide, zBack, dz)]);
    }
    row.push([x, hi, zTop]);
    return row;
  });
  const { neckBack, headSide, binding, headFace } = model.colors;
  mw.pushGrid(loft, (x) => {
    const t = smooth01(-x / 24);
    return [0, 1, 2].map(i => lerp(neckBack[i], headSide[i], t));
  }, 3);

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

  // Płaska belka dociskowa strun za blokadą siodełka (zdj. 4)
  let retainer = null;
  if (model.hasLockingNut) {
    const retX = -(headOff + 9);
    const hwRet = getNeckHalfW(model, 0, nStr) + 1.0;
    const z = headZFn(retX);
    retainer = { x: retX, z: z + 2.1 };
    mw.pushRoundedBox(retX - 3.2, -hwRet, retX + 3.2, hwRet, z + 2.4, z + 5.4, 1.1, hwCol, 4);
    [-1, 1].forEach(sg => {
      mw.pushCylinderZ(retX, sg * hwRet * 0.62, z, z + 6.2, 2.5, 2.3, 16, hwCol, 4);
      mw.pushCylinderZ(retX, sg * hwRet * 0.62, z + 6.15, z + 6.35, 1.2, 1.2, 6, [0.01, 0.01, 0.012], 6);
    });
  }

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
  const z0 = getFretboardSurfaceZ(model, 0, y0, nStr) + 1.75;
  const wrapR = rPost * 0.92 + r;
  const zWrap = t.postZ + 5.6;
  const path = [[0, y0, z0]];
  if (retainer) {
    const yr = lerp(y0, t.postY, 0.18);
    path.push([retainer.x + 3.4, yr, retainer.z], [retainer.x - 3.4, yr, retainer.z]);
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
    const bodyPts = ensureCCW(samplePathCmds(contours.bodyCmds, isRgBody ? 5 : 18));
    const isSinglecut = (model.bodyStyle === 'singlecut');
    const bodyTopBaseZ = isSinglecut ? LES_PAUL_TOP_Z : 0.0;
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
      archDome,
      isRgBody ? {
        drop: model.edgeDropMm,
        roundBack: model.roundBack,
        // Ścięcie pod przedramię po stronie basowej (szeroki refleks na zdj. 6)
        insetFn: (x, y) => model.bevelMm + 26 * armContour(x, y, contours.bridgeX),
        dropFn: (x, y) => model.edgeDropMm + 6 * armContour(x, y, contours.bridgeX)
      } : {}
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
