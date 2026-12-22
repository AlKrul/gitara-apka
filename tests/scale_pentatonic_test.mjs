import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const htmlPath = new URL('../app/ui/DesktopGuiHtml.h', import.meta.url);
const scaleCppPath = new URL('../libs/theory/src/Scale.cpp', import.meta.url);

const htmlText = fs.readFileSync(htmlPath, 'utf8').replace(/\r\n/g, '\n');
const scaleCppText = fs.readFileSync(scaleCppPath, 'utf8');

// 1. Kontrola pełnej składni <script> w DesktopGuiHtml.h
const scriptStart = htmlText.indexOf('<script>');
const scriptEnd = htmlText.lastIndexOf('</script>');
assert.ok(scriptStart > 0 && scriptEnd > scriptStart, 'Nie znaleziono głównego <script> w DesktopGuiHtml.h');
const scriptBody = htmlText.slice(scriptStart + 8, scriptEnd);
new vm.Script(scriptBody);
console.log('[OK] Pentatonika Test 1: Pełna składnia JS DesktopGuiHtml.h poprawna');

// 2. Ekstrakcja funkcji z DesktopGuiHtml.h do izolowanego kontekstu vm
function extractFn(src, fnName) {
  const marker = `function ${fnName}(`;
  const idx = src.indexOf(marker);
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
  throw new Error(`Nie zamknięta funkcja ${fnName}`);
}

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(
  `${extractFn(scriptBody, 'isScaleIdMinorFamily')}\n${extractFn(scriptBody, 'getScalePentatonicCore')}`,
  sandbox
);
assert.equal(typeof sandbox.getScalePentatonicCore, 'function');

// 3. Parsowanie wszystkich skal z libs/theory/src/Scale.cpp i weryfikacja dla rootPc=0..11
const IV_SEMI = {
  P1: 0, m2: 1, M2: 2, A2: 3, m3: 3, M3: 4, P4: 5, A4: 6,
  d5: 6, P5: 7, A5: 8, m6: 8, M6: 9, m7: 10, M7: 11
};
const scaleEntryRe = /\{\s*"([a-z0-9_]+)"\s*,\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*\{([^}]+)\}/g;
const parsedScales = [];
let m;
while ((m = scaleEntryRe.exec(scaleCppText)) !== null) {
  const id = m[1];
  const ivs = m[2].split(',').map(tok => tok.trim()).filter(Boolean).map(tok => {
    assert.ok(tok in IV_SEMI, `Nieznany interwał ${tok} w Scale.cpp dla skali ${id}`);
    return IV_SEMI[tok];
  });
  parsedScales.push({ id, ivs });
}
assert.ok(parsedScales.length >= 29, `Oczekiwano >= 29 skal w Scale.cpp, znaleziono ${parsedScales.length}`);

for (const { id, ivs } of parsedScales) {
  for (let rootPc = 0; rootPc < 12; rootPc++) {
    const scaleSet = new Set(ivs.map(s => (rootPc + s) % 12));
    const res = sandbox.getScalePentatonicCore(rootPc, id, scaleSet);
    assert.ok(res && res.pcs && typeof res.pcs.has === 'function', `Brak wyniku dla ${id}`);
    assert.ok(res.pcs.size >= 1 && res.pcs.size <= 5, `Niepoprawna liczba nut pentatoniki (${res.pcs.size}) dla ${id}`);
    for (const pc of res.pcs) {
      assert.ok(scaleSet.has(pc), `Skala ${id} (root=${rootPc}): obca nuta pc=${pc} w pentatonice`);
    }
  }
}

const expectOffsets = (scaleId, expectedOffsets, expectedKind, expectedAlready = false, rootPc = 9) => {
  const found = parsedScales.find(s => s.id === scaleId);
  assert.ok(found, `Brak skali ${scaleId} w Scale.cpp`);
  const scaleSet = new Set(found.ivs.map(s => (rootPc + s) % 12));
  const res = sandbox.getScalePentatonicCore(rootPc, scaleId, scaleSet);
  assert.equal(res.kind, expectedKind, `${scaleId}: oczekiwano ${expectedKind}, got ${res.kind}`);
  assert.equal(res.alreadyPentatonic, expectedAlready, `${scaleId}: alreadyPentatonic`);
  const expectedSet = new Set(expectedOffsets.map(o => (rootPc + o) % 12));
  assert.deepEqual([...res.pcs].sort((a, b) => a - b), [...expectedSet].sort((a, b) => a - b), `${scaleId}: złe nuty`);
};

