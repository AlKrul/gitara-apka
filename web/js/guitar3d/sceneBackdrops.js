/**
 * Scenerie za gitarą: ściana wzmacniaczy, scena koncertowa, studio, klub z neonem i pustynia o zachodzie.
 * Cała geometria i materiały są proceduralne (offline). Jednostka: cm, Y w górę, +Z w stronę widza.
 *
 * Sceneria ma własną, wypoziomowaną kamerę: suwak kąta pochyla gitarę przed stojącą prosto scenografią,
 * a przesuwanie wzdłuż gryfu daje tylko naturalną paralaksę. Moduł buduje siatki i opis świateł;
 * rysowaniem zajmuje się guitarWebGL.js.
 *
 * matId: 0 farba, 1 tolex, 2 tkanina głośnikowa, 3 metal, 4 deski podłogi, 5 cegła, 6 emisja, 7 logo,
 *        8 pianka/dywan, 9 drewno lakierowane, 10 kurtyna, 11 niebo; addytywne: 12 poświata, 13 snop światła
 */

import { getGuitarModel, getModelContours } from './guitarBlueprints.js';
import { MeshWriter, VERTEX_STRIDE, roundedRect, samplePathCmds } from './meshWriter.js';
import { mat4Multiply, mat4Perspective } from './guitarMeshBuilder.js';

export const DEFAULT_BACKDROP_ID = 'stacks';

export const SCENE_BACKDROPS = Object.freeze([
  { id: 'stacks', label: 'Ściana wzmacniaczy' },
  { id: 'stage', label: 'Scena koncertowa' },
  { id: 'studio', label: 'Studio nagraniowe' },
  { id: 'club', label: 'Klub z cegły i neonem' },
  { id: 'desert', label: 'Pustynia o zachodzie' },
  { id: 'plain', label: 'Ciemne (bez scenerii)' }
]);

export function resolveBackdropId(id) {
  return SCENE_BACKDROPS.some(b => b.id === id) ? id : DEFAULT_BACKDROP_ID;
}

const PAINT = 0;
const TOLEX = 1;
const GRILLE = 2;
const METAL = 3;
const FLOOR = 4;
const BRICK = 5;
const EMISSIVE = 6;
const LOGO = 7;
const FOAM = 8;
const WOOD = 9;
const CURTAIN = 10;
const SKY = 11;
const GLOW = 12;
const BEAM = 13;

const BLACK = [0.17, 0.17, 0.18];
const PIPING = [0.86, 0.83, 0.74];
const GOLD = [0.86, 0.68, 0.36];
const CHROME = [0.80, 0.81, 0.84];
const CLOTH = [0.30, 0.30, 0.31];

class SceneWriter {
  constructor() {
    this.solid = new MeshWriter();
    this.floor = new MeshWriter();
    this.glow = new MeshWriter();
  }

  box(x0, x1, y0, y1, z0, z1, bevel, col, mat) {
    const r = Math.min(bevel * 1.4, (x1 - x0) * 0.45, (y1 - y0) * 0.45);
    this.solid.pushExtrudedPoly(roundedRect((x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, r, 2), z0, z1, bevel, col, col, mat, mat, null, null, { drop: bevel, steps: bevel > 0 ? 2 : 0 });
  }

  /** Profil [z, y] wyciągnięty wzdłuż X. */
  extrudeX(profile, x0, x1, bevel, col, mat) {
    this.solid.withTransform({ u: [0, 0, 1], v: [0, 1, 0], w: [1, 0, 0] }, () => {
      this.solid.pushExtrudedPoly(profile, x0, x1, bevel, col, col, mat, mat, null, null, { roundBack: true, drop: bevel, steps: bevel > 0 ? 2 : 0 });
    });
  }

  quad(a, b, c, d, col, mat, target = this.solid) {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ad = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [ab[1] * ad[2] - ab[2] * ad[1], ab[2] * ad[0] - ab[0] * ad[2], ab[0] * ad[1] - ab[1] * ad[0]];
    const l = Math.hypot(...n) || 1;
    target.pushQuad(a, b, c, d, col, mat, n.map(v => v / l));
  }

  /** Oś walca/bryły obrotowej skierowana na widza (gałki, membrany, lampki). */
  revolveZ(x, y, z, profile, segs, col, mat, opts) {
    this.solid.withTransform({ o: [x, y, z] }, () => this.solid.pushRevolve(0, 0, profile, segs, col, mat, opts));
  }

  /** Oś pionowa (statywy, bębny, żarówki). */
  revolveY(x, y, z, profile, segs, col, mat, opts) {
    this.solid.withTransform({ o: [x, y, z], u: [1, 0, 0], v: [0, 0, -1], w: [0, 1, 0] }, () => this.solid.pushRevolve(0, 0, profile, segs, col, mat, opts));
  }

  halo(x, y, z, r, col) {
    this.glow.pushQuad([x - r, y - r, z], [x + r, y - r, z], [x + r, y + r, z], [x - r, y + r, z], col, GLOW, [0, 0, 1]);
  }

  beam(x, y, z, dx, height, w0, w1, col) {
    this.glow.pushQuad([x - w0, y, z], [x + w0, y, z], [x + dx + w1, y + height, z], [x + dx - w1, y + height, z], col, BEAM, [0, 0, 1]);
  }

  floorPlane(col, mat = FLOOR, half = 900, zBack = -400, zFront = 480) {
    this.quad([-half, 0, zFront], [half, 0, zFront], [half, 0, zBack], [-half, 0, zBack], col, mat, this.floor);
  }
}

// =========================================================
// Wzmacniacze
// =========================================================

function pushFrame(sc, x0, x1, y0, y1, z, w, depth, bevel, col, mat) {
  sc.box(x0, x1, y1 - w, y1, z - depth, z, bevel, col, mat);
  sc.box(x0, x1, y0, y0 + w, z - depth, z, bevel, col, mat);
  sc.box(x0, x0 + w, y0 + w * 0.5, y1 - w * 0.5, z - depth, z, bevel, col, mat);
  sc.box(x1 - w, x1, y0 + w * 0.5, y1 - w * 0.5, z - depth, z, bevel, col, mat);
}

function pushLogo(sc, cx, cy, z, w, lean = 0) {
  const h = w * 0.28;
  const at = (dx, dy) => [cx + dx, cy + dy, z - dy * lean];
  sc.quad(at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2), [0.95, 0.94, 0.90], LOGO);
}

