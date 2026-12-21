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
  getModelContours,
  getStringYMm
} from '../web/js/guitar3d/guitarBlueprints.js';
import {
  VERTEX_STRIDE,
  buildCameraMatrices,
  buildGuitarMesh,
  cleanInsetPoly,
  clampOrbit,
  orbitFromDrag,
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

// 4. Domyślna kamera po skosie (tilt=0 -> yaw=26°, pitch=30°, roll=38°) i widok z ręki (tilt=1 -> yaw=58°, pitch=56°, roll=72°) + projekcja 0..24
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
  assert.ok(Math.abs((cam.yawRad * 180) / Math.PI - 26) < 1e-6);
  assert.ok(Math.abs((cam.pitchRad * 180) / Math.PI - 30) < 1e-6);
  assert.ok(Math.abs((cam.rollRad * 180) / Math.PI - 38) < 1e-6);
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

  const camMax = buildCameraMatrices({
    camCenterMm: 185,
    tilt: 1.0,
    zoom: 1.0,
    width: w,
    height: h,
    tabBottom,
    scaleLenMm: 648
  });
  assert.ok(Math.abs((camMax.yawRad * 180) / Math.PI - 58) < 1e-6);
  assert.ok(Math.abs((camMax.pitchRad * 180) / Math.PI - 56) < 1e-6);
  assert.ok(Math.abs((camMax.rollRad * 180) / Math.PI - 72) < 1e-6);

  let prevMaxX = -Infinity;
  for (let f = 0; f <= 24; f++) {
    const xMm = fretToPhysicalMm(f, 648);
    const yMm = getStringYMm(GUITAR_MODELS.superstrat, xMm, 2, 6);
    const pt = projectWorldPoint(camMax, xMm, yMm, 3.0);
    assert.equal(pt.behind, false, `Fret ${f} (tilt=1) should be in front of camera`);
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y) && pt.pxPerMm > 0);
    assert.ok(pt.x > prevMaxX, `Fret ${f} (tilt=1) screen X should increase left-to-right`);
    prevMaxX = pt.x;
  }
  console.log('[OK] Visualizer 3D Test 4: Domyślna kamera po skosie (26/30/38), widok z ręki (58/56/72) i spójność projekcji progów 0..24');
}

// 4b. Obrót środkowym przyciskiem: punkt bliższy kamerze podąża za kursorem, a kamera zostaje przed frontem
{
  const args = { camCenterMm: 185, zoom: 1, width: 1280, height: 720, tabBottom: 130 };
  for (const tilt of [0, 0.5, 1]) {
    for (const [dx, dy] of [[20, 0], [-20, 0], [0, 20], [0, -20]]) {
      const a = buildCameraMatrices({ ...args, tilt });
      const o = orbitFromDrag(tilt, { yaw: 0, pitch: 0 }, dx, dy);
      const b = buildCameraMatrices({ ...args, tilt, orbitYaw: o.yaw, orbitPitch: o.pitch });
      const near = a.target.map((v, i) => v - a.fwd[i] * 60);
      const p = projectWorldPoint(a, ...near);
      const q = projectWorldPoint(b, ...near);
      assert.ok((q.x - p.x) * dx + (q.y - p.y) * dy > 0, `Obrót (tilt=${tilt}) niezgodny z ruchem myszy ${dx},${dy}`);
    }
    for (const [y, p] of [[999, 999], [-999, -999], [999, -999]]) {
      const o = clampOrbit(tilt, y, p);
      const cam = buildCameraMatrices({ ...args, tilt, orbitYaw: o.yaw, orbitPitch: o.pitch });
      assert.ok(cam.eye[2] > 0, 'Kamera nie może przejść za gryf');
    }
  }
  console.log('[OK] Visualizer 3D Test 4b: Obracanie kamery przeciągnięciem myszy i limity');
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