for (const id of ['major', 'ionian', 'lydian', 'mixolydian', 'lydian_dominant', 'bebop_dominant', 'major_blues']) {
  expectOffsets(id, [0, 2, 4, 7, 9], 'major', false, 0);
}
for (const id of ['natural_minor', 'aeolian', 'dorian', 'phrygian', 'blues']) {
  expectOffsets(id, [0, 3, 5, 7, 10], 'minor', false, 9);
}
expectOffsets('harmonic_minor', [0, 3, 5, 7], 'minor', false, 9);
expectOffsets('melodic_minor', [0, 3, 5, 7], 'minor', false, 9);
expectOffsets('locrian', [0, 3, 5, 10], 'minor', false, 11);
expectOffsets('minor_pentatonic', [0, 3, 5, 7, 10], 'minor', true, 4);
expectOffsets('major_pentatonic', [0, 2, 4, 7, 9], 'major', true, 2);
expectOffsets('hirajoshi', [0, 3, 7], 'minor', false, 9);
expectOffsets('in_sen', [0, 5, 7, 10], 'minor', false, 4);

console.log(`[OK] Pentatonika Test 2: Zweryfikowano wszystkie ${parsedScales.length} skal z Scale.cpp (zero obcych nut)`);

// 4. Kontrola stanu domyślnego, zapisu/odczytu ustawień i elementów UI
assert.ok(htmlText.includes('scalePentatonicHighlight: false,'), 'Domyślny stan scalePentatonicHighlight musi wynosić false');
assert.ok(htmlText.includes('scalePentatonicHighlight: !!state.scalePentatonicHighlight,'), 'Brak zapisu scalePentatonicHighlight w saveSettings');
assert.ok(htmlText.includes('state.scalePentatonicHighlight = !!state.scalePentatonicHighlight;'), 'Brak walidacji scalePentatonicHighlight po odczycie');
assert.ok(htmlText.includes('toggleScalePentatonicHighlight()'), 'Brak obsługi przełącznika toggleScalePentatonicHighlight');
assert.ok(htmlText.includes('id="pentatonicKeyGrad"'), 'Brak gradientu SVG pentatonicKeyGrad');
console.log('[OK] Pentatonika Test 3: Domyślny stan (Wył.), trwałość w ustawieniach i UI gryfu');

// 5. Kontrola stabilności układu i braku przeskalowania gryfu przy przełączaniu ★ Pentatonika
assert.match(htmlText, /\.main-stage\s*\{[^}]*scrollbar-gutter:\s*stable;/s, 'Brak scrollbar-gutter: stable w .main-stage');
assert.match(htmlText, /\.fretboard-card\s*\{[^}]*min-width:\s*0;/s, 'Brak min-width: 0 w .fretboard-card');
assert.match(htmlText, /#fretboardCardContainer\s*\{[^}]*flex-shrink:\s*0;/s, 'Brak flex-shrink: 0 w #fretboardCardContainer');
assert.ok(htmlText.includes('class="scale-func-penta-star"') && htmlText.includes('data-is-root='), 'Kafelki stopni muszą używać inline gwiazdki .scale-func-penta-star zamiast szerokich pastylek');
assert.ok(!htmlText.includes('>★ Pentatonika</span>'), 'Nie powinno być szerokiej pastylki ★ Pentatonika łamiącej wiersz na kafelkach stopni');

let saveCount = 0;
let drawCount = 0;
let renderToolbarCalls = 0;
let renderStageCalls = 0;
const mockCards = [
  {
    attrs: { 'data-pc': '9', 'data-is-root': '1' },
    style: { opacity: '1', borderColor: '' },
    noteEl: { style: { color: 'var(--accent)' } },
    starEl: { style: { display: 'none' } },
    getAttribute(k) { return this.attrs[k] ?? null; },
    querySelector(sel) {
      if (sel === '.scale-func-note') return this.noteEl;
      if (sel === '.scale-func-penta-star') return this.starEl;
      return null;
    }
  },
  {
    attrs: { 'data-pc': '0', 'data-is-root': '0' },
    style: { opacity: '1', borderColor: '' },
    noteEl: { style: { color: 'var(--text)' } },
    starEl: { style: { display: 'none' } },
    getAttribute(k) { return this.attrs[k] ?? null; },
    querySelector(sel) {
      if (sel === '.scale-func-note') return this.noteEl;
      if (sel === '.scale-func-penta-star') return this.starEl;
      return null;
    }
  },
  {
    attrs: { 'data-pc': '11', 'data-is-root': '0' },
    style: { opacity: '1', borderColor: '' },
    noteEl: { style: { color: 'var(--text)' } },
    starEl: { style: { display: 'none' } },
    getAttribute(k) { return this.attrs[k] ?? null; },
    querySelector(sel) {
      if (sel === '.scale-func-note') return this.noteEl;
      if (sel === '.scale-func-penta-star') return this.starEl;
      return null;
    }
  }
];
const toggleBtnMock = {
  classes: new Set(),
  title: '',
  classList: {
    toggle(cls, force) {
      if (force) toggleBtnMock.classes.add(cls);
      else toggleBtnMock.classes.delete(cls);
    }
  }
};
const legendElMock = { innerHTML: '', style: { display: 'none' } };
const wrapMock = { scrollLeft: 140 };

const uiSandbox = {
  state: {
    mainView: 'practice',
    subtab: 'scale',
    rootPc: 9,
    scaleId: 'natural_minor',
    scalePentatonicHighlight: false,
    fretboardZoom: 0,
    fretboardFitWidth: true,
    fretboardData: {
      scaleDegrees: [9, 11, 0, 2, 4, 5, 7].map(pc => ({ pc, note: 'X' }))
    }
  },
  t: (pl) => pl,
  escapeOctHtml: (s) => String(s),
  isScaleDegreeHighlightEnabled: () => true,
  saveSettings: () => { saveCount++; },
  drawFretboard: () => { drawCount++; },
  renderFretboardToolbarForActiveTab: () => { renderToolbarCalls++; },
  renderStageAndInspector: () => { renderStageCalls++; },
  document: {
    getElementById(id) {
      if (id === 'scalePentatonicToggleBtn') return toggleBtnMock;
      if (id === 'scalePentatonicLegendInline') return legendElMock;
      if (id === 'fretboardWrap') return wrapMock;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '.scale-func-card') return mockCards;
      return [];
    }
  }
};
vm.createContext(uiSandbox);
vm.runInContext(
  [
    'isScaleIdMinorFamily',
    'getActiveScalePcsSetFromFretboard',
    'getScalePentatonicCore',
    'getPentatonicToggleTitle',
    'buildScalePentatonicLegendHtml',
    'buildPentatonicHighlightControlsHtml',
    'syncScalePentatonicCardsUi',
    'toggleScalePentatonicHighlight'
  ].map(fn => extractFn(scriptBody, fn)).join('\n'),
  uiSandbox
);

