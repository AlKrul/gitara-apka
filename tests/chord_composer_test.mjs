import assert from 'node:assert/strict';
import {
  analyzeFretZoneChordGuidance,
  annotateVoicingOctave,
  buildFallbackFretsForChord,
  chordToPitchClasses,
  compareChordQualitiesForSlot,
  computeTonicAnchorMidi,
  computeVoicingAvgFret,
  computeVoicingPitchProfile,
  findExactPitchVoicingPositions,
  formatChordSymbol,
  getRomanForChordInKey,
  getScaleDiatonicDegrees,
  identifyChordFromPitchClasses,
  inferKeyFromProgression,
  parseChordInput,
  parseProgressionText,
  pickClosestVoicingIndex,
  shiftChordVoicingByOctave,
  suggestAdvancedHarmony,
  suggestNextChords,
  suggestNextInScale,
  suggestProgressionTwists
} from '../web/js/chordComposer.js';

// Test 1: Parsowanie pojedynczych akordów (krzyżyki, bemole, polskie H, slash, rozszerzenia)
{
  const am = parseChordInput('Am');
  assert.equal(am.rootPc, 9);
  assert.equal(am.chordId, 'minor');
  assert.equal(am.symbol, 'Am');

  const gSharpMin = parseChordInput('G#m7');
  assert.equal(gSharpMin.rootPc, 8);
  assert.equal(gSharpMin.chordId, 'm7');
  assert.equal(gSharpMin.symbol, 'G#m7');

  const polishH = parseChordInput('Hm7');
  assert.equal(polishH.rootPc, 11);
  assert.equal(polishH.chordId, 'm7');
  assert.equal(polishH.symbol, 'Bm7');

  const slash = parseChordInput('C/E');
  assert.equal(slash.rootPc, 0);
  assert.equal(slash.chordId, 'major');
  assert.equal(slash.bassPc, 4);
  assert.equal(slash.symbol, 'C/E');

  const madd9 = parseChordInput('Em(add9)');
  assert.equal(madd9.rootPc, 4);
  assert.equal(madd9.chordId, 'madd9');

  const flat = parseChordInput('Bbmaj7', 1);
  assert.equal(flat.rootPc, 10);
  assert.equal(flat.chordId, 'maj7');
  assert.equal(flat.symbol, 'Bbmaj7');

  const no3a = parseChordInput('G#7(no3)');
  assert.equal(no3a.rootPc, 8);
  assert.equal(no3a.chordId, '7no3');
  assert.equal(no3a.symbol, 'G#7(no3)');

  const no3b = parseChordInput('G#7no3');
  assert.equal(no3b.rootPc, 8);
  assert.equal(no3b.chordId, '7no3');

  const majNo3 = parseChordInput('Emaj7(no3)');
  assert.equal(majNo3.rootPc, 4);
  assert.equal(majNo3.chordId, 'maj7no3');
  assert.equal(majNo3.symbol, 'Emaj7(no3)');
  assert.equal(parseChordInput('Emaj7no3').chordId, 'maj7no3');

  assert.equal(parseChordInput('xyz123'), null);
}
console.log('[OK] Test 1: parseChordInput (krzyżyki, bemole, H->B, slash, rozszerzenia)');

// Test 2: Parsowanie całych progresji tekstowych
{
  const p1 = parseProgressionText('Am | F -> C | G');
  assert.equal(p1.invalidTokens.length, 0);
  assert.deepEqual(p1.chords.map(c => c.symbol), ['Am', 'F', 'C', 'G']);

  const p2 = parseProgressionText('Dm7 - G7 - Cmaj7 - A-7');
  assert.equal(p2.invalidTokens.length, 0);
  assert.deepEqual(p2.chords.map(c => c.symbol), ['Dm7', 'G7', 'Cmaj7', 'Am7']);

  const p3 = parseProgressionText('Em foo C');
  assert.deepEqual(p3.chords.map(c => c.symbol), ['Em', 'C']);
  assert.deepEqual(p3.invalidTokens, ['foo']);
}
console.log('[OK] Test 2: parseProgressionText (separatory |, ->, -, nieznane tokeny)');

// Test 3: Identyfikacja akordu z klas wysokości + przewroty + podpowiedzi +1 dźwięk
{
  // G#m = [8, 11, 3]
  const gSharpM = identifyChordFromPitchClasses([8, 11, 3]);
  assert.ok(gSharpM.matches.length > 0);
  assert.equal(gSharpM.matches[0].symbol, 'G#m');
  assert.equal(gSharpM.matches[0].exact, true);

  // C/E = [0, 4, 7] z basem E (4)
  const cOverE = identifyChordFromPitchClasses([0, 4, 7], { bassPc: 4 });
  assert.equal(cOverE.matches[0].symbol, 'C/E');
  assert.equal(cOverE.matches[0].isInversion, true);

  // Power chord E5 = [4, 11] + podpowiedzi co powstanie po 1 dźwięku (np. E lub Em)
  const e5 = identifyChordFromPitchClasses([4, 11]);
  assert.equal(e5.matches[0].symbol, 'E5');
  assert.ok(e5.withAdded.some(x => x.symbol === 'E' || x.symbol === 'Em'));

  // Cadd9 = [0, 4, 7, 2]
  const cAdd9 = identifyChordFromPitchClasses([0, 2, 4, 7], { bassPc: 0 });
  assert.equal(cAdd9.matches[0].symbol, 'Cadd9');

  // Am7 = [9, 0, 4, 7] z basem A (9)
  const am7 = identifyChordFromPitchClasses([0, 4, 7, 9], { bassPc: 9 });
  assert.equal(am7.matches[0].symbol, 'Am7');

  // G#7(no3) = [8, 3, 6] (G#, D#, F#) z basem G# (8)
  const gs7No3 = identifyChordFromPitchClasses([8, 3, 6], { bassPc: 8, accMode: 0 });
  assert.equal(gs7No3.matches[0].chordId, '7no3');
  assert.equal(gs7No3.matches[0].symbol, 'G#7(no3)');
  assert.equal(gs7No3.matches[0].exact, true);

  // Emaj7(no3) = [4, 11, 3] (E, B, D#) z basem E (4)
  const eMaj7No3 = identifyChordFromPitchClasses([4, 11, 3], { bassPc: 4, accMode: 0 });
  assert.equal(eMaj7No3.matches[0].chordId, 'maj7no3');
  assert.equal(eMaj7No3.matches[0].symbol, 'Emaj7(no3)');
  assert.equal(eMaj7No3.matches[0].exact, true);
}
console.log('[OK] Test 3: identifyChordFromPitchClasses (trójdźwięki, przewroty, power chord, +1 dźwięk)');

// Test 4: Wnioskowanie tonacji i numeracja rzymska
{
  const keyMin = inferKeyFromProgression([
    { rootPc: 9, chordId: 'minor' },
    { rootPc: 5, chordId: 'major' },
    { rootPc: 0, chordId: 'major' },
    { rootPc: 7, chordId: 'major' }
  ]);
  assert.equal(keyMin.keyRootPc, 9);
  assert.equal(keyMin.isMinor, true);
  assert.equal(getRomanForChordInKey(5, 'major', 9, true), 'VI');

  const keyMaj = inferKeyFromProgression([
    { rootPc: 0, chordId: 'major' },
    { rootPc: 7, chordId: 'major' },
    { rootPc: 9, chordId: 'minor' },
    { rootPc: 5, chordId: 'major' }
  ]);
  assert.equal(keyMaj.keyRootPc, 0);
  assert.equal(keyMaj.isMinor, false);
  assert.equal(getRomanForChordInKey(9, 'minor', 0, false), 'vi');
}
console.log('[OK] Test 4: inferKeyFromProgression i getRomanForChordInKey');

