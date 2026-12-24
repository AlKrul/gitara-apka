/**
 * Osprzęt modeli gitar: przetworniki, mostki (Floyd Rose, stały, Tune-O-Matic, basowy, akustyczny),
 * blokada siodełka, gałki, przełączniki, zaczepy paska i gniazdo jack.
 * Wymiary w mm w układzie z guitarBlueprints.js; wysokości strun pochodzą z getStringRestZ,
 * więc siodełka i nabiegunniki zawsze pasują do strun rysowanych w nakładce 2D.
 */

import {
  getBridgeHalfSpan,
  getFretboardCrownDropMm,
  getFretboardEndX,
  getLesPaulTopZ,
  getNutHalfW,
  getStringRestZ,
  getStringYMm
} from './guitarBlueprints.js';
import { ensureCCW, lerp, norm3, outlineNormals, roundedRect, samplePathCmds, smooth01 } from './meshWriter.js';
import {
  IBANEZ_EDGE_REF_HALF_SPAN,
  IBANEZ_EDGE_REF_SADDLE_Z,
  IBANEZ_EDGE_WING_SPLIT_Y,
  getIbanezEdgeParts
} from './assets/ibanezBridgeMesh.js';
import { IBANEZ_HW_META, getIbanezHardwareParts } from './assets/ibanezHardwareParts.js';

const BLACK = [0.055, 0.055, 0.062];
const BOBBIN = [0.085, 0.085, 0.095];
const TAPE = [0.050, 0.048, 0.048];
const CAVITY = [0.050, 0.046, 0.044];
const STEEL = [0.66, 0.68, 0.72];
const BRASS = [0.72, 0.58, 0.34];
const METAL = 4;
const PLASTIC = 6;
const MATTE = 7;

const lighten = (c, k) => c.map(v => Math.min(1, v * k));

/** Bryła o przekroju w płaszczyźnie XZ, wyciągnięta wzdłuż Y od y0 do y1 (punkty: [x, z] względem ox, oz). */
function extrudeY(mw, profile, ox, oz, y0, y1, bevel, col, mat, opts = {}) {
  mw.withTransform({ o: [ox, 0, oz], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] }, () => {
    mw.pushExtrudedPoly(profile, y0, y1, bevel, col, col, mat, mat, null, null, { roundBack: true, drop: bevel, ...opts });
  });
}

/** Wyfrezowana kieszeń: ściany od z = zTop w dół oraz dno. */
function pushCavity(mw, hole, zTop, depth) {
  mw.pushWall(ensureCCW(hole), () => zTop, () => zTop - depth, CAVITY, MATTE);
  mw.pushFlatPoly(hole, zTop - depth, lighten(CAVITY, 0.7), MATTE);
}

// =========================================================
// Superstrat: rozmieszczenie i frezy
// =========================================================

const BOBBIN_W = 17.8;

// Ramka i styl otwartych szpul dla superstrata hardtail (bez Floyd Rose)
const BOBBIN_RING_COL = [0.068, 0.070, 0.078];
const BEZEL_COL = [0.048, 0.048, 0.054];
const TAPE_RING_COL = [0.036, 0.036, 0.040];
const CAVITY_RING_COL = [0.028, 0.026, 0.028];
const OXIDE_PLATE_COL = [0.075, 0.076, 0.084];
const OXIDE_SCREW_COL = [0.16, 0.17, 0.19];
const POLE_SATIN_COL = [0.56, 0.58, 0.62];
const BRASS_DARK_COL = [0.42, 0.34, 0.22];
const DARK_RING_COL = [0.015, 0.015, 0.019];

const BEZEL_OUTER_W = 44.0;
const BEZEL_INNER_W = 38.5;
const BEZEL_PAD_OUTER_LEN = 21.0;
const BEZEL_PAD_INNER_LEN = 3.2;
const BEZEL_R_OUT = 3.0;
const BEZEL_R_IN = 1.8;
const BEZEL_BEVEL = 0.65;

/**
 * Zwraca kontur CCW zaokrąglonego prostokąta o dokładnie stałej liczbie wierzchołków
 * (`4 * (steps + 1)`), startując z narożnika (+X, -Y) — umożliwia łączenie pierścieni 1:1.
 */
function exactRoundedRect(cx, cy, w, h, r, steps = 5) {
  const c = Math.max(0.05, Math.min(r, w * 0.49, h * 0.49));
  const hw = w * 0.5 - c;
  const hh = h * 0.5 - c;
  const pts = [];
  const corners = [
    [1, -1, -Math.PI * 0.5],
    [1, 1, 0],
    [-1, 1, Math.PI * 0.5],
    [-1, -1, Math.PI]
  ];
  for (const [sx, sy, a0] of corners) {
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (k / steps) * (Math.PI * 0.5);
      pts.push([cx + sx * hw + c * Math.cos(a), cy + sy * hh + c * Math.sin(a)]);
    }
  }
  return pts;
}

/**
 * Rzeźbiona, szczelna (watertight) czarna ramka humbuckera ze skośnym profilem wzdłuż X,
 * ostrą fazą 0.65 mm, 4 narożnymi śrubami Phillips oraz 2 bocznymi śrubami regulacji wysokości.
 */
function pushHumbuckerBezel(mw, pu, zBody) {
  const { x: px, len, role } = pu;
  const outerLen = len + BEZEL_PAD_OUTER_LEN;
  const innerLen = len + BEZEL_PAD_INNER_LEN;
  const steps = 5;

  const oPts = exactRoundedRect(px, 0, BEZEL_OUTER_W, outerLen, BEZEL_R_OUT, steps);
  const iPts = exactRoundedRect(px, 0, BEZEL_INNER_W, innerLen, BEZEL_R_IN, steps);
  const { avg: oAvg } = outlineNormals(oPts);
  const { avg: iAvg } = outlineNormals(iPts);
  const n = oPts.length;

  const hFront = role === 'bridge' ? 5.2 : 4.0;
  const hRear = role === 'bridge' ? 6.4 : 5.0;
  const zTopAt = (x) => {
    const t = Math.max(0, Math.min(1, (x - (px - BEZEL_OUTER_W * 0.5)) / BEZEL_OUTER_W));
    return zBody + lerp(hFront, hRear, t);
  };
  const slopeAngle = Math.atan2(hRear - hFront, BEZEL_OUTER_W);

  const bevOut = BEZEL_BEVEL;
  const bevIn = BEZEL_BEVEL * 0.68;

  const ringOuterBot = oPts.map(([x, y]) => [x, y, zBody - 0.35]);
  const ringOuterShd = oPts.map(([x, y]) => [x, y, zTopAt(x) - bevOut]);
  const ringOuterTop = oPts.map(([x, y], i) => {
    const ix = x - oAvg[i][0] * bevOut;
    const iy = y - oAvg[i][1] * bevOut;
    return [ix, iy, zTopAt(ix)];
  });
  const ringInnerTop = iPts.map(([x, y], i) => {
    const ox = x + iAvg[i][0] * bevIn;
    const oy = y + iAvg[i][1] * bevIn;
    return [ox, oy, zTopAt(ox)];
  });
  const ringInnerShd = iPts.map(([x, y]) => [x, y, zTopAt(x) - bevIn]);
  const ringInnerBot = iPts.map(([x, y]) => [x, y, zBody - 4.0]);

  const rings = [ringOuterBot, ringOuterShd, ringOuterTop, ringInnerTop, ringInnerShd, ringInnerBot];
  const nSlope = norm3([-(hRear - hFront) / BEZEL_OUTER_W, 0, 1]);

  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r];
    const B = rings[r + 1];
    const isTop = (r === 2);
    for (let i = 0; i < n; i++) {
      const ni = (i + 1) % n;
      if (isTop) {
        mw.pushQuad(A[i], A[ni], B[ni], B[i], BEZEL_COL, PLASTIC, nSlope);
      } else {
        mw.pushQuad(A[i], A[ni], B[ni], B[i], BEZEL_COL, PLASTIC);
      }
    }
  }

  const cu = Math.cos(slopeAngle);
  const su = Math.sin(slopeAngle);
  const pushRingScrew = (sx, sy, rad, ht, angle) => {
    const sz = zTopAt(sx);
    mw.withTransform({ o: [sx, sy, sz], u: [cu, 0, su], v: [0, 1, 0], w: [-su, 0, cu] }, () => {
      mw.pushFlatPoly(roundedRect(0, 0, (rad + 0.16) * 2, (rad + 0.16) * 2, rad + 0.16, 4), 0.015, DARK_RING_COL, MATTE);
      mw.pushScrew(0, 0, 0.02, rad, ht, OXIDE_SCREW_COL, METAL, { drive: 'cross', countersunk: true, angle });
    });
  };

  const wingMidY = (innerLen + outerLen) * 0.25;
  const cornerX = BEZEL_OUTER_W * 0.5 - 4.5;
  [-1, 1].forEach(sy => {
    const yCorner = sy * (outerLen * 0.5 - 4.0);
    [-1, 1].forEach(sx => {
      pushRingScrew(px + sx * cornerX, yCorner, 1.65, 0.55, (sx + sy * 2) * 0.27);
    });
    pushRingScrew(px, sy * wingMidY, 1.85, 0.62, sy * 0.35);
  });
}

/**
 * Otwarty humbucker w rzeźbionej ramce montażowej (wyłącznie `superstrat` hardtail).
 */
