import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  VIZ_LIBRARY_FOLDERS,
  buildVisualizerLibraryCatalog,
  filterVisualizerLibraryItems,
  renderVisualizerLibraryHtml
} from '../web/js/guitar3d/visualizerLibrary.js';
import {
  GUITAR_MODELS,
  adaptSequenceForBass4,
  computeTunerLayout,
  fretToPhysicalMm,
  getFretboardSurfaceZ,
  getModelContours,
  getNeckHalfW,
  getNeckThicknessMm,
  getStringRestZ,
  getStringYMm
} from '../web/js/guitar3d/guitarBlueprints.js';
import {
  FRET_BEVEL_DEG,
  SIDE_MARKER_MM,
  VERTEX_STRIDE,
  VIEW_ANGLE_DEFAULT_DEG,
  VIEW_ANGLE_MAX_DEG,
  VIEW_ANGLE_MIN_DEG,
  buildCameraMatrices,
  buildGuitarMesh,
  cleanInsetPoly,
  clampPanMm,
  clampViewAngle,
  panFromDrag,
  ensureCCW,
  projectWorldPoint,
  samplePathCmds,
  triangulatePolyWithCircularHole,
  triangulateSimplePoly
} from '../web/js/guitar3d/guitarMeshBuilder.js';
import { MeshWriter, roundedRect, triangulatePolyWithHoles } from '../web/js/guitar3d/meshWriter.js';
import { buildLockingNut } from '../web/js/guitar3d/guitarHardware.js';
import {
  DEFAULT_BACKDROP_ID,
  SCENE_BACKDROPS,
  buildBackdropCamera,
  buildBackdropScene,
  resolveBackdropId
} from '../web/js/guitar3d/sceneBackdrops.js';

const MODEL_IDS = Object.keys(GUITAR_MODELS);
assert.deepEqual(MODEL_IDS, ['superstrat', 'superstrat_fr', 'lespaul', 'acoustic', 'bass']);

// 1. Triangulacja wszystkich konturów korpusów i główek + brak NaN/Infinity w siatkach 3D
for (const modelId of MODEL_IDS) {
  const model = GUITAR_MODELS[modelId];
  for (const nStr of [4, 6, 7]) {
    const contours = getModelContours(model, nStr);
    const bodyPts = ensureCCW(samplePathCmds(contours.bodyCmds, 12));
    const headPts = ensureCCW(samplePathCmds(contours.headCmds, 10));
    assert.ok(bodyPts.length >= 12, `${modelId} bodyPts too small`);
    assert.ok(headPts.length >= 8, `${modelId} headPts too small`);

    const bodyTris = triangulateSimplePoly(bodyPts);
    const headTris = triangulateSimplePoly(headPts);
    assert.equal(bodyTris.length, bodyPts.length - 2, `${modelId} body triangulation incomplete`);
    assert.equal(headTris.length, headPts.length - 2, `${modelId} head triangulation incomplete`);

    const mesh = buildGuitarMesh(modelId, nStr);
    assert.ok(mesh.vertexCount > 500, `${modelId}:${nStr} mesh too small`);
    assert.equal(mesh.vertices.length, mesh.vertexCount * VERTEX_STRIDE);
    for (let i = 0; i < mesh.vertices.length; i++) {
      assert.ok(Number.isFinite(mesh.vertices[i]), `${modelId}:${nStr} non-finite vertex value at ${i}`);
    }
  }
}
console.log(`[OK] Visualizer 3D Test 1: Triangulacja i generowanie siatek 3D dla ${MODEL_IDS.length} modeli (4/6/7 strun)`);

// 2. Otwór rezonansowy Dreadnoughta: brak trójkątów przecinających wnętrze otworu
{
  const model = GUITAR_MODELS.acoustic;
  const contours = getModelContours(model, 6);
  const outer = ensureCCW(samplePathCmds(contours.bodyCmds, 12));
  const holeR = model.soundholeRadiusMm;
  const { pts, tris } = triangulatePolyWithCircularHole(outer, contours.soundholeX, 0, holeR, 38);
  assert.ok(tris.length >= outer.length + 30, 'Soundhole triangulation should produce ring triangles');
  for (const [ia, ib, ic] of tris) {
    const cx = (pts[ia][0] + pts[ib][0] + pts[ic][0]) / 3;
    const cy = (pts[ia][1] + pts[ib][1] + pts[ic][1]) / 3;
    const dist = Math.hypot(cx - contours.soundholeX, cy);
    assert.ok(dist >= holeR - 1.5, `Triangle centroid (${cx.toFixed(1)}, ${cy.toFixed(1)}) inside soundhole! dist=${dist.toFixed(2)}`);
  }
  console.log('[OK] Visualizer 3D Test 2: Triangulacja płyty akustyka z otworem rezonansowym');
}