function pushCorners(sc, x0, x1, y0, y1, z) {
  for (const x of [x0, x1]) {
    for (const y of [y0, y1]) {
      const sx = x === x0 ? 1 : -1;
      const sy = y === y0 ? 1 : -1;
      const xs = [x - sx * 0.35, x + sx * 5].sort((a, b) => a - b);
      const ys = [y - sy * 0.35, y + sy * 5].sort((a, b) => a - b);
      sc.box(xs[0], xs[1], ys[0], ys[1], z - 5, z + 0.35, 1.1, [0.30, 0.30, 0.32], METAL);
    }
  }
}

/** Kolumna 4x12 prosta (77 x 76 x 36 cm). */
function pushStraightCab(sc, cx, y0, z, logo) {
  const w = 38.5;
  const h = 76;
  sc.box(cx - w, cx + w, y0, y0 + h, z - 36, z - 2.4, 1.2, BLACK, TOLEX);
  pushFrame(sc, cx - w, cx + w, y0, y0 + h, z, 3.0, 5, 1.0, BLACK, TOLEX);
  sc.quad([cx - w + 2, y0 + 2, z - 1.6], [cx + w - 2, y0 + 2, z - 1.6], [cx + w - 2, y0 + h - 2, z - 1.6], [cx - w + 2, y0 + h - 2, z - 1.6], CLOTH, GRILLE);
  pushFrame(sc, cx - w + 3, cx + w - 3, y0 + 3, y0 + h - 3, z - 0.6, 0.55, 1.4, 0.2, PIPING, PAINT);
  pushCorners(sc, cx - w, cx + w, y0, y0 + h, z);
  if (logo) pushLogo(sc, cx, y0 + h - 13, z - 1.2, 30);
}

/** Kolumna 4x12 skośna: górna połowa frontu odchylona do tyłu. */
function pushAngledCab(sc, cx, y0, z) {
  const w = 38.5;
  const h = 76;
  const yb = y0 + 36;
  const lean = 11;
  const slope = lean / (y0 + h - yb);
  const profile = (o) => [[z - 36, y0 + o], [z - o * 0.7, y0 + o], [z - o * 0.7, yb], [z - lean - o * 0.7, y0 + h - o], [z - 36, y0 + h - o]];
  sc.extrudeX(profile(0), cx - w, cx - w + 3, 0.9, BLACK, TOLEX);
  sc.extrudeX(profile(0), cx + w - 3, cx + w, 0.9, BLACK, TOLEX);
  sc.extrudeX(profile(2.4), cx - w + 2, cx + w - 2, 0, BLACK, TOLEX);
  sc.box(cx - w, cx + w, y0, y0 + 3, z - 30, z, 0.9, BLACK, TOLEX);
  sc.box(cx - w, cx + w, y0 + h - 3, y0 + h, z - 36, z - lean + 0.6, 0.9, BLACK, TOLEX);
  const g = 1.5;
  sc.quad([cx - w + 2, y0 + 2, z - g], [cx + w - 2, y0 + 2, z - g], [cx + w - 2, yb, z - g], [cx - w + 2, yb, z - g], CLOTH, GRILLE);
  sc.quad([cx - w + 2, yb, z - g], [cx + w - 2, yb, z - g], [cx + w - 2, y0 + h - 2, z - g - lean], [cx - w + 2, y0 + h - 2, z - g - lean], CLOTH, GRILLE);
  // Kremowa wypustka wokół tkaniny, załamana razem z frontem
  const p = 0.28;
  for (const x of [cx - w + 3.4, cx + w - 3.4]) {
    sc.extrudeX([[z - g - 0.2, y0 + 3], [z - g + 0.7, y0 + 3], [z - g + 0.7, yb], [z - g + 0.7 - lean + 0.8, y0 + h - 3], [z - g - 0.2 - lean, y0 + h - 3], [z - g - 0.2, yb]], x - p, x + p, 0, PIPING, PAINT);
  }
  sc.box(cx - w + 3, cx + w - 3, y0 + 3, y0 + 3.55, z - 2, z - 0.8, 0.15, PIPING, PAINT);
  sc.box(cx - w + 3, cx + w - 3, y0 + h - 3.6, y0 + h - 3.05, z - lean - 2, z - lean - 0.2, 0.15, PIPING, PAINT);
  pushCorners(sc, cx - w, cx + w, y0, y0 + 8, z);
  pushLogo(sc, cx, y0 + h - 15, z - g - lean + 15 * slope + 0.4, 30, slope);
}