function pushRingedHumbucker(mw, model, nStr, pu, zBody) {
  const { x: px, len, role } = pu;
  const zTop = getStringRestZ(model, px, Math.abs(getStringYMm(model, px, 0, nStr)), nStr) - 3.6;
  const zFn = (x, y) => zTop + getFretboardCrownDropMm(model, len * 0.5) - getFretboardCrownDropMm(model, y);
  const zBase = zTop - 11.2;

  mw.pushWall(ensureCCW(pu.route), () => zBody, () => zBody - 16.0, CAVITY_RING_COL, MATTE);
  mw.pushFlatPoly(pu.route, zBody - 16.0, lighten(CAVITY_RING_COL, 0.72), MATTE);

  mw.pushExtrudedPoly(
    roundedRect(px, 0, BOBBIN_W * 2 + 0.6, len - 1.2, 3.6, 5),
    zBase - 1.1, zBase, 0.22, OXIDE_PLATE_COL, OXIDE_PLATE_COL, METAL, METAL
  );
  pushHumbuckerBezel(mw, pu, zBody);

  mw.pushExtrudedPoly(roundedRect(px, 0, 1.2, len - 9.0, 0.45, 2), zBase, zTop - 2.2, 0, TAPE_RING_COL, TAPE_RING_COL, MATTE, MATTE);
  [-1, 1].forEach(sg => {
    mw.pushRevolve(px, sg * (len * 0.5 - 6.6), [
      [0.85, zTop - 2.25], [0.85, zTop - 1.82], [0.65, zTop - 1.72], [0, zTop - 1.72]
    ], 12, BRASS_DARK_COL, METAL);
  });

  const bobbinR = 5.8;
  const poleR = 2.02;
  const boreR = 2.28;
  const slotAngles = [-0.22, 0.26, -0.08, 0.31, -0.17, 0.14, -0.11, 0.20];

  [-1, 1].forEach(sg => {
    const cx = px + sg * (BOBBIN_W * 0.5 + 0.45);
    const yOuterHole = Math.abs(getStringYMm(model, cx, 0, nStr)) + 4.8;

    mw.pushExtrudedPoly(roundedRect(cx, 0, BOBBIN_W - 2.6, len - 2.6, Math.max(2.0, bobbinR - 1.0), 6), zBase + 1.35, zTop - 1.35, 0, TAPE_RING_COL, TAPE_RING_COL, MATTE, MATTE);
    mw.pushExtrudedPoly(roundedRect(cx, 0, BOBBIN_W - 2.0, len - 2.0, Math.max(1.8, bobbinR - 0.8), 6), zBase + 2.8, zTop - 2.5, 0, TAPE_RING_COL, TAPE_RING_COL, MATTE, MATTE);

    mw.pushExtrudedPoly(roundedRect(cx, 0, BOBBIN_W, len, bobbinR, 6), zBase + 0.1, zBase + 1.5, 0.25, BOBBIN_RING_COL, BOBBIN_RING_COL, PLASTIC, PLASTIC);
    mw.pushExtrudedPoly(roundedRect(cx, 0, BOBBIN_W, len, bobbinR, 6), zTop - 1.45, zTop, 0.42, BOBBIN_RING_COL, BOBBIN_RING_COL, PLASTIC, PLASTIC, zFn, null, { drop: 0.42, steps: 3 });

    const zHoleNeg = zFn(cx, -yOuterHole);
    mw.pushRevolve(cx, -yOuterHole, [[1.20, zHoleNeg + 0.01], [0.92, zHoleNeg + 0.03]], 16, [0.13, 0.13, 0.15], PLASTIC);
    mw.pushFlatPoly(roundedRect(cx, -yOuterHole, 1.84, 1.84, 0.92, 5), zHoleNeg + 0.04, DARK_RING_COL, MATTE);

    const zHolePos = zFn(cx, yOuterHole);
    mw.pushFlatPoly(roundedRect(cx, yOuterHole, 2.00, 2.00, 0.22, 2), zHolePos + 0.02, [0.13, 0.13, 0.15], PLASTIC);
    mw.pushFlatPoly(roundedRect(cx, yOuterHole, 1.56, 1.56, 0.16, 2), zHolePos + 0.04, DARK_RING_COL, MATTE);

    for (let s = 0; s < nStr; s++) {
      const y = getStringYMm(model, cx, s, nStr);
      const z = zFn(cx, y);
      mw.pushRevolve(cx, y, [[boreR, z + 0.015], [poleR + 0.04, z + 0.035]], 24, DARK_RING_COL, MATTE);

      if (role === 'bridge' && sg > 0) {
        mw.pushScrew(cx, y, z - 0.25, poleR, 1.05, POLE_SATIN_COL, METAL, { drive: 'hex', angle: s * 0.45 });
      } else if (role === 'neck' && sg < 0) {
        mw.pushScrew(cx, y, z - 0.25, poleR, 1.05, POLE_SATIN_COL, METAL, { drive: 'slot', angle: slotAngles[s % slotAngles.length] || 0 });
      } else {
        mw.pushRevolve(cx, y, [
          [poleR, z - 0.25],
          [poleR, z + 0.30],
          [poleR - 0.32, z + 0.54],
          [0, z + 0.56]
        ], 24, POLE_SATIN_COL, METAL);
      }
    }
  });
}

/** Pomocnik rysujący uproszczoną część CAD z bufora (pos, norm, idx, groups). */
function pushCadPart(mw, part, palette, matByTag, mapP, mapN) {
  const { pos, norm, idx, groups } = part;
  const vCount = pos.length / 3;
  const px = new Float32Array(vCount);
  const py = new Float32Array(vCount);
  const pz = new Float32Array(vCount);
  const nx = new Float32Array(vCount);
  const ny = new Float32Array(vCount);
  const nz = new Float32Array(vCount);
  for (let i = 0; i < vCount; i++) {
    const i3 = i * 3;
    const p = mapP(pos[i3], pos[i3 + 1], pos[i3 + 2]);
    px[i] = p[0]; py[i] = p[1]; pz[i] = p[2];
    const n = mapN(norm[i3], norm[i3 + 1], norm[i3 + 2]);
    nx[i] = n[0]; ny[i] = n[1]; nz[i] = n[2];
  }
  for (const [matTag, start, count] of groups) {
    const c = palette[matTag] || [0.2, 0.2, 0.22];
    const mId = matByTag[matTag] ?? METAL;
    for (let i = start; i < start + count; i += 3) {
      const a = idx[i], b = idx[i + 1], d = idx[i + 2];
      mw.pushTri(
        [px[a], py[a], pz[a]], [px[b], py[b], pz[b]], [px[d], py[d], pz[d]],
        [nx[a], ny[a], nz[a]], [nx[b], ny[b], nz[b]], [nx[d], ny[d], nz[d]],
        [0, 0], [1, 0], [0, 1], c, mId
      );
    }
  }
}

/** Ciasny frez direct-mount z zaokrąglonymi zatokami na ciemne uszy bazy (superstrat_fr HSH). */
function directMountRoute(px, len, halfW, padY, earHalfW, earExtraY, outerR, earR = 2.4) {
  const l = len * 0.5 + padY;
  const t = l + earExtraY;
  const maxC = Math.max(0.6, Math.min(outerR, halfW - earHalfW - 0.5, l - 1.0));
  const ce = Math.max(0.5, Math.min(earR, earHalfW - 0.4, earExtraY - 0.4));
  const arcPts = (cx, cy, rad, aStart, aEnd, steps) => {
    const out = [];
    for (let k = 0; k <= steps; k++) {
      const a = lerp(aStart, aEnd, k / steps);
      out.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
    }
    return out;
  };
  const raw = [
    ...arcPts(halfW - maxC, -l + maxC, maxC, -Math.PI * 0.5, 0, 3),
    ...arcPts(halfW - maxC, l - maxC, maxC, 0, Math.PI * 0.5, 3),
    [earHalfW, l],
    ...arcPts(earHalfW - ce, t - ce, ce, 0, Math.PI * 0.5, 2),
    ...arcPts(-earHalfW + ce, t - ce, ce, Math.PI * 0.5, Math.PI, 2),
    [-earHalfW, l],
    ...arcPts(-halfW + maxC, l - maxC, maxC, Math.PI * 0.5, Math.PI, 3),
    ...arcPts(-halfW + maxC, -l + maxC, maxC, Math.PI, Math.PI * 1.5, 3),
    [-earHalfW, -l],
    ...arcPts(-earHalfW + ce, -t + ce, ce, Math.PI, Math.PI * 1.5, 2),
    ...arcPts(earHalfW - ce, -t + ce, ce, Math.PI * 1.5, Math.PI * 2, 2),
    [earHalfW, -l]
  ];
  const clean = [];
  for (const [x, y] of raw) {
    const wx = px + x;
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(wx - prev[0], y - prev[1]) > 0.08) clean.push([wx, y]);
  }
  if (clean.length > 2 && Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) <= 0.08) {
    clean.pop();
  }
  return ensureCCW(clean);
}

/** Obrys frezu pod humbucker montowany bezpośrednio: prostokąt cewek z węższymi zatokami na uszy. */
function humbuckerRoute(px, len) {
  const w = BOBBIN_W + 2.0;
  const l = len * 0.5 + 1.3;
  const e = 9.0;
  const t = l + 8.6;
  const c = 2.2;
  return [
    [w, -l + c], [w, l - c], [w - c, l], [e, l], [e, t - c], [e - c, t], [-e + c, t], [-e, t - c], [-e, l], [-w + c, l],
    [-w, l - c], [-w, -l + c], [-w + c, -l], [-e, -l], [-e, -t + c], [-e + c, -t], [e - c, -t], [e, -t + c], [e, -l], [w - c, -l]
  ].map(([x, y]) => [px + x, y]);
}