// 3. Główka i korpus RG wg zdjęć referencyjnych, ciągłość gryf-główka + parametryczne klucze
//    oraz wyróżniki Superstrat (heban, biały binding, sharktooth_notched) vs Superstrat FR (palisander, Floyd, outline, blokada)
{
  assert.equal(GUITAR_MODELS.superstrat.woodType, 'ebony');
  assert.equal(GUITAR_MODELS.superstrat.inlayShape, 'sharktooth_notched');
  assert.equal(GUITAR_MODELS.superstrat.hasHeadBinding, true);
  assert.equal(GUITAR_MODELS.superstrat.hasLockingNut, false);
  assert.ok(GUITAR_MODELS.superstrat.inlayFrets.includes(1));

  assert.equal(GUITAR_MODELS.superstrat_fr.woodType, 'rosewood');
  assert.equal(GUITAR_MODELS.superstrat_fr.inlayShape, 'sharktooth_outline');
  assert.equal(GUITAR_MODELS.superstrat_fr.hasHeadBinding, false);
  assert.equal(GUITAR_MODELS.superstrat_fr.hasLockingNut, true);
  assert.equal(GUITAR_MODELS.superstrat_fr.bridgeStyle, 'floyd');
  assert.ok(GUITAR_MODELS.superstrat_fr.inlayFrets.includes(1));

  const meshHardtail = buildGuitarMesh('superstrat', 6);
  const meshFloyd = buildGuitarMesh('superstrat_fr', 6);
  assert.ok(meshFloyd.vertexCount > meshHardtail.vertexCount, 'Superstrat FR powinien zawierać dodatkową geometrię HSH + Floyd Rose + blokadę siodełka');

  // Obrys wg reference/3.jpg i 6.jpg: dziób ucieka na stronę wiolinową (-Y), klucze po stronie basowej (+Y)
  for (const id of ['superstrat', 'superstrat_fr']) {
    const model = GUITAR_MODELS[id];
    const off = model.headOffsetMm;
    const head = samplePathCmds(getModelContours(model, 6).headCmds, 10);
    const tip = head.reduce((best, p) => (p[0] < best[0] ? p : best), [0, 0]);
    assert.ok(Math.abs(tip[0] + 177.6 + off) < 3 && tip[1] < -30 && tip[1] > -42, `${id}: dziób główki w złym miejscu: ${tip}`);
    const ear = Math.max(...head.map(p => p[1]));
    const chin = Math.min(...head.map(p => p[1]));
    assert.ok(Math.abs(ear - 36.5) < 1 && Math.abs(chin + 40.5) < 1, `${id}: rogi przy siodełku ${ear}, ${chin}`);
    const tuners = computeTunerLayout(model, 6);
    assert.ok(tuners.every(t => t.dirY > 0.9 && t.edgeY > t.postY), `${id}: klucze powinny wychodzić na stronę basową`);
    for (let s = 1; s < 6; s++) assert.ok(tuners[s].postX < tuners[s - 1].postX, `${id}: E6 najbliżej siodełka`);
    const body = samplePathCmds(getModelContours(model, 6).bodyCmds, 5);
    const hornBass = Math.min(...body.filter(p => p[1] > 60).map(p => p[0]));
    const hornTreble = Math.min(...body.filter(p => p[1] < -60).map(p => p[0]));
    assert.ok(hornBass < hornTreble - 50, `${id}: dłuższy róg powinien być po stronie basowej`);
  }

  // Ciągłość gryf -> główka: tył (klon) nie może mieć szczeliny ani uskoku w rejonie siodełka
  for (const modelId of MODEL_IDS) {
    const { vertices } = buildGuitarMesh(modelId, 6);
    const backAt = new Map();
    for (let i = 0; i < vertices.length; i += VERTEX_STRIDE) {
      if (vertices[i + 11] !== 3 || vertices[i] < -44 || vertices[i] > 20) continue;
      const x = Math.round(vertices[i] * 100) / 100;
      backAt.set(x, Math.min(backAt.get(x) ?? Infinity, vertices[i + 2]));
    }
    const xs = [...backAt.keys()].sort((a, b) => b - a);
    assert.ok(xs[0] > 0 && xs[xs.length - 1] < -40, `${modelId}: brak powierzchni łączącej gryf z główką`);
    for (let i = 1; i < xs.length; i++) {
      const dx = xs[i - 1] - xs[i];
      assert.ok(dx <= 15, `${modelId}: przerwa ${dx.toFixed(1)} mm między gryfem a główką`);
      const dz = Math.abs(backAt.get(xs[i]) - backAt.get(xs[i - 1]));
      assert.ok(dz <= 0.4 + dx * 0.6, `${modelId}: uskok ${dz.toFixed(2)} mm przy x=${xs[i]}`);
    }
  }

  // Zaokrąglona krawędź korpusu: odsunięty kontur musi się w pełni triangulować (bez cięciw w wycięciach)
  {
    const body = ensureCCW(samplePathCmds(getModelContours(GUITAR_MODELS.superstrat, 6).bodyCmds, 5));
    const n = body.length;
    const insetPts = body.map((p, i) => {
      const a = body[(i - 1 + n) % n];
      const b = body[(i + 1) % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [p[0] - ((b[1] - a[1]) / l) * 3, p[1] + ((b[0] - a[0]) / l) * 3];
    });
    const poly = cleanInsetPoly(body, insetPts, body.map(() => 3));
    assert.equal(triangulateSimplePoly(poly).length, poly.length - 2, 'Odsunięty kontur korpusu nie trianguluje się w całości');
  }

  for (const modelId of MODEL_IDS) {
    const model = GUITAR_MODELS[modelId];
    for (const nStr of [4, 6, 7]) {
      const contours = getModelContours(model, nStr);
      const headPts = samplePathCmds(contours.headCmds, 10);
      const minHeadX = Math.min(...headPts.map(p => p[0]));
      const maxHeadX = Math.max(...headPts.map(p => p[0]));
      const minHeadY = Math.min(...headPts.map(p => p[1]));
      const maxHeadY = Math.max(...headPts.map(p => p[1]));

      const tuners = computeTunerLayout(model, nStr);
      assert.equal(tuners.length, nStr, `${modelId}:${nStr} tuner count mismatch`);
      for (const t of tuners) {
        assert.ok(t.postX > minHeadX + 12 && t.postX < maxHeadX - 10, `${modelId}:${nStr} postX=${t.postX} out of [${minHeadX}, ${maxHeadX}]`);
        assert.ok(t.postY > minHeadY && t.postY < maxHeadY, `${modelId}:${nStr} postY=${t.postY} out of [${minHeadY}, ${maxHeadY}]`);
        assert.ok(t.edgeX >= minHeadX + 5 && t.edgeX <= maxHeadX, `${modelId}:${nStr} edgeX=${t.edgeX} out of [${minHeadX}, ${maxHeadX}]`);
      }
    }
  }
  console.log('[OK] Visualizer 3D Test 3: Kształt główki Ibanez RG i wszystkie klucze wewnątrz główki');
}

// 4. Suwak kąta 0-75°: dokładny kąt kamery, gitara nigdy nie jest odwrócona + projekcja 0..24
{
  assert.deepEqual([VIEW_ANGLE_MIN_DEG, VIEW_ANGLE_DEFAULT_DEG, VIEW_ANGLE_MAX_DEG], [0, 45, 75]);
  assert.deepEqual([-30, 0, 45, 75, 90, 400, NaN, 'x'].map(clampViewAngle), [0, 0, 45, 75, 75, 75, 45, 45]);
  const args = { camCenterMm: 185, zoom: 1, width: 1280, height: 720, tabBottom: 130 };
  assert.equal(buildCameraMatrices(args).angleDeg, 45, 'Domyślny kąt widoku to 45°');

  for (const angleDeg of [-50, 0, 15, 30, 45, 60, 75, 200]) {
    const cam = buildCameraMatrices({ ...args, angleDeg });
    const angle = clampViewAngle(angleDeg);
    assert.ok(Math.abs(cam.fwd[2] + Math.cos((angle * Math.PI) / 180)) < 1e-6, `Kąt kamery ${angleDeg}° niezgodny z suwakiem`);
    assert.ok(cam.eye[2] > 0, 'Kamera nie może przejść za gryf');
    let prevX = -Infinity;
    for (let f = 0; f <= 24; f++) {
      const xMm = fretToPhysicalMm(f, 648);
      const pt = projectWorldPoint(cam, xMm, getStringYMm(GUITAR_MODELS.superstrat, xMm, 2, 6), 3.0);
      assert.equal(pt.behind, false, `Próg ${f} (${angleDeg}°) musi być przed kamerą`);
      assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y) && pt.pxPerMm > 0);
      assert.ok(pt.x > prevX, `Próg ${f} (${angleDeg}°): progi muszą rosnąć od lewej do prawej`);
      prevX = pt.x;
      const bass = projectWorldPoint(cam, xMm, 20, 3.0);
      const treble = projectWorldPoint(cam, xMm, -20, 3.0);
      assert.ok(bass.y > treble.y, `Próg ${f} (${angleDeg}°): struny basowe muszą być na dole ekranu`);
    }
  }
  console.log('[OK] Visualizer 3D Test 4: Kąt widoku 0-75° (domyślnie 45°), stała orientacja gitary i projekcja progów 0..24');
}

