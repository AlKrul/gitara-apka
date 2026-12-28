import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  VIZ_DESK_GRID,
  VIZ_LIBRARY_FOLDERS,
  buildVisualizerLibraryCatalog,
  filterVisualizerLibraryItems,
  renderVisualizerLibraryHtml,
  resolveVizDesktopDrop,
  snapVizDesktopPoint
} from '../web/js/guitar3d/visualizerLibrary.js';
import {
  FRETBOARD_END_CORNER_R,
  GUITAR_MODELS,
  adaptSequenceForBass4,
  computeTunerLayout,
  fretToPhysicalMm,
  getFretboardEndX,
  getFretboardPlanHalfW,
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
import { buildLockingNut, getSuperstratLayout } from '../web/js/guitar3d/guitarHardware.js';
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
  // Weryfikacja integracji CAD kluczy Gotoh/Ibanez SG381 i mostka Ibanez Edge
  const mbSrc = fs.readFileSync(new URL('../web/js/guitar3d/guitarMeshBuilder.js', import.meta.url), 'utf8');
  assert.ok(mbSrc.includes('getIbanezHardwareParts().tuner'), 'Klucze RG powinny używać siatki CAD getIbanezHardwareParts().tuner');
  assert.ok(fs.existsSync(new URL('../web/js/guitar3d/assets/ibanezHardwareParts.js', import.meta.url)), 'Brak pliku assets/ibanezHardwareParts.js');
  assert.ok(fs.existsSync(new URL('../web/js/guitar3d/assets/ibanezBridgeMesh.js', import.meta.url)), 'Brak pliku assets/ibanezBridgeMesh.js');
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

// 4d. Końcówki progów ścięte pod stałym kątem i nie wystają poza gryf; boczne znaczniki to małe okrągłe kropki
{
  const cos = Math.cos((FRET_BEVEL_DEG * Math.PI) / 180);
  const sin = Math.sin((FRET_BEVEL_DEG * Math.PI) / 180);
  assert.ok(FRET_BEVEL_DEG >= 30 && FRET_BEVEL_DEG <= 40);
  assert.ok(SIDE_MARKER_MM >= 1.0 && SIDE_MARKER_MM <= 1.6, `Średnica kropki bocznej (${SIDE_MARKER_MM} mm) powinna być realistyczna (1.0..1.6 mm)`);
  for (const id of MODEL_IDS) {
    const model = GUITAR_MODELS[id];
    const nStr = id === 'bass' ? 4 : 6;
    const v = buildGuitarMesh(id, nStr).vertices;
    const dotCenters = [];
    for (const f of [3, 5, 7, 9, 12, 15, 17, 19, 21, 24]) {
      const mid = fretToPhysicalMm(f - 0.5, model.scaleLenMm);
      if (f % 12 === 0) dotCenters.push(mid - 2.2, mid + 2.2);
      else dotCenters.push(mid);
    }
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
        let key = -1;
        let bestDist = Infinity;
        for (let ci = 0; ci < dotCenters.length; ci++) {
          const d = Math.abs(x - dotCenters[ci]);
          if (d < bestDist) { bestDist = d; key = ci; }
        }
        if (bestDist <= 1.2) {
          const m = markers.get(key) || [Infinity, -Infinity, Infinity, -Infinity, 0];
          markers.set(key, [Math.min(m[0], x), Math.max(m[1], x), Math.min(m[2], z), Math.max(m[3], z), m[4] + 1]);
        }
      }
    }
    const wires = fretsWithBevel.size / 2;
    assert.ok(wires >= 20, `${id}: ścięte końcówki ma tylko ${wires} progów`);
    assert.equal(markers.size, dotCenters.length, `${id}: liczba kropek bocznych niezgodna (${markers.size} vs ${dotCenters.length})`);
    for (const [minX, maxX, minZ, maxZ, count] of markers.values()) {
      assert.ok(count > 12, `${id}: znacznik boczny powinien być okrągłym dyskiem (wierzchołków=${count})`);
      const dx = maxX - minX;
      const dz = maxZ - minZ;
      assert.ok(dx >= SIDE_MARKER_MM - 0.25 && dx <= SIDE_MARKER_MM + 0.25, `${id}: szerokość kropki dx=${dx.toFixed(2)}`);
      assert.ok(dz >= SIDE_MARKER_MM - 0.25 && dz <= SIDE_MARKER_MM + 0.25, `${id}: wysokość kropki dz=${dz.toFixed(2)}`);
    }
  }
  console.log('[OK] Visualizer 3D Test 4d: Ścięte końcówki progów i okrągłe kropki znaczników bocznych');
}