/** Wspólny układ osprzętu superstrata: korzysta z niego korpus (otwory) i osprzęt (bryły). */
export function getSuperstratLayout(model, contours, nStr) {
  const { bridgeX } = contours;
  const isFloyd = model.bridgeStyle === 'floyd';
  const off = bridgeX - 648;
  const neckPuX = getFretboardEndX(model) + (isFloyd ? 24.5 : 25.0);
  const bridgePuX = bridgeX - 42;
  const puLen = (px) => Math.abs(getStringYMm(model, px, 0, nStr)) * 2 + 15.5;
  const hb = getBridgeHalfSpan(model, nStr);
  const pickups = [
    { kind: 'humbucker', role: 'neck', x: neckPuX, len: puLen(neckPuX), drive: 'slug', mount: isFloyd ? 'direct' : 'bezel' },
    ...(isFloyd ? [{ kind: 'single', role: 'mid', x: (neckPuX + bridgePuX) * 0.5, len: puLen((neckPuX + bridgePuX) * 0.5), mount: 'direct' }] : []),
    { kind: 'humbucker', role: 'bridge', x: bridgePuX, len: puLen(bridgePuX), drive: 'hex', mount: isFloyd ? 'direct' : 'bezel' }
  ];
  for (const pu of pickups) {
    if (pu.kind === 'humbucker') {
      pu.route = pu.mount === 'bezel'
        ? roundedRect(pu.x, 0, BOBBIN_W * 2 + 2.8, pu.len + BEZEL_PAD_INNER_LEN - 0.6, 2.2, 4)
        : directMountRoute(pu.x, pu.len, 19.2, 2.8, 6.2, 9.0, 5.4, 2.8);
    } else {
      pu.route = directMountRoute(pu.x, pu.len + 1.8, 10.1, 1.8, 5.8, 8.8, 4.6, 3.0);
    }
  }
  const sw = { x: off + 596, y: -103, angle: Math.atan2(-7.6, 18.6) };
  const slot = roundedRect(0, 0, 27, 2.1, 1.0, 3).map(([x, y]) => [
    sw.x + x * Math.cos(sw.angle) - y * Math.sin(sw.angle),
    sw.y + x * Math.sin(sw.angle) + y * Math.cos(sw.angle)
  ]);
  const trem = isFloyd ? roundedRect(bridgeX + 18.5, 0, 77, (hb + 21) * 2, 7, 5) : null;
  return {
    isFloyd,
    pickups,
    sw,
    slot,
    trem,
    knobs: [[off + 618, -72], [off + 669.5, -120]],
    holes: [...pickups.map(p => p.route), slot, ...(trem ? [trem] : [])]
  };
}

/**
 * Otwarty humbucker direct-mount (`superstrat_fr`):
 * ciemna oksydowana blacha bazowa CAD z Guitar_Ibanez.glb + ultra-gładkie, masywne szpule
 * (gruba zaokrąglona górna flansza 2.55 mm, zero kanciastości) + pełna zewnętrzna owijka
 * materiałowa wokół obu cewek + autentyczne otworki technologiczne i nabiegunniki pod każdą struną.
 */
function pushHumbucker(mw, model, nStr, pu, zBody) {
  const { x: px, len } = pu;
  const hw = getIbanezHardwareParts();
  const zTop = getStringRestZ(model, px, Math.abs(getStringYMm(model, px, 0, nStr)), nStr) - 3.6;
  const hbPitch = Math.abs(getStringYMm(model, px, nStr - 1, nStr) - getStringYMm(model, px, 0, nStr));
  const yScale = (nStr === 6) ? (hbPitch / 48.65) : (len / 67.05);
  const invY = yScale !== 0 ? 1 / yScale : 1;
  const puPal = {
    1: [0.46, 0.48, 0.54],    // nabiegunniki CAD (gunmetal/steel)
    2: [0.075, 0.078, 0.088]  // ciemna oksydowana baza z uszami
  };
  const puMats = { 1: METAL, 2: METAL };

  mw.pushWall(ensureCCW(pu.route), () => zBody, () => zBody - 16.0, CAVITY_RING_COL, MATTE);
  mw.pushFlatPoly(pu.route, zBody - 16.0, lighten(CAVITY_RING_COL, 0.72), MATTE);

  // Ciemna oksydowana płyta bazowa CAD z uszami montażowymi
  pushCadPart(
    mw, hw.hbBaseplate, puPal, puMats,
    (x, y, z) => [px + x, y * yScale, zTop + z],
    (a, b, c) => (Math.abs(yScale - 1) < 0.01 ? [a, b, c] : norm3([a, b * invY, c]))
  );

  // Dyskretne ciemne śruby montażowe na uszach bazy
  [-1, 1].forEach(sg => {
    const ey = sg * (38.8 * yScale);
    mw.pushScrew(px, ey, zTop - 13.35, 2.0, 1.15, OXIDE_SCREW_COL, METAL, { drive: 'cross', countersunk: true, angle: sg * 0.3 });
  });

  // Wymiary gładkich, masywnych szpul dopasowane do frezu i bazy CAD
  const coilW = 17.55;
  const coilGap = 0.80;
  const coilOffX = (coilW + coilGap) * 0.5;
  const bobLen = 67.05 * yScale;
  const bobR = Math.min(7.55, coilW * 0.44);
  const zBaseSeat = zTop - 13.45;
  const flangeThick = 2.55;
  const bobCol = [0.068, 0.070, 0.078];
  const wrapCol = [0.030, 0.030, 0.036];

  // Pełna zewnętrzna owijka z czarnej taśmy materiałowej wokół OBIE cewek razem
  mw.pushExtrudedPoly(
    roundedRect(px, 0, coilW * 2 + coilGap - 1.30, bobLen - 1.30, Math.max(2.0, bobR - 0.75), 14),
    zBaseSeat + 0.9, zTop - flangeThick + 0.25, 0.24, wrapCol, wrapCol, MATTE, MATTE, null, null, { drop: 0.24, steps: 2 }
  );
  // Wewnętrzna przegroda taśmy wypełniająca szczelinę między cewkami tuż pod flanszami
  mw.pushExtrudedPoly(
    roundedRect(px, 0, 2.2, bobLen - 2.6, 0.9, 4),
    zBaseSeat + 1.0, zTop - flangeThick + 0.55, 0, wrapCol, wrapCol, MATTE, MATTE
  );

  // Dwie ultra-gładkie szpule z grubą, miękko zaokrągloną górną flanszą (zero fasetowania)
  [-1, 1].forEach(sg => {
    const cx = px + sg * coilOffX;

    // Dolna flansza osadzona bezpośrednio na bazie CAD
    mw.pushExtrudedPoly(
      roundedRect(cx, 0, coilW, bobLen, bobR, 12),
      zBaseSeat, zBaseSeat + 1.45, 0.25, bobCol, bobCol, PLASTIC, PLASTIC
    );

    // Masywna górna flansza (2.55 mm) z płynną 4-stopniową fazą
    mw.pushExtrudedPoly(
      roundedRect(cx, 0, coilW, bobLen, bobR, 14),
      zTop - flangeThick, zTop, 0.64, bobCol, bobCol, PLASTIC, PLASTIC, null, null, { drop: 0.64, steps: 4 }
    );

    // Autentyczne drobne otworki technologiczne między nabiegunnikami 1–2 i (N-1)–N
    if (nStr >= 4) {
      const yPinLo = 0.5 * (getStringYMm(model, cx, 0, nStr) + getStringYMm(model, cx, 1, nStr));
      const yPinHi = 0.5 * (getStringYMm(model, cx, nStr - 2, nStr) + getStringYMm(model, cx, nStr - 1, nStr));
      [yPinLo, yPinHi].forEach(yPin => {
        mw.pushRevolve(cx, yPin, [[0.82, zTop + 0.01], [0.58, zTop + 0.03]], 14, [0.042, 0.044, 0.050], PLASTIC);
        mw.pushFlatPoly(roundedRect(cx, yPin, 1.15, 1.15, 0.575, 6), zTop + 0.035, DARK_RING_COL, MATTE);
      });
    }

    // Dyskretne skrajne ślady formy wtryskowej (okrągły po -Y, kwadratowy po +Y)
    const yEnd = Math.abs(getStringYMm(model, cx, 0, nStr)) + 4.4;
    mw.pushRevolve(cx, -yEnd, [[0.92, zTop + 0.01], [0.70, zTop + 0.025]], 14, [0.048, 0.050, 0.056], PLASTIC);
    mw.pushFlatPoly(roundedRect(cx, -yEnd, 1.40, 1.40, 0.70, 5), zTop + 0.03, DARK_RING_COL, MATTE);
    mw.pushFlatPoly(roundedRect(cx, yEnd, 1.50, 1.50, 0.20, 2), zTop + 0.015, [0.048, 0.050, 0.056], PLASTIC);
    mw.pushFlatPoly(roundedRect(cx, yEnd, 1.16, 1.16, 0.14, 2), zTop + 0.025, DARK_RING_COL, MATTE);

    // Nabiegunniki dokładnie w osi każdej struny (4/6/7/8 str.)
    for (let s = 0; s < nStr; s++) {
      const y = getStringYMm(model, cx, s, nStr);
      if (pu.drive === 'hex') {
        mw.pushRevolve(cx, y, [[2.38, zTop + 0.01], [2.08, zTop + 0.03]], 24, DARK_RING_COL, MATTE);
        mw.pushScrew(cx, y, zTop - 0.35, 2.05, 1.05, [0.46, 0.48, 0.54], METAL, { drive: 'hex', angle: s * 0.45 });
      } else {
        mw.pushRevolve(cx, y, [[2.35, zTop + 0.01], [2.05, zTop + 0.03]], 24, DARK_RING_COL, MATTE);
        pushCadPart(
          mw, hw.hbPole, puPal, puMats,
          (x, py, z) => [cx + x, y + py, zTop + z],
          (a, b, c) => [a, b, c]
        );
      }
    }
  });
}