// 4b. Przesuwanie środkowym przyciskiem: gitara podąża za kursorem w skali 1:1, z limitem na końcach
{
  const args = { zoom: 1, width: 1280, height: 720, tabBottom: 130 };
  for (const angleDeg of [0, 45, 75]) {
    for (const zoom of [0.6, 1, 1.6]) {
      for (const dx of [-24, 24]) {
        const a = buildCameraMatrices({ ...args, angleDeg, zoom, camCenterMm: 185 });
        const b = buildCameraMatrices({ ...args, angleDeg, zoom, camCenterMm: 185 + panFromDrag(a, dx) });
        const moved = projectWorldPoint(b, 185, 0, 0).x - projectWorldPoint(a, 185, 0, 0).x;
        assert.ok(Math.abs(moved - dx) < 2.5, `Przesunięcie ${dx}px (${angleDeg}°, zoom ${zoom}) dało ${moved.toFixed(1)}px`);
      }
    }
  }
  assert.ok(clampPanMm(-9999, 648) < -100 && clampPanMm(9999, 648) > 648 && clampPanMm(9999, 648) < 800);
  assert.equal(clampPanMm(300, 648), 300);
  console.log('[OK] Visualizer 3D Test 4b: Przesuwanie wzdłuż gryfu za kursorem i limity');
}

// 4c. Wymiary gryfów wg specyfikacji (mm): szerokość przy siodełku i na końcu, radius, grubość na 1. i 12. progu
{
  const SPEC = {
    superstrat: [43, 58, 430, 17, 19],
    superstrat_fr: [43, 58, 430, 17, 19],
    lespaul: [42.8, 57.2, 304.8, 20.3, 23],
    acoustic: [44.4, 58.8, 406.4, 21.1, 23.5],
    bass: [38.1, 64.4, 241.3, 20.3, 22.9]
  };
  for (const [id, [nut, heel, radius, t1, t12]] of Object.entries(SPEC)) {
    const model = GUITAR_MODELS[id];
    const nStr = id === 'bass' ? 4 : 6;
    assert.ok(Math.abs(getNeckHalfW(model, 0, nStr) * 2 - nut) < 0.3, `${id}: szerokość przy siodełku`);
    assert.ok(Math.abs(model.heelHalfW * 2 - heel) < 0.3, `${id}: szerokość na końcu gryfu`);
    const y = 15;
    const drop = getFretboardSurfaceZ(model, 200, 0, nStr) - getFretboardSurfaceZ(model, 200, y, nStr);
    assert.ok(Math.abs((y * y + drop * drop) / (2 * drop) - radius) < radius * 0.02, `${id}: radius podstrunnicy`);

    // Grubość mierzona na gotowej siatce, nie tylko w parametrach
    const { vertices } = buildGuitarMesh(id, nStr);
    [[1, t1], [12, t12]].forEach(([fret, spec]) => {
      const x = fretToPhysicalMm(fret, model.scaleLenMm);
      assert.ok(Math.abs(getNeckThicknessMm(model, x) - spec) < 0.05, `${id}: grubość na progu ${fret}`);
      let best = Infinity;
      let back = 0;
      for (let i = 0; i < vertices.length; i += VERTEX_STRIDE) {
        if (vertices[i + 11] !== 3 || Math.abs(vertices[i + 1]) > 30) continue;
        const d = Math.abs(vertices[i] - x);
        if (d < best - 1e-6) { best = d; back = vertices[i + 2]; } else if (d < best + 1e-6) back = Math.min(back, vertices[i + 2]);
      }
      const thick = getFretboardSurfaceZ(model, x, 0, nStr) - back;
      assert.ok(best < 25 && Math.abs(thick - spec) < 0.6, `${id}: siatka ma ${thick.toFixed(2)} mm na progu ${fret}, spec ${spec}`);
    });
  }
  console.log('[OK] Visualizer 3D Test 4c: Szerokości, radiusy i grubości gryfów zgodne ze specyfikacją');
}