/** Głowa lampowa: złoty panel z rzędem gałek, podświetlane przełączniki i logo na froncie. */
function pushAmpHead(sc, cx, y0, z, on = true) {
  const w = 37;
  const h = 30;
  sc.box(cx - w, cx + w, y0 + 0.8, y0 + h, z - 26, z - 2, 1.4, BLACK, TOLEX);
  pushFrame(sc, cx - w, cx + w, y0 + 0.8, y0 + h, z, 2.8, 5, 1.1, BLACK, TOLEX);
  for (const x of [cx - w + 7, cx + w - 7]) sc.box(x - 2, x + 2, y0 - 0.2, y0 + 1.2, z - 8, z - 3, 0.4, [0.10, 0.10, 0.10], PAINT);
  sc.quad([cx - w + 2, y0 + 12, z - 1.8], [cx + w - 2, y0 + 12, z - 1.8], [cx + w - 2, y0 + h - 2, z - 1.8], [cx - w + 2, y0 + h - 2, z - 1.8], BLACK, TOLEX);
  sc.box(cx - w + 2.8, cx + w - 2.8, y0 + 3.6, y0 + 12.2, z - 3, z - 1.0, 0.3, GOLD, METAL);
  pushFrame(sc, cx - w + 2.8, cx + w - 2.8, y0 + 3.4, y0 + h - 2.9, z - 0.7, 0.5, 1.6, 0.15, PIPING, PAINT);
  sc.box(cx - w + 2.8, cx + w - 2.8, y0 + 12.2, y0 + 12.75, z - 2, z - 0.6, 0.15, PIPING, PAINT);
  pushLogo(sc, cx - 8, y0 + 20, z - 1.4, 34);
  for (let k = 0; k < 6; k++) {
    const kx = cx - 14 + k * 7;
    sc.revolveZ(kx, y0 + 8, z - 1, [[1.75, 0], [1.75, 0.5], [1.35, 0.9], [1.2, 2.3], [1.0, 2.5], [0, 2.5]], 18, [0.08, 0.08, 0.085], PAINT);
    sc.revolveZ(kx, y0 + 8, z - 1, [[0.8, 2.55], [0, 2.56]], 14, GOLD, METAL);
  }
  for (let k = 0; k < 2; k++) {
    sc.revolveZ(cx - 28.5 + k * 5, y0 + 8, z - 1, [[1.25, 0], [1.25, 0.5], [0.75, 0.6], [0.7, 0.1], [0, 0.1]], 14, [0.12, 0.12, 0.12], METAL);
  }
  for (let k = 0; k < 2; k++) {
    const x = cx + 26 + k * 4.4;
    sc.box(x - 1.3, x + 1.3, y0 + 6.2, y0 + 10, z - 1.2, z - 0.4, 0.2, on ? [1.0, 0.13, 0.05] : [0.2, 0.03, 0.02], on ? EMISSIVE : PAINT);
  }
  if (on) sc.halo(cx + 28.2, y0 + 8, z + 0.6, 11, [0.55, 0.07, 0.03]);
  // Uchwyt na górze
  sc.box(cx - 11, cx + 11, y0 + h + 0.6, y0 + h + 2.4, z - 15, z - 11, 0.7, BLACK, TOLEX);
  for (const x of [cx - 11.5, cx + 11.5]) sc.box(x - 2, x + 2, y0 + h - 0.2, y0 + h + 2.7, z - 15.6, z - 10.4, 0.6, GOLD, METAL);
}

function pushFullStack(sc, cx, z, on = true) {
  for (const x of [-30, 30]) sc.box(cx + x - 4, cx + x + 4, 0, 3, z - 30, z - 4, 0.5, [0.08, 0.08, 0.08], PAINT);
  pushStraightCab(sc, cx, 3, z, false);
  pushAngledCab(sc, cx, 79.4, z);
  pushAmpHead(sc, cx, 155.6, z - 10, on);
}

function pushCombo(sc, cx, z, cloth = CLOTH) {
  const w = 30;
  const h = 52;
  sc.box(cx - w, cx + w, 2, h, z - 26, z - 2, 1.4, BLACK, TOLEX);
  pushFrame(sc, cx - w, cx + w, 2, h, z, 2.6, 5, 1.0, BLACK, TOLEX);
  sc.quad([cx - w + 2, 4, z - 1.6], [cx + w - 2, 4, z - 1.6], [cx + w - 2, h - 12, z - 1.6], [cx - w + 2, h - 12, z - 1.6], cloth, GRILLE);
  sc.box(cx - w + 2.6, cx + w - 2.6, h - 11.5, h - 3, z - 3, z - 1.0, 0.3, GOLD, METAL);
  pushFrame(sc, cx - w + 2.6, cx + w - 2.6, 4.6, h - 11.6, z - 0.7, 0.5, 1.4, 0.15, PIPING, PAINT);
  for (let k = 0; k < 6; k++) sc.revolveZ(cx - 18 + k * 6, h - 7.2, z - 1, [[1.6, 0], [1.5, 0.6], [1.1, 0.9], [1.0, 2.1], [0, 2.2]], 16, [0.08, 0.08, 0.085], PAINT);
  sc.box(cx + 21.5, cx + 24, h - 9, h - 5.4, z - 1.2, z - 0.4, 0.2, [1.0, 0.13, 0.05], EMISSIVE);
  sc.halo(cx + 22.7, h - 7.2, z + 0.6, 9, [0.5, 0.06, 0.03]);
  pushLogo(sc, cx - 14, h - 17, z - 1.2, 20);
}

// =========================================================
// Pozostałe rekwizyty
// =========================================================

function pushDrum(sc, x, y, z, r, len, axis, shell) {
  const put = axis === 'z' ? sc.revolveZ : sc.revolveY;
  put.call(sc, x, y, z, [[r, 0], [r, len]], 40, shell, WOOD);
  for (const h of [0, len - 2.4]) put.call(sc, x, y, z, [[r, h], [r + 1.1, h + 0.1], [r + 1.1, h + 2.3], [r, h + 2.4]], 40, CHROME, METAL);
  put.call(sc, x, y, z, [[r + 0.2, len - 0.6], [0, len - 0.5]], 40, axis === 'z' ? [0.12, 0.12, 0.13] : [0.88, 0.87, 0.84], PAINT);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const [ca, sa] = [Math.cos(a) * (r + 1.2), Math.sin(a) * (r + 1.2)];
    const p = axis === 'z' ? (t) => [x + ca, y + sa, z + t] : (t) => [x + ca, y + t, z - sa];
    sc.solid.pushCylinderAxis(p(1.5), p(len - 1.5), 0.45, 6, CHROME, METAL);
  }
}