/**
 * Środkowy singiel direct-mount (`superstrat_fr`) wyodrębniony z Guitar_Ibanez.glb:
 * zaokrąglona osłona z integralnymi uszami i nabiegunnikami pod każdą struną.
 */
function pushSingleCoil(mw, model, nStr, pu, zBody) {
  const { x: px, len } = pu;
  const hw = getIbanezHardwareParts();
  const zTop = getStringRestZ(model, px, Math.abs(getStringYMm(model, px, 0, nStr)), nStr) - 3.9;
  const scPitch = Math.abs(getStringYMm(model, px, nStr - 1, nStr) - getStringYMm(model, px, 0, nStr));
  const yScale = (nStr === 6) ? (scPitch / 50.0) : ((len + 15.0) / 84.1);
  const invY = yScale !== 0 ? 1 / yScale : 1;
  const puPal = {
    0: [0.068, 0.070, 0.078],
    1: [0.46, 0.48, 0.54],
    2: [0.075, 0.078, 0.088]
  };
  const puMats = { 0: PLASTIC, 1: METAL, 2: MATTE };

  mw.pushWall(ensureCCW(pu.route), () => zBody, () => zBody - 16.0, CAVITY_RING_COL, MATTE);
  mw.pushFlatPoly(pu.route, zBody - 16.0, lighten(CAVITY_RING_COL, 0.72), MATTE);

  pushCadPart(
    mw, hw.scBody, puPal, puMats,
    (x, y, z) => [px + x, y * yScale, zTop + z],
    (a, b, c) => (Math.abs(yScale - 1) < 0.01 ? [a, b, c] : norm3([a, b * invY, c]))
  );

  // Dyskretne ciemne śruby montażowe na dolnych uszach singla (wewnątrz zatoki frezu, Z_rel = -19.80)
  [-1, 1].forEach(sg => {
    const ey = sg * (39.6 * yScale);
    mw.pushScrew(px, ey, zTop - 19.78, 1.75, 0.85, OXIDE_SCREW_COL, METAL, { drive: 'cross', countersunk: true, angle: sg * 0.25 });
  });

  const stagger = [0.22, 0.48, 0.72, 0.60, 0.14, 0.40, 0.28, 0.22];
  for (let s = 0; s < nStr; s++) {
    const y = getStringYMm(model, px, s, nStr);
    const st = stagger[s % stagger.length] || 0.35;
    pushCadPart(
      mw, hw.scPole, puPal, puMats,
      (x, py, z) => [px + x, y + py, zTop - 0.85 + st + z],
      (a, b, c) => [a, b, c]
    );
  }
}

// =========================================================
// Mostki
// =========================================================

/**
 * Mostek Ibanez Edge / Floyd Rose oraz wajcha wyodrębnione bezpośrednio z Guitar_Ibanez.glb.
 * Obsługuje 4, 6, 7 i 8 strun modularnie: płyta rozciągana jest wyłącznie w wewnętrznej
 * zatoce siodełek (skrzydełka pod trzpienie i wajchę pozostają sztywne), a tory mikrostroików
 * oraz siodełek instancjonowane są dokładnie w osi każdej struny.
 */
function pushFloydRose(mw, model, contours, nStr, zBody, trem) {
  const { bridgeX } = contours;
  const col = model.colors.hardware;
  const hb = getBridgeHalfSpan(model, nStr);
  const delta = Math.abs(hb - IBANEZ_EDGE_REF_HALF_SPAN) < 0.8 ? 0 : (hb - IBANEZ_EDGE_REF_HALF_SPAN);
  const splitY = IBANEZ_EDGE_WING_SPLIT_Y;
  const scaleInner = (splitY + delta) / splitY;
  const zOffset = 1.05;
  const zBase = zBody + zOffset;
  const parts = getIbanezEdgeParts();

  // Paleta dwutonowa cosmo-gunmetal / deep black-chrome + jasny chrom tulei i wajchy
  const palette = [
    lighten(col, 1.45),     // 0: Bridge_silver (płyta główna i siodełka)
    lighten(col, 0.45),     // 1: Bridge_black (mikrostroiki, śruby blokady, trzpienie)
    lighten(col, 1.75),     // 2: Silver_details (tuleja i wajcha)
    [0.62, 0.64, 0.68]      // 3: Screwes (podkładki, kołki)
  ];

  pushCavity(mw, trem, zBody, 17);

  const pushPart = (part, mapP, mapN) => {
    const { pos, norm, idx, groups } = part;
    const vCount = pos.length / 3;
    const px = new Float32Array(vCount);
    const py = new Float32Array(vCount);
    const pz = new Float32Array(vCount);
    const nx = new Float32Array(vCount);
    const ny = new Float32Array(vCount);
    const nz = new Float32Array(vCount);
    for (let i = 0; i < vCount; i++) {
      const i3 = i * 3;
      const p = mapP(pos[i3], pos[i3 + 1], pos[i3 + 2]);
      px[i] = p[0]; py[i] = p[1]; pz[i] = p[2];
      const n = mapN(norm[i3], norm[i3 + 1], norm[i3 + 2], pos[i3 + 1]);
      nx[i] = n[0]; ny[i] = n[1]; nz[i] = n[2];
    }
    for (const [matTag, start, count] of groups) {
      const c = palette[matTag] || col;
      for (let i = start; i < start + count; i += 3) {
        const a = idx[i], b = idx[i + 1], d = idx[i + 2];
        mw.pushTri(
          [px[a], py[a], pz[a]], [px[b], py[b], pz[b]], [px[d], py[d], pz[d]],
          [nx[a], ny[a], nz[a]], [nx[b], ny[b], nz[b]], [nx[d], ny[d], nz[d]],
          [0, 0], [1, 0], [0, 1], c, METAL
        );
      }
    }
  };

  // 1. Płyta bazowa + trzpienie pivotów + skrzydełka nożowe (sztywne uszy poza ±32.6 mm)
  const mapFrameY = (y) => {
    if (delta === 0) return y;
    if (y > splitY) return y + delta;
    if (y < -splitY) return y - delta;
    return y * scaleInner;
  };
  const invInner = scaleInner !== 0 ? 1 / scaleInner : 1;
  pushPart(
    parts.frame,
    (x, y, z) => [bridgeX + x, mapFrameY(y), zBase + z],
    (a, b, c, y) => (delta === 0 || Math.abs(y) > splitY ? [a, b, c] : norm3([a, b * invInner, c]))
  );

  // 2. Tuleja i wajcha (zawsze sztywno, przesunięte razem z krawędzią wiolinową -Y)
  pushPart(
    parts.arm,
    (x, y, z) => [bridgeX + x, y - delta, zBase + z],
    (a, b, c) => [a, b, c]
  );

  // 3. Tory mikrostroików (stałe X względem płyty) i siodełka (lekka kompensacja menzury + promień)
  const pitch = (2 * hb) / Math.max(1, nStr - 1);
  const yScale = Math.min(1.0, pitch / 10.8);
  const invYScale = yScale !== 0 ? 1 / yScale : 1;
  const compTable = [1.8, 1.2, 0.5, 1.1, 0.5, 0.0];
  for (let s = 0; s < nStr; s++) {
    const yS = getStringYMm(model, bridgeX, s, nStr);
    const comp = compTable[Math.round((s / Math.max(1, nStr - 1)) * 5)];
    const dz = (getStringRestZ(model, bridgeX, yS, nStr) - 0.35) - (zBase + IBANEZ_EDGE_REF_SADDLE_Z);

    pushPart(
      parts.fixedLane,
      (x, y, z) => [bridgeX + x, yS + y * yScale, zBase + z],
      (a, b, c) => (yScale === 1 ? [a, b, c] : norm3([a, b * invYScale, c]))
    );
    pushPart(
      parts.saddle,
      (x, y, z) => [bridgeX + comp + x, yS + y * yScale, zBase + dz + z],
      (a, b, c) => (yScale === 1 ? [a, b, c] : norm3([a, b * invYScale, c]))
    );
  }
}

/** Stały mostek: fazowana płyta, sześć siodełek z wkrętami wysokości i sprężynami menzury. */
function pushHardtail(mw, model, contours, nStr, zBody) {
  const { bridgeX } = contours;
  const col = model.colors.hardware;
  const bright = lighten(col, 1.25);
  const hb = getBridgeHalfSpan(model, nStr) + 7.4;
  const z = (v) => zBody + v;
  mw.pushExtrudedPoly(roundedRect(bridgeX + 11, 0, 46, hb * 2, 2.6), z(0), z(2.6), 0.8, col, col, METAL, METAL, null, null, { drop: 0.8 });
  extrudeY(mw, [[30, 2], [34, 2], [34, 9.2], [33, 10], [31, 10], [30, 9.2]], bridgeX, zBody, -hb, hb, 0.5, col, METAL);
  [-1, 1].forEach(sg => [-8, 26.5].forEach(dx => mw.pushScrew(bridgeX + dx, sg * (hb - 3.2), z(2.5), 2.7, 1.1, bright, METAL, { drive: 'cross' })));
  const pitch = (2 * getBridgeHalfSpan(model, nStr)) / Math.max(1, nStr - 1);
  const w = Math.min(10.2, pitch - 0.5) * 0.5;
  for (let s = 0; s < nStr; s++) {
    const y = getStringYMm(model, bridgeX, s, nStr);
    const crest = getStringRestZ(model, bridgeX, y, nStr) - zBody - 0.45;
    const comp = [2.6, 1.7, 0.9, 1.9, 1.0, 0.1][Math.round((s / Math.max(1, nStr - 1)) * 5)];
    const x0 = bridgeX + comp;
    extrudeY(mw, ensureCCW([[-4, 3.6], [-4, crest - 1.8], [-1.6, crest - 0.3], [0, crest], [2, crest - 0.3], [10, crest - 2.0], [14, crest - 3.4], [14, 3.6]]), x0, zBody, y - w, y + w, 0.6, bright, METAL);
    [-1, 1].forEach(sg => mw.pushScrew(x0 + 4.6, y + sg * (w - 1.7), z(crest - 1.4), 1.25, 1.1, STEEL, METAL, { drive: 'hex' }));
    // Wkręt menzury ze sprężyną
    mw.pushCylinderAxis([x0 + 13, y, z(5.6)], [bridgeX + 31, y, z(5.6)], 1.0, 12, STEEL, METAL);
    const coil = [];
    const turns = 7;
    for (let k = 0; k <= turns * 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      coil.push([lerp(x0 + 14.2, bridgeX + 29.6, k / (turns * 10)), y + 1.75 * Math.cos(a), z(5.6) + 1.75 * Math.sin(a)]);
    }
    mw.pushTube(coil, 0.34, 5, STEEL, METAL);
    mw.withTransform({ o: [bridgeX + 34, y, z(5.6)], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0] }, () => mw.pushScrew(0, 0, 0, 2.1, 1.5, STEEL, METAL, { drive: 'cross' }));
  }
}