// 4d. Końcówki progów ścięte pod stałym kątem i nie wystają poza gryf; boczne znaczniki to kwadraty
{
  const cos = Math.cos((FRET_BEVEL_DEG * Math.PI) / 180);
  const sin = Math.sin((FRET_BEVEL_DEG * Math.PI) / 180);
  assert.ok(FRET_BEVEL_DEG >= 30 && FRET_BEVEL_DEG <= 40);
  for (const id of MODEL_IDS) {
    const model = GUITAR_MODELS[id];
    const nStr = id === 'bass' ? 4 : 6;
    const v = buildGuitarMesh(id, nStr).vertices;
    const fretsWithBevel = new Set();
    const markers = new Map();
    for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
      const [x, y, z, nx, ny, nz] = v.subarray(i, i + 6);
      const half = getNeckHalfW(model, x, nStr);
      if (v[i + 11] === 4 && Math.abs(nx) < 1e-4 && Math.abs(Math.abs(ny) - cos) < 1e-3 && Math.abs(nz - sin) < 1e-3) {
        for (let f = 1; f <= 24; f++) {
          if (Math.abs(x - fretToPhysicalMm(f, model.scaleLenMm)) < 1.6) {
            fretsWithBevel.add(`${f}:${Math.sign(y)}`);
            assert.ok(Math.abs(y) <= half + 0.05, `${id}: próg ${f} wystaje poza gryf`);
          }
        }
      }
      if (ny === 1 && Math.abs(y - half - 0.04) < 1e-3 && z > 0 && x > 0) {
        const key = Math.round(x / 4.8);
        const m = markers.get(key) || [Infinity, -Infinity, Infinity, -Infinity];
        markers.set(key, [Math.min(m[0], x), Math.max(m[1], x), Math.min(m[2], z), Math.max(m[3], z)]);
      }
    }
    const wires = fretsWithBevel.size / 2;
    assert.ok(wires >= 20, `${id}: ścięte końcówki ma tylko ${wires} progów`);
    assert.ok(markers.size >= 8, `${id}: brak bocznych znaczników`);
  }
  const src = fs.readFileSync(new URL('../web/js/guitar3d/guitarMeshBuilder.js', import.meta.url), 'utf8');
  assert.ok(src.includes('at(-half, half), at(half, half), at(half, -half), at(-half, -half)') && SIDE_MARKER_MM < 2.5, 'Boczny znacznik powinien być małym kwadratem');
  console.log('[OK] Visualizer 3D Test 4d: Ścięte końcówki progów i kwadratowe znaczniki boczne');
}

// 4e. Blokada siodełka FR: wymiary R3, spód równo z gryfem, struny nad podstawą i pod klockami
{
  const model = GUITAR_MODELS.superstrat_fr;
  const mw = new MeshWriter();
  buildLockingNut(mw, model, 6);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mw.data.length; i += VERTEX_STRIDE) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], mw.data[i + k]);
      hi[k] = Math.max(hi[k], mw.data[i + k]);
    }
  }
  assert.ok(Math.abs(hi[1] - lo[1] - 42.85) < 0.2, `Blokada ma szerokość ${(hi[1] - lo[1]).toFixed(2)} mm zamiast 42,85`);
  assert.ok(Math.abs(hi[0] - lo[0] - 14) < 0.6 && hi[0] <= 0.01, 'Blokada wypełnia półkę 14 mm i kończy się na początku podstrunnicy');
  assert.ok(lo[2] <= 0 && lo[2] > -1.6, 'Podstawa blokady musi być osadzona w półce gryfu, bez szczeliny');
  assert.ok(getStringRestZ(model, 0, 0, 6) > getFretboardSurfaceZ(model, 0, 0, 6) + 1, 'Struny muszą przechodzić nad podstrunnicą');
  console.log('[OK] Visualizer 3D Test 4e: Geometria blokady siodełka Floyd Rose');
}

// 4f. Triangulacja z otworami: pole = obrys minus otwory, prostokąty zaokrąglone bez zdublowanych punktów
{
  const area = (p) => Math.abs(p.reduce((a, [x, y], i) => a + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0) / 2);
  const outer = ensureCCW(roundedRect(0, 0, 100, 60, 8, 4));
  const holes = [roundedRect(-25, 0, 20, 30, 3, 3), roundedRect(20, 8, 16, 16, 8, 6), roundedRect(20, -16, 30, 6, 1, 2)];
  const res = triangulatePolyWithHoles(outer, holes);
  const pts = res.pts || res.points || res.ring;
  const sum = res.tris.reduce((a, t) => a + area(t.map(i => pts[i])), 0);
  assert.ok(Math.abs(sum - (area(outer) - holes.reduce((a, h) => a + area(h), 0))) < 0.01, 'Pole triangulacji z otworami niezgodne');
  const circle = roundedRect(0, 0, 10, 10, 5, 6);
  circle.forEach((p, i) => assert.ok(Math.hypot(p[0] - circle[(i + 1) % circle.length][0], p[1] - circle[(i + 1) % circle.length][1]) > 1e-3));
  assert.equal(triangulateSimplePoly(ensureCCW(circle)).length, circle.length - 2);
  console.log('[OK] Visualizer 3D Test 4f: Triangulacja z otworami (frezy pod przetworniki i mostek)');
}