// Test 5: Sugestie Kompozytora (Pewniaki, Kolor, Podrasowanie, Szablony)
{
  const sugg = suggestNextChords({
    progression: [{ rootPc: 4, chordId: 'minor' }], // Em
    activeSlotIdx: 0
  });
  assert.equal(sugg.keyInfo.keyRootPc, 4);
  assert.equal(sugg.keyInfo.isMinor, true);
  assert.ok(sugg.diatonic.length >= 5);
  assert.ok(sugg.color.length >= 4);
  assert.ok(sugg.enrichments.some(e => e.symbol === 'Em7'));
  assert.ok(sugg.starterTemplates.length >= 4);
  assert.ok(sugg.diatonic.every(d => d.feelPl && d.feelPl.length > 0 && Number.isFinite(d.sharedCount)));
  assert.equal(sugg.starterTemplates[0].chords[0].symbol, 'Em');
}
console.log('[OK] Test 5: suggestNextChords (pewniaki, kolor, warianty, szablony)');

// Test 6: Dobór najbliższego chwytu oraz fallback frets
{
  const voicings = [
    { frets: [0, 2, 2, 0, 0, 0], usesTapping: false, isSharp: false },   // avg ~ 2
    { frets: [7, 7, 9, 9, 8, 7], usesTapping: false, isSharp: false },   // avg ~ 7.8
    { frets: [12, 14, 14, 12, 12, 12], usesTapping: true, isSharp: true }
  ];
  assert.equal(computeVoicingAvgFret(voicings[0]), 2);
  assert.equal(pickClosestVoicingIndex(voicings, 8), 1);
  assert.equal(pickClosestVoicingIndex(voicings, 1), 0);
  assert.equal(pickClosestVoicingIndex(voicings, 13), 1); // omija tapping jeśli jest zwykły chwyt

  const fb = buildFallbackFretsForChord(9, 'minor');
  assert.equal(fb.frets.length, 6);
  assert.ok(fb.freqs.length >= 3);
  assert.deepEqual(chordToPitchClasses(0, 'major'), [0, 4, 7]);
  assert.equal(formatChordSymbol(8, 'minor'), 'G#m');
}
console.log('[OK] Test 6: pickClosestVoicingIndex, computeVoicingAvgFret i buildFallbackFretsForChord');

// Test 7: Budowniczy stopni 1-7 dla 7 skal (molowa naturalna, durowa, dorycka, harmoniczna, septymy)
{
  const gsMin = getScaleDiatonicDegrees(8, 'natural_minor');
  assert.deepEqual(gsMin.degrees.map(d => d.symbol), ['G#m', 'A#dim', 'B', 'C#m', 'D#m', 'E', 'F#']);
  assert.equal(gsMin.degrees[0].degree, 1);
  assert.equal(gsMin.degrees[6].degree, 7);

  const bMaj = getScaleDiatonicDegrees(11, 'major');
  assert.deepEqual(bMaj.degrees.map(d => d.symbol), ['B', 'C#m', 'D#m', 'E', 'F#', 'G#m', 'A#dim']);

  const aDor = getScaleDiatonicDegrees(9, 'dorian');
  assert.equal(aDor.degrees[3].symbol, 'D'); // IV w doryckiej jest durowe

  const eHarm7 = getScaleDiatonicDegrees(4, 'harmonic_minor', { sevenths: true });
  assert.equal(eHarm7.degrees[4].symbol, 'B7'); // V7 w molowej harmonicznej

  assert.equal(gsMin.scalePcs.length, 7);
}
console.log('[OK] Test 7: getScaleDiatonicDegrees (stopnie 1-7 dla 7 skal i septym)');

// Test 8: Wybór zwartego chwytu root-in-bass + ciągłość kształtu + suggestNextInScale + warianty 7(no3)/maj7(no3)
{
  const rankedList = [
    { frets: [-1, 7, 7, -1, 8, -1], rootInBass: false, skippedStrings: 1, usesTapping: false, isSharp: false },
    { frets: [-1, -1, 7, 9, 8, -1], rootInBass: true, skippedStrings: 0, usesTapping: false, isSharp: false }
  ];
  assert.equal(pickClosestVoicingIndex(rankedList, null), 1);

  const rankedListFlipped = [rankedList[1], rankedList[0]];
  assert.equal(pickClosestVoicingIndex(rankedListFlipped, null), 0);

  // Ciągłość kształtu: po G#7(no3) {-1,-1,7,9,8,-1} [0,2,1] wybiera pasujący kształt Emaj7(no3) {-1,8,10,9,-1,-1} [0,2,1] zamiast innego rozkładu na zbliżonych progach
  const prevGrip = { frets: [-1, -1, 7, 9, 8, -1], rootInBass: true, skippedStrings: 0 };
  const candidateEmaj7No3 = [
    { frets: [-1, 8, 9, 9, -1, -1], rootInBass: true, skippedStrings: 0, usesTapping: false, isSharp: false }, // inny kształt [0,1,1]
    { frets: [-1, 8, 10, 9, -1, -1], rootInBass: true, skippedStrings: 0, usesTapping: false, isSharp: false } // pasujący kształt [0,2,1]
  ];
  assert.equal(pickClosestVoicingIndex(candidateEmaj7No3, 8, prevGrip), 1);

  const recAuto = suggestNextInScale({
    baseChord: { rootPc: 8, chordId: '7no3', bassPc: null },
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'auto'
  });
  assert.equal(recAuto.baseDegree, 1);
  assert.equal(recAuto.resolvedStyle, 'no3');
  assert.equal(recAuto.recommendedNext.length, 4);
  assert.deepEqual(recAuto.recommendedNext.map(x => x.symbol), ['Emaj7(no3)', 'F#7(no3)', 'C#7(no3)', 'Bmaj7(no3)']);

  const recTriad = suggestNextInScale({
    baseChord: { rootPc: 8, chordId: '7no3', bassPc: null },
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad'
  });
  assert.deepEqual(recTriad.recommendedNext.map(x => x.symbol), ['E', 'F#', 'C#m', 'B']);

  const sugg7no3 = suggestNextChords({
    progression: [{ rootPc: 8, chordId: '7no3' }],
    activeSlotIdx: 0
  });
  assert.ok(sugg7no3.enrichments.some(e => e.chordId === 'm7' && e.symbol === 'G#m7'));
  assert.ok(sugg7no3.enrichments.some(e => e.chordId === 'maj7no3' && e.symbol === 'G#maj7(no3)'));
  assert.ok(sugg7no3.enrichments.some(e => e.chordId === 'minor' && e.symbol === 'G#m'));
}
console.log('[OK] Test 8: Ranking zwartych chwytów + ciągłość kształtu + suggestNextInScale + warianty 7(no3)/maj7(no3)');