// =========================================================
// Blokada siodełka (Floyd Rose R3)
// =========================================================

/**
 * Blokada siodełka Floyd Rose R3 1:1:
 *  - monolityczna podstawa o profilu bocznym „U” (poprzeczny kanał zaciskowy wyfrezowany na wylot w Y),
 *  - przednia i tylna ścianka z 6 głębokimi rowkami V i 7 wysokimi trapezowymi zębami prowadzącymi,
 *  - 3 kwadratowe nakładki dociskowe łukowo wyprofilowane przód–tył (wzdłuż X), schowane między zębami,
 *  - 3 czarne oksydowane śruby imbusowe M4 DIN 912 z fazą, radełkowaniem i głębokim gniazdem 3D.
 */
export function buildLockingNut(mw, model, nStr) {
  const col = model.colors.hardware;
  const bright = lighten(col, 1.22);
  const bodyCol = lighten(col, 0.98);
  const troughCol = lighten(col, 0.80);
  const boltSideCol = [0.052, 0.054, 0.062];
  const boltTopCol = [0.088, 0.092, 0.104];
  const socketWallCol = [0.022, 0.023, 0.028];
  const socketFloorCol = [0.010, 0.010, 0.013];

  const depth = model.headOffsetMm;
  const half = getNutHalfW(model, nStr) - 0.08;
  const stringZ = (y) => getStringRestZ(model, 0, y, nStr);
  const rearDrop = (x) => 0.55 * Math.max(0, Math.min(1, (-1.0 - x) / Math.max(1, depth - 1.0)));

  // Pozycje Y wszystkich strun posortowane od wiolinowej (-half) do basowej (+half)
  const stringYs = Array.from({ length: nStr }, (_, s) => getStringYMm(model, 0, s, nStr)).sort((a, b) => a - b);
  let minSpacing = Infinity;
  for (let i = 1; i < stringYs.length; i++) {
    minSpacing = Math.min(minSpacing, stringYs[i] - stringYs[i - 1]);
  }
  if (!Number.isFinite(minSpacing)) minSpacing = 7.16;

  // Szerokość rowka V dobrana tak, aby między każdą parą strun i na rogach powstało 7 wyraźnych płaskich zębów
  const gHalf = Math.min(1.90, minSpacing * 0.272);
  const toothHeight = 1.44;
  const troughOffset = -1.18;

  const grooveFloorRel = (ys) => {
    const bassU = Math.max(0, Math.min(1, (ys + half) / (2 * half)));
    const strR = lerp(0.20, 0.58, bassU);
    return -(strR + 0.18);
  };

  // 1. Przekrój poprzeczny Y: [y, zWallRel, zTroughRel] (y ściśle rosnące od -half do +half)
  const prof = [];
  const pushProf = (y, zWallRel) => {
    const yc = Math.max(-half, Math.min(half, y));
    if (prof.length > 0 && yc <= prof[prof.length - 1][0] + 1e-4) return;
    prof.push([yc, zWallRel, troughOffset]);
  };

  pushProf(-half, toothHeight - 0.08);
  pushProf(-half + 0.12, toothHeight);
  for (let s = 0; s < stringYs.length; s++) {
    const ys = stringYs[s];
    const fl = grooveFloorRel(ys);
    pushProf(ys - gHalf - 0.10, toothHeight);
    pushProf(ys - gHalf, toothHeight - 0.07);
    pushProf(ys - 0.16, fl);
    pushProf(ys + 0.16, fl);
    pushProf(ys + gHalf, toothHeight - 0.07);
    pushProf(ys + gHalf + 0.10, toothHeight);
    if (s < stringYs.length - 1) {
      pushProf(0.5 * (ys + stringYs[s + 1]), toothHeight);
    }
  }
  pushProf(half - 0.12, toothHeight);
  pushProf(half, toothHeight - 0.08);
  prof[prof.length - 1][0] = half;

  // 2. Siatka X × Y korpusu: przedni i tylny grzbiet z 7 zębami + przelotowy poprzeczny kanał „U”
  //    [x, wallBlend (0 = dno kanału U, 1 = pełny ząb), anvilCrown]
  const wThick = Math.min(1.76, depth * 0.14);
  const xSpec = [
    [-depth, 0.94, 0.0],
    [-depth + 0.14, 1.00, 0.0],
    [-depth + wThick - 0.14, 1.00, 0.0],
    [-depth + wThick, 0.95, 0.0],
    [-depth + wThick + 0.015, 0.00, 0.0],
    [-depth * 0.68, 0.00, 0.16],
    [-depth * 0.50, 0.00, 0.28],
    [-depth * 0.32, 0.00, 0.16],
    [-wThick - 0.015, 0.00, 0.0],
    [-wThick, 0.95, 0.0],
    [-wThick + 0.14, 1.00, 0.0],
    [-0.16, 1.00, 0.0],
    [-0.02, 0.94, 0.0]
  ];

  const grid = xSpec.map(([x, wBlend, crown]) => {
    const rd = rearDrop(x);
    return prof.map(([y, zw, zt]) => {
      const zRel = lerp(zt + crown, zw, wBlend);
      return [x, y, stringZ(y) + zRel - rd * lerp(0.95, 0.80, wBlend)];
    });
  });

  for (let i = 0; i < grid.length - 1; i++) {
    const isTroughFloor = xSpec[i][1] < 0.05 && xSpec[i + 1][1] < 0.05;
    const isInnerDrop = Math.abs(xSpec[i][1] - xSpec[i + 1][1]) > 0.5;
    const cQuad = (isTroughFloor || isInnerDrop) ? troughCol : bodyCol;
    const nInner = isInnerDrop ? [xSpec[i][1] > xSpec[i + 1][1] ? 1 : -1, 0, 0] : null;
    for (let j = 0; j < prof.length - 1; j++) {
      mw.pushQuad(grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1], cQuad, METAL, nInner);
    }
  }

  // Przednia ściana (+X) przy podstrunnicy i tylna ściana (-X) od strony główki
  const lastI = grid.length - 1;
  for (let j = 0; j < prof.length - 1; j++) {
    const a = grid[lastI][j];
    const b = grid[lastI][j + 1];
    mw.pushQuad([a[0], a[1], 0], [b[0], b[1], 0], b, a, bodyCol, METAL, [1, 0, 0]);
    const c = grid[0][j];
    const d = grid[0][j + 1];
    mw.pushQuad([d[0], d[1], 0], [c[0], c[1], 0], c, d, bodyCol, METAL, [-1, 0, 0]);
  }

  // Ścianki boczne (-Y, +Y) automatycznie rysują profil boczny „U”, spód na z = 0
  const lastJ = prof.length - 1;
  for (let i = 0; i < grid.length - 1; i++) {
    const a0 = grid[i][0];
    const a1 = grid[i + 1][0];
    mw.pushQuad([a1[0], a1[1], 0], [a0[0], a0[1], 0], a0, a1, bodyCol, METAL, [0, -1, 0]);
    const b0 = grid[i][lastJ];
    const b1 = grid[i + 1][lastJ];
    mw.pushQuad([b0[0], b0[1], 0], [b1[0], b1[1], 0], b1, b0, bodyCol, METAL, [0, 1, 0]);
  }
  mw.pushQuad([-depth, half, 0], [-0.02, half, 0], [-0.02, -half, 0], [-depth, -half, 0], bodyCol, METAL, [0, 0, -1]);

  // Dwa wpuszczane gniazda śrub montażowych w dnie kanału U (widoczne w szczelinach między nakładkami)
  const numPads = Math.max(2, Math.floor(nStr / 2));
  const yDivs = [];
  for (let p = 0; p < numPads - 1; p++) {
    const idxL = (p + 1) * 2 - 1;
    yDivs.push(0.5 * (stringYs[idxL] + stringYs[idxL + 1]));
  }
  const screwX = -depth * 0.50;
  for (const yd of yDivs) {
    const zFloor = stringZ(yd) + troughOffset + 0.28 - rearDrop(screwX) * 0.95;
    mw.pushCylinderZ(screwX, yd, zFloor - 0.02, zFloor + 0.04, 1.85, 1.65, 14, socketWallCol, MATTE);
  }

  // 3. Kwadratowe nakładki dociskowe (3 szt. dla 6/7 strun): płaskie centralne gniazdo pod śrubę,
  //    wyraźne ścięte rampy przód–tył (~23° wzdłuż X) schowane poniżej 7 zębów i prosty spód w kanale U
  const padXMin = -depth + wThick + 0.20;
  const padXMax = -wThick - 0.20;
  const padHalfLen = (padXMax - padXMin) * 0.5;
  const uXList = [-1.00, -0.96, -0.52, -0.46, -0.40, 0.00, 0.40, 0.46, 0.52, 0.96, 1.00];
  const gapHalf = 0.56;

  const padArchTop = (ux) => {
    const a = Math.abs(ux);
    if (a <= 0.40) return 1.52 - 0.02 * (a / 0.40) * (a / 0.40);
    if (a <= 0.52) {
      const t = (a - 0.40) / 0.12;
      return lerp(1.50, 1.38, t * t * (3 - 2 * t));
    }
    const t = (a - 0.52) / 0.48;
    return lerp(1.38, 0.54, t);
  };

  for (let p = 0; p < numPads; p++) {
    const yLo = p === 0 ? (-half + 0.06) : (yDivs[p - 1] + gapHalf);
    const yHi = p === numPads - 1 ? (half - 0.06) : (yDivs[p] - gapHalf);
    const yMid = 0.5 * (yLo + yHi);
    const yPts = [
      yLo,
      yLo + 0.18,
      lerp(yLo, yHi, 0.25),
      yMid,
      lerp(yLo, yHi, 0.75),
      yHi - 0.18,
      yHi
    ];

    const padTop = [];
    const padBot = [];
    for (const ux of uXList) {
      const x = screwX + ux * padHalfLen;
      const rd = rearDrop(x) * 0.85;
      const archT = padArchTop(ux);
      const archB = -0.84;
      const tRow = [];
      const bRow = [];
      for (let yi = 0; yi < yPts.length; yi++) {
        const yy = yPts[yi];
        const edgeChamfer = (yi === 0 || yi === yPts.length - 1) ? 0.10 : 0.0;
        const zs = stringZ(yy);
        tRow.push([x, yy, zs + archT - edgeChamfer - rd]);
        bRow.push([x, yy, zs + archB + edgeChamfer * 0.4 - rd]);
      }
      padTop.push(tRow);
      padBot.push(bRow);
    }

    const nxP = uXList.length;
    const nyP = yPts.length;
    for (let i = 0; i < nxP - 1; i++) {
      for (let j = 0; j < nyP - 1; j++) {
        mw.pushQuad(padTop[i][j], padTop[i + 1][j], padTop[i + 1][j + 1], padTop[i][j + 1], bright, METAL);
        mw.pushQuad(padBot[i][j + 1], padBot[i + 1][j + 1], padBot[i + 1][j], padBot[i][j], troughCol, METAL);
      }
      mw.pushQuad(padBot[i + 1][0], padBot[i][0], padTop[i][0], padTop[i + 1][0], bodyCol, METAL, [0, -1, 0]);
      mw.pushQuad(padBot[i][nyP - 1], padBot[i + 1][nyP - 1], padTop[i + 1][nyP - 1], padTop[i][nyP - 1], bodyCol, METAL, [0, 1, 0]);
    }
    for (let j = 0; j < nyP - 1; j++) {
      mw.pushQuad(padBot[nxP - 1][j], padBot[nxP - 1][j + 1], padTop[nxP - 1][j + 1], padTop[nxP - 1][j], bodyCol, METAL, [1, 0, 0]);
      mw.pushQuad(padBot[0][j + 1], padBot[0][j], padTop[0][j], padTop[0][j + 1], bodyCol, METAL, [-1, 0, 0]);
    }

    // 4. Satynowo-czarna śruba imbusowa M4 DIN 912 (Ø6.08 mm, gniazdo imbusowe 3 mm)
    const zPadCenter = stringZ(yMid) + 1.52 - rearDrop(screwX) * 0.85;
    const zBase = zPadCenter - 0.14;
    const rOuter = 3.04;
    const rBevel = 2.66;
    const zTop = zPadCenter + 2.68;
    const rHex = 1.64;
    const rApothem = rHex * Math.cos(Math.PI / 6);
    const sockDepth = 1.55;

    mw.pushRevolve(screwX, yMid, [
      [rOuter, zBase],
      [rOuter, zTop - 0.36],
      [rBevel, zTop]
    ], 32, boltSideCol, PLASTIC, { flute: { n: 30, depth: 0.08, z0: zBase + 0.22, z1: zTop - 0.42 } });

    const rimSegs = 24;
    const hexRadAt = (ang) => {
      const sector = Math.PI / 3;
      const local = ((ang % sector) + sector) % sector - sector * 0.5;
      return rApothem / Math.cos(local);
    };
    const up = [0, 0, 1];
    for (let k = 0; k < rimSegs; k++) {
      const a0 = (k / rimSegs) * Math.PI * 2;
      const a1 = ((k + 1) / rimSegs) * Math.PI * 2;
      const o0 = [screwX + rBevel * Math.cos(a0), yMid + rBevel * Math.sin(a0), zTop];
      const o1 = [screwX + rBevel * Math.cos(a1), yMid + rBevel * Math.sin(a1), zTop];
      const h0r = hexRadAt(a0);
      const h1r = hexRadAt(a1);
      const i0 = [screwX + h0r * Math.cos(a0), yMid + h0r * Math.sin(a0), zTop];
      const i1 = [screwX + h1r * Math.cos(a1), yMid + h1r * Math.sin(a1), zTop];
      mw.pushTri(o0, o1, i1, up, up, up, [0, 0], [1, 0], [1, 1], boltTopCol, PLASTIC);
      mw.pushTri(o0, i1, i0, up, up, up, [0, 0], [1, 1], [0, 1], boltTopCol, PLASTIC);
    }

    const hexBot = zTop - sockDepth;
    const hexRing = Array.from({ length: 6 }, (_, k) => {
      const a = (k / 6) * Math.PI * 2;
      return [screwX + rHex * Math.cos(a), yMid + rHex * Math.sin(a)];
    });
    for (let k = 0; k < 6; k++) {
      const a = hexRing[k];
      const b = hexRing[(k + 1) % 6];
      const midA = ((k + 0.5) / 6) * Math.PI * 2;
      const nIn = [-Math.cos(midA), -Math.sin(midA), 0];
      mw.pushQuad([a[0], a[1], zTop], [b[0], b[1], zTop], [b[0], b[1], hexBot], [a[0], a[1], hexBot], socketWallCol, MATTE, nIn);
      mw.pushTri([screwX, yMid, hexBot], [a[0], a[1], hexBot], [b[0], b[1], hexBot], up, up, up, [0.5, 0.5], [0, 0], [1, 0], socketFloorCol, MATTE);
    }
  }
}