// 4g. Scenerie: ściana wzmacniaczy jako domyślna, poprawne siatki, kamera zawsze wypoziomowana
{
  assert.equal(DEFAULT_BACKDROP_ID, 'stacks');
  assert.ok(SCENE_BACKDROPS.length >= 5 && new Set(SCENE_BACKDROPS.map(b => b.id)).size === SCENE_BACKDROPS.length);
  assert.equal(resolveBackdropId('nie-ma-takiego'), 'stacks');
  assert.equal(buildBackdropScene('plain'), null);
  for (const { id } of SCENE_BACKDROPS.filter(b => b.id !== 'plain')) {
    const scene = buildBackdropScene(id);
    assert.ok(scene.vertices.every(Number.isFinite), `${id}: NaN w siatce scenerii`);
    assert.equal(scene.vertices.length, (scene.solid.count + scene.floor.count + scene.glow.count) * VERTEX_STRIDE);
    assert.ok(scene.solid.count > 1000 && scene.lights.length <= 5);
    assert.equal(buildBackdropScene(id), scene, 'Siatka scenerii powinna być buforowana');
  }
  const cam = buildBackdropCamera({ width: 1280, height: 720, tabBottom: 130 });
  const px = (x, y, z) => {
    const m = cam.viewProj;
    const c = [0, 1, 3].map(r => m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12]);
    return [(c[0] / c[2] * 0.5 + 0.5) * 1280, (0.5 - c[1] / c[2] * 0.5) * 720];
  };
  assert.ok(Math.abs(px(-50, 188, 0)[1] - px(50, 188, 0)[1]) < 1e-3, 'Horyzont scenerii musi być poziomy');
  assert.ok(px(50, 100, 0)[0] > px(-50, 100, 0)[0], 'Sceneria nie może być lustrzana (napisy)');
  assert.ok(px(0, 188, 0)[1] > 130, 'Głowy wzmacniaczy powinny być widoczne pod paskiem TAB');
  console.log(`[OK] Visualizer 3D Test 4g: ${SCENE_BACKDROPS.length} teł, ściana wzmacniaczy domyślna`);
}

// 5. Konwersja 6-strunowej sekwencji na bas 4-strunowy (zawsze 4 struny, progi 0..24)
{
  const seq6 = {
    id: 'test6',
    bpm: 100,
    openMidis: [40, 45, 50, 55, 59, 64],
    events: [
      { timeBeats: 0, durationBeats: 1, measureIdx: 0, notes: [{ string: 5, fret: 12 }, { string: 4, fret: 10 }, { string: 0, fret: 0 }], anchorFret: 10 },
      { timeBeats: 1, durationBeats: 1, measureIdx: 0, notes: [{ string: 3, fret: 9 }, { string: 2, fret: 7 }], anchorFret: 7 }
    ]
  };
  const bass4 = adaptSequenceForBass4(seq6);
  assert.equal(bass4.openMidis.length, 4);
  assert.deepEqual(bass4.openMidis, [28, 33, 38, 43]);
  assert.equal(bass4.isBass, true);
  assert.equal(seq6.openMidis.length, 6, 'Oryginalna sekwencja 6-strunowa nie powinna zostać zmutowana');
  for (const ev of bass4.events) {
    assert.ok(ev.notes.length > 0);
    for (const n of ev.notes) {
      assert.ok(n.string >= 0 && n.string <= 3, `Bass string out of range: ${n.string}`);
      assert.ok(n.fret >= 0 && n.fret <= 24, `Bass fret out of range: ${n.fret}`);
    }
  }
  console.log('[OK] Visualizer 3D Test 5: Adaptacja sekwencji 6-strunowej na bas 4-strunowy');
}