const barHtmlOff = uiSandbox.buildPentatonicHighlightControlsHtml();
uiSandbox.state.scalePentatonicHighlight = true;
const barHtmlOn = uiSandbox.buildPentatonicHighlightControlsHtml();
for (const html of [barHtmlOff, barHtmlOn]) {
  assert.ok(html.includes('id="scalePentatonicToggleBtn"'), 'Brak stałego przycisku scalePentatonicToggleBtn');
  assert.ok(html.startsWith('<button ') && html.endsWith('</button>'), 'Kontrolka paska musi być pojedynczym przyciskiem bez kontenera');
  assert.ok(!html.includes('<span') && !html.includes('<div'),
    'Pasek narzędzi gryfu nie może wstawiać rozwijanej legendy zmieniającej jego wysokość/szerokość');
  assert.equal(html.replace(/<[^>]+>/g, '').trim(), '★ Pentatonika', 'Widoczny tekst przycisku w pasku musi być stały');
}

uiSandbox.state.scalePentatonicHighlight = false;
uiSandbox.toggleScalePentatonicHighlight();
assert.equal(uiSandbox.state.scalePentatonicHighlight, true);
assert.equal(saveCount, 1);
assert.equal(drawCount, 1);
assert.equal(renderStageCalls, 0, 'toggleScalePentatonicHighlight nie może przebudowywać całej sceny renderStageAndInspector');
assert.equal(renderToolbarCalls, 0, 'toggleScalePentatonicHighlight powinien aktualizować przycisk in-place bez przebudowy paska');
assert.equal(uiSandbox.state.fretboardZoom, 0, 'Przełącznik nie może zmieniać fretboardZoom');
assert.equal(uiSandbox.state.fretboardFitWidth, true, 'Przełącznik nie może zmieniać fretboardFitWidth');
assert.equal(wrapMock.scrollLeft, 140, 'Przełącznik powinien zachować scrollLeft gryfu');
assert.ok(toggleBtnMock.classes.has('active'));
assert.equal(mockCards[0].starEl.style.display, 'inline', 'Pryma (A) powinna mieć gwiazdkę pentatoniki');
assert.equal(mockCards[1].starEl.style.display, 'inline', 'Tercja mała (C) powinna mieć gwiazdkę pentatoniki');
assert.equal(mockCards[2].starEl.style.display, 'none', 'Sekunda (B) poza pentatoniką nie powinna mieć gwiazdki');
assert.equal(legendElMock.style.display, 'inline-flex', 'Legenda w karcie stopni powinna być widoczna po włączeniu');

uiSandbox.toggleScalePentatonicHighlight();
assert.equal(uiSandbox.state.scalePentatonicHighlight, false);
assert.equal(renderStageCalls, 0);
assert.equal(mockCards[0].starEl.style.display, 'none');
assert.equal(mockCards[1].starEl.style.display, 'none');
assert.equal(legendElMock.style.display, 'none');

console.log('[OK] Pentatonika Test 4: Stabilny układ bez przeskalowania gryfu i aktualizacja kart in-place');