// Test 9: Kontekstowy silnik progresji (1-6-3->5/7, 1-5-6->4, andaluzyjska 1-7-6->5, zmęczenie powtórzeniami, fraza 4-taktowa, skale modalne)
{
  // 1) G#m: 1-6-3 w stylu no3 -> w takcie 4 sugeruje świeże kadencje 7 (F#7(no3)), 5 (D#7(no3)) i 4 (C#7(no3)), nie powtarzając 6 ani 1 na podium
  const prog163No3 = [
    { rootPc: 8, chordId: '7no3', bassPc: null },    // 1: G#7(no3)
    { rootPc: 4, chordId: 'maj7no3', bassPc: null }, // 6: Emaj7(no3)
    { rootPc: 11, chordId: 'maj7no3', bassPc: null } // 3: Bmaj7(no3)
  ];
  const rec163No3 = suggestNextInScale({
    baseChord: prog163No3[2],
    progression: prog163No3,
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'auto'
  });
  assert.equal(rec163No3.barInPhrase, 4);
  assert.ok(rec163No3.phraseHintPl.includes('Takt 4/4'));
  const top4DegNo3 = rec163No3.recommendedNext.slice(0, 4).map(x => x.degree);
  assert.ok(top4DegNo3.includes(7), 'Brak stopnia 7 (F#) w top 4 po 1-6-3');
  assert.ok(top4DegNo3.includes(5), 'Brak stopnia 5 (D#) w top 4 po 1-6-3');
  assert.ok(top4DegNo3.includes(2), 'Brak stopnia 2 (A#) w top 4 po 1-6-3');
  assert.ok(top4DegNo3.includes(4), 'Brak stopnia 4 (C#) w top 4 po 1-6-3');
  assert.ok(rec163No3.recommendedNext.slice(0, 4).every(x => x.alreadyUsed === false));
  assert.ok(rec163No3.recommendedNext.slice(0, 4).every(x => x.isCadenceTurnaround && x.roleTagPl === 'Finał → 1'));
  const deg5No3 = rec163No3.recommendedNext.find(x => x.degree === 5);
  assert.equal(deg5No3.symbol, 'D#7(no3)');
  const deg7No3 = rec163No3.recommendedNext.find(x => x.degree === 7);
  assert.equal(deg7No3.symbol, 'F#7(no3)');

  // To samo dla trójdźwięków: G#m -> E -> B -> {F#, D#m, A#dim, C#m}
  const prog163Triad = [
    { rootPc: 8, chordId: 'minor' },
    { rootPc: 4, chordId: 'major' },
    { rootPc: 11, chordId: 'major' }
  ];
  const rec163Triad = suggestNextInScale({
    baseChord: prog163Triad[2],
    progression: prog163Triad,
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad'
  });
  const top4Triad = rec163Triad.recommendedNext.slice(0, 4).map(x => x.symbol);
  assert.ok(top4Triad.includes('F#'));
  assert.ok(top4Triad.includes('D#m'));
  assert.ok(top4Triad.includes('A#dim'));
  assert.ok(top4Triad.includes('C#m'));

  // 2) C dur: 1-5-6 -> #1 musi być IV (F)
  const prog156Maj = [
    { rootPc: 0, chordId: 'major' }, // C (I)
    { rootPc: 7, chordId: 'major' }, // G (V)
    { rootPc: 9, chordId: 'minor' }  // Am (vi)
  ];
  const rec156Maj = suggestNextInScale({
    baseChord: prog156Maj[2],
    progression: prog156Maj,
    activeSlotIdx: 2,
    keyRootPc: 0,
    scaleId: 'major',
    style: 'triad'
  });
  assert.equal(rec156Maj.recommendedNext[0].degree, 4);
  assert.equal(rec156Maj.recommendedNext[0].symbol, 'F');
  assert.equal(rec156Maj.recommendedNext[0].alreadyUsed, false);

  // 3) Am: 1-7-6 (kadencja andaluzyjska) -> #1 musi być v (Em)
  const progAndalusian = [
    { rootPc: 9, chordId: 'minor' }, // Am (i)
    { rootPc: 7, chordId: 'major' }, // G (VII)
    { rootPc: 5, chordId: 'major' }  // F (VI)
  ];
  const recAndalusian = suggestNextInScale({
    baseChord: progAndalusian[2],
    progression: progAndalusian,
    activeSlotIdx: 2,
    keyRootPc: 9,
    scaleId: 'natural_minor',
    style: 'triad'
  });
  assert.equal(recAndalusian.recommendedNext[0].degree, 5);
  assert.equal(recAndalusian.recommendedNext[0].symbol, 'Em');
  assert.equal(recAndalusian.recommendedNext[0].alreadyUsed, false);

  // 4) Zmęczenie powtórzeniami w takcie 3 ([G#m, E]): wszystkie top 4 muszą być świeże
  const prog16 = [
    { rootPc: 8, chordId: 'minor' },
    { rootPc: 4, chordId: 'major' }
  ];
  const rec16 = suggestNextInScale({
    baseChord: prog16[1],
    progression: prog16,
    activeSlotIdx: 1,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad'
  });
  assert.equal(rec16.barInPhrase, 3);
  assert.equal(rec16.usedDegreeCounts[1], 1);
  assert.ok(rec16.recommendedNext.every(x => x.alreadyUsed === false));
  assert.ok(!rec16.recommendedNext.some(x => x.degree === 1));

  // 5) Nowa fraza w takcie 5 po [G#m, E, B, D#m]: powrót na 1 jako #1 z czytelnym oznaczeniem użycia
  const prog1635 = [
    { rootPc: 8, chordId: 'minor' },
    { rootPc: 4, chordId: 'major' },
    { rootPc: 11, chordId: 'major' },
    { rootPc: 3, chordId: 'minor' }
  ];
  const recBar5 = suggestNextInScale({
    baseChord: prog1635[3],
    progression: prog1635,
    activeSlotIdx: 3,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad'
  });
  assert.equal(recBar5.barInPhrase, 1);
  assert.equal(recBar5.nextBarNumber, 5);
  assert.equal(recBar5.recommendedNext[0].degree, 1);
  assert.equal(recBar5.recommendedNext[0].symbol, 'G#m');
  assert.equal(recBar5.recommendedNext[0].alreadyUsed, true);
  assert.equal(recBar5.recommendedNext[0].roleTagPl, 'Powrót do 1');

  // 6) Skale modalne: E frygijska 1-7-6 -> bII (F), A dorycka 1-4 -> brak powtórzeń 1 i 4 w top 4
  const recPhryg = suggestNextInScale({
    baseChord: { rootPc: 0, chordId: 'major' },
    progression: [
      { rootPc: 4, chordId: 'minor' }, // Em (i)
      { rootPc: 2, chordId: 'minor' }, // Dm (vii)
      { rootPc: 0, chordId: 'major' }  // C (VI)
    ],
    activeSlotIdx: 2,
    keyRootPc: 4,
    scaleId: 'phrygian',
    style: 'triad'
  });
  assert.equal(recPhryg.recommendedNext[0].degree, 2);
  assert.equal(recPhryg.recommendedNext[0].symbol, 'F');

  const recDor = suggestNextInScale({
    baseChord: { rootPc: 2, chordId: 'major' },
    progression: [
      { rootPc: 9, chordId: 'minor' }, // Am (i)
      { rootPc: 2, chordId: 'major' }  // D (IV)
    ],
    activeSlotIdx: 1,
    keyRootPc: 9,
    scaleId: 'dorian',
    style: 'triad'
  });
  assert.ok(recDor.recommendedNext.every(x => x.alreadyUsed === false && x.degree !== 1 && x.degree !== 4));

  // 7) Precyzja pozycji #1 od lewej oraz wyeliminowanie dysonujących dim/m7b5 z podium
  // 1-6-4 w G# natural_minor (no3): #1 = 5 (D#7(no3)), #2 = 7 (F#7(no3)), #3 = 3 (Bmaj7(no3)), brak A#m7b5 w top 3
  const prog164 = [
    { rootPc: 8, chordId: '7no3', bassPc: null },    // 1: G#7(no3)
    { rootPc: 4, chordId: 'maj7no3', bassPc: null }, // 6: Emaj7(no3)
    { rootPc: 1, chordId: '7no3', bassPc: null }     // 4: C#7(no3)
  ];
  const rec164 = suggestNextInScale({
    baseChord: prog164[2],
    progression: prog164,
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'auto'
  });
  assert.deepEqual(rec164.recommendedNext.slice(0, 3).map(x => x.degree), [5, 7, 3]);
  assert.equal(rec164.recommendedNext[0].symbol, 'D#7(no3)');
  assert.equal(rec164.recommendedNext[1].symbol, 'F#7(no3)');
  assert.equal(rec164.recommendedNext[2].symbol, 'Bmaj7(no3)');
  assert.ok(!rec164.recommendedNext.slice(0, 3).some(x => x.chordId === 'm7b5'));

  // 1-4-6 w G#m (no3): #1 = 5 (D#7(no3))
  const rec146 = suggestNextInScale({
    baseChord: { rootPc: 4, chordId: 'maj7no3', bassPc: null },
    progression: [
      { rootPc: 8, chordId: '7no3', bassPc: null },
      { rootPc: 1, chordId: '7no3', bassPc: null },
      { rootPc: 4, chordId: 'maj7no3', bassPc: null }
    ],
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'auto'
  });
  assert.equal(rec146.recommendedNext[0].degree, 5);
  assert.equal(rec146.recommendedNext[0].symbol, 'D#7(no3)');

  // 1-5-6 w G#m (no3): #1 = 4 (C#7(no3))
  const rec156Min = suggestNextInScale({
    baseChord: { rootPc: 4, chordId: 'maj7no3', bassPc: null },
    progression: [
      { rootPc: 8, chordId: '7no3', bassPc: null },
      { rootPc: 3, chordId: '7no3', bassPc: null },
      { rootPc: 4, chordId: 'maj7no3', bassPc: null }
    ],
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'auto'
  });
  assert.equal(rec156Min.recommendedNext[0].degree, 4);
  assert.equal(rec156Min.recommendedNext[0].symbol, 'C#7(no3)');

  // 1-6 w G#m (takt 3, triad): #1 = 3 (B), #2 = 4 (C#m)
  const rec16Bar3 = suggestNextInScale({
    baseChord: { rootPc: 4, chordId: 'major' },
    progression: [
      { rootPc: 8, chordId: 'minor' },
      { rootPc: 4, chordId: 'major' }
    ],
    activeSlotIdx: 1,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad'
  });
  assert.equal(rec16Bar3.recommendedNext[0].degree, 3);
  assert.equal(rec16Bar3.recommendedNext[0].symbol, 'B');
  assert.equal(rec16Bar3.recommendedNext[1].degree, 4);
  assert.equal(rec16Bar3.recommendedNext[1].symbol, 'C#m');

  // 1-4 w G#m (takt 3, triad): #1 = 6 (E), #2 = 5 (D#m)
  const rec14Bar3 = suggestNextInScale({
    baseChord: { rootPc: 1, chordId: 'minor' },
    progression: [
      { rootPc: 8, chordId: 'minor' },
      { rootPc: 1, chordId: 'minor' }
    ],
    activeSlotIdx: 1,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad'
  });
  assert.equal(rec14Bar3.recommendedNext[0].degree, 6);
  assert.equal(rec14Bar3.recommendedNext[0].symbol, 'E');
  assert.equal(rec14Bar3.recommendedNext[1].degree, 5);
  assert.equal(rec14Bar3.recommendedNext[1].symbol, 'D#m');

  // 1-2 w C major ([C, Dm]): #1 = 5 (G), brak Bdim w top 3
  const rec12Maj = suggestNextInScale({
    baseChord: { rootPc: 2, chordId: 'minor' },
    progression: [
      { rootPc: 0, chordId: 'major' },
      { rootPc: 2, chordId: 'minor' }
    ],
    activeSlotIdx: 1,
    keyRootPc: 0,
    scaleId: 'major',
    style: 'triad'
  });
  assert.equal(rec12Maj.recommendedNext[0].degree, 5);
  assert.equal(rec12Maj.recommendedNext[0].symbol, 'G');
  assert.ok(!rec12Maj.recommendedNext.slice(0, 3).some(x => x.chordId === 'dim'));

  // 8) Świadome zakończenia na 1 (kadencje zamknięte) oraz turnaroundy z powtórzeniem dominanty z taktu 2
  // 1-4-5 w G#m (triad) i C dur (triad): stopień 1 wraca w top 2 jako 'Zakończenie → 1 · użyty'
  const rec145Min = suggestNextInScale({
    baseChord: { rootPc: 3, chordId: 'minor' },
    progression: [
      { rootPc: 8, chordId: 'minor' }, // G#m (i)
      { rootPc: 1, chordId: 'minor' }, // C#m (iv)
      { rootPc: 3, chordId: 'minor' }  // D#m (v)
    ],
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad'
  });
  const end145Min = rec145Min.recommendedNext.slice(0, 2).find(x => x.degree === 1);
  assert.ok(end145Min, 'Stopień 1 (G#m) powinien być w top 2 jako zamknięcie 1-4-5-1');
  assert.equal(end145Min.alreadyUsed, true);
  assert.equal(end145Min.isClosedEnding, true);
  assert.equal(end145Min.roleTagPl, 'Zakończenie → 1');

  const rec145Maj = suggestNextInScale({
    baseChord: { rootPc: 7, chordId: 'major' },
    progression: [
      { rootPc: 0, chordId: 'major' }, // C (I)
      { rootPc: 5, chordId: 'major' }, // F (IV)
      { rootPc: 7, chordId: 'major' }  // G (V)
    ],
    activeSlotIdx: 2,
    keyRootPc: 0,
    scaleId: 'major',
    style: 'triad'
  });
  const end145Maj = rec145Maj.recommendedNext.slice(0, 2).find(x => x.degree === 1);
  assert.ok(end145Maj, 'Stopień 1 (C) powinien być w top 2 jako zamknięcie 1-4-5-1');
  assert.equal(end145Maj.alreadyUsed, true);
  assert.equal(end145Maj.isClosedEnding, true);
  assert.equal(end145Maj.roleTagPl, 'Zakończenie → 1');

  // 1-6-7 w G#m (triad): stopień 1 wraca w top 2 z osobną cechą 'Zakończenie → 1'
  const rec167 = suggestNextInScale({
    baseChord: { rootPc: 6, chordId: 'major' },
    progression: [
      { rootPc: 8, chordId: 'minor' }, // G#m (i)
      { rootPc: 4, chordId: 'major' }, // E (VI)
      { rootPc: 6, chordId: 'major' }  // F# (VII)
    ],
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad'
  });
  const end167 = rec167.recommendedNext.slice(0, 2).find(x => x.degree === 1);
  assert.ok(end167, 'Stopień 1 (G#m) powinien być w top 2 po 1-6-7');
  assert.equal(end167.alreadyUsed, true);
  assert.equal(end167.roleTagPl, 'Zakończenie → 1');

  // 1-6-4 w G#m (no3): top 3 bez zmian [5, 7, 3], a #4 to zamknięcie plagalne na 1 z osobną cechą 'Zakończenie → 1'
  assert.deepEqual(rec164.recommendedNext.slice(0, 3).map(x => x.degree), [5, 7, 3]);
  assert.equal(rec164.recommendedNext[3].degree, 1);
  assert.equal(rec164.recommendedNext[3].symbol, 'G#7(no3)');
  assert.equal(rec164.recommendedNext[3].alreadyUsed, true);
  assert.equal(rec164.recommendedNext[3].isClosedEnding, true);
  assert.equal(rec164.recommendedNext[3].roleTagPl, 'Zakończenie → 1');

  // 1-7-6 w A moll (triad): #1 to Em (5), #2 to G (7, turnaround z taktu 2 -> osobna cecha 'Finał → 1' + alreadyUsed)
  assert.equal(recAndalusian.recommendedNext[1].degree, 7);
  assert.equal(recAndalusian.recommendedNext[1].symbol, 'G');
  assert.equal(recAndalusian.recommendedNext[1].alreadyUsed, true);
  assert.equal(recAndalusian.recommendedNext[1].roleTagPl, 'Finał → 1');

  // 1-6-3 w G#m (no3): stopień 2 wchodzi do top 4 jako 'Finał → 1'
  const rec163Deg2 = rec163No3.recommendedNext.slice(0, 4).find(x => x.degree === 2);
  assert.ok(rec163Deg2, 'Stopień 2 (A#m7b5) powinien być w top 4 po 1-6-3');
  assert.equal(rec163Deg2.roleTagPl, 'Finał → 1');
  assert.ok(rec163No3.recommendedNext.every(x => x.roleTagPl && x.roleTagPl !== 'Już użyty'));
}
console.log('[OK] Test 9: Kontekstowy silnik progresji (1-6-3->5/7, 1-6-4->5/7/3/1, 1-4-5->1, 1-5-6->4, andaluzyjska, skale modalne)');