// 6. Kontrola usunięcia trybów Progi / Kolejność 1-2-3, usunięcia prostokątnego pola na progu, suwaka kąta, wyboru tła i braku starej orbity
{
  const src = fs.readFileSync(new URL('../web/js/neckVisualizer3d.js', import.meta.url), 'utf8');
  assert.equal(src.includes('data-label-mode="frets"'), false, 'Tryb Progi powinien być usunięty');
  assert.equal(src.includes('data-label-mode="order"'), false, 'Tryb Kolejność 1-2-3 powinien być usunięty');
  assert.equal(src.includes('Kolejność 1-2-3'), false, 'Tekst Kolejność 1-2-3 powinien być usunięty');
  assert.equal(src.includes('qPts'), false, 'Brzydkie prostokątne podświetlenie pola na progu powinno być usunięte');
  assert.ok(src.includes('viewAngleDeg: VIEW_ANGLE_DEFAULT_DEG'), 'Domyślny kąt widoku powinien wynosić 45°');
  assert.ok(src.includes('min="${VIEW_ANGLE_MIN_DEG}" max="${VIEW_ANGLE_MAX_DEG}"'), 'Suwak kąta powinien mieć zakres 0-75°');
  assert.ok(src.includes('id="labVizBackdropSelect"'), 'Brak wyboru tła za gitarą');
  assert.equal(/orbit/i.test(src), false, 'Obracanie kamery środkowym przyciskiem powinno być usunięte');
  console.log('[OK] Visualizer 3D Test 6: Czyste UI, brak podświetlonego pola progu, suwak kąta i wybór tła');

  // 7. Kontrola dokładnego podświetlenia struny do progu docisku, usunięcia chaotycznych komet/migotania i zapowiedzi nut
  assert.ok(src.includes('sampleStringSpan(xNote, bridgeX, 48'), 'Brzmiący odcinek struny powinien mieć gęste próbkowanie (48 kroków) od aktywnej nuty xNote');
  assert.ok(src.includes('pPress'), 'Punkt docisku na drucie progu f powinien być wyraźnie podświetlony');
  assert.equal(src.includes('phraseCellMap'), false, 'Chaotyczna warstwa phraseCellMap pod strunami powinna być usunięta');
  assert.equal(src.includes('prevFade'), false, 'Chaotyczne wygaszanie prevFade powinno być usunięte');
  assert.equal(src.includes('cometAlpha'), false, 'Latające komety 3D powinny być usunięte');
  assert.ok(src.includes('showUpcoming: true'), 'Domyślnie powinna być włączona spokojna zapowiedź nut');
  assert.ok(src.includes('labVizUpcomingBtn'), 'Brak przycisku Zapowiedź w pasku wizualizera');
  assert.ok(src.includes('nextApproach'), 'Brak łuku odliczania dla nadchodzącej nuty');
  assert.ok(src.includes('data-viz-style="notes"'), 'Brak przełącznika stylu 1: Nuty');
  assert.ok(src.includes('data-viz-style="pro"'), 'Brak przełącznika stylu 2: Progi');
  assert.ok(src.includes('>2: Progi</button>'), 'Przycisk stylu powinien mieć etykietę 2: Progi');
  assert.equal(src.includes('2: Progi (Pro)'), false, 'Dopisek (Pro) powinien być usunięty z etykiety');
  assert.equal(src.includes('#132826'), false, 'Zielono-morskie tło #132826 powinno być usunięte ze stylu 2: Progi');
  assert.equal(src.includes('rgba(44, 96, 88'), false, 'Zielono-morski gradient rgba(44, 96, 88) powinien być usunięty');
  assert.ok(src.includes('speedPct: 100'), 'Domyślna prędkość powinna wynosić 100%');
  assert.ok(src.includes('min="10" max="200"'), 'Zakres suwaka prędkości powinien wynosić 10%–200%');
  assert.ok(src.includes('BPM`;') && src.includes('speedLabel.textContent = `${state.speedPct}% · ${effBpm} BPM`'), 'Etykieta prędkości powinna jawnie pokazywać jednostkę BPM');
  assert.equal(src.includes('Math.max(25, seq.bpm'), false, 'Dolny limit effBpm nie powinien blokować wolnych temp na 25 BPM');
  assert.ok(src.includes('setLineDash([4, 3])'), 'Nadchodzące dźwięki powinny mieć przerywaną obwódkę');
  assert.ok(src.includes('drawFretboardDisc3D'), 'Styl Pro powinien rzutować 3D dyski na płaszczyznę podstrunnicy');
  assert.ok(src.includes('fillTop:') && src.includes('fillBottom:'), 'Styl 1: Nuty powinien używać gradientowych pełnych kul jak 2D Sweep');
  assert.ok(src.includes('lesson_sweep_neoclassical') && src.includes('lesson_arp_ballad'), 'Brak gotowych melodii w źródłach Wizualizera 3D');
  for (const prefix of ['sweep_current', 'exercise_current', 'demo:', 'studio_lib:', 'prog_lib:', 'sweep_lib:', 'tab_lib:']) {
    assert.ok(src.includes(prefix), `Brak obsługi źródła ${prefix} w Wizualizerze 3D`);
  }
  console.log('[OK] Visualizer 3D Test 7: Dokładne podświetlenie struny do progu f, styl 2D Sweep i pełne biblioteki w 3D');
}

// 8. Weryfikacja pakowania do samodzielnego .exe i stabilnego ładowania bez wyścigu
{
  const mainCpp = fs.readFileSync(new URL('../app/Main.cpp', import.meta.url), 'utf8');
  for (const asset of [
    '/web/js/neckVisualizer3d.js',
    '/web/js/guitar3d/guitarBlueprints.js',
    '/web/js/guitar3d/meshWriter.js',
    '/web/js/guitar3d/guitarHardware.js',
    '/web/js/guitar3d/sceneBackdrops.js',
    '/web/js/guitar3d/guitarMeshBuilder.js',
    '/web/js/guitar3d/guitarWebGL.js'
  ]) {
    assert.ok(mainCpp.includes(`verifyWebAsset("${asset}"`), `runHeadlessCheck powinien weryfikować ${asset}`);
  }
  const html = fs.readFileSync(new URL('../app/ui/DesktopGuiHtml.h', import.meta.url), 'utf8');
  assert.ok(html.includes('async function ensureLabVisualizerLoaded'), 'Brak helpera ensureLabVisualizerLoaded');
  assert.ok(html.includes('await ensureLabVisualizerLoaded();'), 'initApp powinno czekać na załadowanie Wizualizera 3D');
  assert.equal(html.includes('Wizualizer 3D (Lab)'), false, 'Etykieta (Lab) powinna zostać zastąpiona produkcyjną nazwą Wizualizer 3D');
  console.log('[OK] Visualizer 3D Test 8: Weryfikacja zasobów .exe i stabilne ładowanie modułu');
}