// 4d2. Koniec podstrunnicy za 24. progiem, delikatne zaokrąglenie rogów i brak kolizji z przetwornikiem gryfowym
{
  const rg = GUITAR_MODELS.superstrat_fr;
  const xEnd = getFretboardEndX(rg);
  const f24 = fretToPhysicalMm(24, rg.scaleLenMm);
  const gap22_23 = fretToPhysicalMm(23, rg.scaleLenMm) - fretToPhysicalMm(22, rg.scaleLenMm);
  const overhang = xEnd - f24;
  assert.ok(overhang >= 9.0 && overhang <= 11.0, `Overhang za 24. progiem (${overhang.toFixed(2)} mm) powinien być bliski odstępowi 22->23 (${gap22_23.toFixed(2)} mm)`);
  assert.ok(FRETBOARD_END_CORNER_R >= 1.2 && FRETBOARD_END_CORNER_R <= 2.2, `Zaokrąglenie rogów (${FRETBOARD_END_CORNER_R}) powinno być delikatne (1.2..2.2 mm)`);
  assert.ok(getFretboardPlanHalfW(rg, xEnd, 6) < getNeckHalfW(rg, xEnd, 6) - 1.2, 'Narożniki końca podstrunnicy powinny być lekko zaokrąglone');

  // Wydłużona podstrunnica nie może kolidować z frezem przetwornika gryfowego
  const contours = getModelContours(rg, 6);
  const layout = getSuperstratLayout(rg, contours, 6);
  const neckPu = layout.pickups[0];
  const neckRouteMinX = Math.min(...neckPu.route.map(p => p[0]));
  assert.ok(neckRouteMinX > xEnd + 2.5, `Brak luzu między podstrunnicą (${xEnd.toFixed(1)}) a frezem neck PU (${neckRouteMinX.toFixed(1)})`);
  console.log('[OK] Visualizer 3D Test 4d2: Overhang za 24. progiem, delikatne rogi i brak kolizji z neck PU');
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
  assert.ok(hi[2] - getStringRestZ(model, 0, 0, 6) <= 5.0, `Nakładki i śruby blokady R3 są za wysokie: ${(hi[2] - getStringRestZ(model, 0, 0, 6)).toFixed(2)} mm nad struną`);
  // Weryfikacja prawdziwych rowków V 3D na przednim grzbiecie: dno rowka pod struną niżej niż ścianki boczne i działowe
  const frontWallMaxZ = (() => {
    let maxZ = -Infinity;
    for (let i = 0; i < mw.data.length; i += VERTEX_STRIDE) {
      if (mw.data[i] >= -1.5 && Math.abs(Math.abs(mw.data[i + 1]) - 20.5) < 1.2) {
        maxZ = Math.max(maxZ, mw.data[i + 2]);
      }
    }
    return maxZ;
  })();
  for (let s = 0; s < 6; s++) {
    const ys = getStringYMm(model, 0, s, 6);
    let minGrooveZ = Infinity;
    for (let i = 0; i < mw.data.length; i += VERTEX_STRIDE) {
      if (mw.data[i] >= -1.5 && Math.abs(mw.data[i + 1] - ys) < 0.35 && mw.data[i + 2] > 2.0) {
        minGrooveZ = Math.min(minGrooveZ, mw.data[i + 2]);
      }
    }
    assert.ok(minGrooveZ < getStringRestZ(model, 0, ys, 6) - 0.15, `Brak wyfrezowanego rowka V pod struną ${s}: z=${minGrooveZ.toFixed(2)}`);
    assert.ok(frontWallMaxZ - minGrooveZ >= 1.4, `Ścianka boczna za niska względem rowka V dla struny ${s}`);
  }
  // Weryfikacja 5 wewnętrznych zębów między strunami (razem z 2 narożnymi = 7 zębów R3)
  const sortedYs = Array.from({ length: 6 }, (_, s) => getStringYMm(model, 0, s, 6)).sort((a, b) => a - b);
  for (let s = 0; s < 5; s++) {
    const yTooth = 0.5 * (sortedYs[s] + sortedYs[s + 1]);
    let maxToothZ = -Infinity;
    for (let i = 0; i < mw.data.length; i += VERTEX_STRIDE) {
      if (mw.data[i] >= -1.5 && Math.abs(mw.data[i + 1] - yTooth) < 0.7) {
        maxToothZ = Math.max(maxToothZ, mw.data[i + 2]);
      }
    }
    assert.ok(maxToothZ > getStringRestZ(model, 0, yTooth, 6) + 1.25, `Brak wysokiego zęba prowadzącego między strunami ${s} i ${s + 1}`);
  }
  // Weryfikacja bocznego wycięcia „U” w podstawie oraz ścięcia przód–tył nakładek dociskowych
  let sidePostZ = -Infinity;
  let sideTroughZ = -Infinity;
  let padCenterZ = -Infinity;
  let padFrontEdgeZ = -Infinity;
  for (let i = 0; i < mw.data.length; i += VERTEX_STRIDE) {
    const [x, y, z] = [mw.data[i], mw.data[i + 1], mw.data[i + 2]];
    const mat = mw.data[i + 11];
    if (Math.abs(y) > 21.38) {
      if (x > -0.6) sidePostZ = Math.max(sidePostZ, z);
      if (x > -8.0 && x < -6.0) sideTroughZ = Math.max(sideTroughZ, z);
    }
    if (mat === 4 && Math.abs(y) < 2.0) {
      if (x > -8.0 && x < -6.0) padCenterZ = Math.max(padCenterZ, z);
      if (x > -2.05 && x < -1.90) padFrontEdgeZ = Math.max(padFrontEdgeZ, z);
    }
  }
  assert.ok(sidePostZ - sideTroughZ >= 2.1, `Brak głębokiego wycięcia U z boku podstawy R3 (różnica=${(sidePostZ - sideTroughZ).toFixed(2)} mm)`);
  assert.ok(padCenterZ - padFrontEdgeZ >= 0.70, `Nakładka dociskowa R3 musi opadać przód–tył poniżej zębów (różnica=${(padCenterZ - padFrontEdgeZ).toFixed(2)} mm)`);
  console.log('[OK] Visualizer 3D Test 4e: Geometria blokady siodełka Floyd Rose R3 1:1 (kanał U, 7 zębów, nakładki, śruby M4)');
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

// 4g. Scenerie: ciemne tło (plain) jako domyślne, poprawne siatki, kamera zawsze wypoziomowana
{
  assert.equal(DEFAULT_BACKDROP_ID, 'plain');
  assert.ok(SCENE_BACKDROPS.length >= 3 && new Set(SCENE_BACKDROPS.map(b => b.id)).size === SCENE_BACKDROPS.length);
  assert.equal(resolveBackdropId('nie-ma-takiego'), 'plain');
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
  console.log(`[OK] Visualizer 3D Test 4g: ${SCENE_BACKDROPS.length} teł, ciemne tło (plain) domyślne`);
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
  assert.ok(src.includes('#fbd36b'), 'Styl 2: Progi powinien używać okrągłych gradientowych znaczników jak 1: Nuty');
  assert.ok(src.includes('playheadX = Math.round(w * 0.50)'), 'Wskaźnik granej tabulatury powinien być wyśrodkowany nad gryfem');
  assert.equal(src.includes('labVizFingersBtn'), false, 'Przycisk Palce 1–4 powinien być usunięty');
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

  assert.deepEqual(VIZ_LIBRARY_FOLDERS.map(f => f.id), ['demos', 'studio', 'composer', 'sweeps', 'exercises']);
  assert.equal(VIZ_LIBRARY_FOLDERS[0].label, 'Gotowe melodie');
  const snapPt = snapVizDesktopPoint(260, 190, 4);
  assert.equal(snapPt.col, 1);
  assert.equal(snapPt.row, 1);
  assert.equal(snapPt.x, VIZ_DESK_GRID.padX + VIZ_DESK_GRID.colW);
  assert.equal(snapPt.y, VIZ_DESK_GRID.padY + VIZ_DESK_GRID.rowH);
  const dropped = resolveVizDesktopDrop(
    { 'folder:demos': { x: 18, y: 18 }, 'folder:studio': { x: 246, y: 18 } },
    'folder:demos',
    252,
    24,
    ['folder:demos', 'folder:studio', 'folder:composer'],
    { cols: 4 }
  );
  assert.deepEqual(dropped['folder:demos'], { x: 246, y: 18 }, 'Przeciągnięty folder powinien wskoczyć w komórkę docelową');
  assert.deepEqual(dropped['folder:studio'], { x: 18, y: 18 }, 'Zajęty folder powinien zamienić się miejscami bez nakładania');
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

  const { mount, unmount, computeSpotMarkerLayout, computeLeadBallState, buildEventsFromStudioTrack } = await import('../web/js/neckVisualizer3d.js');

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
  assert.ok(stageEl.innerHTML.includes('id="labVizLeadBallBtn"'), 'Odtwarzacz powinien zawierać przycisk labVizLeadBallBtn');
  assert.ok(stageEl.innerHTML.includes('Kulka leadu'), 'Odtwarzacz powinien zawierać etykietę Kulka leadu');
  const srcSelect = stageEl.querySelector('#labVizSourceSelect');
  assert.ok(srcSelect.innerHTML.includes('<optgroup'), 'Lista źródeł powinna zawierać grupy <optgroup>');
  assert.ok(srcSelect.options.some(o => o.value === 'demo:rock_riff_em'), 'Lista źródeł powinna zawierać demo:rock_riff_em');

  unmount();
  console.log('[OK] Visualizer 3D Test 11: Integracja studioView.js + neckVisualizer3d.js (Biblioteka i Odtwarzacz)');

  // 12. Proporcjonalne zmniejszanie pól podświetlanych wraz ze zmianą kąta widoku (0°–75°)
  {
    const model = GUITAR_MODELS.superstrat;
    const angles = [0, 30, 45, 60, 75];
    const spots = [
      { fret: 7, string: 2 },
      { fret: 15, string: 3 }
    ];
    for (const spot of spots) {
      const results = angles.map((angleDeg) => {
        const camCenterMm = fretToPhysicalMm(spot.fret - 0.5, model.scaleLenMm);
        const cam = buildCameraMatrices({
          camCenterMm,
          angleDeg,
          zoom: 1.0,
          width: 1280,
          height: 720,
          tabBottom: 130
        });
        return {
          angleDeg,
          m: computeSpotMarkerLayout(cam, model, { fret: spot.fret, string: spot.string, nStr: 6 })
        };
      });

      for (let i = 1; i < results.length; i++) {
        const prev = results[i - 1].m;
        const curr = results[i].m;
        const label = `próg ${spot.fret} struna ${spot.string} (${results[i - 1].angleDeg}° -> ${results[i].angleDeg}°)`;
        assert.ok(curr.solidR < prev.solidR, `solidR musi maleć: ${label} (${prev.solidR.toFixed(2)} -> ${curr.solidR.toFixed(2)})`);
        assert.ok(curr.next1R < prev.next1R, `next1R musi maleć: ${label}`);
        assert.ok(curr.next2R < prev.next2R, `next2R musi maleć: ${label}`);
        assert.ok(curr.scaleDotR < prev.scaleDotR, `scaleDotR musi maleć: ${label}`);
        assert.ok(curr.leadBallR < prev.leadBallR, `leadBallR musi maleć: ${label}`);
      }

      for (const { angleDeg, m } of results.filter(x => x.angleDeg <= 60)) {
        assert.ok(m.solidR * 2 <= m.perpStrGap + 1e-6, `solidR nie może przekroczyć odstępu między strunami na ${angleDeg}° (próg ${spot.fret})`);
        assert.ok(m.solidR * 2 <= m.perpFretW + 1e-6, `solidR nie może przekroczyć szerokości progu na ${angleDeg}° (próg ${spot.fret})`);
      }

      const r0 = results[0].m.solidR;
      const r75 = results[results.length - 1].m.solidR;
      assert.ok(r75 < r0 * 0.45, `Na 75° znacznik (${r75.toFixed(2)}) musi być wyraźnie mniejszy niż na 0° (${r0.toFixed(2)})`);
    }
    console.log('[OK] Visualizer 3D Test 12: Proporcjonalne skalowanie znaczników dla kątów 0°–75°');
  }

  // 13. Przezroczysta kulka leadu: stan, płynny ruch, łuk nad strunami i ślad
  {
    const model = GUITAR_MODELS.superstrat;
    const leadEvents = [
      { timeBeats: 0, durationBeats: 1, notes: [{ string: 2, fret: 5 }] },
      { timeBeats: 1, durationBeats: 1, notes: [{ string: 3, fret: 7 }] },
      { timeBeats: 2, durationBeats: 1, notes: [{ string: 4, fret: 9 }] }
    ];

    const atStart = computeLeadBallState({
      events: leadEvents,
      activeEventIdx: 0,
      prevEventIdx: -1,
      playheadBeats: 0,
      totalBeats: 3,
      isPlaying: true,
      loopEnabled: false,
      timeSinceHit: 0.0,
      model,
      nStr: 6
    });
    assert.ok(atStart, 'Kulka leadu powinna zwrócić stan dla poprawnej sekwencji');
    assert.equal(atStart.moving, false, 'W chwili startu nuty kulka powinna spoczywać na dźwięku');

    const ev0X = fretToPhysicalMm(5 - 0.48, model.scaleLenMm);
    const ev1X = fretToPhysicalMm(7 - 0.48, model.scaleLenMm);
    const ev0Z = getFretboardSurfaceZ(model, ev0X, getStringYMm(model, ev0X, 2, 6), 6) + 2.05;
    const ev1Z = getFretboardSurfaceZ(model, ev1X, getStringYMm(model, ev1X, 3, 6), 6) + 2.05;

    const midMove = computeLeadBallState({
      events: leadEvents,
      activeEventIdx: 0,
      prevEventIdx: -1,
      playheadBeats: 0.75,
      totalBeats: 3,
      isPlaying: true,
      loopEnabled: false,
      timeSinceHit: 0.35,
      model,
      nStr: 6
    });
    assert.equal(midMove.moving, true, 'W 75% czasu między nutami kulka powinna być w ruchu');
    assert.ok(midMove.xMm > ev0X && midMove.xMm < ev1X, 'xMm podczas ruchu musi leżeć między nutą 0 a 1');
    const linearZ = Math.max(ev0Z, ev1Z);
    assert.ok(midMove.zMm > linearZ + 0.1, `Podczas ruchu kulka powinna unosić się łukiem ponad płaszczyzną (${midMove.zMm.toFixed(2)} vs ${linearZ.toFixed(2)})`);
    assert.ok(Number.isFinite(midMove.surfaceZMm), 'Kulka 3D powinna zwracać surfaceZMm');
    assert.ok(midMove.jumpHeightMm > 5, `Kulka 3D powinna wyraźnie skakać w osi Z (${midMove.jumpHeightMm.toFixed(2)} mm)`);
    assert.ok(Array.isArray(midMove.jumpArcPts) && midMove.jumpArcPts.length >= 3, 'Kulka 3D powinna zwracać trajektorię jumpArcPts');

    const stepGlide = computeLeadBallState({
      events: leadEvents,
      activeEventIdx: 1,
      prevEventIdx: 0,
      playheadBeats: 1.0,
      totalBeats: 3,
      isPlaying: false,
      loopEnabled: false,
      timeSinceHit: 0.12,
      model,
      nStr: 6
    });
    assert.equal(stepGlide.moving, true, 'Przy krokowaniu (!isPlaying) kulka powinna płynnie przechodzić');
    assert.ok(stepGlide.xMm > ev0X && stepGlide.xMm < ev1X, 'Pozycja w połowie przejścia krokowania powinna leżeć między nutami');
    assert.ok(stepGlide.trailPts.length >= 2, 'Ślad trailPts powinien zawierać >= 2 punkty dla kolejnej nuty');

    console.log('[OK] Visualizer 3D Test 13: Przezroczysta kulka leadu (stan, ruch łukiem, krokowanie i ślad)');
  }

  // 14. Wielościeżkowy Wizualizer 3D: rozwijanie repetycji, nowe dema, HUD ścieżek, skrót scrolla i domyślny Paganini
  {
    const demosAll = globalThis.window.StudioTab.getBuiltinDemoSongs();
    const metalDemo = demosAll.find(d => d.demoKey === 'metal_gallop_em');
    const bachDemo = demosAll.find(d => d.demoKey === 'bach_bourree_em');
    const paganiniDemo = demosAll.find(d => d.demoKey === 'paganini_caprice24');
    assert.ok(metalDemo && bachDemo && paganiniDemo, 'Brak nowych utworów demo (metal_gallop_em / bach_bourree_em / paganini_caprice24)');

    const linearBars = metalDemo.song.tracks[0].measures.length; // 8 taktów (T.1-4 x2 => 12 taktów)
    const seqExpanded = buildEventsFromStudioTrack(metalDemo.song, 0);
    assert.ok(seqExpanded && seqExpanded.totalBeats > linearBars * 4, `Repetycja T.1-4 powinna rozwinąć totalBeats powyżej ${linearBars * 4} (jest ${seqExpanded?.totalBeats})`);

    const hostWithDemos = {
      ...hostApi,
      getStudioDemoSongs: () => demosAll
    };
    const vizSrc = fs.readFileSync(new URL('../web/js/neckVisualizer3d.js', import.meta.url), 'utf8');
    assert.ok(vizSrc.includes("defaultSource = 'demo:paganini_caprice24'"), 'Czysty start powinien domyślnie ładować demo:paganini_caprice24');
    assert.ok(vizSrc.includes('showLeadBall: true'), 'Kulka 3D powinna być domyślnie włączona');
    assert.ok(vizSrc.includes('panDrag.mode') && vizSrc.includes('e.clientY - panDrag.y'), 'Środkowy przycisk myszy powinien obsługiwać pionową zmianę kąta');

    mount(stageEl, hostWithDemos, { viewMode: 'player', initialSource: 'demo:metal_gallop_em' });
    assert.ok(stageEl.innerHTML.includes('id="labVizMixModeBtn"'), 'Odtwarzacz powinien zawierać przycisk labVizMixModeBtn');
    assert.ok(stageEl.innerHTML.includes('Zespół'), 'Przycisk miksu powinien zawierać etykietę Zespół');
    const wrapIdx = stageEl.innerHTML.indexOf('id="labVizCanvasWrap"');
    const hudIdx = stageEl.innerHTML.indexOf('id="labVizCameraHud"');
    const tracksHudIdx = stageEl.innerHTML.indexOf('id="labVizTracksHud"');
    assert.ok(wrapIdx >= 0 && hudIdx > wrapIdx, 'Panel kamery #labVizCameraHud powinien znajdować się wewnątrz #labVizCanvasWrap');
    assert.ok(tracksHudIdx > wrapIdx, 'Panel ścieżek #labVizTracksHud powinien znajdować się wewnątrz #labVizCanvasWrap');
    const hudSlice = stageEl.innerHTML.slice(hudIdx);
    for (const ctrlId of ['labVizCamBtn', 'labVizZoomSlider', 'labVizTiltSlider', 'labVizCameraHint']) {
      assert.ok(hudSlice.includes(`id="${ctrlId}"`), `Kontrolka ${ctrlId} powinna znajdować się w dolnym panelu kamery #labVizCameraHud`);
    }
    assert.ok(hudSlice.includes('↕ kąt') && hudSlice.includes('klik Auto'), 'Opis skrótu scrolla powinien zawierać ↕ kąt i klik Auto');
    await new Promise(r => setTimeout(r, 20));
    const tracksHudEl = stageEl.querySelector('#labVizTracksHud');
    assert.ok(tracksHudEl.innerHTML.includes('Podkład gra:'), 'HUD ścieżek powinien informować, że podkład gra');
    assert.ok(tracksHudEl.innerHTML.includes('Wyłącz resztę'), 'HUD ścieżek powinien zawierać przycisk Wyłącz resztę');
    assert.ok(tracksHudEl.innerHTML.includes('data-viz-mute-track='), 'HUD ścieżek powinien zawierać pigułki wyciszania per ścieżka');
    unmount();

    mount(stageEl, hostWithDemos, { viewMode: 'player', initialSource: 'demo:bach_bourree_em' });
    await new Promise(r => setTimeout(r, 20));
    unmount();
    console.log('[OK] Visualizer 3D Test 14: Wielościeżkowy Wizualizer 3D (repetycje, Zespół/Solo, HUD ścieżek, scroll tilt, domyślny Paganini)');
  }
}