function pushCymbal(sc, x, y, z, r, tilt, base) {
  sc.solid.pushCylinderAxis([x, base, z], [x, y, z], 1.0, 8, CHROME, METAL);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    sc.solid.pushCylinderAxis([x, base + 26, z], [x + 24 * Math.cos(a), base + 0.8, z + 24 * Math.sin(a)], 0.8, 6, CHROME, METAL);
  }
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  sc.solid.withTransform({ o: [x, y, z], u: [1, 0, 0], v: [0, s, -c], w: [0, c, s] }, () => {
    sc.solid.pushRevolve(0, 0, [[r, -1.6], [r * 0.6, -0.4], [r * 0.2, 0.6], [r * 0.14, 2.6], [0, 3.2]], 40, [0.86, 0.66, 0.28], METAL);
  });
}

function pushDrumKit(sc, x, y, z) {
  const shell = [0.42, 0.05, 0.06];
  pushDrum(sc, x, y + 29, z - 42, 28, 42, 'z', shell);
  pushLogo(sc, x, y + 29, z + 0.6, 34);
  for (const [dx, r] of [[-19, 15], [19, 16.5]]) {
    sc.solid.withTransform({ o: [x + dx, y + 66, z - 22], u: [1, 0, 0], v: [0, 0.93, -0.36], w: [0, 0.36, 0.93] }, () => {
      const inner = new SceneWriter();
      inner.solid = sc.solid;
      pushDrum(inner, 0, 0, -13, r, 26, 'y', shell);
    });
  }
  pushDrum(sc, x + 56, y + 14, z - 34, 20, 38, 'y', shell);
  pushDrum(sc, x - 54, y + 40, z - 34, 17.5, 15, 'y', CHROME);
  pushCymbal(sc, x - 78, y + 84, z - 36, 18, 0.05, y);
  pushCymbal(sc, x - 46, y + 116, z - 48, 23, 0.32, y);
  pushCymbal(sc, x + 50, y + 118, z - 48, 24, 0.32, y);
  pushCymbal(sc, x + 92, y + 98, z - 44, 26, 0.22, y);
}

function pushBulb(sc, x, y, z, r = 4.2) {
  sc.solid.pushCylinderAxis([x, y + r * 2.2, z], [x, 330, z], 0.35, 6, [0.06, 0.06, 0.06], PAINT);
  sc.revolveY(x, y, z, [[1.6, r * 1.1], [1.7, r * 2.2], [0, r * 2.3]], 14, GOLD, METAL);
  const glass = Array.from({ length: 9 }, (_, k) => {
    const a = -Math.PI / 2 + (k / 8) * Math.PI * 0.86;
    return [Math.max(0, r * Math.cos(a)), r * Math.sin(a)];
  });
  sc.revolveY(x, y, z, glass, 18, [1.0, 0.62, 0.24], EMISSIVE);
  sc.halo(x, y, z + r + 1, 34, [0.62, 0.34, 0.12]);
}

/** Neon w kształcie superstrata: ten sam obrys, z którego powstaje model gitary. */
function pushGuitarNeon(sc, cx, cy, z, scale) {
  const c = getModelContours(getGuitarModel('superstrat'), 6);
  const lean = 0.42;
  const place = ([x, y]) => {
    const px = (x - 420) * scale;
    const py = y * scale;
    return [cx + px * Math.cos(lean) + py * Math.sin(lean), cy - px * Math.sin(lean) + py * Math.cos(lean), z];
  };
  const tube = (pts, col, closed) => {
    const path = (closed ? [...pts, pts[0]] : pts).map(place);
    sc.solid.pushTube(path, 0.85, 8, col, EMISSIVE);
    for (let i = 0; i < path.length; i += 5) sc.halo(path[i][0], path[i][1], z + 1.2, 13, col.map(v => v * 0.055));
  };
  tube(samplePathCmds(c.bodyCmds, 3), [1.0, 0.16, 0.42], true);
  tube(samplePathCmds(c.headCmds, 4), [0.15, 0.75, 1.0], true);
  const neck = (y) => Array.from({ length: 14 }, (_, k) => [4 + k * 30.5, y]);
  tube(neck(20), [0.15, 0.75, 1.0], false);
  tube(neck(-20), [0.15, 0.75, 1.0], false);
}

// =========================================================
// Definicje scen
// =========================================================