/** Belka dociskowa za blokadą wyodrębniona z Guitar_Ibanez.glb (Head_smal_plate + śruby). */
export function buildStringRetainer(mw, model, nStr, headZ) {
  const col = model.colors.hardware;
  const hw = getIbanezHardwareParts();
  const x = -(model.headOffsetMm + 10);
  const half = getNutHalfW(model, nStr) + 0.3;
  const yScale = half / IBANEZ_HW_META.retainerHalfLen;
  const invY = yScale !== 0 ? 1 / yScale : 1;
  const z = getStringRestZ(model, 0, half, nStr) - 3.2;
  const pal = { 0: lighten(col, 1.24), 1: lighten(col, 1.38) };
  const mats = { 0: METAL, 1: METAL };

  pushCadPart(
    mw, hw.retainerBar, pal, mats,
    (px, py, pz) => [x + px, py * yScale, z + 0.35 + pz],
    (a, b, c) => (Math.abs(yScale - 1) < 0.01 ? [a, b, c] : norm3([a, b * invY, c]))
  );

  const screwY = IBANEZ_HW_META.retainerHalfLen * IBANEZ_HW_META.retainerScrewYRatio * yScale;
  const screwX = x + IBANEZ_HW_META.retainerScrewDx;
  [-1, 1].forEach(sg => {
    mw.pushRevolve(screwX, sg * screwY, [[1.35, headZ(screwX) - 0.6], [1.35, z + 1.0]], 16, darkenColor(col, 0.72), METAL);
    pushCadPart(
      mw, hw.retainerScrew, pal, mats,
      (px, py, pz) => [screwX + px, sg * screwY + py, z + 0.35 + pz],
      (a, b, c) => [a, b, c]
    );
  });
  return { x, z: z + 0.15 };
}

function darkenColor(c, k) {
  return c.map(v => Math.max(0, v * k));
}

// =========================================================
// Sterowanie
// =========================================================

/** Metalowa gałka: radełkowany walec, faza, lekko wypukły wierzch i frezowany znacznik. */
function pushMetalKnob(mw, x, y, z, col, r = 9.0, h = 15.5) {
  const bright = lighten(col, 1.2);
  mw.pushRevolve(x, y, [[7.2, z], [7.2, z + 0.9]], 24, STEEL, METAL);
  mw.pushRevolve(x, y, [
    [r - 0.9, z + 0.7], [r, z + 1.1], [r, z + 2.4], [r - 0.35, z + 2.7], [r - 0.35, z + 3.0], [r, z + 3.2], [r, z + h - 3.0],
    [r - 0.35, z + h - 2.8], [r - 0.35, z + h - 2.4], [r - 0.1, z + h - 2.2], [r - 0.25, z + h - 1.4], [r - 1.5, z + h - 0.35], [r - 3.2, z + h], [0, z + h + 0.35]
  ], 48, bright, METAL, { flute: { n: 46, depth: 0.55, z0: z + 3.2, z1: z + h - 3.0 } });
  const mark = [0.93, 0.93, 0.92];
  mw.pushRoundedBox(x - r + 1.7, y - 0.45, x - 2.2, y + 0.45, z + h - 1.0, z + h + 0.32, 0.12, mark, PLASTIC);
}