// Test 10: Porównywarka odmian akordów (A/B + bas łamany) i silnik zaawansowanej harmonii (poza skalą)
{
  const cmp = compareChordQualitiesForSlot({
    rootPc: 9, // A
    currentChordId: 'minor',
    prevChord: { rootPc: 0, chordId: 'major' }, // C
    nextChord: { rootPc: 5, chordId: 'major' }, // F
    keyRootPc: 0,
    scaleId: 'major'
  });
  assert.equal(cmp.items.length, 31);
  const groups = new Set(cmp.items.map(i => i.group));
  assert.ok(groups.has('basic') && groups.has('seventh') && groups.has('extended') && groups.has('altered'));
  const amItem = cmp.items.find(i => i.chordId === 'minor');
  const am7Item = cmp.items.find(i => i.chordId === 'm7');
  const a7b9Item = cmp.items.find(i => i.chordId === '7b9');
  assert.equal(amItem.isDiatonic, true);
  assert.equal(am7Item.isDiatonic, true);
  assert.equal(a7b9Item.isDiatonic, false);
  assert.ok(a7b9Item.outsideCount > 0);
  const bassSymbols = cmp.slashBassOptions.map(b => b.fullSymbol);
  assert.ok(bassSymbols.includes('Am'));
  assert.ok(bassSymbols.includes('Am/C'));
  assert.ok(bassSymbols.includes('Am/E'));
  assert.ok(bassSymbols.includes('Am/G'));

  const advMaj = suggestAdvancedHarmony({
    baseChord: { rootPc: 0, chordId: 'major' },
    progression: [{ rootPc: 0, chordId: 'major' }],
    activeSlotIdx: 0,
    keyRootPc: 0,
    scaleId: 'major'
  });
  assert.ok(advMaj.secondaryDominants.length >= 3);
  assert.ok(advMaj.secondaryDominants.some(x => x.roman.includes('V7')));
  assert.ok(advMaj.modalInterchange.some(x => x.symbol === 'Fm' || x.symbol === 'Fm6'));
  assert.ok(advMaj.tritoneAndPassing.some(x => x.roman === 'subV9' || x.roman === '♯dim7'));
  assert.ok(advMaj.chromaticMediants.length >= 3);
  assert.equal(advMaj.complexTemplates.length, 4);

  const advMin = suggestAdvancedHarmony({
    baseChord: { rootPc: 9, chordId: 'minor' },
    progression: [{ rootPc: 9, chordId: 'minor' }],
    activeSlotIdx: 0,
    keyRootPc: 9,
    scaleId: 'natural_minor'
  });
  assert.ok(advMin.complexTemplates.some(t => t.namePl.includes('Line Cliché') && t.chords[0].symbol === 'Am'));
}
console.log('[OK] Test 10: Porównywarka odmian akordów (A/B + bas łamany) i silnik harmonii złożonej (V7/x, modal, tryton, medianty)');