// 9. Podzielona Biblioteka / Pulpit Wizualizera 3D (wzorowana na Studio TAB)
{
  const catalog = buildVisualizerLibraryCatalog({
    studioItems: [
      { id: 'stu_1', name: 'Mój Riff', folder: 'Rock', source: 'local', song: { title: 'Mój Riff', artist: 'Ja', tempoBpm: 132, tracks: [{ measures: [{}, {}] }] } }
    ],
    studioDemos: [
      { demoKey: 'rock_riff_em', name: 'Neon Riff (Em)', song: { title: 'Neon Riff', tempoBpm: 120 } },
      { demoKey: 'blues_shuffle_a', name: 'Blues Shuffle (A)', song: { title: 'Blues Shuffle', tempoBpm: 92 } }
    ],
    allProgressions: [
      { id: 'prog_c1', title: 'Moja Progresja', _custom: true, bpm: 100, bars: [{ symbol: 'Am' }, { symbol: 'F' }] },
      { id: 'prog_b1', title: 'Pop I–V–vi–IV', _custom: false, bpm: 112, bars: [{ symbol: 'C' }, { symbol: 'G' }, { symbol: 'Am' }, { symbol: 'F' }] },
      { id: 'prog_c1', title: 'Duplikat', _custom: true, bpm: 100, bars: [] }
    ],
    progressionFolderMap: { prog_c1: 'Ballady' },
    sweepItems: [
      { id: 'sw_1', name: 'Neoklasyka 3-str.', items: [{ symbol: 'Am' }, { symbol: 'E7' }] }
    ],
    tabItems: [
      { id: 'tab_1', title: 'Legato Etude', bpm: 108, recordedEvents: [{ s: 0, f: 5 }, { s: 0, f: 7 }] }
    ],
    workshopExercises: [
      { id: 'ex_1', title: 'C Durowa · 3NPS', category: 'Technique Drill', level: 'Średniozaawansowany' },
      { id: 'tab_1', title: 'Duplikat Legato', category: 'Lick', level: 'Początkujący' }
    ],
    builtinLessons: [
      { id: 'lesson_pulloff', title: 'Lekcja 1: Pentatonika Pull-Off', bpm: 88, events: [{}] },
      { id: 'lesson_sweep_neoclassical', title: 'Neoklasyczny Sweep', bpm: 96, events: [{}, {}] }
    ]
  });

  assert.deepEqual(VIZ_LIBRARY_FOLDERS.map(f => f.id), ['studio', 'composer', 'sweeps', 'exercises', 'demos']);
  assert.equal(catalog.byFolder.studio.length, 3);
  assert.equal(catalog.byFolder.composer.length, 2, 'Deduplikacja progresji po id powinna działać');
  assert.equal(catalog.byFolder.composer[0].subFolder, 'Ballady');
  assert.equal(catalog.byFolder.sweeps.length, 2, 'Sweep powinien zawierać zapisany układ + wbudowany przykład');
  assert.equal(catalog.byFolder.exercises.length, 2, 'Ćwiczenia nie powinny dublować id z tabItems');
  assert.equal(catalog.byFolder.demos.length, 4);

  const allUnique = filterVisualizerLibraryItems(catalog, { folderId: '__all__' });
  const srcSet = new Set(allUnique.map(x => x.sourceId));
  assert.equal(allUnique.length, srcSet.size, 'Widok globalny nie powinien mieć duplikatów sourceId');
  const searchHits = filterVisualizerLibraryItems(catalog, { folderId: '__all__', query: 'Legato' });
  assert.equal(searchHits.length, 1);
  assert.equal(searchHits[0].sourceId, 'tab_lib:tab_1');

  const rootHtml = renderVisualizerLibraryHtml({
    catalog,
    activeFolder: '__all__',
    viewMode: 'desktop',
    currentSummaries: { studio_song: 'Neon Riff · 120 BPM' }
  });
  assert.ok(rootHtml.includes('studio-desktop-canvas'), 'Główny widok powinien używać płótna Pulpitu ze Studio TAB');
  for (const fId of ['studio', 'composer', 'sweeps', 'exercises', 'demos']) {
    assert.ok(rootHtml.includes(`data-viz-folder="${fId}"`), `Brak kafelka folderu ${fId} na Pulpicie`);
  }

  const folderHtml = renderVisualizerLibraryHtml({
    catalog,
    activeFolder: 'composer',
    viewMode: 'desktop'
  });
  assert.ok(folderHtml.includes('Wróć na Pulpit'), 'Wewnątrz folderu powinien być kafelek Wróć na Pulpit');
  assert.ok(folderHtml.includes('data-viz-play-source="prog_lib:prog_c1"'), 'Brak przycisku Puść 3D w folderze Kompozytor');
  assert.ok(folderHtml.includes('data-viz-open-source="prog_lib:prog_c1"'), 'Brak przycisku Otwórz w folderze Kompozytor');
  console.log('[OK] Visualizer 3D Test 9: Podzielona Biblioteka / Pulpit (5 folderów, filtry, render Pulpitu i folderu)');
}

// 10. Weryfikacja okablowania zakładek Biblioteki, hostApi, składni JS i pakowania .exe
{
  const mainCpp = fs.readFileSync(new URL('../app/Main.cpp', import.meta.url), 'utf8');
  assert.ok(mainCpp.includes('verifyWebAsset("/web/js/guitar3d/visualizerLibrary.js"'), 'runHeadlessCheck powinien weryfikować visualizerLibrary.js');
  const html = fs.readFileSync(new URL('../app/ui/DesktopGuiHtml.h', import.meta.url), 'utf8');
  for (const marker of [
    'id="visualizerSubtabs"',
    'function switchVisualizerSubtab(',
    "visualizerSubtab: 'player'",
    'getAllProgressions:',
    'getWorkshopExercises:',
    'getWorkshopExerciseSnapshot:',
    'getCurrentModuleSummaries:'
  ]) {
    assert.ok(html.includes(marker), `Brak wymaganego elementu w DesktopGuiHtml.h: ${marker}`);
  }
  const vizBlockMatch = html.match(/<div id="visualizerSubtabs"[\s\S]*?<\/div>/);
  assert.ok(vizBlockMatch, 'Brak bloku #visualizerSubtabs w DesktopGuiHtml.h');
  const vizBlock = vizBlockMatch[0];
  const playerIdx = vizBlock.indexOf('data-viz-subtab="player"');
  const libIdx = vizBlock.indexOf('data-viz-subtab="library"');
  assert.ok(playerIdx >= 0 && libIdx >= 0 && playerIdx < libIdx, 'Zakładka Wizualizer powinna być pierwsza, a Biblioteka druga');
  assert.ok(vizBlock.includes('>Wizualizer</button>'), 'Pierwsza zakładka powinna mieć etykietę Wizualizer');
  assert.ok(vizBlock.includes('>Biblioteka</button>'), 'Druga zakładka powinna mieć etykietę Biblioteka');

  const vizSrc = fs.readFileSync(new URL('../web/js/neckVisualizer3d.js', import.meta.url), 'utf8');
  assert.ok(!vizSrc.includes('id="labVizOpenLibBtn"'), 'Toolbar odtwarzacza nie powinien dublować przycisku Biblioteka');
  assert.ok(!vizSrc.includes('>Wizualizer 3D</span>'), 'Toolbar odtwarzacza nie powinien dublować plakietki Wizualizer 3D');

  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(matches.length > 0, 'Nie znaleziono głównego bloku <script> w DesktopGuiHtml.h');
  new vm.Script(matches[matches.length - 1][1]);
  console.log('[OK] Visualizer 3D Test 10: Zakładki Wizualizera, hostApi, brak duplikatów, składnia JS i manifest .exe poprawne');
}

