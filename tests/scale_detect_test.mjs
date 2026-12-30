import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const htmlPath = new URL('../app/ui/DesktopGuiHtml.h', import.meta.url);
const htmlText = fs.readFileSync(htmlPath, 'utf8').replace(/\r\n/g, '\n');

// 1. Kontrola pełnej składni głównego <script> w DesktopGuiHtml.h
const scriptStart = htmlText.indexOf('<script>');
const scriptEnd = htmlText.lastIndexOf('</script>');
assert.ok(scriptStart > 0 && scriptEnd > scriptStart, 'Nie znaleziono głównego <script> w DesktopGuiHtml.h');
const scriptBody = htmlText.slice(scriptStart + 8, scriptEnd);
new vm.Script(scriptBody);
console.log('[OK] Wykrywanie skali Test 1: Pełna składnia JS DesktopGuiHtml.h poprawna');

// Helper do ekstrakcji funkcji z DesktopGuiHtml.h
function extractFn(src, fnName) {
  const markers = [`async function ${fnName}(`, `function ${fnName}(`];
  let idx = -1;
  for (const m of markers) {
    const pos = src.indexOf(m);
    if (pos >= 0 && (idx < 0 || pos < idx)) idx = pos;
  }
  assert.ok(idx >= 0, `Brak funkcji ${fnName} w DesktopGuiHtml.h`);
  const braceStart = src.indexOf('{', idx);
  let depth = 0;
  for (let i = braceStart; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(idx, i + 1);
    }
  }
  throw new Error(`Niezamknięta funkcja ${fnName}`);
}

const fnNames = [
  'ensureDetectScaleStats',
  'resetDetectScaleSession',
  'stopDetectScalePreviewAudio',
  'pruneDetectScaleEvents',
  'computeDetectScaleSnapshot',
  'recordLiveScaleDetectNotes',
  'addDetectScaleManualPc',
  'removeDetectScalePc',
  'addDetectScalePcs',
  'resolveDetectScaleCandidateByKey',
  'getActiveDetectScaleCandidate',
  'buildDetectScaleQueryKey',
  'renderDetectScaleChipsOnly',
  'renderDetectScaleChipsAndResults',
  'refreshDetectScale'
];

const fetchCalls = [];
let fakeNow = 100000;
let drawCount = 0;
let scheduleCount = 0;
const domEls = {
  detectScalePcsLabel: { innerHTML: '' },
  detectScaleCount: { textContent: '' },
  detectScaleHintBar: { innerHTML: '' },
  detectScaleList: { innerHTML: '' }
};

const FakeDate = function () { return new Date(fakeNow); };
FakeDate.now = () => fakeNow;

