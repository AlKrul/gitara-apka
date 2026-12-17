import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const htmlPath = new URL('../app/ui/DesktopGuiHtml.h', import.meta.url);
const raw = fs.readFileSync(htmlPath, 'utf8');

// 1. Walidacja składni głównego skryptu w DesktopGuiHtml.h
{
  const matches = [...raw.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(matches.length > 0, 'Nie znaleziono głównego bloku <script> w DesktopGuiHtml.h');
  const scriptSrc = matches[matches.length - 1][1];
  new vm.Script(scriptSrc);
  console.log('[OK] Sweep Tree Test 1: Składnia JS DesktopGuiHtml.h poprawna');
}

// 2. Gryf pokazuje wyłącznie #1 (aktywny) + #2 (następny), bez nakładania wszystkich taktów naraz
{
  assert.equal(raw.includes('sweepMultiSeqSegs'), false, 'Nie należy rysować wielu taktów naraz na gryfie (sweepMultiSeqSegs)');
  assert.equal(raw.includes('showAllCompSeq'), false, 'Nie należy nakładać wszystkich ogniw kompozycji na gryfie');
  assert.ok(raw.includes('arpNextSegMap'), 'Powinno istnieć podświetlenie #2 (arpNextSegMap)');
  assert.ok(raw.includes('arpNextNodes'), 'Powinna istnieć trasa #2 (arpNextNodes)');
  assert.ok(raw.includes('1 · Aktywny'), 'Karty sekwencji powinny oznaczać kształt 1 · Aktywny');
  assert.ok(raw.includes('2 · Następny'), 'Karty sekwencji powinny oznaczać kolejny kształt 2 · Następny');
  console.log('[OK] Sweep Tree Test 2: Widok gryfu uproszczony do #1 (aktywny) + #2 (następny)');
}

// 3. Struktura drzewiasta, przeniesienie biblioteki i dwukierunkowy przepływ między modułami
{
  assert.ok(raw.includes('details.sweep-tree'), 'Brak stylów struktury drzewiastej details.sweep-tree');
  assert.ok(raw.includes('details.sweep-menu-wrap'), 'Brak menu rozwijanego details.sweep-menu-wrap');
  assert.ok(raw.includes('data-sweep-tree="picking"'), 'Brak gałęzi drzewa dla kostkowania, rytmu i strun');
  assert.ok(raw.includes('data-sweep-tree="scale"'), 'Brak gałęzi drzewa dla skali odniesienia i podpowiedzi');
  assert.ok(raw.includes('data-sweep-tree="diatonic"'), 'Brak zwijanej gałęzi akordów diatonicznych');
  assert.equal(raw.includes('data-sweep-tree="library"'), false, 'Zapisane układy Sweep przeniesiono do centralnej Biblioteki zamiast bloku w Sweep');
  assert.ok(raw.includes('data-sweep-menu="tempo"'), 'Brak zwijanego menu BPM / Auto-Tempo');
  assert.ok(raw.includes('data-sweep-menu="export"'), 'Brak zwijanego menu Eksport i Plik');
  assert.equal(raw.includes('Pozycje kształtu ('), false, 'Usunięto zduplikowaną sekcję Pozycje kształtu z centrum');
  assert.ok(raw.includes('hidePossibleInMain: true'), 'Blok możliwych arpeggiów powinien być ukryty w Poziomie 1 Sweep i przeniesiony do gałęzi Skala');

  // Kolejność zakładek Trening: Własne ćwiczenie przedostatnie, Biblioteka ostatnia
  const exIdx = raw.indexOf('data-training="exercise"');
  const wsIdx = raw.indexOf('data-training="workshop"');
  const earIdx = raw.indexOf('data-training="ear"');
  const chgIdx = raw.indexOf('data-training="changes"');
  assert.ok(earIdx > 0 && chgIdx > earIdx && exIdx > chgIdx && wsIdx > exIdx,
    'Własne ćwiczenie powinno być przedostatnią zakładką Treningu, a Biblioteka ostatnią');
  assert.ok(raw.includes('>Własne ćwiczenie</button>'), 'Zakładka exercise powinna mieć etykietę Własne ćwiczenie');
  assert.ok(raw.includes('>Biblioteka</button>'), 'Zakładka workshop powinna mieć etykietę Biblioteka');

  // Bezpośrednie handoffy: Sweep <-> Kompozytor <-> Studio TAB <-> Wizualizer 3D <-> Biblioteka
  for (const fnName of [
    'openTrainingLibraryFolder',
    'sendCurrentSweepToComposer',
    'insertCurrentSweepIntoStudioTab',
    'openCurrentSweepInVisualizer',
    'sendComposerProgressionToSweepPicking',
    'openSweepFromStudioTab',
    'sendStudioTabToComposer'
  ]) {
    assert.ok(raw.includes(fnName), `Brak funkcji handoff ${fnName}`);
  }
  console.log('[OK] Sweep Tree Test 3: Struktura drzewiasta, Biblioteka, Własne ćwiczenie i handoffy potwierdzone');
}