/** Pięciopozycyjny przełącznik Ibanez wyodrębniony z Guitar_Ibanez.glb (blaszka + stożkowy kapturek). */
function pushBladeSwitch(mw, sw, slot, zBody, col) {
  pushCavity(mw, slot, zBody, 9);
  const c = Math.cos(sw.angle);
  const s = Math.sin(sw.angle);
  [-1, 1].forEach(sg => mw.pushScrew(
    sw.x + sg * 20.65 * c, sw.y + sg * 20.65 * s, zBody - 0.05,
    2.65, 0.72, lighten(col, 1.32), METAL,
    { drive: 'cross', countersunk: true, angle: sw.angle + sg * 0.4 }
  ));
  // Pozycja przetwornika przy mostku: oś przełącznika przesunięta i wychylona wzdłuż szczeliny
  const along = 6.2;
  const ox = sw.x + along * c;
  const oy = sw.y + along * s;
  const hw = getIbanezHardwareParts();
  const pal = { 0: [0.054, 0.056, 0.064], 1: lighten(col, 0.95) };
  const mats = { 0: PLASTIC, 1: METAL };
  pushCadPart(
    mw, hw.bladeSwitch, pal, mats,
    (px, py, pz) => [ox + px * c - py * s, oy + px * s + py * c, zBody + pz],
    (nx, ny, nz) => [nx * c - ny * s, nx * s + ny * c, nz]
  );
}

/** Zaczep paska: podkładka filcowa, szyjka i kołnierz; dir - kierunek na zewnątrz korpusu. */
function pushStrapButton(mw, p, dir, col) {
  const l = Math.hypot(dir[0], dir[1]);
  const d = [dir[0] / l, dir[1] / l, 0];
  mw.withTransform({ o: p, u: [-d[1], d[0], 0], v: [0, 0, 1], w: d }, () => {
    mw.pushRevolve(0, 0, [[6.6, -1.5], [6.6, 0.9], [6.2, 1.2], [0, 1.2]], 28, [0.04, 0.04, 0.045], MATTE);
    mw.pushRevolve(0, 0, [[5.6, 1.1], [5.0, 1.9], [3.5, 3.4], [3.4, 6.2], [4.6, 8.0], [7.0, 9.0], [7.2, 9.9], [6.7, 10.7], [4.6, 11.3], [0, 11.5]], 32, col, METAL);
  });
}

function buildSuperstratHardware(mw, model, contours, nStr) {
  const { bridgeX } = contours;
  const col = model.colors.hardware;
  const zBody = model.bodyTopZ;
  const layout = getSuperstratLayout(model, contours, nStr);
  for (const pu of layout.pickups) {
    (pu.kind === 'humbucker' ? (pu.mount === 'bezel' ? pushRingedHumbucker : pushHumbucker) : pushSingleCoil)(mw, model, nStr, pu, zBody);
  }
  if (layout.isFloyd) pushFloydRose(mw, model, contours, nStr, zBody, layout.trem);
  else pushHardtail(mw, model, contours, nStr, zBody);
  layout.knobs.forEach(([x, y]) => pushMetalKnob(mw, x, y, zBody, col));
  pushBladeSwitch(mw, layout.sw, layout.slot, zBody, col);

  const off = bridgeX - 648;
  const zMid = zBody - model.bodyThicknessMm * 0.5;
  const bright = lighten(col, 1.25);
  pushStrapButton(mw, [off + 334.5, 106, zMid], [-0.93, 0.36], bright);
  pushStrapButton(mw, [off + 783, 6, zMid], [1, 0.02], bright);
  // Gniazdo jack w boku dolnej części korpusu
  mw.withTransform({ o: [off + 741, -138, zMid], u: [0.74, 0.67, 0], v: [0, 0, 1], w: [0.67, -0.74, 0] }, () => {
    mw.pushRevolve(0, 0, [[11, -2], [11, 0.9], [10.3, 1.5], [6.6, 1.6], [6.6, 2.8], [5.6, 3.2], [3.4, 3.2]], 32, bright, METAL);
    mw.pushFlatPoly(roundedRect(0, 0, 6.8, 6.8, 3.4, 6), 2.6, [0.01, 0.01, 0.012], MATTE);
  });
}

// =========================================================
// Les Paul, Jazz Bass, akustyk
// =========================================================

function buildLesPaulHardware(mw, model, contours, nStr) {
  const { joinX, bridgeX } = contours;
  const col = model.colors.hardware;
  const cream = model.colors.pickguard;
  const zAt = (x, y) => getLesPaulTopZ(model, contours, x, y);
  const neckPuX = getFretboardEndX(model) + 26;
  const bridgePuX = bridgeX - 46;
  const stringZ = (x) => getStringRestZ(model, x, getBridgeHalfSpan(model, nStr), nStr);

  // Kremowy pickguard na wsporniku, równolegle do strun po stronie wiolinowej
  const pgZ = zAt(bridgePuX, -52) + 6.0;
  const pg = samplePathCmds([
    ['M', neckPuX - 26, -37], ['L', bridgeX - 34, -37], ['C', bridgeX - 30, -56, joinX + 146, -70, joinX + 120, -78],
    ['C', joinX + 98, -85, joinX + 76, -80, joinX + 69, -62], ['Q', joinX + 65, -47, neckPuX - 26, -37], ['Z']
  ], 10);
  mw.pushExtrudedPoly(pg, pgZ - 2.2, pgZ, 0.5, cream, lighten(cream, 0.85), PLASTIC, PLASTIC);
  mw.pushScrew(neckPuX - 14, -41.5, pgZ - 0.1, 2.0, 0.9, col, METAL, { drive: 'cross' });
  mw.pushScrew(bridgeX - 80, -48, pgZ - 0.1, 2.0, 0.9, col, METAL, { drive: 'cross' });

  // Przełącznik trójpozycyjny na górnym barku (strona basowa)
  const [sx, sy] = [joinX + 60, 86];
  const sz = zAt(sx, sy);
  mw.pushRevolve(sx, sy, [[17.5, sz - 2.5], [17.5, sz + 0.9], [17, sz + 1.3], [6, sz + 1.3]], 40, cream, PLASTIC);
  mw.pushRevolve(sx, sy, [[6.4, sz + 1.2], [6.4, sz + 3.4], [5.8, sz + 3.9], [3.2, sz + 3.9]], 32, col, METAL, { flute: { n: 24, depth: 0.4, z0: sz + 1.2, z1: sz + 3.4 } });
  mw.withTransform({ o: [sx, sy, sz + 2], u: [0.95, 0, -0.31], w: [0.31, 0, 0.95] }, () => {
    mw.pushRevolve(0, 0, [[1.7, 0], [1.7, 7]], 14, STEEL, METAL);
    mw.pushRevolve(0, 0, [[2.0, 6], [3.2, 6.6], [3.8, 10], [3.5, 14], [2.6, 16.2], [0, 17]], 24, cream, PLASTIC);
  });

  // Humbuckery w niklowanych puszkach i kremowych ramkach
  [neckPuX, bridgePuX].forEach(px => {
    const top = stringZ(px) - 3.6;
    const ring = Math.min(zAt(px, 0) + 4.2, top - 2.0);
    mw.pushExtrudedPoly(roundedRect(px, 0, 45.5, 90, 4), zAt(px, 45) - 3, ring, 1.2, cream, cream, PLASTIC, PLASTIC, null, null, { drop: 1.2 });
    [-1, 1].forEach(sg => mw.pushScrew(px, sg * 40, ring - 0.1, 2.2, 1.0, col, METAL, { drive: 'slot' }));
    mw.pushExtrudedPoly(roundedRect(px, 0, 38, 69.5, 3.2), ring - 3, top, 1.8, col, col, METAL, METAL, null, null, { drop: 1.6 });
    const side = px === neckPuX ? -9.4 : 9.4;
    for (let s = 0; s < nStr; s++) {
      mw.pushScrew(px + side, getStringYMm(model, px, s, nStr), top - 0.2, 2.4, 0.9, lighten(col, 0.94), METAL, { drive: 'slot' });
    }
  });

  // Tune-O-Matic na słupkach z radełkowanymi nakrętkami + strunociąg stopbar
  const zb = zAt(bridgeX, 0);
  const zs = stringZ(bridgeX);
  [-1, 1].forEach(sg => mw.pushRevolve(bridgeX, sg * 37, [[3.4, zb - 4], [3.4, zb + 1.5], [5.6, zb + 1.8], [5.6, zb + 4.0], [2.6, zb + 4.3], [2.6, zs - 1.2], [0, zs - 1.0]], 32, col, METAL, { flute: { n: 26, depth: 0.4, z0: zb + 1.8, z1: zb + 4.0 } }));
  mw.pushExtrudedPoly(roundedRect(bridgeX, 0, 11.5, 85, 5.6, 6), zb + 4.4, zs - 2.2, 1.0, col, col, METAL, METAL, (x, y) => zs - 2.2 + 0.8 * (1 - (y / 42) ** 2), null, { roundBack: true, drop: 1 });
  for (let s = 0; s < nStr; s++) {
    const y = getStringYMm(model, bridgeX, s, nStr);
    const top = getStringRestZ(model, bridgeX, y, nStr) - 0.4 - zs;
    extrudeY(mw, [[-3.4, -3.2], [3.4, -3.2], [0.4, top], [-0.4, top]], bridgeX, zs, y - 3.6, y + 3.6, 0.2, lighten(col, 0.92), METAL);
  }
  const tx = bridgeX + 41;
  const zt = zAt(tx, 0) + 7;
  extrudeY(mw, Array.from({ length: 20 }, (_, k) => [6.8 * Math.cos(k * Math.PI / 10), 5.0 * Math.sin(k * Math.PI / 10)]), tx, zt, -47, 47, 1.6, col, METAL);
  [-1, 1].forEach(sg => {
    mw.pushRevolve(tx, sg * 41, [[5.8, zt - 13], [5.8, zt - 5.2]], 24, col, METAL);
    mw.pushScrew(tx, sg * 41, zt + 4.0, 6.2, 2.4, col, METAL, { drive: 'slot' });
  });

  // Cztery bursztynowe gałki typu speed z radełkiem
  const amber = [0.80, 0.47, 0.13];
  [[bridgeX - 14, -88], [bridgeX + 30, -78], [bridgeX - 2, -126], [bridgeX + 42, -116]].forEach(([x, y]) => {
    const z = zAt(x, y) - 0.6;
    mw.pushRevolve(x, y, [[12.6, z], [12.6, z + 1.0], [12.0, z + 1.6], [11.6, z + 10], [11.0, z + 10.8], [8.8, z + 11.2], [8.4, z + 10.9], [0, z + 10.9]], 48, amber, PLASTIC, { flute: { n: 48, depth: 0.45, z0: z + 1.6, z1: z + 10 } });
    mw.pushFlatPoly(roundedRect(x, y, 14.5, 14.5, 7.25, 8), z + 11.0, [0.86, 0.66, 0.30], METAL);
  });
}