const SCENES = {
  stacks: {
    build(sc) {
      sc.floorPlane([0.20, 0.15, 0.11]);
      sc.quad([-900, 0, -70], [900, 0, -70], [900, 420, -70], [-900, 420, -70], [0.16, 0.05, 0.06], CURTAIN);
      for (let k = -7; k <= 7; k++) pushFullStack(sc, k * 79, k % 2 ? -3 : 0);
      sc.halo(-240, 250, 60, 210, [0.10, 0.07, 0.04]);
      sc.halo(250, 240, 60, 200, [0.05, 0.05, 0.07]);
    },
    ambient: [0.20, 0.19, 0.21],
    lights: [
      { pos: [-190, 300, 260], col: [3.3, 2.65, 2.0], r: 210 },
      { pos: [240, 290, 240], col: [2.0, 2.15, 2.7], r: 200 },
      { pos: [0, 60, 330], col: [0.75, 0.62, 0.5], r: 220 }
    ],
    reflect: 0.30,
    dim: 0.86,
    tint: [1.0, 0.98, 0.95],
    fog: [0.02, 0.016, 0.014]
  },
  stage: {
    build(sc) {
      sc.floorPlane([0.07, 0.07, 0.085]);
      sc.quad([-900, 0, -260], [900, 0, -260], [900, 460, -260], [-900, 460, -260], [0.06, 0.06, 0.13], CURTAIN);
      sc.box(-150, 150, 0, 34, -210, -50, 1.2, [0.10, 0.10, 0.11], PAINT);
      for (const y of [6, 30]) sc.box(-149, 149, y, y + 1.2, -51, -49.4, 0, [0.20, 0.55, 1.0], EMISSIVE);
      pushDrumKit(sc, 0, 34, -88);
      for (const x of [-318, -238, 238, 318]) pushFullStack(sc, x, -40);
      const cols = [[0.30, 0.10, 0.75], [0.10, 0.35, 0.85], [0.75, 0.12, 0.45], [0.85, 0.42, 0.10]];
      for (let k = 0; k < 9; k++) {
        const x = -400 + k * 100;
        const col = cols[k % cols.length];
        sc.box(x - 9, x + 9, 0, 16, -238, -222, 1.2, [0.10, 0.10, 0.11], PAINT);
        sc.beam(x, 16, -222, (k - 4) * 34, 420, 5, 58, col.map(v => v * 0.62));
        sc.halo(x, 18, -220, 34, col.map(v => v * 0.9));
      }
      sc.halo(0, 130, -215, 330, [0.10, 0.07, 0.20]);
      sc.halo(-300, 40, -30, 190, [0.06, 0.03, 0.09]);
      sc.halo(300, 40, -30, 190, [0.09, 0.04, 0.04]);
    },
    ambient: [0.09, 0.09, 0.15],
    lights: [
      { pos: [-220, 310, 130], col: [0.9, 0.75, 3.4], r: 200 },
      { pos: [230, 310, 130], col: [3.3, 0.95, 1.1], r: 200 },
      { pos: [0, 330, 170], col: [2.3, 2.1, 2.0], r: 190 },
      { pos: [0, 120, -240], col: [0.5, 0.9, 2.6], r: 120 }
    ],
    reflect: 0.55,
    dim: 0.92,
    tint: [0.94, 0.95, 1.08],
    fog: [0.018, 0.014, 0.036]
  },
  studio: {
    build(sc) {
      sc.floorPlane([0.46, 0.31, 0.19]);
      sc.quad([-900, 0, -92], [900, 0, -92], [900, 420, -92], [-900, 420, -92], [0.30, 0.27, 0.25], PAINT);
      for (let x = -118; x <= 118; x += 5.9) sc.box(x - 1.9, x + 1.9, 8, 330, -90, -80, 0.4, [0.62, 0.40, 0.22], WOOD);
      for (const x of [-126, 126]) {
        sc.box(x - 0.8, x + 0.8, 8, 330, -90, -88, 0, [1.0, 0.66, 0.34], EMISSIVE);
        sc.halo(x, 110, -78, 75, [0.30, 0.17, 0.07]);
        sc.halo(x, 210, -78, 75, [0.30, 0.17, 0.07]);
      }
      // Panele z pianki piramidkowej
      for (const side of [-1, 1]) {
        for (let col = 0; col < 7; col++) {
          for (let row = 0; row < 5; row++) {
            const x0 = side * (138 + col * 62) + (side < 0 ? -58 : 0);
            const y0 = 20 + row * 62;
            const shade = (col + row) % 2 ? [0.24, 0.24, 0.27] : [0.42, 0.13, 0.11];
            for (let i = 0; i < 4; i++) {
              for (let j = 0; j < 4; j++) {
                const s = 14.5;
                const [a, b] = [x0 + i * s, y0 + j * s];
                const tip = [a + s / 2, b + s / 2, -80];
                const c = [[a, b, -89], [a + s, b, -89], [a + s, b + s, -89], [a, b + s, -89]];
                for (let e = 0; e < 4; e++) sc.solid.pushFlatTri(c[e], c[(e + 1) % 4], tip, shade, FOAM);
              }
            }
          }
        }
      }
      sc.box(-190, 190, 0.1, 1.2, -60, 150, 0.4, [0.34, 0.10, 0.10], FOAM);
      sc.box(-176, 176, 1.1, 1.5, -48, 138, 0, [0.60, 0.48, 0.34], FOAM);
      sc.box(-168, 168, 1.4, 1.8, -40, 130, 0, [0.22, 0.09, 0.10], FOAM);
      pushFullStack(sc, -205, -36);
      pushCombo(sc, -128, -26);
      pushCombo(sc, 196, -34, [0.50, 0.44, 0.34]);
      // Regał z modułami rack i wskaźnikami
      sc.box(104, 158, 0, 128, -78, -36, 1, [0.36, 0.23, 0.14], WOOD);
      for (let k = 0; k < 9; k++) {
        const y = 8 + k * 13;
        sc.box(107, 155, y, y + 11.6, -38, -34.6, 0.3, k % 3 === 0 ? [0.55, 0.56, 0.60] : [0.12, 0.12, 0.13], METAL);
        for (let j = 0; j < 5; j++) sc.revolveZ(113 + j * 6, y + 5.8, -34.6, [[1.5, 0], [1.3, 1.6], [0, 1.7]], 12, [0.09, 0.09, 0.09], PAINT);
        for (let j = 0; j < 4; j++) sc.box(143 + j * 2.6, 144.8 + j * 2.6, y + 5, y + 6.8, -34.7, -34.2, 0, j < 3 ? [0.15, 1.0, 0.30] : [1.0, 0.35, 0.05], EMISSIVE);
      }
      // Lampa stojąca
      sc.solid.pushCylinderAxis([262, 0, -40], [262, 150, -40], 1.1, 10, GOLD, METAL);
      sc.revolveY(262, 0, -40, [[15, 0], [14, 1.6], [0, 2.4]], 28, GOLD, METAL);
      sc.revolveY(262, 142, -40, [[23, 0], [15, 30]], 32, [1.0, 0.72, 0.42], EMISSIVE);
      sc.halo(262, 156, -14, 120, [0.42, 0.25, 0.11]);
    },
    ambient: [0.26, 0.23, 0.21],
    lights: [
      { pos: [262, 165, 10], col: [2.6, 1.7, 0.95], r: 130 },
      { pos: [-160, 310, 180], col: [2.1, 1.8, 1.5], r: 220 },
      { pos: [120, 320, 220], col: [1.3, 1.25, 1.25], r: 220 },
      { pos: [0, 200, -60], col: [0.9, 0.5, 0.22], r: 90 }
    ],
    reflect: 0.14,
    dim: 0.82,
    tint: [1.05, 0.99, 0.92],
    fog: [0.03, 0.022, 0.016]
  },
  club: {
    build(sc) {
      sc.floorPlane([0.27, 0.18, 0.12]);
      sc.quad([-900, 0, -80], [900, 0, -80], [900, 420, -80], [-900, 420, -80], [0.42, 0.25, 0.20], BRICK);
      sc.box(-900, 900, 0, 14, -80, -76, 0.6, [0.10, 0.075, 0.06], WOOD);
      pushGuitarNeon(sc, 30, 122, -74, 0.215);
      pushFullStack(sc, -232, -30);
      pushFullStack(sc, 246, -34);
      pushCombo(sc, -160, -22);
      sc.box(150, 206, 0, 40, -66, -18, 1, [0.42, 0.28, 0.17], WOOD);
      for (const y of [12, 27]) sc.box(149.6, 206.4, y, y + 0.8, -66.4, -17.4, 0, [0.12, 0.08, 0.05], PAINT);
      [[-330, 188], [-110, 172], [132, 180], [330, 186]].forEach(([x, y]) => pushBulb(sc, x, y, -8));
    },
    ambient: [0.13, 0.11, 0.12],
    lights: [
      { pos: [-110, 176, 10], col: [2.4, 1.4, 0.65], r: 110 },
      { pos: [132, 184, 10], col: [2.4, 1.4, 0.65], r: 110 },
      { pos: [50, 95, -30], col: [2.6, 0.35, 0.95], r: 80 },
      { pos: [-60, 150, -30], col: [0.3, 1.2, 1.9], r: 70 },
      { pos: [0, 260, 300], col: [0.9, 0.8, 0.8], r: 240 }
    ],
    reflect: 0.24,
    dim: 0.76,
    tint: [1.05, 0.96, 0.98],
    fog: [0.02, 0.012, 0.014]
  },
  desert: {
    build(sc) {
      sc.quad([-3400, -40, -3000], [3400, -40, -3000], [3400, 1900, -3000], [-3400, 1900, -3000], [1, 1, 1], SKY);
      sc.floorPlane([0.44, 0.23, 0.14], FOAM, 3200, -2900, 480);
      const ridge = (z, base, amp, seed, col) => {
        const pts = [];
        const n = 90;
        for (let k = 0; k <= n; k++) {
          const x = -2600 + (5200 * k) / n;
          const u = x * 0.0021 + seed;
          // Góry stołowe: przycięta suma fal
          const raw = Math.sin(u) * 0.55 + Math.sin(u * 2.7 + 1.3) * 0.3 + Math.sin(u * 7.1) * 0.10;
          pts.push([x, base + amp * Math.max(0, Math.min(0.52, raw + 0.12)) + Math.sin(u * 23) * amp * 0.012]);
        }
        for (let k = 0; k < n; k++) {
          const [a, b] = [pts[k], pts[k + 1]];
          sc.quad([a[0], -20, z], [b[0], -20, z], [b[0], b[1], z], [a[0], a[1], z], col, SKY);
        }
      };
      ridge(-2700, 120, 620, 0.6, [0.46, 0.22, 0.26]);
      ridge(-2100, 70, 420, 3.9, [0.27, 0.11, 0.14]);
      for (const x of [-300, -221, 221, 300]) pushFullStack(sc, x, -70, true);
      sc.halo(260, 330, -2050, 900, [0.55, 0.24, 0.08]);
    },
    ambient: [0.36, 0.26, 0.27],
    lights: [
      { pos: [420, 160, -420], col: [5.2, 2.3, 0.9], r: 420 },
      { pos: [-300, 420, 420], col: [1.1, 0.75, 0.95], r: 420 }
    ],
    reflect: 0,
    dim: 0.80,
    tint: [1.10, 0.97, 0.90],
    fog: [0.30, 0.13, 0.08]
  }
};