// ---------------------------------------------------------------------------
// Test 11: Długość frazy (3/4/6/8 taktów), sustain 2t i analiza strefy gryfu
// ---------------------------------------------------------------------------
{
  const prog2 = [
    { rootPc: 9, qualityId: 'minor', bars: 1 },
    { rootPc: 5, qualityId: 'major', bars: 1 }
  ];
  const res3 = suggestNextInScale({
    baseChord: prog2[1],
    progression: prog2,
    activeSlotIdx: 1,
    keyRootPc: 9,
    scaleId: 'minor',
    sevenths: false,
    style: 'triad',
    phraseLength: 3,
    accMode: 'sharp'
  });
  assert.equal(res3.phraseLength, 3);
  assert.equal(res3.totalBars, 2);
  assert.equal(res3.barInPhrase, 3);
  assert.ok(String(res3.phraseHintPl || '').includes('Takt 3/3'));
  assert.ok(Array.isArray(res3.recommendedNext) && res3.recommendedNext.length > 0);

  const progSustain = [
    { rootPc: 9, qualityId: 'minor', bars: 1 },
    { rootPc: 5, qualityId: 'major', bars: 1 },
    { rootPc: 4, qualityId: 'minor', bars: 2 }
  ];
  const resSustain = suggestNextInScale({
    baseChord: progSustain[2],
    progression: progSustain,
    activeSlotIdx: 2,
    keyRootPc: 9,
    scaleId: 'minor',
    sevenths: false,
    style: 'triad',
    phraseLength: 4,
    accMode: 'sharp'
  });
  assert.equal(resSustain.totalBars, 4);
  assert.equal(resSustain.barInPhrase, 1);

  const openMidis = [40, 45, 50, 55, 59, 64];
  const upperZone = analyzeFretZoneChordGuidance({
    minFret: 7,
    maxFret: 12,
    disabledStrings: [0, 1],
    openMidis,
    keyRootPc: 9,
    scaleId: 'minor'
  });
  assert.equal(upperZone.activeStringCount, 4);
  assert.equal(upperZone.diatonicRootPcs.length, 7);
  assert.ok(upperZone.diatonicRootPcs.includes(9));
  assert.ok(
    upperZone.recommendedQualityIds.includes('7no3') ||
    upperZone.recommendedQualityIds.includes('add9') ||
    upperZone.recommendedQualityIds.includes('m7'),
    'Górne struny na progach 7-12 powinny sugerować 7no3/add9/m7'
  );

  const openZone = analyzeFretZoneChordGuidance({
    minFret: 0,
    maxFret: 4,
    disabledStrings: [],
    openMidis,
    keyRootPc: 9,
    scaleId: 'minor'
  });
  assert.ok(
    openZone.recommendedQualityIds.includes('major') ||
    openZone.recommendedQualityIds.includes('sus2') ||
    openZone.recommendedQualityIds.includes('5'),
    'Otwarta pozycja 0-4 powinna sugerować major/sus2/5'
  );

  const lowZone = analyzeFretZoneChordGuidance({
    minFret: 0,
    maxFret: 5,
    disabledStrings: [3, 4, 5],
    openMidis,
    keyRootPc: 9,
    scaleId: 'minor'
  });
  assert.equal(lowZone.activeStringCount, 3);
  assert.ok(
    lowZone.recommendedQualityIds.includes('5') ||
    lowZone.recommendedQualityIds.includes('7no3'),
    'Basowe struny powinny preferować power chordy 5 lub 7no3'
  );
}
console.log('[OK] Test 11: Długość frazy, sustain 2t i analiza strefy gryfu (struny/progi)');

// ---------------------------------------------------------------------------
// Test 12: Rozróżnienie strefy 7–12 vs 0–24 (pełny gryf) + maskowanie strun
// ---------------------------------------------------------------------------
{
  const openMidis = [40, 45, 50, 55, 59, 64];
  const zone7_12 = analyzeFretZoneChordGuidance({
    minFret: 7,
    maxFret: 12,
    disabledStrings: [],
    openMidis,
    keyRootPc: 8,
    scaleId: 'natural_minor'
  });
  const zoneFull = analyzeFretZoneChordGuidance({
    minFret: 0,
    maxFret: 24,
    disabledStrings: [],
    openMidis,
    keyRootPc: 8,
    scaleId: 'natural_minor'
  });
  assert.notEqual(zone7_12.zoneTitlePl, zoneFull.zoneTitlePl, 'Strefa 7–12 musi zwracać inną wskazówkę niż pełny gryf 0–24');
  assert.ok(!zone7_12.zoneTitlePl.includes('Pełny gryf'), 'Dla progów 7–12 nie wolno pokazywać "Pełny gryf"');
  assert.ok(zoneFull.zoneTitlePl.includes('Pełny gryf'), 'Dla 0–24 oczekiwany jest "Pełny gryf"');

  const zoneNoBass = analyzeFretZoneChordGuidance({
    minFret: 7,
    maxFret: 12,
    disabledStrings: [0, 1],
    openMidis,
    keyRootPc: 8,
    scaleId: 'natural_minor'
  });
  assert.equal(zoneNoBass.activeStringCount, 4);
  assert.notEqual(zoneNoBass.zoneTitlePl, zoneFull.zoneTitlePl);
}
console.log('[OK] Test 12: Strefa progów 7–12 vs pełny gryf 0–24 oraz wyłączone struny');