const sandbox = {
  Date: FakeDate,
  console,
  Map,
  Set,
  Number,
  Array,
  JSON,
  Math,
  String,
  Boolean,
  encodeURIComponent,
  parseInt,
  setTimeout: () => 1,
  clearTimeout: () => {},
  clearInterval: () => {},
  detectScalePreviewTimers: [],
  DETECT_SCALE_ROLLING_MS: 12000,
  DETECT_SCALE_MAX_EVENTS: 220,
  DETECT_SCALE_SUSTAIN_THROTTLE_MS: 220,
  micStream: null,
  state: {
    mainView: 'practice',
    subtab: 'scale',
    scaleViewMode: 'detect',
    detectScaleMode: 'all',
    detectScaleWindowMode: 'accumulate',
    detectScalePaused: false,
    detectScaleAllowOutside: true,
    detectRootFilter: -1,
    detectScalePcs: [],
    detectScaleData: null,
    detectScaleStats: { events: [], manualPcs: [], firstPc: -1, lastPc: -1, lowestMidi: null, lastRecordedTsByPc: {} },
    detectScaleSelectedKey: null,
    detectScaleHoverCandidate: null,
    _lastDetectScaleQueryKey: '',
    detectedMidi: null,
    detectedMidis: [],
    accMode: 2
  },
  getRootLabels: () => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
  escapeHtmlText: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  getRecognitionMidis: () => [],
  drawFretboard: () => { drawCount++; },
  pluckGuitarFrequency: () => {},
  midiToFreq: (m) => 440 * Math.pow(2, (m - 69) / 12),
  scheduleDetectScaleRefresh: () => { scheduleCount++; },
  document: {
    getElementById: (id) => domEls[id] || null
  },
  fetchJson: async (url) => {
    fetchCalls.push(url);
    return {
      topTonicPc: 9,
      hasWeightedHints: true,
      exact: [
        {
          scaleId: 'natural_minor',
          rootPc: 9,
          scaleName: 'A Molowa naturalna (Eolska)',
          category: 'Podstawowe',
          extra: 0,
          outside: 0,
          scaleSize: 7,
          matchPct: 100,
          confidencePct: 96,
          tonicReasons: ['start', 'finał', 'bas'],
          missingPcs: [],
          missingNotes: [],
          outsidePcs: [],
          outsideNotes: [],
          scalePcs: [9, 11, 0, 2, 4, 5, 7]
        }
      ],
      near: [
        {
          scaleId: 'harmonic_minor',
          rootPc: 9,
          scaleName: 'A Molowa harmoniczna',
          category: 'Podstawowe',
          extra: 1,
          outside: 1,
          scaleSize: 7,
          matchPct: 86,
          confidencePct: 74,
          tonicReasons: ['bas'],
          missingPcs: [8],
          missingNotes: ['G#'],
          outsidePcs: [7],
          outsideNotes: ['G'],
          scalePcs: [9, 11, 0, 2, 4, 5, 8]
        }
      ],
      withAdded: [],
      scales: []
    };
  }
};

vm.createContext(sandbox);
vm.runInContext(fnNames.map(n => extractFn(scriptBody, n)).join('\n\n'), sandbox);

// 2. Zbieranie krótkiego licka (bez gubienia nut) i throttle sustainu
assert.equal(sandbox.recordLiveScaleDetectNotes([45], [45], fakeNow), true); // A2 (start + bas)
fakeNow += 50;
// Sustain tej samej nuty bez onset w ciągu < 220ms jest ignorowany
assert.equal(sandbox.recordLiveScaleDetectNotes([45], [], fakeNow), false);
fakeNow += 250;
assert.equal(sandbox.recordLiveScaleDetectNotes([45], [], fakeNow), true);
fakeNow += 80;
assert.equal(sandbox.recordLiveScaleDetectNotes([48], [48], fakeNow), true); // C3
fakeNow += 80;
assert.equal(sandbox.recordLiveScaleDetectNotes([50], [50], fakeNow), true); // D3
fakeNow += 80;
assert.equal(sandbox.recordLiveScaleDetectNotes([52], [52], fakeNow), true); // E3
fakeNow += 80;
assert.equal(sandbox.recordLiveScaleDetectNotes([57], [57], fakeNow), true); // A3 (finał)

const snap1 = sandbox.computeDetectScaleSnapshot(fakeNow);
assert.deepEqual(Array.from(snap1.pcs), [0, 2, 4, 9]);
assert.equal(snap1.firstPc, 9);
assert.equal(snap1.lastPc, 9);
assert.equal(snap1.bassPc, 9);
assert.ok(snap1.weightMap.get(9) > snap1.weightMap.get(2), 'Tonika A powinna mieć większą wagę niż D');
assert.ok(scheduleCount >= 5, 'Nowe onsety powinny uruchamiać scheduleDetectScaleRefresh');
console.log('[OK] Wykrywanie skali Test 2: Szybkie zbieranie onsetów, throttle sustainu i wskazówki toniki');

// 3. Deduplikacja requestów /api/detect-scale + render chipów i wyników
await sandbox.refreshDetectScale(false);
assert.equal(fetchCalls.length, 1);
assert.ok(fetchCalls[0].includes('weights='), 'Zapytanie powinno wysyłać wagi');
assert.ok(fetchCalls[0].includes('firstPc=9'), 'Zapytanie powinno wysyłać firstPc=9');
assert.ok(fetchCalls[0].includes('lastPc=9'), 'Zapytanie powinno wysyłać lastPc=9');
assert.ok(fetchCalls[0].includes('bassPc=9'), 'Zapytanie powinno wysyłać bassPc=9');
assert.ok(fetchCalls[0].includes('allowOutside=1'), 'Zapytanie powinno wysyłać allowOutside=1');