const sceneCache = new Map();

/** Siatka scenerii: bryły, podłoga (osobno, bo odbija) i światło addytywne. Null dla tła bez scenerii. */
export function buildBackdropScene(id) {
  const def = SCENES[id];
  if (!def) return null;
  if (sceneCache.has(id)) return sceneCache.get(id);
  const sc = new SceneWriter();
  def.build(sc);
  const parts = [sc.solid.data, sc.floor.data, sc.glow.data];
  const vertices = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  const ranges = [];
  let at = 0;
  for (const p of parts) {
    vertices.set(p, at);
    ranges.push({ first: at / VERTEX_STRIDE, count: p.length / VERTEX_STRIDE });
    at += p.length;
  }
  const { ambient, lights, reflect, dim, tint, fog } = def;
  const scene = { id, vertices, solid: ranges[0], floor: ranges[1], glow: ranges[2], ambient, lights, reflect, dim, tint, fog };
  sceneCache.set(id, scene);
  return scene;
}

const VISIBLE_CM = 240;
const CAMERA_Z = 430;

/**
 * Kamera scenerii: zawsze wypoziomowana. Wzmacniacze kończą się tuż pod paskiem tabulatury,
 * a przesunięcie, kąt i zoom gitary dają jedynie lekką paralaksę.
 */
export function buildBackdropCamera({ width, height, tabBottom = 0, panMm = 185, zoom = 1, angleDeg = 45 }) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const k = 1 + (zoom - 1) * 0.22;
  const visible = VISIBLE_CM / k;
  const hidden = (tabBottom / h) * visible;
  const cy = 192 + hidden - visible * 0.5 + (angleDeg - 45) * 0.12;
  const eye = [(panMm - 185) * 0.09, cy, CAMERA_Z];
  const proj = mat4Perspective(2 * Math.atan(visible * 0.5 / CAMERA_Z), w / h, 20, 6000);
  const view = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -eye[0], -eye[1], -eye[2], 1]);
  return { viewProj: mat4Multiply(proj, view), eye };
}