// ---------------------------------------------------------------------------
// Test 13: Kadencja ii° (A#dim) po G#5->E5->B5 + kotwica toniki i dobór oktawy
// ---------------------------------------------------------------------------
{
  const progPower = [
    { rootPc: 8, chordId: '5' }, // G#5 (i5)
    { rootPc: 4, chordId: '5' }, // E5 (VI5)
    { rootPc: 11, chordId: '5' } // B5 (III5)
  ];
  const resPower = suggestNextInScale({
    baseChord: progPower[2],
    progression: progPower,
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'power',
    phraseLength: 4,
    accMode: 0
  });
  const top4Degs = resPower.recommendedNext.slice(0, 4).map(x => x.degree);
  assert.ok(top4Degs.includes(7) && top4Degs.includes(5) && top4Degs.includes(2), `Top 4 powinno zawierać 7, 5 i 2 (A#dim), otrzymano: ${top4Degs.join(',')}`);
  const iiCad = resPower.recommendedNext.find(x => x.degree === 2);
  assert.equal(iiCad.symbol, 'A#5(b5)');
  assert.equal(iiCad.chordId, '5b5');
  assert.equal(iiCad.isCadenceTurnaround, true);
  assert.equal(iiCad.roleTagPl, 'Finał → 1');
  const parsed5b5 = parseChordInput('A#5(b5)');
  assert.equal(parsed5b5?.chordId, '5b5');
  assert.equal(parsed5b5?.rootPc, 10);

  const ebOpenMidis = [39, 44, 49, 54, 58, 63]; // Eb Standard: D#2, G#2, C#3, F#3, A#3, D#4
  const anchorRes = computeTonicAnchorMidi({
    progression: progPower,
    voicingsBySlot: [{ frets: [-1, -1, 6, 8, 9, -1] }], // G#3 = midi 55
    keyRootPc: 8,
    openMidis: ebOpenMidis,
    accMode: 0
  });
  assert.equal(anchorRes.tonicMidi, 55);
  assert.equal(anchorRes.tonicOctave, 3);
  assert.equal(anchorRes.tonicNoteLabel, 'G#3');

  // Test wyboru oktawy: ten sam próg (~8-9), ale 3 różne rejestry B5 (niski bas ~47, środek ~59, wysoki ~71)
  const b5Prev = { frets: [0, 2, 2, -1, -1, -1] }; // E2 (39) -> średnie MIDI ~44 (Okt. 2)
  const b5Candidates = [
    { frets: [-1, -1, -1, 5, 7, 7], rootInBass: true, skippedStrings: 0, isSharp: false, usesTapping: false }, // wysokie struny G#, B, E4 -> śr. MIDI ~65
    { frets: [8, 10, 10, -1, -1, -1], rootInBass: true, skippedStrings: 0, isSharp: false, usesTapping: false }, // niskie struny B2/F#3/B3 -> śr. MIDI ~51
    { frets: [-1, -1, 10, 12, 12, -1], rootInBass: true, skippedStrings: 0, isSharp: false, usesTapping: false } // średnie struny B3 -> śr. MIDI ~65
  ];
  const profLow = computeVoicingPitchProfile(b5Candidates[1], ebOpenMidis);
  const profHigh = computeVoicingPitchProfile(b5Candidates[0], ebOpenMidis);
  assert.ok(profLow.avgMidi < profHigh.avgMidi);

  const idxNear = pickClosestVoicingIndex(b5Candidates, 8.5, b5Prev, { openMidis: ebOpenMidis, octaveMode: 'near' });
  assert.equal(idxNear, 1, 'Tryb "near" powinien wybrać B5 w niskim rejestrze blisko poprzedniego akordu, zamiast skakać o oktawę w górę');

  const b5MidPrev = { frets: [8, 10, 10, -1, -1, -1] };
  const idxUp = pickClosestVoicingIndex(b5Candidates, 8.5, b5MidPrev, { openMidis: ebOpenMidis, octaveMode: 'up' });
  assert.notEqual(idxUp, 1, 'Tryb "up" powinien przeskoczyć do wyższej oktawy');

  const idxDown = pickClosestVoicingIndex(b5Candidates, 8.5, b5Candidates[0], { openMidis: ebOpenMidis, octaveMode: 'down' });
  assert.equal(idxDown, 1, 'Tryb "down" powinien zejść do niższej oktawy');

  const annLow = annotateVoicingOctave(b5Candidates[1], { openMidis: ebOpenMidis, tonicAnchorMidi: 44 }); // G#2=44, B2=47
  assert.ok(annLow.badgePl.includes('= tonika'), `Oczekiwano "= tonika", otrzymano: ${annLow.badgePl}`);
}
console.log('[OK] Test 13: Kadencja ii° (A#dim) po G#5→E5→B5 oraz kotwica toniki i wybór oktawy');

// ---------------------------------------------------------------------------
// Test 14: Wybór kierunku progresji (directionMode: 'auto' | 'sustain' | 'resolve')
// ---------------------------------------------------------------------------
{
  const prog163Power = [
    { rootPc: 8, chordId: '5' }, // G#5 (i5)
    { rootPc: 4, chordId: '5' }, // E5 (VI5)
    { rootPc: 11, chordId: '5' } // B5 (III5)
  ];
  const res163Sustain = suggestNextInScale({
    baseChord: prog163Power[2],
    progression: prog163Power,
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'power',
    phraseLength: 4,
    directionMode: 'sustain',
    accMode: 0
  });
  assert.equal(res163Sustain.directionMode, 'sustain');
  const sus163Degs = res163Sustain.recommendedNext.map(x => x.degree);
  assert.ok(!sus163Degs.includes(1), `sustain po 1-6-3 nie może zamykać na 1: ${sus163Degs.join(',')}`);
  assert.ok(!sus163Degs.includes(2), `sustain po 1-6-3 nie powinien dawać dim (A#dim): ${sus163Degs.join(',')}`);
  assert.ok(sus163Degs.slice(0, 2).includes(4), `sustain po 1-6-3 powinien wysoko dać IV (C#5): ${sus163Degs.join(',')}`);
  assert.ok(res163Sustain.phraseHintPl.includes('Podtrzymanie nastroju'));
  assert.ok(res163Sustain.recommendedNext.every(x => x.roleTagPl && x.roleTagPl !== 'Już użyty'));
  assert.ok(res163Sustain.colorNext.some(c => c.roman === 'VImaj7'), 'colorNext w sustain molowym powinien zawierać VImaj7');

  const res163Resolve = suggestNextInScale({
    baseChord: prog163Power[2],
    progression: prog163Power,
    activeSlotIdx: 2,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'power',
    phraseLength: 4,
    directionMode: 'resolve',
    accMode: 0
  });
  assert.equal(res163Resolve.directionMode, 'resolve');
  const res163Degs = res163Resolve.recommendedNext.map(x => x.degree);
  assert.ok(res163Degs.includes(1), `resolve po 1-6-3 powinien zawierać 1 (G#5): ${res163Degs.join(',')}`);
  assert.equal(res163Resolve.recommendedNext.find(x => x.degree === 1).isClosedEnding, true);
  assert.equal(res163Resolve.recommendedNext.find(x => x.degree === 1).roleTagPl, 'Zakończenie → 1');
  assert.ok(res163Degs.includes(7) && res163Degs.includes(5), 'resolve po 1-6-3 powinien mieć F#5 i D#5');
  assert.equal(res163Resolve.recommendedNext.find(x => x.degree === 7).roleTagPl, 'Finał → 1');
  assert.equal(res163Resolve.recommendedNext.find(x => x.degree === 5).roleTagPl, 'Finał → 1');
  if (res163Degs.includes(2)) {
    assert.equal(res163Resolve.recommendedNext.find(x => x.degree === 2).roleTagPl, 'Kadencja → 1');
  }
  assert.ok(res163Resolve.phraseHintPl.includes('Zakończenie progresji'));
  assert.ok(res163Resolve.colorNext.some(c => c.roman === 'V7') && res163Resolve.colorNext.some(c => c.roman === 'I (Pikard.)'));

  // 2) C -> F -> G (1-4-5 w C dur): sustain = Am (#1 zwodniczy zwrot), resolve = C (#1 zakończenie)
  const prog145C = [
    { rootPc: 0, chordId: 'major' },
    { rootPc: 5, chordId: 'major' },
    { rootPc: 7, chordId: 'major' }
  ];
  const res145Sustain = suggestNextInScale({
    baseChord: prog145C[2],
    progression: prog145C,
    activeSlotIdx: 2,
    keyRootPc: 0,
    scaleId: 'major',
    style: 'triad',
    phraseLength: 4,
    directionMode: 'sustain',
    accMode: 0
  });
  assert.equal(res145Sustain.recommendedNext[0].degree, 6, 'C→F→G w sustain powinno promować #1 Am (VI zwodnicze)');
  assert.equal(res145Sustain.recommendedNext[0].roleTagPl, 'Zwodniczy zwrot');
  assert.ok(!res145Sustain.recommendedNext.some(x => x.degree === 1), 'sustain po 1-4-5 nie powinien umieszczać C (1) w top 4');

  const res145Resolve = suggestNextInScale({
    baseChord: prog145C[2],
    progression: prog145C,
    activeSlotIdx: 2,
    keyRootPc: 0,
    scaleId: 'major',
    style: 'triad',
    phraseLength: 4,
    directionMode: 'resolve',
    accMode: 0
  });
  assert.equal(res145Resolve.recommendedNext[0].degree, 1, 'C→F→G w resolve musi mieć #1 C (I)');
  assert.equal(res145Resolve.recommendedNext[0].roleTagPl, 'Zakończenie → 1');

  // 3) G#m -> E (1-6 w G#m, takt 3/4): sustain bez 1, resolve daje 1 + kadencje 7 i 5
  const prog16Min = [
    { rootPc: 8, chordId: 'minor' },
    { rootPc: 4, chordId: 'major' }
  ];
  const res16Sustain = suggestNextInScale({
    baseChord: prog16Min[1],
    progression: prog16Min,
    activeSlotIdx: 1,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad',
    phraseLength: 4,
    directionMode: 'sustain',
    accMode: 0
  });
  const s16Degs = res16Sustain.recommendedNext.map(x => x.degree);
  assert.ok(!s16Degs.includes(1), 'sustain po 1-6 nie powinien dawać G#m (1)');
  assert.ok(s16Degs.slice(0, 2).includes(3) || s16Degs.slice(0, 2).includes(4), `sustain po 1-6 powinien prowadzić przez B(3)/C#m(4): ${s16Degs.join(',')}`);

  const res16Resolve = suggestNextInScale({
    baseChord: prog16Min[1],
    progression: prog16Min,
    activeSlotIdx: 1,
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'triad',
    phraseLength: 4,
    directionMode: 'resolve',
    accMode: 0
  });
  const r16Degs = res16Resolve.recommendedNext.map(x => x.degree);
  assert.ok(r16Degs.includes(1) && r16Degs.includes(7) && r16Degs.includes(5), `resolve po 1-6 powinien zawierać 1, 7 i 5: ${r16Degs.join(',')}`);
  assert.equal(res16Resolve.recommendedNext.find(x => x.degree === 1).roleTagPl, 'Zakończenie → 1');
}
console.log('[OK] Test 14: Wybór kierunku progresji (auto | sustain | resolve)');

