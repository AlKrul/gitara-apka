/**
 * Narzędzia siatki 3D współdzielone przez model gitary, osprzęt i scenerie:
 * krzywe, triangulacja (także z otworami), odsuwanie konturów oraz MeshWriter.
 * Czysty moduł ES bez zależności DOM.
 *
 * Format wierzchołka (stride = 12 floatów):
 *   [px, py, pz, nx, ny, nz, u, v, r, g, b, matId]
 */

import { getFretboardSurfaceZ } from './guitarBlueprints.js';

export const VERTEX_STRIDE = 12;

export function norm3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

export function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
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

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smooth01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Trianguluje kontur z dowolną liczbą otworów (frezy pod przetworniki, mostek, szczelina przełącznika). */
export function triangulatePolyWithHoles(rawOuter, rawHoles) {
  let poly = ensureCCW(rawOuter);
  const holes = rawHoles
    .map(h => ensureCCW(h).reverse())
    .sort((a, b) => Math.max(...b.map(p => p[0])) - Math.max(...a.map(p => p[0])));
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  const crosses = (a, b, ring) => ring.some((p, i) => {
    const q = ring[(i + 1) % ring.length];
    if (same(p, a) || same(q, a) || same(p, b) || same(q, b)) return false;
    return segmentsIntersect2D(a, b, p, q);
  });
  const used = [];
  holes.forEach((hole, hi) => {
    const m = hole.reduce((best, p, i) => (p[0] > hole[best][0] ? i : best), 0);
    const from = hole[m];
    const order = poly
      .map((p, i) => ({ i, d: Math.hypot(p[0] - from[0], p[1] - from[1]) }))
      .sort((a, b) => a.d - b.d);
    const hit = order.find(({ i }) => !used.some(u => same(u, poly[i]))
      && !crosses(from, poly[i], poly) && !holes.slice(hi).some(h => crosses(from, poly[i], h)));
    if (!hit) return;
    used.push(poly[hit.i], from);
    const loop = [...hole.slice(m), ...hole.slice(0, m + 1)];
    poly = [...poly.slice(0, hit.i + 1), ...loop, ...poly.slice(hit.i)];
  });

  const idx = poly.map((_, i) => i);
  const tris = [];
  let i = 0;
  for (let guard = 0; idx.length > 3 && guard < poly.length * poly.length; guard++) {
    const m = idx.length;
    const [ia, ib, ic] = [idx[(i - 1 + m) % m], idx[i % m], idx[(i + 1) % m]];
    const [a, b, c] = [poly[ia], poly[ib], poly[ic]];
    const isEar = cross2(a, b, c) > 1e-9 && !idx.some(k => {
      const p = poly[k];
      return !same(p, a) && !same(p, b) && !same(p, c) && pointInTriangle2D(p, a, b, c);
    });
    if (isEar) {
      tris.push([ia, ib, ic]);
      idx.splice(i % m, 1);
      i %= idx.length;
    } else {
      i = (i + 1) % m;
    }
  }
  if (idx.length === 3) tris.push([...idx]);
  return { pts: poly, tris };
}

/** Zaokrąglony prostokąt (CCW) wyśrodkowany w (cx, cy). */
export function roundedRect(cx, cy, w, h, r, steps = 4) {
  const c = Math.min(r, w * 0.5, h * 0.5);
  const pts = [];
  [[1, -1, -0.5], [1, 1, 0], [-1, 1, 0.5], [-1, -1, 1]].forEach(([sx, sy, a0]) => {
    for (let k = 0; k <= steps; k++) {
      const a = (a0 + (0.5 * k) / steps) * Math.PI;
      const p = [cx + sx * (w * 0.5 - c) + c * Math.cos(a), cy + sy * (h * 0.5 - c) + c * Math.sin(a)];
      const q = pts[pts.length - 1];
      if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) pts.push(p);
    }
  });
  const [a, b] = [pts[0], pts[pts.length - 1]];
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= 1e-6) pts.pop(); // pełne koło: bez zdublowanego szwu
  return pts;
}