// =========================================================
// Shadery
// =========================================================

export const BACKDROP_VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in float aMatId;
uniform mat4 uViewProj;
uniform float uMirror;
out vec3 vPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vColor;
flat out int vMat;
void main() {
  vPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  vColor = aColor;
  vMat = int(aMatId + 0.5);
  gl_Position = uViewProj * vec4(aPos.x, aPos.y * uMirror, aPos.z, 1.0);
}
`;

export const BACKDROP_FRAG_SRC = `#version 300 es
precision highp float;
in vec3 vPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
flat in int vMat;
uniform vec3 uEye;
uniform vec3 uAmbient;
uniform vec4 uLightPos[5];
uniform vec3 uLightCol[5];
uniform float uMirror;
uniform float uReflect;
uniform vec3 uFog;
uniform sampler2D uLogo;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  return noise2(p) * 0.5 + noise2(p * 2.07 + 17.3) * 0.27 + noise2(p * 4.2 + 5.1) * 0.15 + noise2(p * 8.6 + 9.7) * 0.08;
}
// Wzór drobniejszy niż piksel przechodzi w średnią zamiast migotać
float fade(vec2 p) {
  vec2 w = fwidth(p);
  return 1.0 - smoothstep(0.3, 0.9, max(w.x, w.y));
}

vec3 tonemap(vec3 x) {
  x = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  return pow(x, vec3(1.0 / 2.2));
}