// ---------------------------------------------------------------------------
// Test 15: Swoboda skali (practical vs strict) i suggestProgressionTwists
// ---------------------------------------------------------------------------
{
  const degStrict = getScaleDiatonicDegrees(8, 'natural_minor', { style: 'power', scaleFreedom: 'strict' });
  const degPract = getScaleDiatonicDegrees(8, 'natural_minor', { style: 'power', scaleFreedom: 'practical' });
  const iiStrict = degStrict.degrees.find(d => d.degree === 2);
  const iiPract = degPract.degrees.find(d => d.degree === 2);
  assert.equal(iiStrict.symbol, 'A#5(b5)');
  assert.equal(iiStrict.chordId, '5b5');
  assert.equal(iiStrict.isOutsideScale, false);
  assert.equal(iiPract.symbol, 'A#5');
  assert.equal(iiPract.chordId, '5');
  assert.equal(iiPract.isOutsideScale, true);
  assert.deepEqual(iiPract.outsideNotes, ['F']);

  const prog163Power = [
    { rootPc: 8, chordId: '5' },
    { rootPc: 4, chordId: '5' },
    { rootPc: 11, chordId: '5' }
  ];
  for (const dir of ['auto', 'sustain', 'resolve']) {
    const rec = suggestNextInScale({
      baseChord: prog163Power[2],
      progression: prog163Power,
      activeSlotIdx: 2,
      keyRootPc: 8,
      scaleId: 'natural_minor',
      style: 'power',
      phraseLength: 4,
      directionMode: dir,
      scaleFreedom: 'practical',
      accMode: 0
    });
    assert.equal(rec.scaleFreedom, 'practical');
    const aSharp5 = rec.recommendedNext.find(x => x.rootPc === 10 && x.chordId === '5');
    assert.ok(aSharp5, `A#5 powinien być w top 4 dla trybu practical + ${dir}, otrzymano: ${rec.recommendedNext.map(x => x.symbol).join(', ')}`);
    assert.equal(aSharp5.symbol, 'A#5');
    assert.equal(aSharp5.isOutsideScale, true);
    assert.deepEqual(aSharp5.outsideNotes, ['F']);
  }

  // Triad w trybie practical: balans co najmniej 2 diatoniczne i co najmniej 1 spoza skali
  const prog163Triad = [
    { rootPc: 8, chordId: 'minor' },
    { rootPc: 4, chordId: 'major' },
    { rootPc: 11, chordId: 'major' }
  ];
  for (const dir of ['sustain', 'resolve']) {
    const recTri = suggestNextInScale({
      baseChord: prog163Triad[2],
      progression: prog163Triad,
      activeSlotIdx: 2,
      keyRootPc: 8,
      scaleId: 'natural_minor',
      style: 'triad',
      phraseLength: 4,
      directionMode: dir,
      scaleFreedom: 'practical',
      accMode: 0
    });
    const diaCount = recTri.recommendedNext.filter(x => !x.isOutsideScale).length;
    const outCount = recTri.recommendedNext.filter(x => x.isOutsideScale).length;
    assert.ok(diaCount >= 2, `Powinny być co najmniej 2 akordy diatoniczne w triad/${dir}, otrzymano ${diaCount}`);
    assert.ok(outCount >= 1 && outCount <= 2, `Powinny być 1–2 akordy spoza skali w triad/${dir}, otrzymano ${outCount}`);
  }

  const twistsMin = suggestProgressionTwists({
    progression: [
      { rootPc: 8, chordId: '5' },
      { rootPc: 4, chordId: '5' },
      { rootPc: 11, chordId: '5' },
      { rootPc: 6, chordId: '5' }
    ],
    keyRootPc: 8,
    scaleId: 'natural_minor',
    style: 'power'
  });
  assert.ok(twistsMin.length >= 3 && twistsMin.length <= 4);
  assert.ok(twistsMin.every(t => t.symbol && t.labelPl && Array.isArray(t.outsideNotes)));
  assert.ok(twistsMin.some(t => t.symbol === 'A#5' && t.outsideNotes.includes('F')));

  const twistsMaj = suggestProgressionTwists({
    progression: [
      { rootPc: 0, chordId: 'major' },
      { rootPc: 7, chordId: 'major' },
      { rootPc: 9, chordId: 'minor' },
      { rootPc: 5, chordId: 'major' }
    ],
    keyRootPc: 0,
    scaleId: 'major',
    style: 'triad'
  });
  assert.ok(twistsMaj.length >= 3 && twistsMaj.length <= 4);
  assert.ok(twistsMaj.some(t => t.symbol === 'Fm' && t.isOutsideScale));
}
console.log('[OK] Test 15: Swoboda skali (practical vs strict) i suggestProgressionTwists');