// 11. Test integracyjny ES-modules: prawdziwe studioView.js + neckVisualizer3d.js (Biblioteka i Odtwarzacz)
{
  const makeStubEl = (id = '') => {
    const listeners = new Map();
    const el = {
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      style: {},
      classList: { add() {}, remove() {}, toggle() {} },
      options: [],
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      removeEventListener() {},
      setAttribute() {},
      getAttribute: () => null,
      appendChild() {},
      focus() {},
      closest: () => null,
      getBoundingClientRect: () => ({ width: 1200, height: 640, left: 0, top: 0 }),
      getContext(kind) {
        if (kind === 'webgl2') return null;
        return new Proxy({}, {
          get(_t, prop) {
            if (prop === 'canvas') return el;
            if (prop === 'measureText') return () => ({ width: 12 });
            if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
              return () => ({ addColorStop() {} });
            }
            return () => {};
          },
          set() { return true; }
        });
      }
    };
    return el;
  };

  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 1,
    location: { origin: 'http://127.0.0.1:18080', href: 'http://127.0.0.1:18080/' },
    __gitaraStudioHost: null
  };
  globalThis.document = {
    addEventListener() {},
    removeEventListener() {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => makeStubEl(),
    body: { appendChild() {}, classList: { add() {}, remove() {} } },
    documentElement: { style: { setProperty() {} }, getAttribute: () => '', setAttribute: () => {} }
  };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  if (typeof globalThis.navigator === 'undefined') {
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: {} }, configurable: true });
  }
  globalThis.AudioContext = class {};
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  if (typeof globalThis.performance === 'undefined') {
    globalThis.performance = { now: () => 0 };
  }

  await import('../web/js/studio/studioView.js');
  assert.ok(globalThis.window.StudioTab, 'studioView.js powinien zainicjalizować window.StudioTab');
  const demos = globalThis.window.StudioTab.getBuiltinDemoSongs();
  assert.ok(Array.isArray(demos) && demos.length >= 2, 'getBuiltinDemoSongs() powinno zwrócić >= 2 dema bez błędu');
  assert.ok(demos.some(d => d.name === 'Neon Riff (Em)'), 'Brak dema Neon Riff (Em)');
  assert.ok(demos.some(d => d.name === 'Blues Shuffle (A)'), 'Brak dema Blues Shuffle (A)');

  const { mount, unmount } = await import('../web/js/neckVisualizer3d.js');

  const elementsById = new Map();
  const stageEl = makeStubEl('dynamicStagePanel');
  const getOrMake = (id) => {
    if (!elementsById.has(id)) {
      const node = makeStubEl(id);
      if (id === 'labVizSourceSelect') {
        let htmlVal = '';
        Object.defineProperty(node, 'innerHTML', {
          get: () => htmlVal,
          set: (v) => {
            htmlVal = String(v || '');
            const opts = [...htmlVal.matchAll(/<option value="([^"]+)"/g)].map(m => ({ value: m[1] }));
            node.options = opts;
          }
        });
      }
      elementsById.set(id, node);
    }
    return elementsById.get(id);
  };
  stageEl.querySelector = (sel) => {
    if (sel && sel.startsWith('#')) return getOrMake(sel.slice(1));
    return null;
  };
  stageEl.querySelectorAll = () => [];

  const hostApi = {
    getState: () => ({ visualizerSubtab: 'player', accMode: 2 }),
    getStudioDemoSongs: () => globalThis.window.StudioTab.getBuiltinDemoSongs(),
    getStudioSongSnapshot: () => globalThis.window.StudioTab.getCurrentSongSnapshot(),
    getLibraryItems: () => [],
    getAllProgressions: () => [],
    getProgressionFolderMap: () => ({}),
    getWorkshopExercises: () => [],
    getCurrentModuleSummaries: () => ({
      studio_song: 'Neon Riff w E moll · 120 BPM'
    }),
    stopAllPreviewVoices: () => {}
  };

  mount(stageEl, hostApi, { viewMode: 'library' });
  assert.ok(stageEl.innerHTML.includes('id="vizLibraryPanel"'), 'Biblioteka powinna się wyrenderować w mount(library)');
  assert.ok(stageEl.innerHTML.includes('id="vizDesktopCanvas"'), 'Biblioteka powinna zawierać płótno Pulpitu');
  for (const fId of ['studio', 'composer', 'sweeps', 'exercises', 'demos']) {
    assert.ok(stageEl.innerHTML.includes(`data-viz-folder="${fId}"`), `Brak folderu ${fId} w Bibliotece`);
  }

  mount(stageEl, hostApi, { viewMode: 'player' });
  assert.ok(stageEl.innerHTML.includes('id="labVizRoot"'), 'Odtwarzacz powinien się wyrenderować w mount(player)');
  assert.ok(!stageEl.innerHTML.includes('labVizOpenLibBtn'), 'Odtwarzacz nie powinien zawierać labVizOpenLibBtn');
  const srcSelect = stageEl.querySelector('#labVizSourceSelect');
  assert.ok(srcSelect.innerHTML.includes('<optgroup'), 'Lista źródeł powinna zawierać grupy <optgroup>');
  assert.ok(srcSelect.options.some(o => o.value === 'demo:rock_riff_em'), 'Lista źródeł powinna zawierać demo:rock_riff_em');

  unmount();
  console.log('[OK] Visualizer 3D Test 11: Integracja studioView.js + neckVisualizer3d.js (Biblioteka i Odtwarzacz)');
}