function buildJazzBassHardware(mw, model, contours, nStr) {
  const { joinX, bridgeX } = contours;
  const col = model.colors.hardware;
  const neckPuX = getFretboardEndX(model) + 28;
  const bridgePuX = bridgeX - 62;

  const pg = samplePathCmds([
    ['M', joinX - 24, 42], ['C', joinX + 8, 74, joinX + 58, 78, joinX + 94, 56], ['L', neckPuX + 18, 50], ['L', neckPuX + 18, -52],
    ['Q', joinX + 84, -86, joinX + 40, -86], ['Q', joinX - 4, -84, joinX - 22, -54], ['Q', joinX - 10, -12, joinX - 24, 42], ['Z']
  ], 10);
  mw.pushExtrudedPoly(pg, 0.0, 2.2, 0.5, model.colors.pickguard, [0.90, 0.87, 0.80], PLASTIC, PLASTIC);
  [[joinX - 14, 40], [joinX + 40, 63], [joinX + 40, -78], [joinX - 14, -52], [neckPuX + 10, 44], [neckPuX + 10, -46]].forEach(([x, y]) => mw.pushScrew(x, y, 2.1, 1.9, 0.8, col, METAL, { drive: 'cross' }));

  // Przetworniki typu J: dwa nabiegunniki na strunę, uszy z wkrętami
  [neckPuX, bridgePuX].forEach(px => {
    const top = getStringRestZ(model, px, 25, nStr) - 4.2;
    const l = Math.abs(getStringYMm(model, px, 0, nStr)) * 2 + 40;
    mw.pushExtrudedPoly(roundedRect(px, 0, 18.6, l, 3), 0, top, 1.2, [0.085, 0.085, 0.095], [0.07, 0.07, 0.08], PLASTIC, PLASTIC, null, null, { drop: 1 });
    [-1, 1].forEach(sg => mw.pushScrew(px, sg * (l * 0.5 - 6), top - 0.1, 2.3, 1.0, col, METAL, { drive: 'cross' }));
    for (let s = 0; s < nStr; s++) {
      const y = getStringYMm(model, px, s, nStr);
      [-4.8, 4.8].forEach(dy => mw.pushRevolve(px, y + dy, [[2.4, top - 0.3], [2.4, top + 0.5], [2.1, top + 0.8], [0, top + 0.8]], 24, STEEL, METAL));
    }
  });

  // Chromowana płytka z trzema gałkami i gniazdem
  const plate = samplePathCmds([
    ['M', bridgeX - 78, -72], ['Q', bridgeX - 12, -58, bridgeX + 50, -74], ['Q', bridgeX + 58, -92, bridgeX + 44, -110],
    ['Q', bridgeX - 14, -98, bridgeX - 76, -102], ['Q', bridgeX - 84, -88, bridgeX - 78, -72], ['Z']
  ], 10);
  mw.pushExtrudedPoly(plate, 0.0, 1.8, 0.5, col, lighten(col, 0.8), METAL, METAL);
  [[bridgeX - 56, -87, 9.6], [bridgeX - 25, -82, 9.6], [bridgeX + 5, -82, 7.6]].forEach(([x, y, r]) => {
    mw.pushRevolve(x, y, [[r + 1.6, 1.8], [r + 1.6, 3.0], [r, 4.6], [r - 0.5, 15.0], [r - 1.6, 16.4], [0, 16.8]], 40, [0.075, 0.075, 0.085], PLASTIC, { flute: { n: 20, depth: 0.8, z0: 4.6, z1: 15.0 } });
    mw.pushRoundedBox(x - r + 1.6, y - 0.4, x - 1.5, y + 0.4, 16.0, 16.95, 0.1, [0.93, 0.93, 0.92], PLASTIC);
  });
  mw.pushRevolve(bridgeX + 34, -90, [[7.4, 1.7], [7.4, 3.2], [6.6, 3.8], [4.6, 3.8]], 6, col, METAL);
  mw.pushFlatPoly(roundedRect(bridgeX + 34, -90, 9.4, 9.4, 4.7, 6), 3.5, [0.01, 0.01, 0.012], MATTE);

  // Mostek z wygiętej blachy i gwintowane siodełka walcowe
  const hw = getBridgeHalfSpan(model, nStr) + 9.5;
  mw.pushExtrudedPoly(roundedRect(bridgeX + 13, 0, 50, hw * 2, 2), 0, 2.0, 0.5, col, col, METAL, METAL);
  extrudeY(mw, [[35, 1], [38, 1], [38, 14], [37, 15], [36, 15], [35, 14]], bridgeX, 0, -hw, hw, 0.4, col, METAL);
  for (let s = 0; s < nStr; s++) {
    const y = getStringYMm(model, bridgeX, s, nStr);
    const zc = getStringRestZ(model, bridgeX, y, nStr) - 0.9 - 3.6;
    mw.withTransform({ o: [bridgeX, y, zc], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] }, () => {
      const rings = [[3.6, -8]];
      for (let k = -7; k <= 7; k++) rings.push([k % 2 ? 3.2 : 3.6, k]);
      mw.pushRevolve(0, 0, [[0, -8.4], ...rings, [3.6, 8], [0, 8.4]], 24, lighten(col, 0.92), METAL);
    });
    [-5.4, 5.4].forEach(dy => mw.pushRevolve(bridgeX, y + dy, [[1.3, 2], [1.3, zc + 4.4], [0, zc + 4.4]], 12, STEEL, METAL));
    mw.pushCylinderAxis([bridgeX + 3, y, zc], [bridgeX + 36, y, zc], 1.4, 12, STEEL, METAL);
  }
}

function buildAcousticHardware(mw, model, contours, nStr) {
  const { bridgeX } = contours;
  const ebony = [0.115, 0.085, 0.070];
  // Mostek belly-bridge: skrzydełka cieńsze od środka, siodełko kompensowane i kołki z oczkami
  const outline = samplePathCmds([
    ['M', bridgeX - 11, -76], ['L', bridgeX + 14, -76], ['C', bridgeX + 20, -50, bridgeX + 27, -36, bridgeX + 28, 0],
    ['C', bridgeX + 27, 36, bridgeX + 20, 50, bridgeX + 14, 76], ['L', bridgeX - 11, 76], ['Z']
  ], 10);
  const top = (x, y) => 8.0 - 4.6 * smooth01((Math.abs(y) - 40) / 26);
  mw.pushExtrudedPoly(outline, 0, 8.0, 1.6, ebony, ebony, 1, 1, top, null, { drop: 1.4 });
  mw.withTransform({ o: [bridgeX + 0.6, 0, 0], u: [1, 0.035, 0], v: [-0.035, 1, 0] }, () => {
    mw.pushRoundedBox(-1.6, -37, 1.6, 37, 6.5, 9.5, 0.7, model.colors.nut, PLASTIC, (x, y) => getStringRestZ(model, bridgeX, Math.min(27, Math.abs(y)), nStr) - 0.5);
  });
  for (let s = 0; s < nStr; s++) {
    const y = getStringYMm(model, bridgeX, s, nStr);
    const x = bridgeX + 14 - 2.5 * (Math.abs(y) / 27);
    mw.pushRevolve(x, y, [[2.6, 7.5], [2.6, 8.3], [3.9, 8.8], [4.0, 9.8], [3.0, 11.2], [0, 11.8]], 24, [0.93, 0.89, 0.80], PLASTIC);
    mw.pushRevolve(x, y, [[1.3, 11.72], [0, 11.95]], 14, [0.12, 0.11, 0.11], PLASTIC);
  }
}

export function buildHardware(mw, model, contours, nStr) {
  if (model.bodyStyle === 'dreadnought') buildAcousticHardware(mw, model, contours, nStr);
  else if (model.bodyStyle === 'singlecut') buildLesPaulHardware(mw, model, contours, nStr);
  else if (model.bodyStyle === 'offsetbass') buildJazzBassHardware(mw, model, contours, nStr);
  else buildSuperstratHardware(mw, model, contours, nStr);
}