void main() {
  if (uMirror < 0.0 && vPos.y < 0.0) discard;
  if (vMat == 12) {
    float d = length(vUv * 2.0 - 1.0);
    float g = pow(max(0.0, 1.0 - d), 2.4);
    outColor = vec4(vColor * g, 1.0);
    return;
  }
  if (vMat == 13) {
    float side = 1.0 - abs(vUv.x * 2.0 - 1.0);
    float g = smoothstep(0.0, 0.9, side) * pow(1.0 - vUv.y, 1.35);
    g *= 0.75 + 0.5 * fbm(vPos.xy * vec2(0.02, 0.012));
    outColor = vec4(vColor * g, 1.0);
    return;
  }

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEye - vPos);
  if (dot(N, V) < 0.0) N = -N;
  vec3 an = abs(N);
  vec2 q = an.z >= max(an.x, an.y) ? vPos.xy : (an.x > an.y ? vPos.zy : vPos.xz);
  vec3 base = pow(vColor, vec3(2.2));
  float rough = 0.6;
  float spec = 0.04;
  float metal = 0.0;
  float ao = 1.0;

  if (vMat == 11) {
    // Niebo: gradient zachodu, słońce i pasma chmur; ciemniejszy kolor = pasmo gór
    if (vColor.r < 0.9) {
      vec3 haze = mix(base, vec3(0.62, 0.22, 0.12), 0.34 * (1.0 - clamp(vPos.y / 420.0, 0.0, 1.0)));
      outColor = vec4(tonemap(haze * 0.8), 1.0);
      return;
    }
    float t = clamp(vPos.y / 1500.0, 0.0, 1.0);
    vec3 sky = mix(vec3(1.05, 0.42, 0.13), vec3(0.46, 0.13, 0.20), smoothstep(0.0, 0.42, t));
    sky = mix(sky, vec3(0.055, 0.045, 0.14), smoothstep(0.30, 1.0, t));
    float sun = length((vPos.xy - vec2(360.0, 330.0)) / 150.0);
    sky += vec3(1.6, 0.85, 0.35) * smoothstep(1.03, 0.97, sun) + vec3(0.85, 0.32, 0.10) * exp(-sun * 0.75);
    float clouds = smoothstep(0.50, 0.78, fbm(vec2(vPos.x * 0.0022, vPos.y * 0.010)));
    sky = mix(sky, vec3(0.95, 0.34, 0.20) * (1.0 - t * 0.7), clouds * 0.42);
    outColor = vec4(tonemap(sky * 0.8), 1.0);
    return;
  }
  if (vMat == 6) {
    outColor = vec4(tonemap(base * 3.6 + pow(max(base, 0.0), vec3(0.6)) * 0.35), 1.0);
    return;
  }
  if (vMat == 7) {
    float a = texture(uLogo, vec2(vUv.x, 1.0 - vUv.y)).r;
    if (a < 0.35) discard;
    base *= 0.95;
    rough = 0.35;
  } else if (vMat == 1) {
    // Tolex: drobna, nieregularna faktura skóropodobna
    float f = fade(q * 2.6);
    float g = noise2(q * 2.6) * 0.6 + noise2(q * vec2(5.1, 4.3)) * 0.4;
    N = normalize(N + f * 0.55 * vec3(noise2(q * 2.6 + 3.1) - 0.5, noise2(q * 2.6 + 8.7) - 0.5, 0.0));
    base *= mix(1.0, 0.65 + 0.7 * g, f);
    rough = 0.52;
    spec = 0.05;
  } else if (vMat == 2) {
    // Tkanina głośnikowa: splot, drobny melanż i ledwo widoczne obręcze głośników pod spodem
    vec2 w = q * 1.55;
    float f = fade(w * 2.0);
    float weave = mix(0.5, abs(sin(w.x * 6.283)) * 0.5 + abs(sin(w.y * 6.283)) * 0.5, f);
    float speck = mix(0.5, hash21(floor(w * 2.0)), f);
    base *= 0.40 + 0.75 * weave + 0.65 * speck;
    rough = 0.85;
    spec = 0.02;
  } else if (vMat == 3) {
    metal = 1.0;
    rough = 0.34;
    base *= 0.94 + 0.12 * noise2(q * vec2(0.6, 14.0)) * fade(q * vec2(0.6, 14.0));
  } else if (vMat == 4) {
    // Deski sceny
    float row = floor(vPos.x / 14.0);
    float len = vPos.z / 210.0 + hash21(vec2(row, 3.0));
    float tone = hash21(vec2(row, floor(len)));
    float gx = abs(fract(vPos.x / 14.0) - 0.5) * 2.0;
    float grain = fbm(vec2(vPos.x * 0.9, vPos.z * 0.035) + tone * 40.0);
    base *= (0.62 + 0.45 * tone) * (0.62 + 0.8 * grain);
    base *= 1.0 - 0.75 * smoothstep(0.95, 0.995, gx) * fade(vec2(vPos.x / 3.0, 0.0));
    rough = 0.36 + 0.2 * grain;
    spec = 0.05;
  } else if (vMat == 5) {
    // Mur w wiązaniu z nierówną spoiną
    vec2 b = vec2(q.x / 25.0, q.y / 7.5);
    b.x += 0.5 * mod(floor(b.y), 2.0);
    vec2 id = floor(b);
    vec2 e = abs(fract(b) - 0.5);
    float wob = (noise2(q * 0.55) - 0.5) * 0.05;
    float mortar = max(smoothstep(0.468 + wob * 0.4, 0.490 + wob * 0.4, e.x), smoothstep(0.425 + wob, 0.475 + wob, e.y));
    float tone = hash21(id);
    float pits = fbm(q * 0.8);
    base *= (0.55 + 0.75 * tone) * (0.62 + 0.75 * pits);
    base = mix(base, vec3(0.10, 0.088, 0.078) * (0.7 + 0.6 * pits), mortar);
    N = normalize(N + vec3(noise2(q * 0.9) - 0.5, noise2(q * 0.9 + 7.0) - 0.5, 0.0) * 0.7 + vec3(0.0, (fract(b.y) - 0.5) * mortar * 1.2, 0.0));
    rough = 0.88;
    spec = 0.02;
  } else if (vMat == 8) {
    base *= 0.72 + 0.56 * fbm(q * 0.7);
    rough = 0.95;
    spec = 0.01;
  } else if (vMat == 9) {
    float grain = fbm(vec2(q.x * 0.55, q.y * 0.035) + hash21(vec2(floor(q.x / 5.9), 1.0)) * 20.0);
    base *= 0.55 + 0.95 * grain;
    rough = 0.42;
  } else if (vMat == 10) {
    // Kurtyna: pionowe fałdy o zmiennej szerokości
    float u = vPos.x * 0.17 + sin(vPos.x * 0.021) * 2.2;
    float fold = sin(u);
    N = normalize(vec3(cos(u) * 0.95, 0.0, 1.0));
    base *= 0.35 + 0.75 * smoothstep(-1.0, 1.0, fold);
    rough = 0.9;
    spec = 0.015;
  }

  // Kontakt z podłożem i zagłębienia między kolumnami
  ao *= mix(0.45, 1.0, smoothstep(0.0, 26.0, vPos.y + (vMat == 4 || vMat == 8 ? 26.0 : 0.0)));
  vec3 f0 = mix(vec3(spec), base, metal);
  vec3 lit = base * (1.0 - metal) * uAmbient * mix(0.75, 1.2, N.y * 0.5 + 0.5);
  float a2 = pow(max(0.05, rough), 4.0);
  for (int i = 0; i < 5; i++) {
    if (uLightPos[i].w <= 0.0) continue;
    vec3 L = uLightPos[i].xyz - vPos;
    float d2 = dot(L, L);
    L *= inversesqrt(d2);
    float r = uLightPos[i].w;
    vec3 c = uLightCol[i] / (1.0 + d2 / (r * r));
    float nl = max(dot(N, L), 0.0);
    float nh = max(dot(N, normalize(L + V)), 0.0);
    float dn = nh * nh * (a2 - 1.0) + 1.0;
    lit += c * nl * (base * (1.0 - metal) + f0 * min(a2 / (3.14159 * dn * dn), 18.0) * 0.32);
  }
  if (metal > 0.5) {
    vec3 R = reflect(-V, N);
    float band = smoothstep(-0.2, 0.5, R.y) * (1.0 - smoothstep(0.55, 0.95, R.y));
    lit += f0 * (uAmbient * 1.1 + (uLightCol[0] + uLightCol[1]) * 0.13 * band);
  }
  lit *= ao;
  float dist = length(uEye - vPos);
  lit = mix(lit, uFog, clamp((dist - 420.0) / 2600.0, 0.0, 0.85));

  float alpha = 1.0;
  if (vMat == 4 && uReflect > 0.0) {
    float fres = 0.35 + 0.65 * pow(1.0 - max(dot(N, V), 0.0), 3.0);
    alpha = 1.0 - uReflect * fres;
  }
  outColor = vec4(tonemap(lit), alpha);
}
`;

export const BACKDROP_COMPOSITE_VERT_SRC = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** Głębia ostrości, winieta i ściemnienie: gitara i nuty zawsze pozostają na pierwszym planie. */
export const BACKDROP_COMPOSITE_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform float uDim;
uniform float uBlur;
out vec4 outColor;
void main() {
  vec2 px = uBlur / vec2(textureSize(uTex, 0));
  vec3 c = texture(uTex, vUv).rgb * 2.0;
  float sum = 2.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.399963;
    float r = sqrt((float(i) + 0.5) / 12.0);
    c += texture(uTex, vUv + vec2(cos(a), sin(a)) * r * px).rgb;
    sum += 1.0;
  }
  c /= sum;
  vec2 d = (vUv - 0.5) * vec2(1.05, 1.15);
  float vig = 1.0 - smoothstep(0.18, 0.95, dot(d, d) * 2.0) * 0.72;
  outColor = vec4(c * uDim * vig, 1.0);
}
`;