// ---------------------------------------------------------------------------
// Test 16: Regresje UX Kompozytora (Escape/Enter, własny chwyt, Kierunek, Ściśle, kopiowanie, maskotka AI, płynny playback)
// ---------------------------------------------------------------------------
{
  const fs = await import('node:fs');
  const htmlSrc = fs.readFileSync(new URL('../app/ui/DesktopGuiHtml.h', import.meta.url), 'utf8');
  assert.ok(htmlSrc.includes('function cancelComposerCustomEditor()'), 'Brak cancelComposerCustomEditor()');
  assert.ok(htmlSrc.includes("e.key === 'Escape' && state.mainView === 'practice' && state.subtab === 'chord' && state.chordViewMode === 'composer'"), 'Brak obsługi Escape w Kompozytorze');
  assert.ok(htmlSrc.includes('function hasActiveTextSelection()'), 'Brak ochrony przed kliknięciem przy zaznaczaniu tekstu');
  assert.ok(htmlSrc.includes('.cc-copyable') && htmlSrc.includes('user-select: text;'), 'Brak user-select: text dla nazw akordów');
  assert.ok(htmlSrc.includes('if (customSlotV) {'), 'Brak bloku customSlotV');
  const customSlotStart = htmlSrc.indexOf('if (customSlotV) {');
  const customSlotSlice = htmlSrc.slice(customSlotStart, customSlotStart + 500);
  assert.ok(customSlotSlice.includes('forcedSavedIdx = dupIdx;'), 'customSlotV musi ustawiać forcedSavedIdx = dupIdx, aby nie przestawiać zapisanego chwytu');
  assert.ok(!htmlSrc.includes('Praktycznie +kolor'), 'Przełącznik Praktycznie +kolor powinien zostać usunięty z UI');
  assert.ok(!htmlSrc.includes("setComposerDirectionMode('auto')"), 'Przycisk Auto w Kierunku powinien zostać usunięty z UI');
  assert.ok(htmlSrc.includes('Rozwijaj dalej'), 'Brak intuicyjnego przycisku Rozwijaj dalej');
  assert.ok(htmlSrc.includes("chordComposerScaleFreedom: 'strict'"), 'Domyślny tryb skali musi być strict');
  assert.ok(!htmlSrc.includes('id="navAiLabBtn"'), 'Osobna zakładka navAiLabBtn powinna być usunięta z lewego menu');
  assert.ok(!htmlSrc.includes('id="aiAgentDrawer"'), 'Osobny panel #aiAgentDrawer powinien zostać usunięty');
  assert.ok(!htmlSrc.includes('ai-inspector-mode'), 'AI nie powinien zastępować całej zakładki bocznej (brak klasy ai-inspector-mode)');
  assert.ok(
    htmlSrc.includes('composerAiInspectorHost') &&
    htmlSrc.includes('composerMascotRail'),
    'Asystent AI i maskotka powinny być osadzone w dolnym polu #rightInspector Kompozytora'
  );
  const aiLabSrc = fs.readFileSync(new URL('../web/js/ai/aiLabView.js', import.meta.url), 'utf8');
  assert.ok(!aiLabSrc.includes('Dokończ frazę') && !aiLabSrc.includes('QUICK_PROMPTS'), 'Usunięto zbędne przyciski szybkich promptów z okna czatu AI');
  assert.ok(aiLabSrc.includes('data-ailab-action="close-drawer"'), 'Okno czatu AI musi mieć przycisk zamykania close-drawer');
  assert.ok(!htmlSrc.includes('PASUJĄCE NASTĘPNE PO'), 'Zakładka 1 nie powinna dublować pasa PASUJĄCE NASTĘPNE PO');
  assert.ok(!htmlSrc.includes('PODRASUJ BIEŻĄCY AKORD'), 'Zakładka 1 nie powinna dublować bloku PODRASUJ BIEŻĄCY AKORD');
  assert.ok(htmlSrc.includes('function cycleComposerExactPosition('), 'Brak przełącznika identycznej pozycji akordu');
  assert.ok(htmlSrc.includes('function shiftComposerChordOctave('), 'Brak prawdziwego przesuwania akordu o ±1 oktawę');
  assert.ok(htmlSrc.includes('function updateComposerCustomBarInPlace()'), 'Brak błyskawicznej aktualizacji paska własnego akordu bez przeładowania sceny');
  assert.ok(htmlSrc.includes('function onComposerSlotClick(e, idx)'), 'Brak multi-selectu Ctrl+Click na kafelkach progresji');
  assert.ok(htmlSrc.includes("window.addEventListener('paste'"), 'Brak obsługi Ctrl+V (paste) w Kompozytorze');
  assert.ok(htmlSrc.includes('audioCtx.currentTime + LOOKAHEAD_SEC'), 'Playback Kompozytora musi używać zegara AudioContext');
  assert.ok(htmlSrc.includes('Odtwórz akordy'), 'Przycisk odtwarzania w Kompozytorze powinien mieć etykietę „Odtwórz akordy”');
  assert.ok(htmlSrc.includes('const durSec = (60 / bpm) * slotBars;'), 'Playback Kompozytora powinien grać 4× szybciej (1 ćwierćnuta na klocek)');
  assert.ok(htmlSrc.includes('const playStartSec = audioCtx.currentTime + 0.03;'), 'Playback Kompozytora powinien mierzyć czas startu po await renderStageAndInspector()');
  const mascotUrl = new URL('../web/js/ai/aiMascotBuddy.js', import.meta.url);
  assert.ok(fs.existsSync(mascotUrl), 'Brak pliku maskotki web/js/ai/aiMascotBuddy.js');
  const mascotSrc = fs.readFileSync(mascotUrl, 'utf8');
  assert.ok(mascotSrc.includes('.ai-buddy-rail'), 'Maskotka powinna używać lokalnego toru .ai-buddy-rail');
  assert.ok(mascotSrc.includes('isVisible'), 'Maskotka powinna respektować predykat widoczności isVisible');
  assert.ok(!mascotSrc.includes('position: fixed'), 'Maskotka nie powinna używać globalnego position: fixed');
}
console.log('[OK] Test 16: Regresje UX Kompozytora (Escape/Enter, własny chwyt, Kierunek, Ściśle, kopiowanie, maskotka AI, płynny playback)');

// ---------------------------------------------------------------------------
// Test 17: Identyczne brzmienie w innej pozycji oraz prawdziwa transpozycja ±1 oktawa
// ---------------------------------------------------------------------------
{
  const ebOpen = [39, 44, 49, 54, 58, 63]; // Eb Standard
  // G#7(no3): str. 4 (D#2+1=pr.6? nie: 49+7=56 G#3), str. 3 (54+9=63 D#4), str. 2 (58+8=66 F#4)
  const gSharp7No3 = [-1, -1, 7, 9, 8, -1];
  const origMidis = gSharp7No3.map((f, s) => (f >= 0 ? ebOpen[s] + f : null)).filter(v => v !== null).sort((a, b) => a - b);

  const exactList = findExactPitchVoicingPositions(gSharp7No3, ebOpen, { maxFret: 24 });
  assert.ok(exactList.length >= 2, `G#7(no3) powinien mieć min. 2 pozycje o tym samym brzmieniu, znaleziono ${exactList.length}`);
  for (const pos of exactList) {
    const midis = pos.frets.map((f, s) => (f >= 0 ? ebOpen[s] + f : null)).filter(v => v !== null).sort((a, b) => a - b);
    assert.deepEqual(midis, origMidis, 'Każda znaleziona pozycja musi dawać dokładnie te same wysokości MIDI');
  }

  // Przesunięcie o -12 półtonów (oktawa w dół) i +12 półtonów (oktawa w górę)
  const shiftedDown = shiftChordVoicingByOctave(gSharp7No3, -12, ebOpen, { maxFret: 24 });
  assert.equal(shiftedDown.ok, true, 'Przesunięcie -1 oktawa powinno być grywalne na Eb Standard');
  const downMidis = shiftedDown.frets.map((f, s) => (f >= 0 ? ebOpen[s] + f : null)).filter(v => v !== null).sort((a, b) => a - b);
  assert.deepEqual(downMidis, origMidis.map(m => m - 12), 'Wszystkie dźwięki muszą przesunąć się dokładnie o -12 półtonów');

  const shiftedUp = shiftChordVoicingByOctave(gSharp7No3, 12, ebOpen, { maxFret: 24 });
  assert.equal(shiftedUp.ok, true, 'Przesunięcie +1 oktawa powinno być grywalne na Eb Standard');
  const upMidis = shiftedUp.frets.map((f, s) => (f >= 0 ? ebOpen[s] + f : null)).filter(v => v !== null).sort((a, b) => a - b);
  assert.deepEqual(upMidis, origMidis.map(m => m + 12), 'Wszystkie dźwięki muszą przesunąć się dokładnie o +12 półtonów');

  // Granica gryfu: za wysoko powinno zwrócić ok: false z czytelnym komunikatem
  const veryHigh = [-1, -1, -1, -1, -1, 22];
  const cantUp = shiftChordVoicingByOctave(veryHigh, 12, ebOpen, { maxFret: 24 });
  assert.equal(cantUp.ok, false);
  assert.ok(cantUp.reasonPl && cantUp.reasonPl.length > 5);
}
console.log('[OK] Test 17: Identyczne brzmienie w innej pozycji oraz prawdziwa transpozycja ±1 oktawa');

console.log('\nWszystkie testy Kompozytora Akordów (17/17) zakończone sukcesem!');