await sandbox.refreshDetectScale(false);
assert.equal(fetchCalls.length, 1, 'Brak zmian stanu nie może ponawiać requestu HTTP');
assert.ok(domEls.detectScalePcsLabel.innerHTML.includes('removeDetectScalePc(9)'), 'Chipy muszą pozwalać na usuwanie pojedynczej nuty');
assert.ok(domEls.detectScaleHintBar.innerHTML.includes('Start: <b>A</b>'), 'Pasek wskazówek musi pokazywać Start');
assert.ok(domEls.detectScaleList.innerHTML.includes('A Molowa naturalna'), 'Lista musi zawierać wynik exact');
assert.ok(domEls.detectScaleList.innerHTML.includes('NAJBLIŻSZE Z 1 NUTĄ PRZEJŚCIOWĄ'), 'Lista musi zawierać sekcję near');
assert.ok(domEls.detectScaleList.innerHTML.includes('playDetectScaleCandidate'), 'Wiersze muszą mieć przycisk odsłuchu');
console.log('[OK] Wykrywanie skali Test 3: Deduplikacja HTTP, chipy usuwania, sekcja near i akcje odsłuchu');

// 4. Pauza wstrzymuje nowe dźwięki z mikrofonu/MIDI
sandbox.state.detectScalePaused = true;
fakeNow += 500;
assert.equal(sandbox.recordLiveScaleDetectNotes([54], [54], fakeNow), false);
assert.ok(!sandbox.state.detectScalePcs.includes(6), 'W trybie Pauza F# nie może się dodać');
sandbox.state.detectScalePaused = false;
console.log('[OK] Wykrywanie skali Test 4: Tryb Pauza blokuje dopływ nowych nut');

// 5. Tryb Okno 12 s (rolling) wygasza stare nuty, ale zachowuje ręcznie kliknięte (manualPcs)
sandbox.addDetectScaleManualPc(7); // G ręcznie
sandbox.state.detectScaleWindowMode = 'rolling';
fakeNow += 13000; // +13 s
const snapRoll = sandbox.computeDetectScaleSnapshot(fakeNow);
assert.deepEqual(Array.from(snapRoll.pcs), [7], 'Po 13s w trybie rolling powinny zostać wyłącznie ręcznie kliknięte nuty');
console.log('[OK] Wykrywanie skali Test 5: Tryb rolling (12 s) poprawnie wygasza stare nuty przy zachowaniu ręcznych');

// 6. Usuwanie pojedynczej nuty removeDetectScalePc
sandbox.removeDetectScalePc(7);
assert.deepEqual(Array.from(sandbox.state.detectScalePcs), []);
assert.equal(sandbox.state.detectScaleData, null);
console.log('[OK] Wykrywanie skali Test 6: removeDetectScalePc czyści nutę ze stanu i UI');

// 7. Weryfikacja podłączenia w DesktopGuiHtml.h (audio hook, MIDI hook, CSS bez niezdefiniowanych zmiennych, SVG dash)
assert.ok(htmlText.includes('recordLiveScaleDetectNotes(activeMidis || [], onsetMidis || [], Date.now());'),
  'Brak podpięcia updateDetectedNoteFadeMeta -> recordLiveScaleDetectNotes');
assert.ok(htmlText.includes('recordLiveScaleDetectNotes([midi], [midi], Date.now());'),
  'Brak podpięcia handleMidiNoteSideEffects -> recordLiveScaleDetectNotes');
assert.ok(htmlText.includes('stroke-dasharray="3,2"'),
  'Brak przerywanej obwódki dla brakujących/obcych dźwięków na gryfie');
assert.ok(htmlText.includes('const nearFallback = (detData && Array.isArray(detData.near)'),
  'getFretboardScaleSnapshot powinien wykorzystywać nearFallback dla Kompozytora');
assert.ok(drawCount > 0, 'drawFretboard powinien być wywoływany przy zmianach');
console.log('[OK] Wykrywanie skali Test 7: Integracja audio/MIDI/gryf/Kompozytor potwierdzona');
