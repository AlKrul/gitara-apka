import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  GUITAR_MODELS,
  adaptSequenceForBass4,
  computeTunerLayout,
  fretToPhysicalMm,
  getModelContours,
  getStringYMm
} from '../web/js/guitar3d/guitarBlueprints.js';
import {
  VERTEX_STRIDE,
  buildCameraMatrices,
  buildGuitarMesh,
  ensureCCW,
  projectWorldPoint,
  samplePathCmds,
  triangulatePolyWithCircularHole,
  triangulateSimplePoly
} from '../web/js/guitar3d/guitarMeshBuilder.js';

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

// 3. Główka Ibanez RG / Prestige (ostry szpic, haczyk i smukła talia bez brzucha) + parametryczne klucze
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

  const ibanezHead = samplePathCmds(getModelContours(GUITAR_MODELS.superstrat, 6).headCmds, 10);
  const tipPt = ibanezHead.reduce((best, p) => (p[0] < best[0] ? p : best), [0, 0]);
  assert.ok(tipPt[0] <= -195 && tipPt[1] >= 0 && tipPt[1] < 12, `Główka Ibanez RG powinna mieć ostry dziób w lewo, got [${tipPt[0]}, ${tipPt[1]}]`);
  const chinMaxY = Math.max(...ibanezHead.filter(p => p[0] <= -20 && p[0] >= -55).map(p => p[1]));
  const waistMaxY = Math.max(...ibanezHead.filter(p => p[0] <= -120).map(p => p[1]));
  const hasTopHook = ibanezHead.some(p => p[0] <= -165 && p[1] <= -12);
  assert.ok(chinMaxY > 28 && chinMaxY < 35, `Główka Ibanez RG powinna mieć zgrabny dolny róg przy siodełku (chinMaxY=${chinMaxY.toFixed(1)})`);
  assert.ok(waistMaxY < 20, `Główka Ibanez RG nie powinna mieć brzucha w przedniej części (waistMaxY=${waistMaxY.toFixed(1)})`);
  assert.ok(hasTopHook, 'Główka Ibanez RG powinna mieć charakterystyczny górny haczyk przy końcu główki');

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

// 4. Przywrócona oryginalna domyślna kamera z HEAD (tilt=0 -> yaw=10°, pitch=12°, roll=16°) + projekcja 0..24
{
  const w = 1280;
  const h = 720;
  const tabBottom = 130;
  const cam = buildCameraMatrices({
    camCenterMm: 185,
    tilt: 0.0,
    zoom: 1.0,
    width: w,
    height: h,
    tabBottom,
    scaleLenMm: 648
  });
  assert.ok(Math.abs((cam.yawRad * 180) / Math.PI - 10) < 1e-6);
  assert.ok(Math.abs((cam.pitchRad * 180) / Math.PI - 12) < 1e-6);
  assert.ok(Math.abs((cam.rollRad * 180) / Math.PI - 16) < 1e-6);
  const expectedStageH = Math.max(200, h - tabBottom);
  const expectedFocal = Math.min(w * 0.58, expectedStageH) * 2.45;
  assert.ok(Math.abs(cam.focalPx - expectedFocal) < 1e-6);

  let prevX = -Infinity;
  for (let f = 0; f <= 24; f++) {
    const xMm = fretToPhysicalMm(f, 648);
    const yMm = getStringYMm(GUITAR_MODELS.superstrat, xMm, 2, 6);
    const pt = projectWorldPoint(cam, xMm, yMm, 3.0);
    assert.equal(pt.behind, false, `Fret ${f} should be in front of camera`);
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y) && pt.pxPerMm > 0);
    assert.ok(pt.x > prevX, `Fret ${f} screen X should increase left-to-right`);
    prevX = pt.x;
  }
  console.log('[OK] Visualizer 3D Test 4: Domyślna kamera z HEAD i spójność projekcji progów 0..24');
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

// 6. Kontrola usunięcia trybów Progi / Kolejność 1-2-3, usunięcia prostokątnego pola na progu i domyślnego cameraTilt: 0.0
{
  const src = fs.readFileSync(new URL('../web/js/neckVisualizer3d.js', import.meta.url), 'utf8');
  assert.equal(src.includes('data-label-mode="frets"'), false, 'Tryb Progi powinien być usunięty');
  assert.equal(src.includes('data-label-mode="order"'), false, 'Tryb Kolejność 1-2-3 powinien być usunięty');
  assert.equal(src.includes('Kolejność 1-2-3'), false, 'Tekst Kolejność 1-2-3 powinien być usunięty');
  assert.equal(src.includes('qPts'), false, 'Brzydkie prostokątne podświetlenie pola na progu powinno być usunięte');
  assert.ok(src.includes('cameraTilt: 0.0'), 'Domyślny cameraTilt powinien wynosić 0.0');
  console.log('[OK] Visualizer 3D Test 6: Czyste UI, brak podświetlonego pola progu i domyślny cameraTilt=0.0');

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
  assert.ok(src.includes('data-viz-style="pro"'), 'Brak przełącznika stylu 2: Progi (Pro)');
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
