import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const htmlPath = new URL('../app/ui/DesktopGuiHtml.h', import.meta.url);
const raw = fs.readFileSync(htmlPath, 'utf8');

// 1. Walidacja składni głównego bloku <script> w DesktopGuiHtml.h
const matches = [...raw.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.ok(matches.length > 0, 'Nie znaleziono głównego bloku <script> w DesktopGuiHtml.h');
const scriptSrc = matches[matches.length - 1][1];
new vm.Script(scriptSrc);
console.log('[OK] Fretboard String Toggle Test 1: Składnia JS DesktopGuiHtml.h poprawna');

// 2. Zduplikowane kontrolki wyłączania strun usunięte z prawego inspektora
for (const forbidden of [
  'buildDisabledStringsChipsHtml',
  'cc-str-mute-row',
  'cc-str-mute-btn',
  'WYŁĄCZ STRUNY (1 KLIK)',
  'Wyłącz struny (1 klik)'
]) {
  assert.equal(raw.includes(forbidden), false, `Nieoczekiwana pozostałość duplikatu: ${forbidden}`);
}
console.log('[OK] Fretboard String Toggle Test 2: Duplikaty wyłączania strun usunięte z inspektora');

// 3. Nowy panel przełączników strun po lewej stronie gryfu jest obecny
for (const required of [
  'fb-str-toggle',
  'fb-str-pill',
  'fb-str-reset-btn',
  '>STRUNY</text>',
  'function enableAllStrings()'
]) {
  assert.ok(raw.includes(required), `Brak wymaganego elementu nowego panelu strun: ${required}`);
}
console.log('[OK] Fretboard String Toggle Test 3: Nowy panel przełączników WŁ./WYŁ. na gryfie obecny');

// 4. Test logiki toggleDisabledString / enableAllStrings w izolowanym kontekście VM
function extractFunction(src, name) {
  const marker = `function ${name}(`;
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `Nie znaleziono funkcji ${name}`);
  const braceOpen = src.indexOf('{', start);
  let depth = 0;
  for (let i = braceOpen; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Niedomknięty blok funkcji ${name}`);
}

const toggleSrc = extractFunction(scriptSrc, 'toggleDisabledString');
const enableSrc = extractFunction(scriptSrc, 'enableAllStrings');

function makeCtx(stringCount) {
  const counters = { sync: 0, save: 0, toolbar: 0, draw: 0, render: 0 };
  const ctx = {
    state: {
      disabledStrings: [],
      chordMaskLeft: new Array(6).fill(5),
      chordMaskRight: new Array(6).fill(9),
      maskLeft: new Array(6).fill(3),
      maskRight: new Array(6).fill(12),
      selectedChordVoicingIdx: 2,
      detectSelectedVoicingIdx: 1
    },
    getActiveStringCount: () => stringCount,
    syncActiveSlotPositionFromMask: () => { counters.sync++; },
    syncActiveSectionFromState: () => {},
    saveSettings: () => { counters.save++; },
    renderFretboardToolbarForActiveTab: () => { counters.toolbar++; },
    drawFretboard: () => { counters.draw++; },
    renderStageAndInspector: () => { counters.render++; },
    counters
  };
  vm.createContext(ctx);
  vm.runInContext(`${toggleSrc}\n${enableSrc}`, ctx);
  return ctx;
}

// Gitara 6-strunowa
{
  const ctx = makeCtx(6);
  ctx.toggleDisabledString(0);
  ctx.toggleDisabledString(1);
  ctx.toggleDisabledString(2);
  ctx.toggleDisabledString(3);
  ctx.toggleDisabledString(4);
  assert.deepEqual([...ctx.state.disabledStrings], [0, 1, 2, 3, 4]);
  // Próba wyłączenia ostatniej aktywnej struny musi zostać zablokowana
  ctx.toggleDisabledString(5);
  assert.deepEqual([...ctx.state.disabledStrings], [0, 1, 2, 3, 4]);
  // Ponowne kliknięcie wyłączonej struny włącza ją z powrotem
  ctx.toggleDisabledString(1);
  assert.deepEqual([...ctx.state.disabledStrings], [0, 2, 3, 4]);
  // enableAllStrings czyści disabledStrings bez ruszania zakresu progów
  const saveBefore = ctx.counters.save;
  ctx.enableAllStrings();
  assert.deepEqual([...ctx.state.disabledStrings], []);
  assert.deepEqual([...ctx.state.chordMaskLeft], [5, 5, 5, 5, 5, 5]);
  assert.deepEqual([...ctx.state.chordMaskRight], [9, 9, 9, 9, 9, 9]);
  assert.deepEqual([...ctx.state.maskLeft], [3, 3, 3, 3, 3, 3]);
  assert.deepEqual([...ctx.state.maskRight], [12, 12, 12, 12, 12, 12]);
  assert.equal(ctx.counters.save, saveBefore + 1);
  // Kolejne enableAllStrings gdy puste jest no-op
  ctx.enableAllStrings();
  assert.equal(ctx.counters.save, saveBefore + 1);
}

// Bas 4-strunowy
{
  const ctx = makeCtx(4);
  ctx.toggleDisabledString(0);
  ctx.toggleDisabledString(1);
  ctx.toggleDisabledString(2);
  assert.deepEqual([...ctx.state.disabledStrings], [0, 1, 2]);
  ctx.toggleDisabledString(3); // ostatnia aktywna
  assert.deepEqual([...ctx.state.disabledStrings], [0, 1, 2]);
  ctx.toggleDisabledString(5); // poza zakresem 4-str.
  assert.deepEqual([...ctx.state.disabledStrings], [0, 1, 2]);
  ctx.enableAllStrings();
  assert.deepEqual([...ctx.state.disabledStrings], []);
}

console.log('[OK] Fretboard String Toggle Test 4: Logika toggleDisabledString i enableAllStrings (6-str. i bas 4-str.) poprawna');