/** Dzieli trójkąty na mniejsze, bez pęknięć (o podziale krawędzi decyduje wyłącznie jej długość). */
export function subdivideTris(pts, tris, maxLen) {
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
export function clipPolyX(pts, xCut, keepAbove) {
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
export function outlineNormals(pts, creaseCos = 0.86) {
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

/**
 * Szerokość fazy ograniczona promieniem największego okręgu wpisanego stycznie w danym punkcie konturu.
 * Dopóki odsunięcie jest mniejsze od tego promienia, sąsiednie promienie się nie krzyżują,
 * więc pasek zaokrąglenia i płaska płyta mają te same punkty (bez szczelin na rogach korpusu).
 */
export function limitInsets(pts, avg, want) {
  const n = pts.length;
  const lim = want.map((w, i) => {
    if (w <= 1.5) return w;
    const o = pts[i];
    let r = Infinity;
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const dx = pts[k][0] - o[0];
      const dy = pts[k][1] - o[1];
      const inward = -(dx * avg[i][0] + dy * avg[i][1]);
      if (inward > 1e-6) r = Math.min(r, (dx * dx + dy * dy) / (2 * inward));
    }
    return Math.min(w, r * 0.8);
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

export class MeshWriter {
  constructor() {
    this.data = [];
    this.xf = null;
  }

  /**
   * Rysuje w lokalnym układzie: punkt (x, y, z) trafia do o + x*u + y*v + z*w (u, v, w - wersory).
   * Transformacje można zagnieżdżać.
   */
  withTransform({ o = [0, 0, 0], u = [1, 0, 0], v = [0, 1, 0], w = [0, 0, 1] }, draw) {
    const prev = this.xf;
    const dir = (d) => (prev ? [0, 1, 2].map(i => prev.u[i] * d[0] + prev.v[i] * d[1] + prev.w[i] * d[2]) : d);
    this.xf = {
      o: prev ? dir(o).map((c, i) => c + prev.o[i]) : o,
      u: dir(u),
      v: dir(v),
      w: dir(w)
    };
    draw();
    this.xf = prev;
  }

  pushVertex(p, n, uv, col, matId) {
    if (this.xf) {
      const { o, u, v, w } = this.xf;
      p = [0, 1, 2].map(i => o[i] + u[i] * p[0] + v[i] * p[1] + w[i] * p[2]);
      n = [0, 1, 2].map(i => u[i] * n[0] + v[i] * n[1] + w[i] * n[2]);
    }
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

  /**
   * Bryła obrotowa wokół osi Z. profile: [[r, z], ...] od dołu do góry.
   * flute: { n, depth, z0, z1 } - radełkowanie (pionowe ząbki) na odcinku z0..z1.
   */
  pushRevolve(cx, cy, profile, segs, col, matId, { flute = null } = {}) {
    const segN = [];
    for (let k = 0; k < profile.length - 1; k++) {
      const dr = profile[k + 1][0] - profile[k][0];
      const dz = profile[k + 1][1] - profile[k][1];
      const l = Math.hypot(dr, dz) || 1;
      segN.push([dz / l, -dr / l]);
    }
    const blend = (a, b) => {
      if (!a || !b || a[0] * b[0] + a[1] * b[1] < 0.72) return null;
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
      return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    for (let k = 0; k < profile.length - 1; k++) {
      const [r0, z0] = profile[k];
      const [r1, z1] = profile[k + 1];
      const nLo = blend(segN[k - 1], segN[k]) || segN[k];
      const nHi = blend(segN[k], segN[k + 1]) || segN[k];
      const cut = flute && Math.min(z0, z1) >= flute.z0 - 1e-6 && Math.max(z0, z1) <= flute.z1 + 1e-6 && Math.abs(z1 - z0) > 1e-6;
      const count = cut ? flute.n * 2 : segs;
      if (cut) { // pierścienie domykające szczelinę między ząbkami a gładką częścią bryły
        for (const [r, z, nz] of [[r0, z0, -1], [r1, z1, 1]]) {
          this.pushRevolve(cx, cy, [[r, z], [r - flute.depth * 1.2, z + nz * 1e-3]], segs, col, matId);
        }
      }
      for (let i = 0; i < count; i++) {
        const a0 = (i / count) * Math.PI * 2;
        const a1 = ((i + 1) / count) * Math.PI * 2;
        const d0 = cut && i % 2 === 1 ? flute.depth : 0;
        const d1 = cut && i % 2 === 0 ? flute.depth : 0;
        const at = (r, a, z) => [cx + r * Math.cos(a), cy + r * Math.sin(a), z];
        const p00 = at(r0 - d0, a0, z0);
        const p10 = at(r0 - d1, a1, z0);
        const p11 = at(r1 - d1, a1, z1);
        const p01 = at(r1 - d0, a0, z1);
        if (cut) {
          this.pushFlatTri(p00, p10, p11, col, matId);
          this.pushFlatTri(p00, p11, p01, col, matId);
          continue;
        }
        const nAt = (nn, a) => [nn[0] * Math.cos(a), nn[0] * Math.sin(a), nn[1]];
        const pole = [0, 0, Math.sign(segN[k][1]) || 1]; // wierzchołek na osi: bez stożkowego cieniowania
        if (r0 > 1e-6) this.pushTri(p00, p10, p11, nAt(nLo, a0), nAt(nLo, a1), r1 > 1e-6 ? nAt(nHi, a1) : pole, [0, 0], [1, 0], [1, 1], col, matId);
        if (r1 > 1e-6) this.pushTri(p00, p11, p01, r0 > 1e-6 ? nAt(nLo, a0) : pole, nAt(nHi, a1), nAt(nHi, a0), [0, 0], [1, 1], [0, 1], col, matId);
      }
    }
  }

  /** Płaski wielokąt na wysokości z (dno frezu, naklejka, wnętrze gniazda). */
  pushFlatPoly(rawPts, z, col, matId) {
    const pts = ensureCCW(rawPts);
    const up = [0, 0, 1];
    for (const t of triangulateSimplePoly(pts)) {
      const [a, b, c] = t.map(i => [pts[i][0], pts[i][1], z]);
      this.pushTri(a, b, c, up, up, up, [0, 0], [1, 0], [0, 1], col, matId);
    }
  }

  /** Śruba z prawdziwym gniazdem 3D: hex (imbus), cross (krzyżak) albo slot (nacięcie). */
  pushScrew(cx, cy, z, r, h, col, matId, { drive = 'hex', dark = [0.012, 0.012, 0.014], countersunk = false, angle = 0 } = {}) {
    const rad = Math.max(0.15, Number(r) || 1);
    const ht = Math.max(0.15, Number(h) || 0.5);
    const rBevel = rad * 0.85;
    const wallCol = col.map(v => v * 0.28);
    const up = [0, 0, 1];
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);

    this.withTransform({ o: [cx, cy, z], u: [ca, sa, 0], v: [-sa, ca, 0], w: [0, 0, 1] }, () => {
      if (drive === 'slot') {
        const sw = rad * 0.145;
        const sd = Math.min(ht * 0.56, rad * 0.42);
        const zBot = Math.max(0.05, ht - sd);
        const zRim = zBot + (ht - zBot) * 0.52;
        const lowerProf = countersunk
          ? [[rad * 0.45, -ht * 0.55], [rad * 0.92, zBot * 0.7], [rad, zBot]]
          : [[rad, 0], [rad, zBot]];
        this.pushRevolve(0, 0, lowerProf, 20, col, matId);

        const xSlot = Math.sqrt(Math.max(0.002, rad * rad - sw * sw));
        const b0 = Math.asin(Math.min(0.92, sw / rBevel));
        const a0 = Math.asin(Math.min(0.92, sw / rad));
        const arcSteps = 10;

        for (const sg of [1, -1]) {
          for (let k = 0; k < arcSteps; k++) {
            const t0 = k / arcSteps;
            const t1 = (k + 1) / arcSteps;
            const aa0 = lerp(a0, Math.PI - a0, t0);
            const aa1 = lerp(a0, Math.PI - a0, t1);
            const bb0 = lerp(b0, Math.PI - b0, t0);
            const bb1 = lerp(b0, Math.PI - b0, t1);

            const r0 = [rad * Math.cos(aa0), sg * rad * Math.sin(aa0)];
            const r1 = [rad * Math.cos(aa1), sg * rad * Math.sin(aa1)];
            const v0 = [rBevel * Math.cos(bb0), sg * rBevel * Math.sin(bb0)];
            const v1 = [rBevel * Math.cos(bb1), sg * rBevel * Math.sin(bb1)];
            const s0 = [v0[0], sg * sw];
            const s1 = [v1[0], sg * sw];

            const nr0 = norm3([r0[0], r0[1], 0.1]);
            const nr1 = norm3([r1[0], r1[1], 0.1]);
            const nb0 = norm3([v0[0], v0[1], rad]);
            const nb1 = norm3([v1[0], v1[1], rad]);
            const nWall = [0, -sg, 0];

            if (sg > 0) {
              this.pushTri([r0[0], r0[1], zBot], [r1[0], r1[1], zBot], [r1[0], r1[1], zRim], nr0, nr1, nr1, [0, 0], [1, 0], [1, 1], col, matId);
              this.pushTri([r0[0], r0[1], zBot], [r1[0], r1[1], zRim], [r0[0], r0[1], zRim], nr0, nr1, nr0, [0, 0], [1, 1], [0, 1], col, matId);
              this.pushTri([r0[0], r0[1], zRim], [r1[0], r1[1], zRim], [v1[0], v1[1], ht], nr0, nr1, nb1, [0, 0], [1, 0], [1, 1], col, matId);
              this.pushTri([r0[0], r0[1], zRim], [v1[0], v1[1], ht], [v0[0], v0[1], ht], nr0, nb1, nb0, [0, 0], [1, 1], [0, 1], col, matId);
              this.pushQuad([s0[0], s0[1], ht], [v0[0], v0[1], ht], [v1[0], v1[1], ht], [s1[0], s1[1], ht], col, matId, up);
              this.pushQuad([s1[0], s1[1], ht], [s0[0], s0[1], ht], [s0[0], s0[1], zBot], [s1[0], s1[1], zBot], wallCol, 7, nWall);
            } else {
              this.pushTri([r1[0], r1[1], zBot], [r0[0], r0[1], zBot], [r0[0], r0[1], zRim], nr1, nr0, nr0, [0, 0], [1, 0], [1, 1], col, matId);
              this.pushTri([r1[0], r1[1], zBot], [r0[0], r0[1], zRim], [r1[0], r1[1], zRim], nr1, nr0, nr1, [0, 0], [1, 1], [0, 1], col, matId);
              this.pushTri([r1[0], r1[1], zRim], [r0[0], r0[1], zRim], [v0[0], v0[1], ht], nr1, nr0, nb0, [0, 0], [1, 0], [1, 1], col, matId);
              this.pushTri([r1[0], r1[1], zRim], [v0[0], v0[1], ht], [v1[0], v1[1], ht], nr1, nb0, nb1, [0, 0], [1, 1], [0, 1], col, matId);
              this.pushQuad([v0[0], v0[1], ht], [s0[0], s0[1], ht], [s1[0], s1[1], ht], [v1[0], v1[1], ht], col, matId, up);
              this.pushQuad([s0[0], s0[1], ht], [s1[0], s1[1], ht], [s1[0], s1[1], zBot], [s0[0], s0[1], zBot], wallCol, 7, nWall);
            }
          }
          // Małe zaślepki zamykające końce rowka między rBevel a r
          const xB = rBevel * Math.cos(b0);
          for (const side of [1, -1]) {
            const pOuter = [side * xSlot, sg * sw, zRim];
            const pOuterB = [side * xSlot, sg * sw, zBot];
            const pInner = [side * xB, sg * sw, ht];
            const pInnerB = [side * xB, sg * sw, zBot];
            const nIn = [0, -sg, 0];
            if (side * sg > 0) {
              this.pushTri(pOuterB, pOuter, pInner, nIn, nIn, nIn, [0, 0], [1, 0], [1, 1], wallCol, 7);
              this.pushTri(pOuterB, pInner, pInnerB, nIn, nIn, nIn, [0, 0], [1, 1], [0, 1], wallCol, 7);
            } else {
              this.pushTri(pOuter, pOuterB, pInnerB, nIn, nIn, nIn, [0, 0], [1, 0], [1, 1], wallCol, 7);
              this.pushTri(pOuter, pInnerB, pInner, nIn, nIn, nIn, [0, 0], [1, 1], [0, 1], wallCol, 7);
            }
          }
        }
        this.pushQuad([-xSlot, -sw, zBot], [xSlot, -sw, zBot], [xSlot, sw, zBot], [-xSlot, sw, zBot], dark, 7, up);
        return;
      }

      const outerProf = countersunk
        ? [[rad * 0.45, -ht * 0.55], [rad, ht * 0.65], [rBevel, ht]]
        : [[rad, 0], [rad, ht * 0.74], [rBevel, ht]];
      this.pushRevolve(0, 0, outerProf, 24, col, matId);

      if (drive === 'hex') {
        const rHex = rad * 0.54;
        const rApothem = rHex * Math.cos(Math.PI / 6);
        const depth = Math.min(ht * 0.74, rad * 0.58);
        const zBot = ht - depth;
        const rimSegs = 24;
        const hexRadAt = (ang) => {
          const sector = Math.PI / 3;
          const local = ((ang % sector) + sector) % sector - sector * 0.5;
          return rApothem / Math.cos(local);
        };
        for (let k = 0; k < rimSegs; k++) {
          const a0 = (k / rimSegs) * Math.PI * 2;
          const a1 = ((k + 1) / rimSegs) * Math.PI * 2;
          const o0 = [rBevel * Math.cos(a0), rBevel * Math.sin(a0), ht];
          const o1 = [rBevel * Math.cos(a1), rBevel * Math.sin(a1), ht];
          const h0 = hexRadAt(a0);
          const h1 = hexRadAt(a1);
          const i0 = [h0 * Math.cos(a0), h0 * Math.sin(a0), ht];
          const i1 = [h1 * Math.cos(a1), h1 * Math.sin(a1), ht];
          this.pushTri(o0, o1, i1, up, up, up, [0, 0], [1, 0], [1, 1], col, matId);
          this.pushTri(o0, i1, i0, up, up, up, [0, 0], [1, 1], [0, 1], col, matId);
        }
        const hexRing = Array.from({ length: 6 }, (_, k) => {
          const a = (k / 6) * Math.PI * 2;
          return [rHex * Math.cos(a), rHex * Math.sin(a)];
        });
        for (let k = 0; k < 6; k++) {
          const a = hexRing[k];
          const b = hexRing[(k + 1) % 6];
          const midA = ((k + 0.5) / 6) * Math.PI * 2;
          const nIn = [-Math.cos(midA), -Math.sin(midA), 0];
          this.pushQuad([a[0], a[1], ht], [b[0], b[1], ht], [b[0], b[1], zBot], [a[0], a[1], zBot], wallCol, 7, nIn);
          this.pushTri([0, 0, zBot], [a[0], a[1], zBot], [b[0], b[1], zBot], up, up, up, [0.5, 0.5], [0, 0], [1, 0], dark, 7);
        }
        return;
      }

      // Prawdziwe 3D wgłębienie krzyżowe Phillips (12 wierzchołków)
      const arm = rad * 0.62;
      const tw = rad * 0.145;
      const depth = Math.min(ht * 0.62, rad * 0.44);
      const zBot = ht - depth;
      const crossVerts = [
        [arm, -tw], [arm, tw], [tw, tw], [tw, arm], [-tw, arm], [-tw, tw],
        [-arm, tw], [-arm, -tw], [-tw, -tw], [-tw, -arm], [tw, -arm], [tw, -tw]
      ];
      const nV = crossVerts.length;
      for (let k = 0; k < nV; k++) {
        const a = crossVerts[k];
        const b = crossVerts[(k + 1) % nV];
        const aa = Math.atan2(a[1], a[0]);
        let bb = Math.atan2(b[1], b[0]);
        if (bb <= aa) bb += Math.PI * 2;
        const nSub = (bb - aa) > 0.35 ? 2 : 1;
        for (let s = 0; s < nSub; s++) {
          const t0 = s / nSub;
          const t1 = (s + 1) / nSub;
          const ang0 = lerp(aa, bb, t0);
          const ang1 = lerp(aa, bb, t1);
          const i0 = [lerp(a[0], b[0], t0), lerp(a[1], b[1], t0), ht];
          const i1 = [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1), ht];
          const o0 = [rBevel * Math.cos(ang0), rBevel * Math.sin(ang0), ht];
          const o1 = [rBevel * Math.cos(ang1), rBevel * Math.sin(ang1), ht];
          this.pushTri(o0, o1, i1, up, up, up, [0, 0], [1, 0], [1, 1], col, matId);
          this.pushTri(o0, i1, i0, up, up, up, [0, 0], [1, 1], [0, 1], col, matId);
        }
        const nIn = norm3([-(b[1] - a[1]), b[0] - a[0], 0]);
        this.pushQuad([a[0], a[1], ht], [b[0], b[1], ht], [b[0], b[1], zBot], [a[0], a[1], zBot], wallCol, 7, nIn);
      }
      this.pushQuad([-arm, -tw, zBot], [arm, -tw, zBot], [arm, tw, zBot], [-arm, tw, zBot], dark, 7, up);
      this.pushQuad([-tw, -arm, zBot], [tw, -arm, zBot], [tw, arm, zBot], [-tw, arm, zBot], dark, 7, up);
    });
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
   *       insetFn/dropFn - lokalna szerokość i spadek fazy (np. ścięcie pod przedramię),
   *       backInsetFn/backDropFn - to samo dla spodu (wybranie pod brzuch, stopka gryfu),
   *       holes - otwory w górnej płaszczyźnie (frezy).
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
    const wantTop = pts.map(p => (opts.insetFn ? opts.insetFn(p[0], p[1]) : bevelMm));
    const wantBack = opts.backInsetFn ? pts.map(p => opts.backInsetFn(p[0], p[1])) : wantTop;
    const topInsets = limitInsets(pts, avg, wantTop);
    const backInsets = opts.backInsetFn ? limitInsets(pts, avg, wantBack) : topInsets;
    // Zwężona faza (czubek rogu) ma proporcjonalnie mniejszy spadek, więc kąt ścięcia się nie zmienia
    const scaled = (drop, inset, want) => (want > 1.5 ? drop * (inset / want) : drop);
    const topDrops = pts.map((p, i) => scaled(opts.dropFn ? opts.dropFn(p[0], p[1]) : (opts.drop ?? bevelMm * 0.45), topInsets[i], wantTop[i]));
    const backDrops = opts.backDropFn
      ? pts.map((p, i) => scaled(opts.backDropFn(p[0], p[1]), backInsets[i], wantBack[i]))
      : topDrops;
    // Na ostrych narożnikach dwusieczna jest dłuższa, żeby odsunięcie od obu krawędzi było równe
    const miter = avg.map((v, i) => 1 / Math.max(0.35, v[0] * start[i][0] + v[1] * start[i][1]));
    const steps = opts.steps ?? (bevelMm > 0.1 ? (bevelMm >= 1.5 ? 5 : 2) : 0);

    const ringPt = (i, k, back) => {
      const insets = back ? backInsets : topInsets;
      const drops = back ? backDrops : topDrops;
      const a = (k / Math.max(1, steps)) * Math.PI * 0.5;
      const ins = steps ? insets[i] * miter[i] * (1 - Math.cos(a)) : 0;
      const x = pts[i][0] - avg[i][0] * ins;
      const y = pts[i][1] - avg[i][1] * ins;
      if (back) return [x, y, baseZ(pts[i][0], pts[i][1]) - height + drops[i] * (1 - Math.sin(a))];
      const dome = domeFn ? domeFn(x, y) * Math.sin(a) : 0;
      return [x, y, baseZ(x, y) + dome - (steps ? drops[i] * (1 - Math.sin(a)) : 0)];
    };
    const ringN = (nrm, i, k, back) => {
      const insets = back ? backInsets : topInsets;
      const drops = back ? backDrops : topDrops;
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
      const cut = !back && opts.holes?.length ? opts.holes : null;
      if (cut) {
        const { pts: hp, tris: ht } = triangulatePolyWithHoles(ring, cut);
        return { ring: hp, tris: ht };
      }
      const ringTris = triangulateSimplePoly(ring);
      if (signedPolygonArea(ring) > 0 && ringTris.length === n - 2) return { ring, tris: ringTris };
      const poly = steps > 0 ? ensureCCW(cleanInsetPoly(pts, ring, back ? backInsets : topInsets)) : ring;
      const polyTris = triangulateSimplePoly(poly);
      // Ostre narożniki małych elementów (odsunięcie < 0.9) zostają przy triangulacji konturu
      return (poly.length >= 3 && polyTris.length === poly.length - 2 && poly.length > ring.length * 0.5)
        ? { ring: poly, tris: polyTris }
        : { ring, tris };
    };
    const top = flatPoly(false);
    const flatTris = domeFn ? subdivideTris(top.ring, top.tris, 13) : top.tris.map(t => t.map(i => top.ring[i]));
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

  /** Rurka wzdłuż łamanej (struny na główce, zwoje na kołkach, wajcha); radius może być listą promieni. */
  pushTube(path, radius, segs, col, matId) {
    // Transport równoległy ramki: przekrój nie skręca się na łukach
    let side = null;
    const P = path.map((p, i) => {
      const a = path[Math.max(0, i - 1)];
      const b = path[Math.min(path.length - 1, i + 1)];
      const dir = norm3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      if (!side) side = cross3(dir, Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
      const along = dot3(side, dir);
      const u = norm3([0, 1, 2].map(j => side[j] - dir[j] * along));
      side = u;
      const v = cross3(dir, u);
      const ring = [];
      for (let k = 0; k <= segs; k++) {
        const ang = (k / segs) * Math.PI * 2;
        const nrm = [0, 1, 2].map(j => u[j] * Math.cos(ang) + v[j] * Math.sin(ang));
        const r = Array.isArray(radius) ? radius[i] : radius;
        ring.push({ p: [0, 1, 2].map(j => p[j] + nrm[j] * r), n: nrm });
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