// 6. Kontrola usunięcia zbędnego UI Kapodastra z Akordów/Kompozytora (zostaje Obszar gryfu)
assert.equal(htmlText.includes('KAPODASTER (CAPO)'), false, 'Sekcja KAPODASTER (CAPO) powinna być usunięta z prawego panelu Akordów');
assert.equal(htmlText.includes('Kapodaster:</span'), false, 'Selektor Kapodaster: powinien być usunięty z inspektora Kompozytora');
assert.ok(htmlText.includes('function setChordCapoFret(fret) {\n  void fret;\n  state.chordCapoFret = 0;'), 'setChordCapoFret musi utrzymywać chordCapoFret = 0');
console.log('[OK] Test 5: Usunięto zbędny UI Kapodastra w Akordach i Kompozytorze (zostaje Obszar gryfu)');

// 7. Kontrola usunięcia zbędnego paska pigułek oktaw oraz stylowego steppera progów (bez białego spin-buttona)
assert.ok(htmlText.includes('color-scheme: dark;'), 'Brak color-scheme: dark; w :root');
assert.ok(htmlText.includes('color-scheme: light;'), 'Brak color-scheme: light; w :root[data-theme="light"]');
assert.ok(htmlText.includes('.fret-range-group {') && htmlText.includes('.fret-step-input::-webkit-inner-spin-button'),
  'Brak klas CSS steppera progów oraz ukrycia natywnych strzałek spin-button');
assert.ok(htmlText.includes('function stepFretRangeMask('), 'Brak funkcji stepFretRangeMask');

let rangeApplyCalls = 0;
const minInputMock = { value: '0' };
const maxInputMock = { value: '24' };
const octRangeSandbox = {
  state: {
    scaleOctaveHighlight: true,
    maxDisplayedFret: 24,
    rootPc: 4,
    scaleId: 'natural_minor'
  },
  t: (pl) => pl,
  escapeOctHtml: (s) => String(s),
  getActiveOctaveScaleContext: () => ({
    rootPc: 4,
    anchorPc: 4,
    labels: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
    scalePcsOrdered: [
      { pc: 4, noteName: 'E', intervalLabel: '1' },
      { pc: 7, noteName: 'G', intervalLabel: 'b3' }
    ]
  }),
  getActiveStringCount: () => 6,
  applyFretRangeMask: () => { rangeApplyCalls++; },
  document: {
    getElementById(id) {
      if (id === 'maskMinFret') return minInputMock;
      if (id === 'maskMaxFret') return maxInputMock;
      return null;
    }
  }
};
vm.createContext(octRangeSandbox);
vm.runInContext(
  [
    'buildOctaveHighlightControlsHtml',
    'buildFretRangeStepperHtml',
    'stepFretRangeMask'
  ].map(fn => extractFn(scriptBody, fn)).join('\n'),
  octRangeSandbox
);

const octCtrlHtml = octRangeSandbox.buildOctaveHighlightControlsHtml(false);
assert.ok(octCtrlHtml.includes('Oznacz oktawy'), 'Brak przycisku Oznacz oktawy');
assert.ok(octCtrlHtml.includes('Od: E (1)'), 'Brak selektora dźwięku granicznego oktaw');
assert.ok(octCtrlHtml.includes('width:auto;'), 'Selektor oktaw powinien mieć width:auto');
assert.equal(octCtrlHtml.includes('–'), false, 'Pasek pigułek zakresów oktaw (E2–D#3 itd.) powinien być usunięty');
assert.equal(octCtrlHtml.includes('border-radius:99px'), false, 'Zbędne kolorowe kropki zakresów oktaw powinny być usunięte');

const stepperHtml = octRangeSandbox.buildFretRangeStepperHtml('Aktywne progi:', 0, 24, 'Odmaskuj');
assert.ok(stepperHtml.includes('class="fret-range-group"') && stepperHtml.includes('class="fret-step-input"'));
octRangeSandbox.stepFretRangeMask('min', -1);
assert.equal(Number(minInputMock.value), 0);
assert.equal(rangeApplyCalls, 1);
octRangeSandbox.stepFretRangeMask('min', 5);
assert.equal(Number(minInputMock.value), 5);
assert.equal(Number(maxInputMock.value), 24);
octRangeSandbox.stepFretRangeMask('max', -22);
assert.equal(Number(maxInputMock.value), 2);
assert.equal(Number(minInputMock.value), 2, 'Gdy max zejdzie poniżej min, min powinno dopasować się do max');
octRangeSandbox.stepFretRangeMask('max', 30);
assert.equal(Number(maxInputMock.value), 24);
assert.equal(rangeApplyCalls, 4);
console.log('[OK] Test 6: Usunięty pasek pigułek oktaw oraz stylowy stepper progów (0..24)');
