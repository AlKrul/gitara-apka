/**
 * Moduł logiki Kompozytora Akordów i Wykrywania Akordów (czysty ES module bez zależności DOM).
 * Zapewnia:
 *  - Katalog definicji akordów zgodny z libs/theory/src/Chord.cpp
 *  - Parser nazw akordów i całych progresji (np. "Am F C G", "G#m7 | C#7 | F#maj7", polskie "H" -> "B")
 *  - Identyfikację akordów z klas wysokości (0..11) oraz podpowiedzi "+1 dźwięk"
 *  - Wnioskowanie tonacji, numerację rzymską i sugestie następnych akordów (Pewniaki, Kolor, Podrasowanie, Szablony)
 *  - Dobór najbliższego chwytu na gryfie względem poprzedniego akordu w progresji
 */

export const NOTE_NAMES_SHARP = Object.freeze(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']);
export const NOTE_NAMES_FLAT  = Object.freeze(['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']);

export const CHORD_DEFS = Object.freeze([
  { id: 'major',   suffix: '',        namePl: 'Durowy',                    intervals: [0, 4, 7],             fifthOptional: true,  prior: 0.24, group: 'basic' },
  { id: 'minor',   suffix: 'm',       namePl: 'Molowy',                    intervals: [0, 3, 7],             fifthOptional: true,  prior: 0.24, group: 'basic' },
  { id: '5',       suffix: '5',       namePl: 'Power chord (kwinta)',      intervals: [0, 7],                fifthOptional: false, prior: 0.14, group: 'basic' },
  { id: '5b5',     suffix: '5(b5)',   namePl: 'Power chord ♭5 (tryton)',   intervals: [0, 6],                fifthOptional: false, prior: 0.08, group: 'basic' },
  { id: 'sus2',    suffix: 'sus2',    namePl: 'Zawieszony sus2',           intervals: [0, 2, 7],             fifthOptional: false, prior: 0.10, group: 'basic' },
  { id: 'sus4',    suffix: 'sus4',    namePl: 'Zawieszony sus4',           intervals: [0, 5, 7],             fifthOptional: false, prior: 0.10, group: 'basic' },
  { id: 'dim',     suffix: 'dim',     namePl: 'Zmniejszony',               intervals: [0, 3, 6],             fifthOptional: false, prior: 0.07, group: 'triad' },
  { id: 'aug',     suffix: 'aug',     namePl: 'Zwiększony',                intervals: [0, 4, 8],             fifthOptional: false, prior: 0.04, group: 'triad' },

  { id: '7',       suffix: '7',       namePl: 'Dominantowy septymowy',     intervals: [0, 4, 7, 10],         fifthOptional: true,  prior: 0.16, group: 'seventh' },
  { id: 'maj7',    suffix: 'maj7',    namePl: 'Durowy wielki septymowy',   intervals: [0, 4, 7, 11],         fifthOptional: true,  prior: 0.16, group: 'seventh' },
  { id: 'm7',      suffix: 'm7',      namePl: 'Molowy septymowy',          intervals: [0, 3, 7, 10],         fifthOptional: true,  prior: 0.16, group: 'seventh' },
  { id: 'mMaj7',   suffix: 'm(maj7)', namePl: 'Molowy z wielką septymą',   intervals: [0, 3, 7, 11],         fifthOptional: true,  prior: 0.04, group: 'seventh' },
  { id: 'm7b5',    suffix: 'm7b5',    namePl: 'Półzmniejszony',            intervals: [0, 3, 6, 10],         fifthOptional: false, prior: 0.08, group: 'seventh' },
  { id: 'dim7',    suffix: 'dim7',    namePl: 'Zmniejszony septymowy',     intervals: [0, 3, 6, 9],          fifthOptional: false, prior: 0.06, group: 'seventh' },
  { id: '7sus4',   suffix: '7sus4',   namePl: 'Dominantowy sus4',          intervals: [0, 5, 7, 10],         fifthOptional: false, prior: 0.06, group: 'seventh' },
  { id: '7no3',    suffix: '7(no3)',    namePl: 'Septymowy bez tercji (1-5-♭7)',      intervals: [0, 7, 10],         fifthOptional: false, prior: 0.08, group: 'seventh' },
  { id: 'maj7no3', suffix: 'maj7(no3)', namePl: 'Wielki septymowy bez tercji (1-5-7)',intervals: [0, 7, 11],         fifthOptional: false, prior: 0.08, group: 'seventh' },
  { id: 'aug7',    suffix: 'aug7',      namePl: 'Zwiększony septymowy',              intervals: [0, 4, 8, 10],      fifthOptional: false, prior: 0.02, group: 'seventh' },

  { id: '6',       suffix: '6',       namePl: 'Durowy sekstowy',           intervals: [0, 4, 7, 9],          fifthOptional: true,  prior: 0.08, group: 'extended' },
  { id: 'm6',      suffix: 'm6',      namePl: 'Molowy sekstowy',           intervals: [0, 3, 7, 9],          fifthOptional: true,  prior: 0.07, group: 'extended' },
  { id: 'add9',    suffix: 'add9',    namePl: 'Durowy z dodaną noną',      intervals: [0, 4, 7, 2],          fifthOptional: true,  prior: 0.09, group: 'extended' },
  { id: 'madd9',   suffix: 'm(add9)', namePl: 'Molowy z dodaną noną',      intervals: [0, 3, 7, 2],          fifthOptional: true,  prior: 0.08, group: 'extended' },
  { id: '9',       suffix: '9',       namePl: 'Dominantowy nonowy',        intervals: [0, 4, 7, 10, 2],      fifthOptional: true,  prior: 0.07, group: 'extended' },
  { id: 'maj9',    suffix: 'maj9',    namePl: 'Durowy wielki nonowy',      intervals: [0, 4, 7, 11, 2],      fifthOptional: true,  prior: 0.07, group: 'extended' },
  { id: 'm9',      suffix: 'm9',      namePl: 'Molowy nonowy',             intervals: [0, 3, 7, 10, 2],      fifthOptional: true,  prior: 0.08, group: 'extended' },
  { id: '11',      suffix: '11',      namePl: 'Dominantowy undecymowy',    intervals: [0, 4, 7, 10, 2, 5],   fifthOptional: true,  prior: 0.03, group: 'extended' },
  { id: 'm11',     suffix: 'm11',     namePl: 'Molowy undecymowy',         intervals: [0, 3, 7, 10, 2, 5],   fifthOptional: true,  prior: 0.04, group: 'extended' },
  { id: '13',      suffix: '13',      namePl: 'Dominantowy tercdecymowy',  intervals: [0, 4, 7, 10, 2, 9],   fifthOptional: true,  prior: 0.03, group: 'extended' },

  { id: '7b9',     suffix: '7b9',     namePl: 'Dominantowy b9',            intervals: [0, 4, 7, 10, 1],      fifthOptional: true,  prior: 0.03, group: 'altered' },
  { id: '7#9',     suffix: '7#9',     namePl: 'Dominantowy #9 (Hendrix)',  intervals: [0, 4, 7, 10, 3],      fifthOptional: true,  prior: 0.04, group: 'altered' },
  { id: '7alt',    suffix: '7alt',    namePl: 'Dominantowy alterowany',    intervals: [0, 4, 6, 10, 1, 8],   fifthOptional: false, prior: 0.01, group: 'altered' }
]);

const CHORD_DEF_MAP = new Map(CHORD_DEFS.map(d => [d.id, d]));

const INTERVAL_LABELS_FLAT = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];

export function normPc(pc) {
  const n = Number(pc);
  if (!Number.isFinite(n)) return 0;
  return ((Math.round(n) % 12) + 12) % 12;
}

export function getNoteLabel(pc, accMode = 0) {
  const idx = normPc(pc);
  return accMode === 1 ? NOTE_NAMES_FLAT[idx] : NOTE_NAMES_SHARP[idx];
}

export function getChordDef(chordId) {
  return CHORD_DEF_MAP.get(chordId) || CHORD_DEF_MAP.get('major');
}

export function formatChordSymbol(rootPc, chordId = 'major', { bassPc = null, accMode = 0 } = {}) {
  const def = getChordDef(chordId);
  const rootLbl = getNoteLabel(rootPc, accMode);
  const base = `${rootLbl}${def.suffix}`;
  if (bassPc !== null && bassPc !== undefined && Number.isFinite(Number(bassPc))) {
    const bPc = normPc(bassPc);
    if (bPc !== normPc(rootPc)) {
      return `${base}/${getNoteLabel(bPc, accMode)}`;
    }
  }
  return base;
}

export function chordToPitchClasses(rootPc, chordId = 'major', bassPc = null) {
  const r = normPc(rootPc);
  const def = getChordDef(chordId);
  const set = new Set(def.intervals.map(iv => (r + iv) % 12));
  if (bassPc !== null && bassPc !== undefined && Number.isFinite(Number(bassPc))) {
    set.add(normPc(bassPc));
  }
  return [...set].sort((a, b) => a - b);
}

const NOTE_BASE_PC = Object.freeze({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 });

function parseNoteToken(token) {
  const m = /^([A-Ga-gHh])([#♯b♭]?)$/.exec(String(token || '').trim());
  if (!m) return null;
  const letter = m[1].toUpperCase();
  const base = NOTE_BASE_PC[letter];
  if (base === undefined) return null;
  const acc = m[2];
  let off = 0;
  if (acc === '#' || acc === '♯') off = 1;
  else if (acc === 'b' || acc === '♭') off = -1;
  return normPc(base + off);
}

const SUFFIX_ALIAS_MAP = new Map([
  ['', 'major'],
  ['maj', 'major'],
  ['M', 'major'],
  ['dur', 'major'],
  ['m', 'minor'],
  ['min', 'minor'],
  ['mi', 'minor'],
  ['-', 'minor'],
  ['moll', 'minor'],
  ['5', '5'],
  ['power', '5'],
  ['5b5', '5b5'],
  ['5(b5)', '5b5'],
  ['5(♭5)', '5b5'],
  ['5♭5', '5b5'],
  ['sus2', 'sus2'],
  ['sus4', 'sus4'],
  ['sus', 'sus4'],
  ['dim', 'dim'],
  ['o', 'dim'],
  ['°', 'dim'],
  ['aug', 'aug'],
  ['+', 'aug'],
  ['7', '7'],
  ['dom7', '7'],
  ['maj7', 'maj7'],
  ['M7', 'maj7'],
  ['Δ', 'maj7'],
  ['Δ7', 'maj7'],
  ['m7', 'm7'],
  ['min7', 'm7'],
  ['-7', 'm7'],
  ['mi7', 'm7'],
  ['mMaj7', 'mMaj7'],
  ['m(maj7)', 'mMaj7'],
  ['mmaj7', 'mMaj7'],
  ['mM7', 'mMaj7'],
  ['m7b5', 'm7b5'],
  ['m7♭5', 'm7b5'],
  ['ø', 'm7b5'],
  ['ø7', 'm7b5'],
  ['dim7', 'dim7'],
  ['o7', 'dim7'],
  ['°7', 'dim7'],
  ['7sus4', '7sus4'],
  ['7sus', '7sus4'],
  ['7no3', '7no3'],
  ['7(no3)', '7no3'],
  ['7omit3', '7no3'],
  ['7(omit3)', '7no3'],
  ['5add7', '7no3'],
  ['5(b7)', '7no3'],
  ['5b7', '7no3'],
  ['m7no3', '7no3'],
  ['m7(no3)', '7no3'],
  ['maj7no3', 'maj7no3'],
  ['maj7(no3)', 'maj7no3'],
  ['maj7omit3', 'maj7no3'],
  ['maj7(omit3)', 'maj7no3'],
  ['M7no3', 'maj7no3'],
  ['M7(no3)', 'maj7no3'],
  ['5addmaj7', 'maj7no3'],
  ['5(7)', 'maj7no3'],
  ['aug7', 'aug7'],
  ['7#5', 'aug7'],
  ['7+5', 'aug7'],
  ['+7', 'aug7'],
  ['6', '6'],
  ['maj6', '6'],
  ['m6', 'm6'],
  ['min6', 'm6'],
  ['add9', 'add9'],
  ['add2', 'add9'],
  ['madd9', 'madd9'],
  ['m(add9)', 'madd9'],
  ['minadd9', 'madd9'],
  ['madd2', 'madd9'],
  ['9', '9'],
  ['maj9', 'maj9'],
  ['M9', 'maj9'],
  ['m9', 'm9'],
  ['min9', 'm9'],
  ['-9', 'm9'],
  ['11', '11'],
  ['m11', 'm11'],
  ['min11', 'm11'],
  ['13', '13'],
  ['7b9', '7b9'],
  ['7♭9', '7b9'],
  ['7#9', '7#9'],
  ['7♯9', '7#9'],
  ['7alt', '7alt'],
  ['alt', '7alt']
]);

function normalizeChordSuffix(rawSuffix) {
  let s = String(rawSuffix || '').trim();
  if (!s) return 'major';
  if (SUFFIX_ALIAS_MAP.has(s)) return SUFFIX_ALIAS_MAP.get(s);
  s = s.replace(/♯/g, '#').replace(/♭/g, 'b');
  if (SUFFIX_ALIAS_MAP.has(s)) return SUFFIX_ALIAS_MAP.get(s);
  const lower = s.toLowerCase();
  for (const [k, v] of SUFFIX_ALIAS_MAP.entries()) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

/**
 * Parsuje pojedynczy akord tekstowy (np. "G#m7", "Am(add9)", "Hm", "C/E", "Fmaj7").
 */
export function parseChordInput(rawText, accMode = 0) {
  const clean = String(rawText || '')
    .trim()
    .replace(/^[|,;.\s]+|[|,;.\s]+$/g, '');
  if (!clean) return null;

  let mainPart = clean;
  let bassPc = null;
  const slashIdx = clean.indexOf('/');
  if (slashIdx > 0) {
    const bassCandidate = clean.slice(slashIdx + 1).trim();
    const parsedBass = parseNoteToken(bassCandidate);
    if (parsedBass !== null) {
      bassPc = parsedBass;
      mainPart = clean.slice(0, slashIdx).trim();
    }
  }

  const m = /^([A-Ga-gHh])([#♯b♭]?)(.*)$/.exec(mainPart);
  if (!m) return null;
  const rootPc = parseNoteToken(m[1] + m[2]);
  if (rootPc === null) return null;

  const chordId = normalizeChordSuffix(m[3]);
  if (!chordId) return null;

  const finalBass = (bassPc !== null && bassPc !== rootPc) ? bassPc : null;
  return {
    rootPc,
    chordId,
    bassPc: finalBass,
    symbol: formatChordSymbol(rootPc, chordId, { bassPc: finalBass, accMode })
  };
}

/**
 * Parsuje całą wpisaną progresję (np. "Am F C G", "Em | C | G -> D", "Dm7 - G7 - Cmaj7").
 */
export function parseProgressionText(rawText, accMode = 0) {
  const normalized = String(rawText || '')
    .replace(/→|->|=>|–|—/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .replace(/[|,;]+/g, ' ')
    .trim();
  if (!normalized) return { chords: [], invalidTokens: [] };

  const tokens = normalized.split(/\s+/).filter(Boolean);
  const chords = [];
  const invalidTokens = [];
  for (const tok of tokens) {
    const parsed = parseChordInput(tok, accMode);
    if (parsed) chords.push(parsed);
    else invalidTokens.push(tok);
  }
  return { chords, invalidTokens };
}

/**
 * Identyfikuje akord na podstawie klikniętych/zagranych klas wysokości (0..11).
 * Zwraca ranking najlepszych dopasowań oraz sugestie "+1 dźwięk" dla 2–3 dźwięków.
 */
export function identifyChordFromPitchClasses(pcs = [], { bassPc = null, accMode = 0, limit = 6 } = {}) {
  const uniquePcs = [...new Set((Array.isArray(pcs) ? pcs : []).map(normPc))].sort((a, b) => a - b);
  if (uniquePcs.length < 2) {
    return { matches: [], withAdded: [] };
  }

  const pcSet = new Set(uniquePcs);
  const hasBass = bassPc !== null && bassPc !== undefined && Number.isFinite(Number(bassPc));
  const normBass = hasBass ? normPc(bassPc) : null;
  const matches = [];

  for (const rootPc of uniquePcs) {
    for (const def of CHORD_DEFS) {
      if (uniquePcs.length === 2 && def.id !== '5' && !def.fifthOptional) continue;
      if (uniquePcs.length === 2 && def.id !== '5' && def.intervals.length > 3) continue;

      const reqIntervals = def.fifthOptional
        ? def.intervals.filter(iv => iv !== 7)
        : def.intervals;
      const allChordPcs = new Set(def.intervals.map(iv => (rootPc + iv) % 12));
      const reqPcs = reqIntervals.map(iv => (rootPc + iv) % 12);

      let missingReq = 0;
      const missingPcs = [];
      for (const rp of reqPcs) {
        if (!pcSet.has(rp)) {
          missingReq++;
          missingPcs.push(rp);
        }
      }
      if (missingReq > 0) continue;

      const hasFifth = !def.intervals.includes(7) || pcSet.has((rootPc + 7) % 12);
      if (!hasFifth) missingPcs.push((rootPc + 7) % 12);

      const extraPcs = uniquePcs.filter(p => !allChordPcs.has(p));
      if (extraPcs.length > 1) continue;
      if (uniquePcs.length === 2 && extraPcs.length > 0) continue;

      let score = 10.0 + (def.prior * 2.5);
      if (extraPcs.length === 0 && hasFifth) score += 2.2;
      else if (extraPcs.length === 0 && !hasFifth) score += 1.2;
      score -= extraPcs.length * 3.4;
      if (!hasFifth) score -= 0.55;
      score -= Math.max(0, def.intervals.length - 3) * 0.25;

      const isBassInChord = normBass !== null && allChordPcs.has(normBass);
      if (normBass !== null) {
        if (normBass === rootPc) score += 1.5;
        else if (isBassInChord) score += 0.35;
        else score -= 1.2;
      }

      const slashBass = (normBass !== null && normBass !== rootPc && isBassInChord) ? normBass : null;
      const exact = extraPcs.length === 0 && hasFifth;
      matches.push({
        rootPc,
        chordId: def.id,
        bassPc: slashBass,
        isInversion: slashBass !== null,
        symbol: formatChordSymbol(rootPc, def.id, { bassPc: slashBass, accMode }),
        namePl: def.namePl,
        exact,
        score: Number(score.toFixed(3)),
        notes: [...allChordPcs].map(p => getNoteLabel(p, accMode)),
        intervals: def.intervals.map(iv => INTERVAL_LABELS_FLAT[iv % 12]),
        missingPcs,
        extraPcs
      });
    }
  }

  matches.sort((a, b) => {
    if (a.exact !== b.exact) return a.exact ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return a.rootPc - b.rootPc;
  });

  // Dla 2-3 dźwięków podpowiedz co powstanie po dodaniu jeszcze 1 dźwięku
  const withAdded = [];
  if (uniquePcs.length >= 2 && uniquePcs.length <= 3) {
    const existingKeys = new Set(matches.filter(m => m.exact).map(m => `${m.rootPc}:${m.chordId}`));
    const seenAdd = new Set();
    for (const rootPc of uniquePcs) {
      for (const def of CHORD_DEFS) {
        if (def.intervals.length < 3 || def.intervals.length > 4) continue;
        const chordPcs = def.intervals.map(iv => (rootPc + iv) % 12);
        const chordSet = new Set(chordPcs);
        if (!uniquePcs.every(p => chordSet.has(p))) continue;
        const missing = chordPcs.filter(p => !pcSet.has(p));
        if (missing.length !== 1) continue;
        const key = `${rootPc}:${def.id}`;
        if (existingKeys.has(key) || seenAdd.has(key)) continue;
        seenAdd.add(key);
        const addPc = missing[0];
        withAdded.push({
          addPc,
          addNote: getNoteLabel(addPc, accMode),
          rootPc,
          chordId: def.id,
          symbol: formatChordSymbol(rootPc, def.id, { accMode }),
          namePl: def.namePl,
          prior: def.prior
        });
      }
    }
    withAdded.sort((a, b) => b.prior - a.prior);
  }

  return {
    matches: matches.slice(0, Math.max(1, limit)),
    withAdded: withAdded.slice(0, 6)
  };
}

const MAJOR_SCALE_OFFSETS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE_OFFSETS = [0, 2, 3, 5, 7, 8, 10];

export const COMPOSER_SCALES = Object.freeze([
  {
    id: 'major',
    namePl: 'Durowa (Jońska)',
    isMinorFamily: false,
    intervals: [0, 2, 4, 5, 7, 9, 11],
    degrees: [
      { degree: 1, offset: 0,  triadId: 'major', seventhId: 'maj7',  roman: 'I',    roman7: 'Imaj7',  feelPl: 'Dom · centrum' },
      { degree: 2, offset: 2,  triadId: 'minor', seventhId: 'm7',    roman: 'ii',   roman7: 'ii7',    feelPl: 'Miękkie przejście' },
      { degree: 3, offset: 4,  triadId: 'minor', seventhId: 'm7',    roman: 'iii',  roman7: 'iii7',   feelPl: 'Nostalgiczny' },
      { degree: 4, offset: 5,  triadId: 'major', seventhId: 'maj7',  roman: 'IV',   roman7: 'IVmaj7', feelPl: 'Otwarcie · szeroko' },
      { degree: 5, offset: 7,  triadId: 'major', seventhId: '7',     roman: 'V',    roman7: 'V7',     feelPl: 'Napięcie → 1' },
      { degree: 6, offset: 9,  triadId: 'minor', seventhId: 'm7',    roman: 'vi',   roman7: 'vi7',    feelPl: 'Melancholia' },
      { degree: 7, offset: 11, triadId: 'dim',   seventhId: 'm7b5',  roman: 'vii°', roman7: 'viiø7',  feelPl: 'Ostre napięcie' }
    ]
  },
  {
    id: 'natural_minor',
    namePl: 'Molowa naturalna (Eolska)',
    isMinorFamily: true,
    intervals: [0, 2, 3, 5, 7, 8, 10],
    degrees: [
      { degree: 1, offset: 0,  triadId: 'minor', seventhId: 'm7',    roman: 'i',    roman7: 'im7',    feelPl: 'Dom · mrocznie' },
      { degree: 2, offset: 2,  triadId: 'dim',   seventhId: 'm7b5',  roman: 'ii°',  roman7: 'iiø7',   feelPl: 'Niepokój → 5' },
      { degree: 3, offset: 3,  triadId: 'major', seventhId: 'maj7',  roman: 'III',  roman7: 'IIImaj7',feelPl: 'Rozjaśnienie' },
      { degree: 4, offset: 5,  triadId: 'minor', seventhId: 'm7',    roman: 'iv',   roman7: 'iv7',    feelPl: 'Głęboki smutek' },
      { degree: 5, offset: 7,  triadId: 'minor', seventhId: 'm7',    roman: 'v',    roman7: 'v7',     feelPl: 'Łagodne napięcie' },
      { degree: 6, offset: 8,  triadId: 'major', seventhId: 'maj7',  roman: 'VI',   roman7: 'VImaj7', feelPl: 'Epickie uniesienie' },
      { degree: 7, offset: 10, triadId: 'major', seventhId: '7',     roman: 'VII',  roman7: 'VII7',   feelPl: 'Rockowy ruch → 1' }
    ]
  },
  {
    id: 'dorian',
    namePl: 'Dorycka (funk/rock moll)',
    isMinorFamily: true,
    intervals: [0, 2, 3, 5, 7, 9, 10],
    degrees: [
      { degree: 1, offset: 0,  triadId: 'minor', seventhId: 'm7',    roman: 'i',    roman7: 'im7',    feelPl: 'Dom · groove' },
      { degree: 2, offset: 2,  triadId: 'minor', seventhId: 'm7',    roman: 'ii',   roman7: 'ii7',    feelPl: 'Płynny ruch' },
      { degree: 3, offset: 3,  triadId: 'major', seventhId: 'maj7',  roman: 'III',  roman7: 'IIImaj7',feelPl: 'Oddech w dur' },
      { degree: 4, offset: 5,  triadId: 'major', seventhId: '7',     roman: 'IV',   roman7: 'IV7',    feelPl: 'Dorycki blask' },
      { degree: 5, offset: 7,  triadId: 'minor', seventhId: 'm7',    roman: 'v',    roman7: 'v7',     feelPl: 'Miękki zwrot' },
      { degree: 6, offset: 9,  triadId: 'dim',   seventhId: 'm7b5',  roman: 'vi°',  roman7: 'viø7',   feelPl: 'Napięcie' },
      { degree: 7, offset: 10, triadId: 'major', seventhId: 'maj7',  roman: 'VII',  roman7: 'VIImaj7',feelPl: 'Szeroki powrót' }
    ]
  },
  {
    id: 'phrygian',
    namePl: 'Frygijska (metal/hiszpańska)',
    isMinorFamily: true,
    intervals: [0, 1, 3, 5, 7, 8, 10],
    degrees: [
      { degree: 1, offset: 0,  triadId: 'minor', seventhId: 'm7',    roman: 'i',    roman7: 'im7',    feelPl: 'Dom · ciężko' },
      { degree: 2, offset: 1,  triadId: 'major', seventhId: 'maj7',  roman: 'bII',  roman7: 'bIImaj7',feelPl: 'Frygijski pazur' },
      { degree: 3, offset: 3,  triadId: 'major', seventhId: '7',     roman: 'III',  roman7: 'III7',   feelPl: 'Chwila światła' },
      { degree: 4, offset: 5,  triadId: 'minor', seventhId: 'm7',    roman: 'iv',   roman7: 'iv7',    feelPl: 'Mroczny dół' },
      { degree: 5, offset: 7,  triadId: 'dim',   seventhId: 'm7b5',  roman: 'v°',   roman7: 'vø7',    feelPl: 'Dysonans' },
      { degree: 6, offset: 8,  triadId: 'major', seventhId: 'maj7',  roman: 'VI',   roman7: 'VImaj7', feelPl: 'Epicki kontrast' },
      { degree: 7, offset: 10, triadId: 'minor', seventhId: 'm7',    roman: 'vii',  roman7: 'vii7',   feelPl: 'Ciemny krok' }
    ]
  },
  {
    id: 'lydian',
    namePl: 'Lidyjska (filmowa/marzycielska)',
    isMinorFamily: false,
    intervals: [0, 2, 4, 6, 7, 9, 11],
    degrees: [
      { degree: 1, offset: 0,  triadId: 'major', seventhId: 'maj7',  roman: 'I',    roman7: 'Imaj7',  feelPl: 'Dom · jasno' },
      { degree: 2, offset: 2,  triadId: 'major', seventhId: '7',     roman: 'II',   roman7: 'II7',    feelPl: 'Lidyjski lot' },
      { degree: 3, offset: 4,  triadId: 'minor', seventhId: 'm7',    roman: 'iii',  roman7: 'iii7',   feelPl: 'Delikatny' },
      { degree: 4, offset: 6,  triadId: 'dim',   seventhId: 'm7b5',  roman: '#iv°', roman7: '#ivø7',  feelPl: 'Kosmiczne napięcie' },
      { degree: 5, offset: 7,  triadId: 'major', seventhId: 'maj7',  roman: 'V',    roman7: 'Vmaj7',  feelPl: 'Otwarty powrót' },
      { degree: 6, offset: 9,  triadId: 'minor', seventhId: 'm7',    roman: 'vi',   roman7: 'vi7',    feelPl: 'Chwila zadumy' },
      { degree: 7, offset: 11, triadId: 'minor', seventhId: 'm7',    roman: 'vii',  roman7: 'vii7',   feelPl: 'Subtelne przejście' }
    ]
  },
  {
    id: 'mixolydian',
    namePl: 'Miksolidyjska (classic rock/blues)',
    isMinorFamily: false,
    intervals: [0, 2, 4, 5, 7, 9, 10],
    degrees: [
      { degree: 1, offset: 0,  triadId: 'major', seventhId: '7',     roman: 'I',    roman7: 'I7',     feelPl: 'Dom · rock/blues' },
      { degree: 2, offset: 2,  triadId: 'minor', seventhId: 'm7',    roman: 'ii',   roman7: 'ii7',    feelPl: 'Miękki krok' },
      { degree: 3, offset: 4,  triadId: 'dim',   seventhId: 'm7b5',  roman: 'iii°', roman7: 'iiiø7',  feelPl: 'Napięcie' },
      { degree: 4, offset: 5,  triadId: 'major', seventhId: 'maj7',  roman: 'IV',   roman7: 'IVmaj7', feelPl: 'Szeroki riff' },
      { degree: 5, offset: 7,  triadId: 'minor', seventhId: 'm7',    roman: 'v',    roman7: 'v7',     feelPl: 'Surowy zwrot' },
      { degree: 6, offset: 9,  triadId: 'minor', seventhId: 'm7',    roman: 'vi',   roman7: 'vi7',    feelPl: 'Ciepły moll' },
      { degree: 7, offset: 10, triadId: 'major', seventhId: 'maj7',  roman: 'bVII', roman7: 'bVIImaj7',feelPl: 'AC/DC powrót → 1' }
    ]
  },
  {
    id: 'harmonic_minor',
    namePl: 'Molowa harmoniczna (neoklasyczna)',
    isMinorFamily: true,
    intervals: [0, 2, 3, 5, 7, 8, 11],
    degrees: [
      { degree: 1, offset: 0,  triadId: 'minor', seventhId: 'mMaj7', roman: 'i',    roman7: 'im(maj7)', feelPl: 'Dom · mrocznie' },
      { degree: 2, offset: 2,  triadId: 'dim',   seventhId: 'm7b5',  roman: 'ii°',  roman7: 'iiø7',     feelPl: 'Napięcie → 5' },
      { degree: 3, offset: 3,  triadId: 'aug',   seventhId: 'maj7',  roman: 'III+', roman7: 'IIImaj7',  feelPl: 'Egzotyczny blask' },
      { degree: 4, offset: 5,  triadId: 'minor', seventhId: 'm7',    roman: 'iv',   roman7: 'iv7',      feelPl: 'Dramatyczny' },
      { degree: 5, offset: 7,  triadId: 'major', seventhId: '7',     roman: 'V',    roman7: 'V7',       feelPl: 'Mocny ciąg → 1' },
      { degree: 6, offset: 8,  triadId: 'major', seventhId: 'maj7',  roman: 'VI',   roman7: 'VImaj7',   feelPl: 'Monumentalny' },
      { degree: 7, offset: 11, triadId: 'dim',   seventhId: 'dim7',  roman: 'vii°', roman7: 'vii°7',    feelPl: 'Ostre napięcie → 1' }
    ]
  }
]);

const COMPOSER_SCALE_MAP = new Map(COMPOSER_SCALES.map(s => [s.id, s]));

export function inferProgressionStyleFromChord(chordId = 'major') {
  if (chordId === '7no3' || chordId === 'maj7no3') return 'no3';
  if (chordId === '5' || chordId === '5b5') return 'power';
  if (['m7', 'maj7', '7', 'm7b5', 'dim7', 'mMaj7', '7sus4', 'aug7'].includes(chordId)) return 'seventh';
  return 'triad';
}

/**
 * Zwraca 7 stopni (1..7) akordów diatonicznych dla wybranej tonacji i skali.
 * style: 'triad' | 'seventh' | 'no3' (1-5-7/b7) | 'power' (5)
 * scaleFreedom: 'strict' (ściśle w skali, np. ii° jako 5b5) | 'practical' (praktyczne power chordy 1–5 + info poza skalą)
 */
export function getScaleDiatonicDegrees(keyRootPc = 0, scaleId = 'natural_minor', { sevenths = false, style = null, scaleFreedom = 'strict', accMode = 0 } = {}) {
  const root = normPc(keyRootPc);
  const scale = COMPOSER_SCALE_MAP.get(scaleId) || COMPOSER_SCALE_MAP.get('natural_minor');
  const scalePcs = scale.intervals.map(iv => normPc(root + iv));
  const scalePcSet = new Set(scalePcs);
  const effFreedom = (scaleFreedom === 'practical') ? 'practical' : 'strict';
  const effStyle = ['triad', 'seventh', 'no3', 'power'].includes(style)
    ? style
    : (sevenths ? 'seventh' : 'triad');

  const degrees = scale.degrees.map(d => {
    const chordRoot = normPc(root + d.offset);
    let chordId = d.triadId;
    let roman = d.roman;
    if (effStyle === 'seventh') {
      chordId = d.seventhId;
      roman = d.roman7;
    } else if (effStyle === 'no3') {
      if (d.seventhId === 'maj7' || d.seventhId === 'mMaj7') {
        chordId = 'maj7no3';
        roman = `${d.roman} (1-5-7)`;
      } else if (d.seventhId === 'm7' || d.seventhId === '7') {
        chordId = '7no3';
        roman = `${d.roman} (1-5-♭7)`;
      } else {
        chordId = d.seventhId;
        roman = d.roman7;
      }
    } else if (effStyle === 'power') {
      if (d.triadId === 'dim') {
        if (effFreedom === 'practical') {
          chordId = '5';
          roman = `${d.roman.replace('°', '')}5`;
        } else {
          chordId = '5b5';
          roman = `${d.roman.replace('°', '')}5♭5`;
        }
      } else if (d.triadId === 'aug') {
        if (effFreedom === 'practical') {
          chordId = '5';
          roman = `${d.roman.replace('+', '')}5`;
        } else {
          chordId = d.triadId;
          roman = d.roman;
        }
      } else {
        chordId = '5';
        roman = `${d.roman}5`;
      }
    }
    const pcs = chordToPitchClasses(chordRoot, chordId);
    const outsideNotes = pcs.filter(p => !scalePcSet.has(p)).map(p => getNoteLabel(p, accMode));
    return {
      degree: d.degree,
      rootPc: chordRoot,
      chordId,
      symbol: formatChordSymbol(chordRoot, chordId, { accMode }),
      roman,
      feelPl: d.feelPl,
      notes: pcs.map(p => getNoteLabel(p, accMode)),
      outsideNotes,
      isOutsideScale: outsideNotes.length > 0
    };
  });
  return {
    scale,
    style: effStyle,
    scaleFreedom: effFreedom,
    keyRootPc: root,
    keyLabel: `${getNoteLabel(root, accMode)} ${scale.namePl}`,
    scalePcs,
    degrees
  };
}

const MAJOR_DIATONIC_DEGREES = [
  { offset: 0,  chordId: 'major', roman: 'I',    feelPl: 'Dom · centrum tonacji' },
  { offset: 2,  chordId: 'minor', roman: 'ii',   feelPl: 'Miękkie przejście' },
  { offset: 4,  chordId: 'minor', roman: 'iii',  feelPl: 'Słodko-nostalgiczny' },
  { offset: 5,  chordId: 'major', roman: 'IV',   feelPl: 'Otwarcie · szeroko' },
  { offset: 7,  chordId: 'major', roman: 'V',    feelPl: 'Napięcie → powrót' },
  { offset: 9,  chordId: 'minor', roman: 'vi',   feelPl: 'Melancholia · emocja' },
  { offset: 11, chordId: 'dim',   roman: 'vii°', feelPl: 'Ostre napięcie → I' }
];

const MINOR_DIATONIC_DEGREES = [
  { offset: 0,  chordId: 'minor', roman: 'i',    feelPl: 'Dom · mroczne centrum' },
  { offset: 2,  chordId: 'dim',   roman: 'ii°',  feelPl: 'Niepokój → V' },
  { offset: 3,  chordId: 'major', roman: 'III',  feelPl: 'Rozjaśnienie · oddech' },
  { offset: 5,  chordId: 'minor', roman: 'iv',   feelPl: 'Głęboka melancholia' },
  { offset: 7,  chordId: 'minor', roman: 'v',    feelPl: 'Łagodne napięcie' },
  { offset: 8,  chordId: 'major', roman: 'VI',   feelPl: 'Epickie uniesienie' },
  { offset: 10, chordId: 'major', roman: 'VII',  feelPl: 'Rockowy ruch → i' }
];

function baseQualityKind(chordId) {
  if (['minor', 'm7', 'm6', 'madd9', 'm9', 'm11', 'mMaj7'].includes(chordId)) return 'minor';
  if (['dim', 'dim7', 'm7b5'].includes(chordId)) return 'dim';
  if (['sus2', 'sus4', '7sus4', '5', '7no3', 'maj7no3'].includes(chordId)) return 'neutral';
  return 'major';
}

/**
 * Wnioskuje najbardziej pasującą tonację (Dur/Moll) dla progresji akordów.
 */
export function inferKeyFromProgression(progression = [], { accMode = 0 } = {}) {
  const list = Array.isArray(progression) && progression.length > 0
    ? progression
    : [{ rootPc: 0, chordId: 'major' }];

  const candidates = [];
  for (let keyRoot = 0; keyRoot < 12; keyRoot++) {
    for (const isMinor of [false, true]) {
      const scaleSet = new Set((isMinor ? MINOR_SCALE_OFFSETS : MAJOR_SCALE_OFFSETS).map(o => (keyRoot + o) % 12));
      const degrees = isMinor ? MINOR_DIATONIC_DEGREES : MAJOR_DIATONIC_DEGREES;
      let score = 0;

      list.forEach((ch, idx) => {
        const r = normPc(ch.rootPc);
        const qKind = baseQualityKind(ch.chordId || 'major');
        const pcs = chordToPitchClasses(r, ch.chordId || 'major');
        const allInScale = pcs.every(p => scaleSet.has(p));
        const deg = degrees.find(d => (keyRoot + d.offset) % 12 === r);

        let w = 1.0;
        if (idx === 0) w = 1.85;
        else if (idx === list.length - 1) w = 1.25;

        if (allInScale) score += 2.6 * w;
        else if (scaleSet.has(r)) score += 0.9 * w;
        else score -= 1.5 * w;

        if (deg) {
          const degKind = baseQualityKind(deg.chordId);
          if (qKind === degKind || qKind === 'neutral') score += 1.6 * w;
          else if (isMinor && deg.offset === 7 && qKind === 'major') score += 1.1 * w; // harmoniczna V w moll
          else score -= 0.4 * w;
        }
        if (r === keyRoot) {
          const tonicKind = isMinor ? 'minor' : 'major';
          score += (qKind === tonicKind || qKind === 'neutral') ? (1.4 * w) : 0.2;
        }
      });

      const keyLabel = `${getNoteLabel(keyRoot, accMode)} ${isMinor ? 'moll' : 'dur'}`;
      candidates.push({ keyRootPc: keyRoot, isMinor, keyLabel, score: Number(score.toFixed(2)) });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0] || { keyRootPc: 0, isMinor: false, keyLabel: 'C dur', score: 0 };
  return {
    keyRootPc: top.keyRootPc,
    isMinor: top.isMinor,
    keyLabel: top.keyLabel,
    candidates: candidates.slice(0, 4)
  };
}

export function getRomanForChordInKey(rootPc, chordId = 'major', keyRootPc = 0, isMinor = false) {
  const diff = normPc(normPc(rootPc) - normPc(keyRootPc));
  const qKind = baseQualityKind(chordId);
  const degrees = isMinor ? MINOR_DIATONIC_DEGREES : MAJOR_DIATONIC_DEGREES;
  const match = degrees.find(d => d.offset === diff);
  if (match) {
    if (isMinor && diff === 7 && qKind === 'major') return chordId === '7' ? 'V7' : 'V';
    if (!isMinor && diff === 5 && qKind === 'minor') return 'iv';
    if (!isMinor && diff === 2 && qKind === 'major') return 'V/V';
    if (!isMinor && diff === 4 && qKind === 'major') return 'V/vi';
    return match.roman;
  }
  const chromaticMap = {
    1: qKind === 'minor' ? 'bii' : 'bII',
    2: qKind === 'minor' ? 'ii' : 'II',
    3: qKind === 'minor' ? 'biii' : 'bIII',
    4: qKind === 'minor' ? 'iii' : 'III',
    6: qKind === 'minor' ? '#iv' : 'bV',
    8: qKind === 'minor' ? 'bvi' : 'bVI',
    9: qKind === 'minor' ? 'vi' : 'VI',
    10: qKind === 'minor' ? 'bvii' : 'bVII',
    11: qKind === 'minor' ? 'vii' : 'VII'
  };
  return chromaticMap[diff] || '?';
}

const MAJOR_NEXT_PREF = {
  0:  [5, 7, 9, 2, 4, 11],
  2:  [7, 5, 9, 0, 4, 11],
  4:  [9, 5, 2, 7, 0, 11],
  5:  [7, 0, 9, 2, 4, 11],
  7:  [0, 9, 5, 2, 4, 11],
  9:  [5, 2, 7, 0, 4, 11],
  11: [0, 9, 5, 7, 2, 4]
};

const MINOR_NEXT_PREF = {
  0:  [8, 10, 5, 3, 7, 2],
  2:  [7, 0, 8, 5, 10, 3],
  3:  [8, 10, 5, 0, 7, 2],
  5:  [10, 7, 0, 8, 3, 2],
  7:  [0, 8, 5, 10, 3, 2],
  8:  [10, 5, 3, 0, 7, 2],
  10: [0, 8, 3, 5, 7, 2]
};

/**
 * Generuje praktyczne podpowiedzi „Co dalej?” od aktualnie zaznaczonego akordu.
 */
export function suggestNextChords({
  progression = [],
  activeSlotIdx = 0,
  keyRootPc = null,
  isMinor = null,
  accMode = 0
} = {}) {
  const prog = (Array.isArray(progression) && progression.length > 0)
    ? progression
    : [{ rootPc: 0, chordId: 'major' }];
  const safeIdx = Math.max(0, Math.min(prog.length - 1, Number(activeSlotIdx) || 0));
  const baseChord = prog[safeIdx];
  const basePcs = new Set(chordToPitchClasses(baseChord.rootPc, baseChord.chordId));

  const inferred = inferKeyFromProgression(prog, { accMode });
  const effKeyRoot = (keyRootPc !== null && keyRootPc !== undefined) ? normPc(keyRootPc) : inferred.keyRootPc;
  const effIsMinor = (typeof isMinor === 'boolean') ? isMinor : inferred.isMinor;
  const effKeyLabel = `${getNoteLabel(effKeyRoot, accMode)} ${effIsMinor ? 'moll' : 'dur'}`;

  const degrees = effIsMinor ? MINOR_DIATONIC_DEGREES : MAJOR_DIATONIC_DEGREES;
  const prefMap = effIsMinor ? MINOR_NEXT_PREF : MAJOR_NEXT_PREF;
  const baseDiff = normPc(normPc(baseChord.rootPc) - effKeyRoot);
  const orderOffsets = prefMap[baseDiff] || degrees.map(d => d.offset);

  const countShared = (r, cId) => {
    const pcs = chordToPitchClasses(r, cId);
    return pcs.filter(p => basePcs.has(p)).length;
  };

  // 1. Pewniaki w tonacji
  const diatonic = [];
  for (const off of orderOffsets) {
    const deg = degrees.find(d => d.offset === off);
    if (!deg) continue;
    const rootPc = normPc(effKeyRoot + deg.offset);
    if (rootPc === normPc(baseChord.rootPc) && deg.chordId === baseChord.chordId) continue;
    diatonic.push({
      rootPc,
      chordId: deg.chordId,
      symbol: formatChordSymbol(rootPc, deg.chordId, { accMode }),
      roman: deg.roman,
      feelPl: deg.feelPl,
      sharedCount: countShared(rootPc, deg.chordId),
      tag: 'diatonic'
    });
  }
  if (diatonic.length < 6) {
    for (const deg of degrees) {
      if (diatonic.length >= 6) break;
      const rootPc = normPc(effKeyRoot + deg.offset);
      if (diatonic.some(x => x.rootPc === rootPc && x.chordId === deg.chordId)) continue;
      diatonic.push({
        rootPc,
        chordId: deg.chordId,
        symbol: formatChordSymbol(rootPc, deg.chordId, { accMode }),
        roman: deg.roman,
        feelPl: deg.feelPl,
        sharedCount: countShared(rootPc, deg.chordId),
        tag: 'diatonic'
      });
    }
  }

  // 2. Kolor i zaskoczenia (pożyczki modalne i dominanty wtórne)
  const colorSpecs = effIsMinor
    ? [
        { offset: 7,  chordId: '7',     roman: 'V7',    feelPl: 'Mocny powrót (harmoniczna)' },
        { offset: 5,  chordId: 'major', roman: 'IV',    feelPl: 'Doryckie rozjaśnienie' },
        { offset: 1,  chordId: 'major', roman: 'bII',   feelPl: 'Hiszpański / neapolitański' },
        { offset: 0,  chordId: 'major', roman: 'I',     feelPl: 'Słodki zwrot w dur (Picardy)' },
        { offset: 7,  chordId: '7sus4', roman: 'V7sus4',feelPl: 'Zawieszone napięcie' }
      ]
    : [
        { offset: 5,  chordId: 'minor', roman: 'iv',    feelPl: 'Filmowa nostalgia' },
        { offset: 10, chordId: 'major', roman: 'bVII',  feelPl: 'Klasyczny rockowy zwrot' },
        { offset: 8,  chordId: 'major', roman: 'bVI',   feelPl: 'Epicki zjazd z molla' },
        { offset: 4,  chordId: '7',     roman: 'V7/vi', feelPl: 'Ciągnie mocno w vi (moll)' },
        { offset: 2,  chordId: '7',     roman: 'V7/V',  feelPl: 'Podwija napięcie pod V' }
      ];

  const color = colorSpecs
    .map(sp => {
      const rootPc = normPc(effKeyRoot + sp.offset);
      return {
        rootPc,
        chordId: sp.chordId,
        symbol: formatChordSymbol(rootPc, sp.chordId, { accMode }),
        roman: sp.roman,
        feelPl: sp.feelPl,
        sharedCount: countShared(rootPc, sp.chordId),
        tag: 'color'
      };
    })
    .filter(c => !(c.rootPc === normPc(baseChord.rootPc) && c.chordId === baseChord.chordId));

  // 3. Podrasowanie aktualnego akordu
  const bKind = baseQualityKind(baseChord.chordId);
  const enrichSpecs = bKind === 'minor'
    ? [
        { chordId: 'm7',    feelPl: 'Miękki, soulowy' },
        { chordId: '7no3',  feelPl: '1-5-♭7 bez tercji (rock/metal)' },
        { chordId: 'madd9', feelPl: 'Przestrzenny, emocjonalny' },
        { chordId: 'm9',    feelPl: 'Ciepły, lo-fi / neo-soul' },
        { chordId: 'sus2',  feelPl: 'Otwarty, bez tercji' },
        { chordId: 'sus4',  feelPl: 'Lekkie zawieszenie' },
        { chordId: 'minor', feelPl: 'Czysty trójdźwięk' }
      ]
    : (bKind === 'neutral'
        ? [
            { chordId: 'm7',      feelPl: 'Molowy septymowy (1-♭3-5-♭7)' },
            { chordId: 'minor',   feelPl: 'Dodaj małą tercję (moll)' },
            { chordId: 'maj7no3', feelPl: 'Wielki 1-5-7 bez tercji' },
            { chordId: '7no3',    feelPl: 'Power + ♭7 bez tercji' },
            { chordId: '5',       feelPl: 'Czysty power chord (1-5)' },
            { chordId: '7',       feelPl: 'Dominantowy (1-3-5-♭7)' },
            { chordId: 'sus4',    feelPl: 'Zawieszenie sus4' },
            { chordId: 'sus2',    feelPl: 'Otwarte sus2' }
          ]
        : (bKind === 'dim'
            ? [
                { chordId: 'm7b5', feelPl: 'Półzmniejszony (łagodniejszy)' },
                { chordId: 'dim7', feelPl: 'Dramatyczny, symetryczny' },
                { chordId: 'minor', feelPl: 'Uprość do mollowego' }
              ]
            : [
                { chordId: 'maj7',  feelPl: 'Marzycielski, jasny' },
                { chordId: 'add9',  feelPl: 'Nowoczesny pop/rock' },
                { chordId: 'sus2',  feelPl: 'Szeroki, akustyczny' },
                { chordId: 'sus4',  feelPl: 'Napięcie przed powrotem' },
                { chordId: '7',     feelPl: 'Blues / ciągnie dalej' },
                { chordId: '7no3',  feelPl: '1-5-♭7 bez tercji (rock/metal)' },
                { chordId: 'major', feelPl: 'Czysty trójdźwięk' }
              ]));

  const enrichments = enrichSpecs
    .filter(e => e.chordId !== baseChord.chordId)
    .map(e => ({
      rootPc: normPc(baseChord.rootPc),
      chordId: e.chordId,
      symbol: formatChordSymbol(baseChord.rootPc, e.chordId, { accMode }),
      roman: getRomanForChordInKey(baseChord.rootPc, e.chordId, effKeyRoot, effIsMinor),
      feelPl: e.feelPl,
      tag: 'enrich'
    }));

  // 4. Gotowe 4-akordowe schematy od wybranego akordu bazowego
  const baseRoot = normPc(baseChord.rootPc);
  const templateSpecs = (bKind === 'minor')
    ? [
        {
          id: 'minor_epic',
          name: 'Epicki / Rock',
          feelPl: 'i – VI – III – VII (nośny, stadionowy)',
          steps: [
            { off: 0, id: 'minor', roman: 'i' },
            { off: 8, id: 'major', roman: 'VI' },
            { off: 3, id: 'major', roman: 'III' },
            { off: 10, id: 'major', roman: 'VII' }
          ]
        },
        {
          id: 'andalusian',
          name: 'Zjazd w dół',
          feelPl: 'i – VII – VI – V7 (dramatyczny, hiszpański)',
          steps: [
            { off: 0, id: 'minor', roman: 'i' },
            { off: 10, id: 'major', roman: 'VII' },
            { off: 8, id: 'major', roman: 'VI' },
            { off: 7, id: '7', roman: 'V7' }
          ]
        },
        {
          id: 'sad_ballad',
          name: 'Smutna ballada',
          feelPl: 'i – iv – VII – III (głęboka melodia)',
          steps: [
            { off: 0, id: 'minor', roman: 'i' },
            { off: 5, id: 'minor', roman: 'iv' },
            { off: 10, id: 'major', roman: 'VII' },
            { off: 3, id: 'major', roman: 'III' }
          ]
        },
        {
          id: 'lofi_minor',
          name: 'Lo-fi / Neo-Soul',
          feelPl: 'im7 – iv7 – VIImaj7 – IIImaj7 (miękkie septymy)',
          steps: [
            { off: 0, id: 'm7', roman: 'im7' },
            { off: 5, id: 'm7', roman: 'iv7' },
            { off: 10, id: '7', roman: 'VII7' },
            { off: 3, id: 'maj7', roman: 'IIImaj7' }
          ]
        }
      ]
    : [
        {
          id: 'pop_classic',
          name: 'Klasyk Pop / Rock',
          feelPl: 'I – V – vi – IV (działa niemal zawsze)',
          steps: [
            { off: 0, id: 'major', roman: 'I' },
            { off: 7, id: 'major', roman: 'V' },
            { off: 9, id: 'minor', roman: 'vi' },
            { off: 5, id: 'major', roman: 'IV' }
          ]
        },
        {
          id: 'cinematic_iv',
          name: 'Filmowa nostalgia',
          feelPl: 'I – iii – IV – iv (miękkie wzruszenie)',
          steps: [
            { off: 0, id: 'major', roman: 'I' },
            { off: 4, id: 'minor', roman: 'iii' },
            { off: 5, id: 'major', roman: 'IV' },
            { off: 5, id: 'minor', roman: 'iv' }
          ]
        },
        {
          id: 'rock_mixolydian',
          name: 'Rockowy groove',
          feelPl: 'I – bVII – IV – I (otwarte brzmienie)',
          steps: [
            { off: 0, id: 'major', roman: 'I' },
            { off: 10, id: 'major', roman: 'bVII' },
            { off: 5, id: 'major', roman: 'IV' },
            { off: 0, id: 'major', roman: 'I' }
          ]
        },
        {
          id: 'chill_maj7',
          name: 'Chill / Indie',
          feelPl: 'Imaj7 – vi7 – ii7 – V7 (płynne akordy)',
          steps: [
            { off: 0, id: 'maj7', roman: 'Imaj7' },
            { off: 9, id: 'm7', roman: 'vi7' },
            { off: 2, id: 'm7', roman: 'ii7' },
            { off: 7, id: '7', roman: 'V7' }
          ]
        }
      ];

  const starterTemplates = templateSpecs.map(t => {
    const chords = t.steps.map(st => {
      const r = normPc(baseRoot + st.off);
      return {
        rootPc: r,
        chordId: st.id,
        symbol: formatChordSymbol(r, st.id, { accMode }),
        roman: st.roman
      };
    });
    return {
      id: t.id,
      name: t.name,
      feelPl: t.feelPl,
      romanSummary: chords.map(c => c.symbol).join(' → '),
      chords
    };
  });

  return {
    keyInfo: {
      keyRootPc: effKeyRoot,
      isMinor: effIsMinor,
      keyLabel: effKeyLabel,
      inferred,
      candidates: inferred.candidates
    },
    baseChord: {
      rootPc: normPc(baseChord.rootPc),
      chordId: baseChord.chordId,
      symbol: formatChordSymbol(baseChord.rootPc, baseChord.chordId, { bassPc: baseChord.bassPc, accMode }),
      roman: getRomanForChordInKey(baseChord.rootPc, baseChord.chordId, effKeyRoot, effIsMinor)
    },
    diatonic: diatonic.slice(0, 6),
    color: color.slice(0, 5),
    enrichments: enrichments.slice(0, 6),
    starterTemplates
  };
}

export function computeVoicingAvgFret(voicing) {
  const frets = Array.isArray(voicing?.frets) ? voicing.frets : [];
  let sum = 0;
  let cnt = 0;
  let hasSounded = false;
  for (const f of frets) {
    if (Number.isFinite(f) && f >= 0) {
      hasSounded = true;
      if (f > 0) {
        sum += f;
        cnt++;
      }
    }
  }
  if (!hasSounded) return 0;
  return cnt > 0 ? (sum / cnt) : 0;
}

const SCALE_DEGREE_TRANSITIONS = Object.freeze({
  natural_minor: { 1:[6,7,4,3,5,2], 2:[5,7,1,6,4,3], 3:[7,5,2,6,4,1], 4:[5,7,6,1,3,2], 5:[1,6,4,7,3,2], 6:[3,4,7,5,1,2], 7:[1,3,6,5,4,2] },
  dorian:        { 1:[4,7,3,5,2,6], 2:[5,4,1,7,3,6], 3:[4,7,1,2,5,6], 4:[1,7,2,3,5,6], 5:[1,4,7,2,3,6], 6:[4,7,1,2,5,3], 7:[1,4,3,2,5,6] },
  phrygian:      { 1:[2,7,6,4,3,5], 2:[1,7,6,4,3,5], 3:[6,2,7,1,4,5], 4:[2,1,7,6,3,5], 5:[1,2,6,4,7,3], 6:[2,7,1,4,3,5], 7:[1,2,6,3,4,5] },
  harmonic_minor:{ 1:[5,6,4,7,3,2], 2:[5,7,1,6,4,3], 3:[6,4,5,1,7,2], 4:[5,6,7,1,3,2], 5:[1,6,4,7,3,2], 6:[5,4,2,1,7,3], 7:[1,5,6,4,3,2] },
  major:         { 1:[5,4,6,2,3,7], 2:[5,4,6,1,3,7], 3:[6,4,2,5,1,7], 4:[5,2,6,1,3,7], 5:[1,6,4,3,2,7], 6:[4,2,5,1,3,7], 7:[1,6,3,4,5,2] },
  lydian:        { 1:[2,5,6,3,4,7], 2:[5,1,6,3,7,4], 3:[2,6,5,1,4,7], 4:[5,1,2,6,3,7], 5:[1,2,6,3,7,4], 6:[2,5,1,3,4,7], 7:[1,2,5,6,3,4] },
  mixolydian:    { 1:[7,4,5,2,6,3], 2:[5,7,1,4,6,3], 3:[4,6,7,1,5,2], 4:[7,1,5,2,6,3], 5:[1,4,7,2,6,3], 6:[4,7,2,1,5,3], 7:[4,1,5,6,2,3] }
});

const SCALE_CADENCE_TO_TONIC = Object.freeze({
  natural_minor:  { primary: [5, 7], secondary: [4, 2] },
  harmonic_minor: { primary: [5, 7], secondary: [4, 2] },
  dorian:         { primary: [5, 7], secondary: [4, 2] },
  phrygian:       { primary: [2, 7], secondary: [5, 4] },
  major:          { primary: [5],    secondary: [4, 2, 7] },
  lydian:         { primary: [5, 2], secondary: [6] },
  mixolydian:     { primary: [7, 5], secondary: [4] }
});

const SCALE_MOOD_SUSTAIN = Object.freeze({
  natural_minor:  { core: [6, 3, 4], secondary: [7],    deceptive: [6, 4] },
  harmonic_minor: { core: [6, 4, 3], secondary: [2],    deceptive: [6, 4] },
  dorian:         { core: [4, 3, 7], secondary: [2],    deceptive: [4, 3] },
  phrygian:       { core: [6, 4, 3], secondary: [7, 2], deceptive: [6, 4] },
  major:          { core: [6, 4, 2, 3], secondary: [],  deceptive: [6, 4] },
  lydian:         { core: [2, 6, 3], secondary: [7],    deceptive: [6, 2] },
  mixolydian:     { core: [7, 4, 6], secondary: [2],    deceptive: [4, 6] }
});

const MINOR_IDIOM_3GRAM = Object.freeze({
  '1-6-3': [7, 5, 2, 4],
  '1-6-7': [5, 1, 3, 4],
  '1-7-6': [5, 7, 3, 4],
  '1-4-6': [5, 7, 3],
  '1-3-6': [7, 5, 4],
  '1-4-7': [3, 5, 6],
  '1-5-6': [4, 7, 3],
  '1-3-7': [6, 5, 4],
  '6-7-1': [3, 4, 5],
  '6-3-7': [1, 5, 4],
  '4-6-3': [7, 5],
  '1-4-5': [1, 6, 7, 3],
  '1-2-5': [1, 6, 3],
  '1-6-4': [5, 7, 3]
});

const MINOR_IDIOM_2GRAM = Object.freeze({
  '1-6': [3, 4, 7, 5],
  '1-7': [6, 3, 4, 5],
  '1-4': [6, 5, 7, 3],
  '1-3': [6, 7, 4, 5],
  '1-5': [6, 4, 7, 3],
  '6-3': [7, 5, 4],
  '7-6': [5, 3, 4]
});

const MAJOR_IDIOM_3GRAM = Object.freeze({
  '1-5-6': [4, 3, 2],
  '1-6-4': [5, 2, 3],
  '1-4-6': [5, 2],
  '1-6-3': [4, 5, 2],
  '1-4-5': [1, 6, 4],
  '6-4-1': [5, 3],
  '2-5-1': [6, 4, 3],
  '1-3-4': [5, 2, 6],
  '1-2-4': [5, 1],
  '1-5-4': [5, 1, 6, 2],
  '1-7-4': [1, 5, 6]
});

const MAJOR_IDIOM_2GRAM = Object.freeze({
  '1-5': [6, 4, 2, 3],
  '1-6': [4, 2, 5, 3],
  '1-4': [5, 6, 2],
  '1-3': [4, 6, 2],
  '6-4': [1, 5, 2],
  '2-5': [1, 6, 3]
});

const MODAL_IDIOM_OVERRIDES = Object.freeze({
  dorian:     { '1-4': [7, 3, 5, 2], '1-7': [4, 3, 5], '1-4-7': [4, 1, 5] },
  phrygian:   { '1-2': [7, 6, 3, 4], '1-2-7': [6, 1, 2], '1-7-6': [2, 5, 1] },
  lydian:     { '1-2': [5, 6, 3], '1-2-5': [1, 6, 3] },
  mixolydian: { '1-7': [4, 5, 2, 6], '1-7-4': [1, 5, 6] }
});

/**
 * Zwraca rekomendowane następne akordy w wybranej skali 1–7 po aktywnym akordzie progresji,
 * biorąc pod uwagę całą historię progresji, pozycję w 4-taktowej frazie, idiomy oraz powtórzenia.
 */
export function suggestNextInScale({
  baseChord = { rootPc: 0, chordId: 'minor', bassPc: null },
  progression = null,
  activeSlotIdx = null,
  keyRootPc = 0,
  scaleId = 'natural_minor',
  sevenths = false,
  style = 'auto',
  phraseLength = 4,
  directionMode = 'auto',
  scaleFreedom = 'strict',
  accMode = 0
} = {}) {
  const effDirection = ['auto', 'sustain', 'resolve'].includes(directionMode) ? directionMode : 'auto';
  const effFreedom = (scaleFreedom === 'practical') ? 'practical' : 'strict';
  const effStyle = ['triad', 'seventh', 'no3', 'power'].includes(style)
    ? style
    : (sevenths ? 'seventh' : inferProgressionStyleFromChord(baseChord?.chordId || 'major'));
  const pLen = [0, 3, 4, 6, 8].includes(Number(phraseLength)) ? Number(phraseLength) : 4;
  const degData = getScaleDiatonicDegrees(keyRootPc, scaleId, {
    sevenths: effStyle === 'seventh',
    style: effStyle,
    scaleFreedom: effFreedom,
    accMode
  });
  const scalePcSet = new Set(degData.scalePcs || []);
  const baseRoot = normPc(baseChord?.rootPc ?? degData.keyRootPc);
  const baseChordId = baseChord?.chordId || 'major';
  const basePcs = new Set(chordToPitchClasses(baseRoot, baseChordId, baseChord?.bassPc ?? null));

  const rootToDegree = new Map();
  degData.degrees.forEach(d => {
    rootToDegree.set(d.rootPc, d.degree);
  });

  const fullProg = (Array.isArray(progression) && progression.length > 0)
    ? progression
    : (baseChord ? [baseChord] : []);
  const effIdx = (Number.isInteger(activeSlotIdx) && activeSlotIdx >= 0 && activeSlotIdx < fullProg.length)
    ? activeSlotIdx
    : (fullProg.length - 1);
  const historyChords = fullProg.slice(0, Math.max(1, effIdx + 1));

  const mapChordToDeg = ch => {
    if (!ch || !Number.isFinite(ch.rootPc)) return null;
    return rootToDegree.get(normPc(ch.rootPc)) ?? null;
  };

  const fullDegrees = fullProg.map(mapChordToDeg);
  const historyDegrees = historyChords.map(mapChordToDeg);

  const usedDegreeCounts = {};
  fullDegrees.forEach(deg => {
    if (deg) usedDegreeCounts[deg] = (usedDegreeCounts[deg] || 0) + 1;
  });

  const usedHistoryCounts = {};
  historyDegrees.forEach(deg => {
    if (deg) usedHistoryCounts[deg] = (usedHistoryCounts[deg] || 0) + 1;
  });

  const baseDegObj = degData.degrees.find(d => d.rootPc === baseRoot) || null;
  const baseDegNum = baseDegObj ? baseDegObj.degree : (historyDegrees[historyDegrees.length - 1] ?? null);
  const scaleKey = degData.scale.id;
  const transMap = SCALE_DEGREE_TRANSITIONS[scaleKey] || SCALE_DEGREE_TRANSITIONS.natural_minor;
  const baseOrder = (baseDegNum && transMap[baseDegNum]) ? transMap[baseDegNum] : null;
  const cad = SCALE_CADENCE_TO_TONIC[scaleKey] || SCALE_CADENCE_TO_TONIC.natural_minor;
  const sustainCfg = SCALE_MOOD_SUSTAIN[scaleKey] || SCALE_MOOD_SUSTAIN.natural_minor;

  let effBarsBefore = 0;
  for (const ch of historyChords) effBarsBefore += (ch?.bars === 2 ? 2 : 1);
  const totalBars = fullProg.reduce((sum, ch) => sum + (ch?.bars === 2 ? 2 : 1), 0);

  const barInPhrase = pLen > 0 ? ((effBarsBefore % pLen) + 1) : (effBarsBefore + 1);
  const phraseCycleStartBar = pLen > 0 ? Math.floor(effBarsBefore / pLen) * pLen : 0;
  const phraseDegrees = [];
  let scanBar = 0;
  for (let i = 0; i < historyChords.length; i++) {
    const chBars = (historyChords[i]?.bars === 2) ? 2 : 1;
    if (scanBar >= phraseCycleStartBar && historyDegrees[i]) {
      phraseDegrees.push(historyDegrees[i]);
    }
    scanBar += chBars;
  }
  const phraseFirstDegree = phraseDegrees[0] || historyDegrees.find(Boolean) || 1;
  const prev2Deg = historyDegrees.length >= 2 ? historyDegrees[historyDegrees.length - 2] : null;
  const isCadenceBar = effDirection === 'resolve'
    ? true
    : (effDirection === 'sustain' ? false : (pLen > 0 && barInPhrase === pLen));
  const isDevBar = effDirection === 'sustain'
    ? true
    : (effDirection === 'resolve' ? false : (pLen >= 4 && barInPhrase >= 3 && !isCadenceBar));
  const isStartBar = effDirection === 'auto' ? (pLen > 0 && barInPhrase === 1) : false;

  const nonNullHist = historyDegrees.filter(Boolean);
  const tail3 = nonNullHist.length >= 3 ? nonNullHist.slice(-3).join('-') : '';
  const tail2 = nonNullHist.length >= 2 ? nonNullHist.slice(-2).join('-') : '';

  const isMinFam = !!degData.scale.isMinorFamily;
  const idiom3Map = isMinFam ? MINOR_IDIOM_3GRAM : MAJOR_IDIOM_3GRAM;
  const idiom2Map = isMinFam ? MINOR_IDIOM_2GRAM : MAJOR_IDIOM_2GRAM;
  const modalMap = MODAL_IDIOM_OVERRIDES[scaleKey] || {};

  const idiom3List = (tail3 && (modalMap[tail3] || idiom3Map[tail3])) || null;
  const idiom2List = (tail2 && (modalMap[tail2] || idiom2Map[tail2])) || null;
  const idiom3Weights = [6.5, 4.6, 2.8, 1.4];
  const idiom2Weights = [4.5, 3.0, 1.8, 0.9];
  const sustainIdiom2Weights = [2.2, 1.5, 0.9, 0.45];

  const scoredCandidates = degData.degrees
    .filter(d => d.degree !== baseDegNum && d.rootPc !== baseRoot)
    .map(d => {
      const pcs = chordToPitchClasses(d.rootPc, d.chordId);
      const sharedCount = pcs.filter(p => basePcs.has(p)).length;

      // 1. Bazowa siła przejścia z bieżącego stopnia (podporządkowana idiomom 2- i 3-akordowym)
      const transIdx = baseOrder ? baseOrder.indexOf(d.degree) : -1;
      let score = baseOrder
        ? (transIdx >= 0 ? (6 - transIdx) * 0.55 : 0.3)
        : (sharedCount * 1.2 + ((d.degree === 1 || d.degree === 5) ? 0.8 : 0));

      // 2. Dopasowanie klasycznych idiomów 2- i 3-akordowych
      let isIdiomHit = false;
      const allowResolveIdiom = effDirection !== 'resolve'
        || d.degree === 1
        || cad.primary.includes(d.degree)
        || cad.secondary.includes(d.degree);
      if (effDirection === 'sustain') {
        if (idiom2List && d.degree !== 1) {
          const i2 = idiom2List.indexOf(d.degree);
          if (i2 >= 0) {
            score += sustainIdiom2Weights[i2] ?? 0.35;
            isIdiomHit = true;
          }
        }
      } else if (allowResolveIdiom && idiom3List) {
        const i3 = idiom3List.indexOf(d.degree);
        if (i3 >= 0) {
          score += idiom3Weights[i3] ?? 1.0;
          isIdiomHit = true;
        }
      } else if (allowResolveIdiom && idiom2List) {
        const i2 = idiom2List.indexOf(d.degree);
        if (i2 >= 0) {
          score += idiom2Weights[i2] ?? 0.5;
          isIdiomHit = true;
        }
      }

      // 3. Pozycja w 4-taktowej frazie i kierunek progresji (Auto / Podtrzymaj nastrój / Zakończ)
      const usedInPhraseCount = phraseDegrees.filter(x => x === d.degree).length;
      const usedInHistoryCount = usedHistoryCounts[d.degree] || 0;
      const baseIsPrimaryCad = baseDegNum !== null && cad.primary.includes(baseDegNum);
      const baseIsSecondaryCad = baseDegNum !== null && cad.secondary.includes(baseDegNum);
      let isCadenceTurnaround = false;
      let isClosedEnding = false;
      let isMoodSustain = false;
      let isDeceptiveMove = false;

      if (effDirection === 'resolve') {
        if (d.degree === 1) {
          score += baseIsPrimaryCad ? 6.2 : (baseIsSecondaryCad ? 5.6 : 5.4);
          isClosedEnding = true;
        } else if (cad.primary.includes(d.degree)) {
          score += 3.8;
          isCadenceTurnaround = true;
        } else if (cad.secondary.includes(d.degree)) {
          score += 2.4;
          isCadenceTurnaround = true;
        } else {
          score -= 2.6;
        }
      } else if (effDirection === 'sustain') {
        if (d.degree === 1) {
          score -= 3.0;
        } else {
          if (sustainCfg.core.includes(d.degree)) {
            score += 3.0;
            isMoodSustain = true;
          } else if (sustainCfg.secondary.includes(d.degree)) {
            score += 1.0;
            isMoodSustain = true;
          }
          if (cad.primary.includes(d.degree) && !sustainCfg.core.includes(d.degree)) {
            score -= 1.8;
          }
          if ((baseIsPrimaryCad || baseDegNum === 5) && sustainCfg.deceptive.includes(d.degree)) {
            score += 2.2;
            isDeceptiveMove = true;
          }
          if (effFreedom === 'practical' && effStyle === 'power' && isMinFam && d.degree === 2 &&
              (baseDegNum === 3 || baseDegNum === 1 || baseDegNum === 6)) {
            score += 2.8;
            isMoodSustain = true;
          }
          if (usedInPhraseCount === 0) {
            score += 1.2;
          }
        }
      } else if (isCadenceBar) {
        if (phraseFirstDegree === 1) {
          if (cad.primary.includes(d.degree)) {
            score += 3.0;
            isCadenceTurnaround = true;
          } else if (cad.secondary.includes(d.degree)) {
            score += 1.6;
            isCadenceTurnaround = true;
          } else if (d.degree === 1) {
            if (baseIsPrimaryCad) {
              score += 2.6;
              isClosedEnding = true;
            } else if (baseIsSecondaryCad) {
              score += 1.2;
              isClosedEnding = true;
            } else {
              score -= 1.2; // Lekka kara tylko przy bezpośrednim skoku z I-grupy (np. 1-6-3 -> 1)
            }
          }
        } else {
          if (d.degree === phraseFirstDegree) {
            score -= 2.2;
          } else if ((transMap[d.degree] || []).slice(0, 2).includes(phraseFirstDegree)) {
            score += 2.4;
            isCadenceTurnaround = true;
          }
        }
      } else if (isDevBar) {
        if (usedInPhraseCount === 0) {
          score += 0.8;
        }
      } else if (isStartBar) {
        if (d.degree === 1) {
          score += 2.0;
        }
      }

      // 4. Zmęczenie powtórzeniami (z dopuszczeniem świadomych zakończeń na 1 oraz turnaroundów na dominantę)
      if (effDirection === 'resolve') {
        if (d.degree !== 1) {
          if (d.degree === prev2Deg) {
            score -= cad.primary.includes(d.degree) ? 1.0 : 4.5;
          } else if (usedInPhraseCount > 0) {
            score -= cad.primary.includes(d.degree) ? 1.2 : (3.2 + (usedInPhraseCount - 1) * 1.2);
          } else if (usedInHistoryCount > 0) {
            score -= 0.8;
          }
        }
      } else if (effDirection === 'sustain') {
        if (d.degree === prev2Deg) {
          score -= sustainCfg.core.includes(d.degree) ? 2.0 : 4.5;
        } else if (usedInPhraseCount > 0) {
          score -= (sustainCfg.core.includes(d.degree) ? 2.4 : 3.4) + (usedInPhraseCount - 1) * 1.2;
        } else if (usedInHistoryCount > 0) {
          score -= 0.8;
        }
      } else {
        if (d.degree === prev2Deg) {
          if (isCadenceBar && cad.primary.includes(d.degree)) {
            score -= 1.6;
          } else {
            score += (isStartBar ? -1.8 : -4.5);
          }
        } else if (usedInPhraseCount > 0) {
          if (isClosedEnding && d.degree === 1) {
            score -= (baseIsPrimaryCad ? 1.0 : 1.8);
          } else {
            score -= (3.2 + (usedInPhraseCount - 1) * 1.2);
          }
        } else if (usedInHistoryCount > 0) {
          if (!(isStartBar && d.degree === 1)) {
            score -= 0.8;
          }
        }
      }

      // 5. Mikrowaga za płynność prowadzenia głosów (1-2 wspólne składniki) + kara stabilności dla zmniejszonych
      if (sharedCount === 1 || sharedCount === 2) {
        score += (effDirection === 'sustain' ? 1.1 : 0.35);
      }
      const isDiminished = (d.chordId === 'dim' || d.chordId === 'm7b5' || d.chordId === 'dim7' || d.chordId === '5b5');
      if (isDiminished) {
        let dimPenalty;
        if (effDirection === 'sustain') {
          dimPenalty = (scaleKey === 'harmonic_minor' || effStyle === 'seventh') ? 2.0 : 3.4;
        } else if (effDirection === 'resolve') {
          if (d.degree === 2 && cad.secondary.includes(2)) {
            dimPenalty = 0.4;
          } else if (d.degree === 7 && cad.secondary.includes(7)) {
            dimPenalty = 1.2;
          } else {
            dimPenalty = (scaleKey === 'harmonic_minor' || effStyle === 'seventh') ? 1.4 : 3.2;
          }
        } else {
          const isStepwiseMinorCadence = isCadenceBar && d.degree === 2 && (baseDegNum === 3 || baseDegNum === 6);
          dimPenalty = isStepwiseMinorCadence
            ? 0.4
            : ((scaleKey === 'harmonic_minor' || effStyle === 'seventh') ? 1.4 : 3.2);
        }
        score -= dimPenalty;
      }

      const alreadyUsed = usedInHistoryCount > 0;
      return {
        deg: d,
        sharedCount,
        score,
        transIdx: transIdx >= 0 ? transIdx : 99,
        alreadyUsed,
        usedCount: usedDegreeCounts[d.degree] || 0,
        isCadenceTurnaround,
        isClosedEnding,
        isIdiomHit,
        isMoodSustain,
        isDeceptiveMove,
        isOutsideScale: Boolean(d.isOutsideScale),
        outsideNotes: Array.isArray(d.outsideNotes) ? d.outsideNotes : [],
        isBorrowedExtra: false
      };
    })
    .sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
      if (a.alreadyUsed !== b.alreadyUsed) return a.alreadyUsed ? 1 : -1;
      if (a.transIdx !== b.transIdx) return a.transIdx - b.transIdx;
      return a.deg.degree - b.deg.degree;
    });

  let finalRankedPool = scoredCandidates;
  if (effFreedom === 'practical') {
    const existingKeys = new Set(scoredCandidates.map(e => `${e.deg.rootPc}:${e.deg.chordId}`));
    const fullProgKeys = new Set(fullProg.map(ch => `${normPc(ch?.rootPc ?? 0)}:${ch?.chordId || 'major'}`));
    const borrowedSpecs = isMinFam
      ? [
          ...(effStyle !== 'power' ? [
            {
              offset: 2,
              chordId: effStyle === 'seventh' ? 'm7' : (effStyle === 'no3' ? '7no3' : 'minor'),
              roman: 'ii (Dorycki)',
              feelPl: 'Płynne rozwinięcie (Dorycki ii)',
              modeAffinity: 'sustain'
            },
            {
              offset: 5,
              chordId: effStyle === 'seventh' ? 'maj7' : (effStyle === 'no3' ? 'maj7no3' : 'major'),
              roman: 'IV (Dorycki)',
              feelPl: 'Rozjaśnienie klimatu (IV)',
              modeAffinity: 'sustain'
            },
            {
              offset: 7,
              chordId: effStyle === 'seventh' ? '7' : 'major',
              roman: effStyle === 'seventh' ? 'V7' : 'V',
              feelPl: 'Mocna kadencja harmoniczna → 1',
              modeAffinity: 'resolve'
            }
          ] : []),
          {
            offset: 1,
            chordId: effStyle === 'power' ? '5' : (effStyle === 'seventh' ? 'maj7' : 'major'),
            roman: effStyle === 'power' ? '♭II5' : '♭II',
            feelPl: 'Mroczny zwrot frygijski → 1',
            modeAffinity: 'resolve'
          }
        ]
      : [
          {
            offset: 5,
            chordId: effStyle === 'seventh' ? 'm7' : 'minor',
            roman: 'iv (Pożyczka)',
            feelPl: 'Nostalgiczna kadencja iv → I',
            modeAffinity: 'resolve'
          },
          {
            offset: 10,
            chordId: effStyle === 'power' ? '5' : (effStyle === 'seventh' ? '7' : 'major'),
            roman: effStyle === 'power' ? '♭VII5' : '♭VII',
            feelPl: 'Rockowy zwrot ♭VII',
            modeAffinity: 'both'
          },
          ...(effStyle !== 'power' ? [
            {
              offset: 2,
              chordId: effStyle === 'seventh' ? '7' : 'major',
              roman: effStyle === 'seventh' ? 'II7' : 'II',
              feelPl: 'Uniesienie / kolor spoza skali',
              modeAffinity: 'sustain'
            }
          ] : [])
        ];

    const borrowedCandidates = [];
    for (const sp of borrowedSpecs) {
      const rPc = normPc(degData.keyRootPc + sp.offset);
      const k = `${rPc}:${sp.chordId}`;
      if (rPc === baseRoot && sp.chordId === baseChordId) continue;
      if (existingKeys.has(k)) continue;
      const pcs = chordToPitchClasses(rPc, sp.chordId);
      const outsideNotes = pcs.filter(p => !scalePcSet.has(p)).map(p => getNoteLabel(p, accMode));
      if (outsideNotes.length === 0) continue;
      const sharedCount = pcs.filter(p => basePcs.has(p)).length;
      const alreadyUsed = fullProgKeys.has(k);
      let bScore = 3.2;
      if (effDirection === 'sustain') {
        bScore = sp.modeAffinity === 'sustain' ? 5.6 : (sp.modeAffinity === 'both' ? 5.1 : 2.8);
      } else if (effDirection === 'resolve') {
        bScore = sp.modeAffinity === 'resolve' ? 6.1 : (sp.modeAffinity === 'both' ? 5.0 : 2.4);
      } else {
        bScore = (sp.modeAffinity === 'resolve' && isCadenceBar) ? 4.9 : (sp.modeAffinity === 'sustain' ? 4.5 : 4.2);
      }
      if (sharedCount === 1 || sharedCount === 2) bScore += 0.5;
      if (alreadyUsed) bScore -= 2.4;

      borrowedCandidates.push({
        deg: {
          degree: 0,
          rootPc: rPc,
          chordId: sp.chordId,
          symbol: formatChordSymbol(rPc, sp.chordId, { accMode }),
          roman: sp.roman,
          feelPl: sp.feelPl
        },
        sharedCount,
        score: bScore,
        transIdx: 50,
        alreadyUsed,
        usedCount: alreadyUsed ? 1 : 0,
        isCadenceTurnaround: sp.modeAffinity === 'resolve',
        isClosedEnding: false,
        isIdiomHit: false,
        isMoodSustain: sp.modeAffinity === 'sustain' || sp.modeAffinity === 'both',
        isDeceptiveMove: false,
        isOutsideScale: true,
        outsideNotes,
        isBorrowedExtra: true
      });
    }

    const merged = [...scoredCandidates, ...borrowedCandidates].sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
      if (a.alreadyUsed !== b.alreadyUsed) return a.alreadyUsed ? 1 : -1;
      if (a.isOutsideScale !== b.isOutsideScale) return a.isOutsideScale ? 1 : -1;
      return a.deg.degree - b.deg.degree;
    });

    // Zachowaj równowagę: maks. 2 poza skalą i min. 2 diatoniczne (jeśli dostępne)
    const pureDiatonicCount = merged.filter(e => !e.isOutsideScale).length;
    const minDiatonic = Math.min(2, pureDiatonicCount);
    const chosen = [];
    const chosenSet = new Set();
    let outCnt = 0;
    let diaCnt = 0;

    for (const entry of merged) {
      if (chosen.length >= 4) break;
      const key = `${entry.deg.rootPc}:${entry.deg.chordId}`;
      if (chosenSet.has(key)) continue;
      if (entry.isOutsideScale) {
        if (outCnt >= 2) continue;
        const slotsLeftAfterThis = 4 - chosen.length - 1;
        if (diaCnt + slotsLeftAfterThis < minDiatonic) continue;
        outCnt++;
      } else {
        diaCnt++;
      }
      chosen.push(entry);
      chosenSet.add(key);
    }
    if (chosen.length < 4) {
      for (const entry of merged) {
        if (chosen.length >= 4) break;
        const key = `${entry.deg.rootPc}:${entry.deg.chordId}`;
        if (!chosenSet.has(key)) {
          chosen.push(entry);
          chosenSet.add(key);
        }
      }
    }
    finalRankedPool = chosen;
  }

  const recommendedNext = finalRankedPool.slice(0, 4).map((entry, i) => {
    const d = entry.deg;
    const reasonPl = entry.sharedCount > 0 ? `${entry.sharedCount} wsp. · ${d.feelPl}` : d.feelPl;
    let roleTagPl = 'Świeży krok';
    if (entry.isBorrowedExtra) {
      roleTagPl = entry.isCadenceTurnaround ? 'Finał +kolor' : 'Kolor spoza skali';
    } else if (effDirection === 'sustain') {
      if (entry.isDeceptiveMove) {
        roleTagPl = 'Zwodniczy zwrot';
      } else if (sustainCfg.core.includes(d.degree) && entry.sharedCount >= 1) {
        roleTagPl = 'Podtrzymuje nastrój';
      } else if (entry.isMoodSustain) {
        roleTagPl = 'Płynne rozwinięcie';
      } else if (!entry.alreadyUsed) {
        roleTagPl = 'Świeży kolor';
      } else if (d.degree === prev2Deg) {
        roleTagPl = 'Nawrót motywu';
      } else {
        roleTagPl = 'Kontynuacja';
      }
    } else if (effDirection === 'resolve') {
      if (entry.isClosedEnding && d.degree === 1) {
        roleTagPl = 'Zakończenie → 1';
      } else if (cad.primary.includes(d.degree)) {
        roleTagPl = 'Finał → 1';
      } else if (cad.secondary.includes(d.degree)) {
        roleTagPl = 'Kadencja → 1';
      } else {
        roleTagPl = 'Domknięcie';
      }
    } else {
      if (entry.isClosedEnding && d.degree === 1) {
        roleTagPl = 'Zakończenie → 1';
      } else if (isStartBar && d.degree === 1) {
        roleTagPl = 'Powrót do 1';
      } else if (entry.isCadenceTurnaround && isCadenceBar) {
        roleTagPl = phraseFirstDegree === 1 ? 'Finał → 1' : 'Domknięcie';
      } else if (entry.isIdiomHit) {
        roleTagPl = 'Klasyczny ruch';
      } else if (!entry.alreadyUsed) {
        roleTagPl = isDevBar ? 'Nowy kolor' : 'Świeży krok';
      } else if (isStartBar && baseDegNum === 5 && d.degree === 6) {
        roleTagPl = 'Zwodniczy zwrot';
      } else if (d.degree === 1) {
        roleTagPl = 'Powrót do bazy';
      } else if (d.degree === prev2Deg) {
        roleTagPl = 'Nawrót motywu';
      } else if (cad.primary.includes(d.degree) || cad.secondary.includes(d.degree)) {
        roleTagPl = 'Napięcie → 1';
      } else {
        roleTagPl = 'Powrót harmoniczny';
      }
    }

    return {
      degree: d.degree,
      rootPc: d.rootPc,
      chordId: d.chordId,
      symbol: d.symbol,
      roman: d.roman,
      feelPl: d.feelPl,
      reasonPl,
      sharedCount: entry.sharedCount,
      alreadyUsed: entry.alreadyUsed,
      usedCount: entry.usedCount,
      isCadenceTurnaround: entry.isCadenceTurnaround,
      isClosedEnding: entry.isClosedEnding,
      isIdiomHit: entry.isIdiomHit,
      isMoodSustain: entry.isMoodSustain,
      isDeceptiveMove: entry.isDeceptiveMove,
      isOutsideScale: Boolean(entry.isOutsideScale),
      outsideNotes: Array.isArray(entry.outsideNotes) ? entry.outsideNotes : [],
      roleTagPl,
      rank: i + 1
    };
  });

  const degreeRanks = {};
  recommendedNext.forEach(item => {
    if (item.degree > 0) degreeRanks[item.degree] = item.rank;
  });

  const degreeMeta = {};
  degData.degrees.forEach(d => {
    const uCount = usedDegreeCounts[d.degree] || 0;
    const rank = degreeRanks[d.degree] || 0;
    const recItem = rank ? recommendedNext[rank - 1] : null;
    degreeMeta[d.degree] = {
      rank,
      alreadyUsed: (usedHistoryCounts[d.degree] || 0) > 0,
      usedCount: uCount,
      roleTagPl: recItem ? recItem.roleTagPl : (uCount > 0 ? 'W progresji' : '')
    };
  });

  let phraseHintPl = pLen > 0
    ? `Takt ${barInPhrase}/${pLen} — otwarcie progresji (wyjście z bazy)`
    : `Takt ${effBarsBefore + 1} (tryb dowolny)`;
  if (effDirection === 'sustain') {
    phraseHintPl = 'Podtrzymanie nastroju — płynne rozwinięcie bez zamykania kadencji';
  } else if (effDirection === 'resolve') {
    phraseHintPl = 'Zakończenie progresji — rozwiązanie na 1 lub mocna kadencja zamykająca';
  } else if (isDevBar) {
    phraseHintPl = `Takt ${barInPhrase}/${pLen} — rozwinięcie (preferowane nowe stopnie)`;
  } else if (isCadenceBar) {
    phraseHintPl = phraseFirstDegree === 1
      ? `Takt ${pLen}/${pLen} — kadencja zamykająca pętlę do 1`
      : `Takt ${pLen}/${pLen} — domknięcie frazy do stopnia ${phraseFirstDegree}`;
  } else if (isStartBar) {
    phraseHintPl = `Takt ${effBarsBefore + 1} — nowa fraza (powrót do 1 lub rozwinięcie)`;
  }

  let colorSpecs;
  if (effDirection === 'sustain') {
    colorSpecs = isMinFam
      ? [
          { offset: 5, chordId: 'major', roman: 'IV',     feelPl: 'Doryckie podtrzymanie' },
          { offset: 8, chordId: 'maj7',  roman: 'VImaj7', feelPl: 'Filmowy, płynący nastrój' },
          { offset: 2, chordId: 'sus2',  roman: 'IIsus2', feelPl: 'Zawieszony klimat' }
        ]
      : [
          { offset: 5,  chordId: 'maj7',  roman: 'IVmaj7', feelPl: 'Otwarte, płynące brzmienie' },
          { offset: 9,  chordId: 'm7',    roman: 'vi7',    feelPl: 'Ciepłe podtrzymanie' },
          { offset: 10, chordId: 'major', roman: 'bVII',   feelPl: 'Rockowa przestrzeń' }
        ];
  } else if (effDirection === 'resolve') {
    colorSpecs = isMinFam
      ? [
          { offset: 7, chordId: '7',     roman: 'V7',         feelPl: 'Kadencja harmoniczna → 1' },
          { offset: 1, chordId: 'major', roman: 'bII',        feelPl: 'Kadencja neapolitańska → 1' },
          { offset: 0, chordId: 'major', roman: 'I (Pikard.)', feelPl: 'Jasny finał durowy' }
        ]
      : [
          { offset: 5,  chordId: 'minor', roman: 'iv',   feelPl: 'Kadencja molowa iv → I' },
          { offset: 10, chordId: 'major', roman: 'bVII', feelPl: 'Rockowe zamknięcie bVII → I' },
          { offset: 7,  chordId: '7',     roman: 'V7',   feelPl: 'Dominanta V7 → I' }
        ];
  } else {
    colorSpecs = isMinFam
      ? [
          { offset: 7, chordId: '7',     roman: 'V7',  feelPl: isCadenceBar ? 'Kadencja harmoniczna → 1' : 'Mocny ciąg → i' },
          { offset: 5, chordId: 'major', roman: 'IV',  feelPl: 'Doryckie rozjaśnienie' },
          { offset: 1, chordId: 'major', roman: 'bII', feelPl: 'Neapolitański / mrok' }
        ]
      : [
          { offset: 5,  chordId: 'minor', roman: 'iv',   feelPl: 'Filmowa nostalgia' },
          { offset: 10, chordId: 'major', roman: 'bVII', feelPl: 'Rockowy zwrot' },
          { offset: 8,  chordId: 'major', roman: 'bVI',  feelPl: 'Epicki kontrast' }
        ];
  }

  const colorNext = colorSpecs
    .map(sp => {
      const r = normPc(degData.keyRootPc + sp.offset);
      return {
        rootPc: r,
        chordId: sp.chordId,
        symbol: formatChordSymbol(r, sp.chordId, { accMode }),
        roman: sp.roman,
        feelPl: sp.feelPl
      };
    })
    .filter(c => !(c.rootPc === baseRoot && c.chordId === baseChordId));

  return {
    baseDegree: baseDegNum,
    resolvedStyle: effStyle,
    directionMode: effDirection,
    scaleFreedom: effFreedom,
    phraseLength: pLen,
    totalBars,
    barInPhrase,
    nextBarNumber: effBarsBefore + 1,
    phraseHintPl,
    usedDegreeCounts,
    degreeMeta,
    recommendedNext,
    degreeRanks,
    colorNext
  };
}

/**
 * Proponuje 3–4 praktyczne warianty urozmaicenia bieżącej progresji (np. na ostatni takt lub sekcję „Wariant B”).
 * Celowo wykorzystuje pożyczki spoza ścisłej skali na prymach skali i klasycznych zamiennikach.
 */
export function suggestProgressionTwists({
  progression = [],
  activeSlotIdx = null,
  keyRootPc = 0,
  scaleId = 'natural_minor',
  style = 'auto',
  accMode = 0
} = {}) {
  const root = normPc(keyRootPc);
  const scale = COMPOSER_SCALE_MAP.get(scaleId) || COMPOSER_SCALE_MAP.get('natural_minor');
  const scalePcSet = new Set(scale.intervals.map(iv => normPc(root + iv)));
  const prog = Array.isArray(progression) ? progression : [];
  const lastIdx = (Number.isInteger(activeSlotIdx) && activeSlotIdx >= 0 && activeSlotIdx < prog.length)
    ? prog.length - 1
    : prog.length - 1;
  const lastSlot = lastIdx >= 0 ? prog[lastIdx] : null;
  const effStyle = ['triad', 'seventh', 'no3', 'power'].includes(style)
    ? style
    : inferProgressionStyleFromChord(lastSlot?.chordId || (scale.isMinorFamily ? 'minor' : 'major'));

  const isPower = (effStyle === 'power');
  const isSev = (effStyle === 'seventh');
  const rawSpecs = scale.isMinorFamily
    ? [
        {
          id: 'dorian_ii_power',
          offset: 2,
          chordId: isPower ? '5' : (isSev ? 'm7' : 'minor'),
          roman: isPower ? 'ii5' : 'ii',
          labelPl: 'Zejście przez II stopień',
          feelPl: 'Praktyczne napięcie na kwincie (F) bez zamykania'
        },
        {
          id: 'phrygian_b2',
          offset: 1,
          chordId: isPower ? '5' : (isSev ? 'maj7' : 'major'),
          roman: isPower ? '♭II5' : '♭II',
          labelPl: 'Mroczny finał ♭II → 1',
          feelPl: 'Półtonowe ciążenie neapolitańskie do bazy'
        },
        {
          id: 'harmonic_v',
          offset: 7,
          chordId: isSev ? '7' : 'major',
          roman: isSev ? 'V7' : 'V',
          labelPl: 'Mocny finał V / V7',
          feelPl: 'Podbicie tercji wielkiej na końcu frazy'
        },
        {
          id: 'dorian_iv',
          offset: 5,
          chordId: isSev ? 'maj7' : 'major',
          roman: isSev ? 'IVmaj7' : 'IV',
          labelPl: 'Rozjaśnienie (Dorycki IV)',
          feelPl: 'Oddech i świeży kontrast dla Wariantu B'
        }
      ]
    : [
        {
          id: 'borrowed_iv_min',
          offset: 5,
          chordId: isSev ? 'm7' : 'minor',
          roman: isSev ? 'iv7' : 'iv',
          labelPl: 'Nostalgiczny finał iv → I',
          feelPl: 'Filmowa pożyczka molowa na końcu'
        },
        {
          id: 'mixo_b7',
          offset: 10,
          chordId: isPower ? '5' : (isSev ? '7' : 'major'),
          roman: isPower ? '♭VII5' : '♭VII',
          labelPl: 'Rockowy zwrot ♭VII',
          feelPl: 'Energiczne wyjście spoza skali na zakończenie'
        },
        {
          id: 'lydian_ii_maj',
          offset: 2,
          chordId: isSev ? '7' : 'major',
          roman: isSev ? 'II7' : 'II',
          labelPl: 'Uniesienie na przejściu (V/V)',
          feelPl: 'Jasne podbicie nastroju w drugiej połowie'
        },
        {
          id: 'mediant_iii_maj',
          offset: 4,
          chordId: isSev ? '7' : 'major',
          roman: isSev ? 'III7' : 'III',
          labelPl: 'Kontrast wariantu B (III)',
          feelPl: 'Wyrazisty zwrot do refrenu lub mostka'
        }
      ];

  const lastRoot = lastSlot ? normPc(lastSlot.rootPc) : -1;
  const lastCid = lastSlot ? (lastSlot.chordId || 'major') : '';
  const twists = [];
  const seenKeys = new Set();

  for (const sp of rawSpecs) {
    const rPc = normPc(root + sp.offset);
    if (rPc === lastRoot && sp.chordId === lastCid) continue;
    const key = `${rPc}:${sp.chordId}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const pcs = chordToPitchClasses(rPc, sp.chordId);
    const outsideNotes = pcs.filter(p => !scalePcSet.has(p)).map(p => getNoteLabel(p, accMode));
    twists.push({
      id: sp.id,
      labelPl: sp.labelPl,
      feelPl: sp.feelPl,
      rootPc: rPc,
      chordId: sp.chordId,
      bassPc: null,
      symbol: formatChordSymbol(rPc, sp.chordId, { accMode }),
      roman: sp.roman,
      isOutsideScale: outsideNotes.length > 0,
      outsideNotes
    });
  }
  return twists.slice(0, 4);
}

export function countSkippedMiddleStrings(frets = []) {
  if (!Array.isArray(frets) || frets.length === 0) return 0;
  let first = -1;
  let last = -1;
  for (let s = 0; s < frets.length; s++) {
    if (Number.isFinite(frets[s]) && frets[s] >= 0) {
      if (first < 0) first = s;
      last = s;
    }
  }
  if (first < 0 || last <= first) return 0;
  let skipped = 0;
  for (let s = first + 1; s < last; s++) {
    if (!Number.isFinite(frets[s]) || frets[s] < 0) skipped++;
  }
  return skipped;
}

export function getRelativeShapeContour(frets = []) {
  if (!Array.isArray(frets)) return { offsets: [], contiguous: false };
  const active = [];
  let minPositive = Infinity;
  for (let s = 0; s < frets.length; s++) {
    const f = frets[s];
    if (Number.isFinite(f) && f >= 0) {
      active.push({ s, f });
      if (f > 0 && f < minPositive) minPositive = f;
    }
  }
  if (active.length === 0) return { offsets: [], contiguous: false };
  const baseFret = Number.isFinite(minPositive) ? minPositive : 0;
  return {
    offsets: active.map(x => (x.f === 0 ? -baseFret : (x.f - baseFret))),
    contiguous: countSkippedMiddleStrings(frets) === 0
  };
}

/**
 * Wylicza profil wysokościowo-oktawowy chwytu (basowe MIDI, średnie MIDI, oktawa, rejestr strun).
 */
export function computeVoicingPitchProfile(voicing, openMidis = [40, 45, 50, 55, 59, 64]) {
  const frets = Array.isArray(voicing?.frets) ? voicing.frets : [];
  const baseOpen = Array.isArray(openMidis) && openMidis.length >= 4 ? openMidis : [40, 45, 50, 55, 59, 64];
  const midis = [];
  let sumStr = 0;
  for (let s = 0; s < Math.min(frets.length, baseOpen.length); s++) {
    const f = frets[s];
    if (Number.isFinite(f) && f >= 0) {
      midis.push(baseOpen[s] + f);
      sumStr += s;
    }
  }
  if (midis.length === 0) {
    return {
      midis: [],
      lowestMidi: null,
      highestMidi: null,
      avgMidi: null,
      lowestOctave: null,
      avgString: 0,
      avgFret: computeVoicingAvgFret(voicing),
      registerId: 'mid',
      registerLabelPl: 'Środek'
    };
  }
  midis.sort((a, b) => a - b);
  const lowestMidi = midis[0];
  const highestMidi = midis[midis.length - 1];
  const avgMidi = midis.reduce((acc, m) => acc + m, 0) / midis.length;
  const avgString = sumStr / midis.length;
  const lowestOctave = Math.floor(lowestMidi / 12) - 1;
  let registerId = 'mid';
  let registerLabelPl = `Okt. ${lowestOctave} · Środek`;
  if (avgMidi < 55) {
    registerId = 'low';
    registerLabelPl = `Okt. ${lowestOctave} · Bas`;
  } else if (avgMidi >= 64) {
    registerId = 'high';
    registerLabelPl = `Okt. ${lowestOctave} · Góra`;
  }
  return {
    midis,
    lowestMidi,
    highestMidi,
    avgMidi,
    lowestOctave,
    avgString,
    avgFret: computeVoicingAvgFret(voicing),
    registerId,
    registerLabelPl
  };
}

/**
 * Wyznacza bazową tonikę piosenki (MIDI + oktawę, np. G#2) z progresji, kotwicząc prowadzenie głosów.
 */
export function computeTonicAnchorMidi({
  progression = [],
  voicingsBySlot = [],
  keyRootPc = 0,
  openMidis = [40, 45, 50, 55, 59, 64],
  accMode = 0
} = {}) {
  const kPc = normPc(keyRootPc);
  const baseOpen = Array.isArray(openMidis) && openMidis.length >= 4 ? openMidis : [40, 45, 50, 55, 59, 64];
  let chosenMidi = null;

  for (let i = 0; i < (Array.isArray(progression) ? progression.length : 0); i++) {
    const sl = progression[i];
    if (!sl || normPc(sl.rootPc) !== kPc) continue;
    const v = Array.isArray(voicingsBySlot) ? voicingsBySlot[i] : null;
    if (v && Array.isArray(v.frets)) {
      const prof = computeVoicingPitchProfile(v, baseOpen);
      const exactRootMidi = prof.midis.find(m => normPc(m) === kPc);
      if (Number.isFinite(exactRootMidi)) {
        chosenMidi = exactRootMidi;
        break;
      }
      if (Number.isFinite(prof.lowestMidi)) {
        chosenMidi = prof.lowestMidi;
        break;
      }
    }
  }

  if (chosenMidi === null && Array.isArray(voicingsBySlot) && voicingsBySlot[0]) {
    const p0 = computeVoicingPitchProfile(voicingsBySlot[0], baseOpen);
    if (Number.isFinite(p0.lowestMidi)) {
      const baseOct = Math.floor(p0.lowestMidi / 12) * 12;
      const cand = [baseOct - 12 + kPc, baseOct + kPc, baseOct + 12 + kPc];
      cand.sort((a, b) => Math.abs(a - p0.lowestMidi) - Math.abs(b - p0.lowestMidi));
      chosenMidi = cand[0];
    }
  }

  if (chosenMidi === null) {
    let bestLow = Infinity;
    for (let s = 0; s < Math.min(2, baseOpen.length); s++) {
      for (let f = 0; f <= 11; f++) {
        const m = baseOpen[s] + f;
        if (normPc(m) === kPc && m < bestLow) {
          bestLow = m;
        }
      }
    }
    chosenMidi = Number.isFinite(bestLow) ? bestLow : (36 + kPc);
  }

  const tonicOctave = Math.floor(chosenMidi / 12) - 1;
  return {
    tonicMidi: chosenMidi,
    tonicOctave,
    tonicNoteLabel: `${getNoteLabel(kPc, accMode)}${tonicOctave}`
  };
}

export function annotateVoicingOctave(voicing, {
  openMidis = [40, 45, 50, 55, 59, 64],
  tonicAnchorMidi = null
} = {}) {
  const prof = computeVoicingPitchProfile(voicing, openMidis);
  let octaveRelToTonic = 0;
  let badgePl = prof.registerLabelPl;
  if (Number.isFinite(prof.lowestMidi) && Number.isFinite(tonicAnchorMidi)) {
    const semiDiff = prof.lowestMidi - tonicAnchorMidi;
    octaveRelToTonic = Math.round(semiDiff / 12);
    if (octaveRelToTonic === 0 && Math.abs(semiDiff) <= 6) {
      badgePl = `Okt. ${prof.lowestOctave} · = tonika`;
    } else if (octaveRelToTonic > 0) {
      badgePl = `Okt. ${prof.lowestOctave} · +${octaveRelToTonic} okt.`;
    } else if (octaveRelToTonic < 0) {
      badgePl = `Okt. ${prof.lowestOctave} · ${octaveRelToTonic} okt.`;
    }
  }
  return { profile: prof, octaveRelToTonic, badgePl };
}

/**
 * Wybiera indeks chwytu leżącego najbliżej pozycji kotwicy (poprzedniego akordu i toniki piosenki),
 * utrzymując ciągłość oktawy/rejestru strun lub celowo przeskakując o oktawę wyżej/niżej.
 */
export function pickClosestVoicingIndex(voicings = [], anchorFret = null, prevVoicing = null, opts = {}) {
  if (!Array.isArray(voicings) || voicings.length === 0) return 0;
  let bestIdx = 0;
  let bestScore = Infinity;
  const hasAnchor = (anchorFret !== null && anchorFret !== undefined && Number.isFinite(Number(anchorFret)));
  const target = hasAnchor ? Number(anchorFret) : 2.5;
  const prevContour = (prevVoicing && Array.isArray(prevVoicing.frets))
    ? getRelativeShapeContour(prevVoicing.frets)
    : null;

  const openMidis = (Array.isArray(opts?.openMidis) && opts.openMidis.length >= 4) ? opts.openMidis : null;
  const octaveMode = ['near', 'down', 'up', 'any'].includes(opts?.octaveMode) ? opts.octaveMode : 'near';
  const prevProf = (openMidis && prevVoicing && Array.isArray(prevVoicing.frets))
    ? computeVoicingPitchProfile(prevVoicing, openMidis)
    : null;
  const tonicAnchorMidi = Number.isFinite(opts?.tonicAnchorMidi) ? opts.tonicAnchorMidi : null;
  const prevAnchorMidi = Number.isFinite(opts?.prevAnchorMidi)
    ? opts.prevAnchorMidi
    : (prevProf?.avgMidi ?? tonicAnchorMidi);

  voicings.forEach((v, idx) => {
    const avg = computeVoicingAvgFret(v);
    const skipped = Number.isFinite(v.skippedStrings)
      ? v.skippedStrings
      : countSkippedMiddleStrings(v.frets);
    const nonRootBass = (v.rootInBass === false);
    let penalty = Math.abs(avg - target);
    if (v.usesTapping) penalty += 20;
    if (v.isSharp) penalty += 4;
    penalty += skipped * 8.0;
    if (nonRootBass) penalty += 5.0;
    if (prevContour && prevContour.offsets.length >= 2 && skipped === 0 && !v.usesTapping) {
      const curContour = getRelativeShapeContour(v.frets);
      if (curContour.contiguous && curContour.offsets.length === prevContour.offsets.length) {
        let maxDiff = 0;
        for (let i = 0; i < curContour.offsets.length; i++) {
          maxDiff = Math.max(maxDiff, Math.abs(curContour.offsets[i] - prevContour.offsets[i]));
        }
        if (maxDiff === 0) penalty -= 4.5;
        else if (maxDiff <= 1) penalty -= 1.5;
      }
    }
    if (openMidis && octaveMode !== 'any') {
      const curProf = computeVoicingPitchProfile(v, openMidis);
      if (Number.isFinite(curProf.avgMidi) && Number.isFinite(prevAnchorMidi)) {
        if (octaveMode === 'near') {
          penalty += Math.abs(curProf.avgMidi - prevAnchorMidi) * 0.55;
          if (prevProf && Number.isFinite(prevProf.avgString)) {
            penalty += Math.abs(curProf.avgString - prevProf.avgString) * 1.9;
          }
        } else if (octaveMode === 'down') {
          const targetMidi = prevAnchorMidi - 12;
          penalty += Math.abs(curProf.avgMidi - targetMidi) * 0.75;
          if (curProf.avgMidi >= prevAnchorMidi) penalty += 6.0;
          if (prevProf && Number.isFinite(prevProf.lowestMidi) && Number.isFinite(curProf.lowestMidi)) {
            const targetLow = prevProf.lowestMidi - 12;
            penalty += Math.abs(curProf.lowestMidi - targetLow) * 0.65;
            if (curProf.lowestMidi >= prevProf.lowestMidi - 5) penalty += 9.0;
          }
        } else if (octaveMode === 'up') {
          const targetMidi = prevAnchorMidi + 12;
          penalty += Math.abs(curProf.avgMidi - targetMidi) * 0.75;
          if (curProf.avgMidi <= prevAnchorMidi) penalty += 6.0;
          if (prevProf && Number.isFinite(prevProf.lowestMidi) && Number.isFinite(curProf.lowestMidi)) {
            const targetLow = prevProf.lowestMidi + 12;
            penalty += Math.abs(curProf.lowestMidi - targetLow) * 0.65;
            if (curProf.lowestMidi <= prevProf.lowestMidi + 5) penalty += 9.0;
          }
        }
      }
    }
    if (!hasAnchor) {
      penalty += avg * 0.25 + idx * 0.08;
    }
    if (penalty < bestScore) {
      bestScore = penalty;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

/**
 * Tworzy awaryjny układ progów dla akordu (do odsłuchu i eksportu, gdy backend nie zwróci chwytów).
 */
export function buildFallbackFretsForChord(rootPc, chordId = 'major', openMidis = [40, 45, 50, 55, 59, 64], a4Hz = 440) {
  const pcs = chordToPitchClasses(rootPc, chordId);
  const pcSet = new Set(pcs);
  const r = normPc(rootPc);
  const frets = [];
  const freqs = [];
  let rootPlaced = false;

  for (let s = 0; s < openMidis.length; s++) {
    const om = openMidis[s];
    let chosen = -1;
    if (!rootPlaced && s <= 2) {
      for (let f = 0; f <= 11; f++) {
        if (((om + f) % 12 + 12) % 12 === r) {
          chosen = f;
          rootPlaced = true;
          break;
        }
      }
    }
    if (chosen < 0 && rootPlaced) {
      for (let f = 0; f <= 7; f++) {
        const pc = ((om + f) % 12 + 12) % 12;
        if (pcSet.has(pc)) {
          chosen = f;
          break;
        }
      }
    }
    frets.push(chosen);
    if (chosen >= 0) {
      const midi = om + chosen;
      freqs.push(a4Hz * Math.pow(2, (midi - 69) / 12));
    }
  }
  return { frets, freqs };
}

/**
 * Porównuje wszystkie 30 typów akordów na prymie aktywnego slotu w kontekście tonacji oraz sąsiednich akordów,
 * wraz z inteligentnymi propozycjami basu łamanego (Slash Bass).
 */
export function compareChordQualitiesForSlot({
  rootPc = 0,
  currentChordId = 'major',
  currentBassPc = null,
  prevChord = null,
  nextChord = null,
  keyRootPc = 0,
  scaleId = 'natural_minor',
  accMode = 0
} = {}) {
  const r = normPc(rootPc);
  const scale = COMPOSER_SCALE_MAP.get(scaleId) || COMPOSER_SCALE_MAP.get('natural_minor');
  const kRoot = normPc(keyRootPc);
  const scaleSet = new Set(scale.intervals.map(iv => normPc(kRoot + iv)));
  const curId = getChordDef(currentChordId).id;

  const prevPcs = prevChord && Number.isFinite(prevChord.rootPc)
    ? new Set(chordToPitchClasses(prevChord.rootPc, prevChord.chordId || 'major', prevChord.bassPc ?? null))
    : new Set();
  const nextPcs = nextChord && Number.isFinite(nextChord.rootPc)
    ? new Set(chordToPitchClasses(nextChord.rootPc, nextChord.chordId || 'major', nextChord.bassPc ?? null))
    : new Set();

  const bucketOf = (defGroup) => (defGroup === 'triad' ? 'basic' : defGroup);

  const items = CHORD_DEFS.map(def => {
    const pcs = chordToPitchClasses(r, def.id, null);
    let inScaleCount = 0;
    let outsideCount = 0;
    for (const p of pcs) {
      if (scaleSet.has(p)) inScaleCount++;
      else outsideCount++;
    }
    const sharedPrev = prevPcs.size ? pcs.filter(p => prevPcs.has(p)).length : 0;
    const sharedNext = nextPcs.size ? pcs.filter(p => nextPcs.has(p)).length : 0;
    const voiceLinks = sharedPrev + sharedNext;

    let fitScore = 10 + (def.prior * 6) + (inScaleCount * 2.2) - (outsideCount * 3.4) + (voiceLinks * 0.75);
    if (outsideCount === 0) fitScore += 4.5;
    if (def.id === '5' || def.id === 'sus2' || def.id === 'sus4') fitScore += 0.4;

    let tagPl = 'Kolor · poza skalą';
    if (outsideCount === 0) {
      tagPl = voiceLinks >= 2 ? 'Idealny w skali' : 'W skali';
    } else if (outsideCount === 1 && voiceLinks >= 2) {
      tagPl = 'Płynny głos (+1 kolor)';
    } else if (def.group === 'extended') {
      tagPl = 'Jazz / Neo-Soul';
    } else if (def.group === 'altered') {
      tagPl = 'Mocne napięcie';
    } else if (def.id === 'sus2' || def.id === 'sus4' || def.id === '7no3' || def.id === 'maj7no3') {
      tagPl = 'Otwarte brzmienie';
    }

    return {
      chordId: def.id,
      group: bucketOf(def.group),
      rawGroup: def.group,
      isCurrent: def.id === curId && (currentBassPc === null || currentBassPc === undefined),
      isSameQuality: def.id === curId,
      symbol: formatChordSymbol(r, def.id, { bassPc: currentBassPc, accMode }),
      plainSymbol: formatChordSymbol(r, def.id, { accMode }),
      namePl: def.namePl,
      notes: pcs.map(p => getNoteLabel(p, accMode)),
      inScaleCount,
      outsideCount,
      isDiatonic: outsideCount === 0,
      sharedPrev,
      sharedNext,
      voiceLinks,
      fitScore,
      tagPl
    };
  }).sort((a, b) => {
    if (a.isDiatonic !== b.isDiatonic) return a.isDiatonic ? -1 : 1;
    if (Math.abs(b.fitScore - a.fitScore) > 1e-6) return b.fitScore - a.fitScore;
    return b.voiceLinks - a.voiceLinks;
  });

  // Opcje basu łamanego (przewroty i płynne zejście/podejście między sąsiadami)
  const curDef = getChordDef(curId);
  const slashBassOptions = [
    {
      bassPc: null,
      label: getNoteLabel(r, accMode),
      fullSymbol: formatChordSymbol(r, curId, { accMode }),
      rolePl: 'Pryma (bez łamania)',
      isCurrent: currentBassPc === null || currentBassPc === undefined || normPc(currentBassPc) === r
    }
  ];
  const seenBass = new Set([r]);
  const addBassOpt = (pcRaw, rolePl) => {
    const bPc = normPc(pcRaw);
    if (seenBass.has(bPc)) return;
    seenBass.add(bPc);
    slashBassOptions.push({
      bassPc: bPc,
      label: `/${getNoteLabel(bPc, accMode)}`,
      fullSymbol: formatChordSymbol(r, curId, { bassPc: bPc, accMode }),
      rolePl,
      isCurrent: currentBassPc !== null && currentBassPc !== undefined && normPc(currentBassPc) === bPc
    });
  };
  curDef.intervals.slice(1).forEach(iv => {
    const lbl = INTERVAL_LABELS_FLAT[iv % 12] || `+${iv}`;
    addBassOpt(r + iv, `Przewrót (${lbl} w basie)`);
  });
  if (nextChord && Number.isFinite(nextChord.rootPc)) {
    const nr = normPc(nextChord.rootPc);
    addBassOpt(nr + 1, `Półtonowo → ${getNoteLabel(nr, accMode)}`);
    addBassOpt(nr + 2, `Stopień → ${getNoteLabel(nr, accMode)}`);
    addBassOpt(nr + 11, `Podejście → ${getNoteLabel(nr, accMode)}`);
  }
  addBassOpt(r + 10, 'Zejście linii basu (♭7)');
  addBassOpt(r + 11, 'Zejście półtonem (7)');

  return {
    rootPc: r,
    rootLabel: getNoteLabel(r, accMode),
    currentChordId: curId,
    currentBassPc: (currentBassPc !== null && currentBassPc !== undefined) ? normPc(currentBassPc) : null,
    scaleNamePl: scale.namePl,
    items,
    slashBassOptions
  };
}

/**
 * Silnik zaawansowanej harmonii (poza zwykłą diatoniką 1–7):
 *  - Dominanty wtórne (V7/x)
 *  - Pożyczki modalne (Modal Interchange)
 *  - Substytuty trytonowe (♭II7), przejściowe #dim7 oraz aug
 *  - Medianty chromatyczne (±3 / ±4 półtony) i Line Cliché
 *  - Gotowe złożone szablony progresji transponowane na wybraną tonację
 */
export function suggestAdvancedHarmony({
  baseChord = { rootPc: 0, chordId: 'minor', bassPc: null },
  progression = [],
  activeSlotIdx = null,
  keyRootPc = 0,
  scaleId = 'natural_minor',
  accMode = 0
} = {}) {
  const kRoot = normPc(keyRootPc);
  const scale = COMPOSER_SCALE_MAP.get(scaleId) || COMPOSER_SCALE_MAP.get('natural_minor');
  const degData = getScaleDiatonicDegrees(kRoot, scale.id, { style: 'seventh', accMode });
  const isMin = !!scale.isMinorFamily;
  const baseRoot = normPc(baseChord?.rootPc ?? kRoot);
  const baseId = baseChord?.chordId || (isMin ? 'minor' : 'major');
  const basePcs = new Set(chordToPitchClasses(baseRoot, baseId, baseChord?.bassPc ?? null));

  const sharedWithBase = (rPc, cId) => {
    const pcs = chordToPitchClasses(rPc, cId);
    return pcs.filter(p => basePcs.has(p)).length;
  };

  const makeEntry = ({ rootPc, chordId, bassPc = null, roman = '', tagPl = '', feelPl = '' }) => {
    const r = normPc(rootPc);
    const b = (bassPc !== null && bassPc !== undefined) ? normPc(bassPc) : null;
    const shared = sharedWithBase(r, chordId);
    return {
      rootPc: r,
      chordId,
      bassPc: b,
      symbol: formatChordSymbol(r, chordId, { bassPc: b, accMode }),
      roman,
      tagPl,
      feelPl,
      sharedCount: shared
    };
  };

  // 1. Dominanty wtórne V7/x celujące w główne stopnie skali (omijają zdublowanie bieżącego akordu)
  const targetDegNums = isMin ? [4, 6, 3, 5, 7] : [6, 2, 5, 4, 3];
  const secondaryDominants = [];
  const seenSec = new Set();
  for (const degN of targetDegNums) {
    const td = degData.degrees.find(d => d.degree === degN);
    if (!td) continue;
    const domRoot = normPc(td.rootPc + 7);
    const domId = (td.chordId.startsWith('m') || td.chordId === 'm7') ? '7b9' : '7';
    const key = `${domRoot}:${domId}`;
    if (seenSec.has(key) || (domRoot === baseRoot && domId === baseId)) continue;
    seenSec.add(key);
    const degShort = td.roman.replace(/7|maj7|ø7/g, '');
    secondaryDominants.push(makeEntry({
      rootPc: domRoot,
      chordId: domId,
      roman: `${domId === '7b9' ? 'V7♭9' : 'V7'}/${degShort}`,
      tagPl: 'Dominanta wtórna',
      feelPl: `Mocno ciągnie → ${td.symbol}`
    }));
  }

  // 2. Pożyczki modalne (Modal Interchange)
  const modalSpecs = isMin
    ? [
        { offset: 5, chordId: 'major', roman: 'IV (Dor.)', feelPl: 'Doryckie rozjaśnienie (np. Pink Floyd)' },
        { offset: 5, chordId: '7',     roman: 'IV7',       feelPl: 'Funk/bluesowy lift z doryckiej' },
        { offset: 1, chordId: 'maj7',  roman: '♭IImaj7',   feelPl: 'Neapolitański / frygijski mrok' },
        { offset: 7, chordId: '7',     roman: 'V7 (Harm.)',feelPl: 'Klasyczna kadencja → 1' },
        { offset: 0, chordId: 'major', roman: 'I (Pikard.)',feelPl: 'Tercja pikardyjska — jasny finał' }
      ]
    : [
        { offset: 5,  chordId: 'minor', roman: 'iv',      feelPl: 'Filmowa nostalgia (Beatles/Radiohead)' },
        { offset: 5,  chordId: 'm6',    roman: 'iv6',     feelPl: 'Gorzko-słodka kadencja → I' },
        { offset: 8,  chordId: 'maj7',  roman: '♭VImaj7', feelPl: 'Epickie filmowe otwarcie' },
        { offset: 10, chordId: 'major', roman: '♭VII',    feelPl: 'Rockowy zwrot (♭VII → I)' },
        { offset: 3,  chordId: 'maj7',  roman: '♭IIImaj7',feelPl: 'Szeroka pożyczka z Eolskiej' }
      ];
  const modalInterchange = modalSpecs
    .map(sp => makeEntry({
      rootPc: kRoot + sp.offset,
      chordId: sp.chordId,
      roman: sp.roman,
      tagPl: 'Pożyczka modalna',
      feelPl: sp.feelPl
    }))
    .filter(e => !(e.rootPc === baseRoot && e.chordId === baseId));

  // 3. Substytuty trytonowe i akordy przejściowe (#dim7, aug)
  const nextIdx = (Number.isInteger(activeSlotIdx) && activeSlotIdx >= 0 && activeSlotIdx + 1 < progression.length)
    ? activeSlotIdx + 1
    : -1;
  const nextTargetRoot = nextIdx >= 0 ? normPc(progression[nextIdx].rootPc) : kRoot;
  const nextTargetLabel = getNoteLabel(nextTargetRoot, accMode);
  const tritoneRoot = normPc(nextTargetRoot + 1);
  const passingDimRoot = normPc(baseRoot + 1);

  const tritoneAndPassing = [
    makeEntry({
      rootPc: tritoneRoot,
      chordId: '9',
      roman: 'subV9',
      tagPl: 'Substytut trytonu',
      feelPl: `Schodzi półtonem → ${nextTargetLabel}`
    }),
    makeEntry({
      rootPc: tritoneRoot,
      chordId: '7',
      roman: 'subV7',
      tagPl: 'Tryton jazz/blues',
      feelPl: `Zastępuje V7 przed ${nextTargetLabel}`
    }),
    makeEntry({
      rootPc: passingDimRoot,
      chordId: 'dim7',
      roman: '♯dim7',
      tagPl: 'Przejściowy chromatyczny',
      feelPl: `Płynne przejście w górę z ${getNoteLabel(baseRoot, accMode)}`
    }),
    makeEntry({
      rootPc: baseRoot,
      chordId: 'aug',
      roman: 'V+',
      tagPl: 'Zwiększony lift',
      feelPl: 'Pcha kwintę o półton w górę'
    })
  ].filter(e => !(e.rootPc === baseRoot && e.chordId === baseId));

  // 4. Medianty chromatyczne i zejścia basu (Line Cliché / Slash)
  const medOffsets = isMin ? [4, 8, 9] : [4, 8, 9];
  const chromaticMediants = medOffsets.map(off => makeEntry({
    rootPc: baseRoot + off,
    chordId: (off === 8 || off === 4) ? 'maj7' : baseId,
    roman: off === 4 ? '♭III/♯III' : (off === 8 ? '♭VI/♯V' : 'VI/vi'),
    tagPl: 'Medianta chromatyczna',
    feelPl: 'Kinowy skok tercjowy ze wspólną nutą'
  }));
  chromaticMediants.push(makeEntry({
    rootPc: baseRoot,
    chordId: baseId,
    bassPc: baseRoot + 10,
    roman: `${getNoteLabel(baseRoot, accMode)}/♭7`,
    tagPl: 'Zejście linii basu',
    feelPl: 'Line Cliché — krok basu w dół'
  }));
  chromaticMediants.push(makeEntry({
    rootPc: baseRoot,
    chordId: baseId.startsWith('m') && baseId !== 'maj7' ? 'mMaj7' : 'maj7',
    roman: 'Line Cliché',
    tagPl: 'Ruch głosu wewnętrznego',
    feelPl: 'Chromatyczne zejście prymy → 7 → ♭7 → 6'
  }));

  // 5. Gotowe złożone szablony progresji transponowane na tonację
  const mkT = (specs) => specs.map(s => ({
    rootPc: normPc(kRoot + s.o),
    chordId: s.id,
    bassPc: s.bo !== undefined ? normPc(kRoot + s.bo) : null,
    symbol: formatChordSymbol(normPc(kRoot + s.o), s.id, {
      bassPc: s.bo !== undefined ? normPc(kRoot + s.bo) : null,
      accMode
    })
  }));

  const complexTemplates = isMin
    ? [
        {
          id: 'line_cliche_minor',
          namePl: 'Line Cliché (Molowy zjazd)',
          stylePl: 'Rock / Ballada · Stairway / Chimera',
          chords: mkT([
            { o: 0, id: 'minor' },
            { o: 0, id: 'mMaj7', bo: 11 },
            { o: 0, id: 'm7', bo: 10 },
            { o: 5, id: '7', bo: 9 }
          ])
        },
        {
          id: 'minor_jazz_ii_v_i',
          namePl: 'Molowe iiø7 – V7♭9 – i9 – IV7',
          stylePl: 'Jazz / Neo-Soul',
          chords: mkT([
            { o: 2, id: 'm7b5' },
            { o: 7, id: '7b9' },
            { o: 0, id: 'm9' },
            { o: 5, id: '7' }
          ])
        },
        {
          id: 'prog_chromatic_mediant',
          namePl: 'Prog / Filmowe Medianty (i9 – ♭VImaj7 – ♭IIImaj7 – ♭II)',
          stylePl: 'Progressive / Cinematic',
          chords: mkT([
            { o: 0, id: 'm9' },
            { o: 8, id: 'maj7' },
            { o: 3, id: 'maj7' },
            { o: 1, id: 'maj7' }
          ])
        },
        {
          id: 'tritone_minor_turn',
          namePl: 'Trytonowe zamknięcie (i(add9) – iv9 – ♭II9 – i)',
          stylePl: 'Fusion / Modern Rock',
          chords: mkT([
            { o: 0, id: 'madd9' },
            { o: 5, id: 'm9' },
            { o: 1, id: '9' },
            { o: 0, id: 'minor' }
          ])
        }
      ]
    : [
        {
          id: 'jazz_ii_v_i_alt',
          namePl: 'Jazz ii9 – V7♭9 – Imaj9 – VI7♯9',
          stylePl: 'Jazz Standard / Turnaround',
          chords: mkT([
            { o: 2, id: 'm9' },
            { o: 7, id: '7b9' },
            { o: 0, id: 'maj9' },
            { o: 9, id: '7#9' }
          ])
        },
        {
          id: 'neosoul_sec_dom',
          namePl: 'Neo-Soul z dominantą wtórną (Imaj9 – V7/vi – vi9 – IVmaj7)',
          stylePl: 'Neo-Soul / R&B',
          chords: mkT([
            { o: 0, id: 'maj9' },
            { o: 4, id: '7' },
            { o: 9, id: 'm9' },
            { o: 5, id: 'maj7' }
          ])
        },
        {
          id: 'cinematic_modal_borrow',
          namePl: 'Pożyczka modalna (I – ♭VII – ♭VImaj7 – iv6 – I)',
          stylePl: 'Film / Rock Epicki',
          chords: mkT([
            { o: 0, id: 'major' },
            { o: 10, id: 'major' },
            { o: 8, id: 'maj7' },
            { o: 5, id: 'm6' },
            { o: 0, id: 'add9' }
          ])
        },
        {
          id: 'chromatic_passing_pop',
          namePl: 'Przejściowy #dim7 (I – ♯Idim7 – ii9 – subV7)',
          stylePl: 'Pop / Fusion / Stevie',
          chords: mkT([
            { o: 0, id: 'maj7' },
            { o: 1, id: 'dim7' },
            { o: 2, id: 'm9' },
            { o: 1, id: '7' }
          ])
        }
      ];

  return {
    keyLabel: `${getNoteLabel(kRoot, accMode)} ${scale.namePl}`,
    secondaryDominants,
    modalInterchange,
    tritoneAndPassing,
    chromaticMediants,
    complexTemplates
  };
}

/**
 * Analizuje wybrany zakres progów oraz aktywne struny w prawym panelu,
 * aby dopasować zalecane typy akordów i wskazać dźwięki należące do skali.
 */
export function analyzeFretZoneChordGuidance({
  minFret = 0,
  maxFret = 24,
  disabledStrings = [],
  openMidis = [40, 45, 50, 55, 59, 64],
  keyRootPc = 0,
  scaleId = 'natural_minor'
} = {}) {
  const nStr = Array.isArray(openMidis) && openMidis.length > 0 ? openMidis.length : 6;
  const disSet = new Set(Array.isArray(disabledStrings) ? disabledStrings : []);
  const enabledStrings = [];
  for (let s = 0; s < nStr; s++) {
    if (!disSet.has(s)) enabledStrings.push(s);
  }
  const activeStringCount = enabledStrings.length;
  const hasLowStrings = enabledStrings.includes(0) || enabledStrings.includes(1);
  const hasHighStrings = enabledStrings.some(s => s >= Math.max(2, nStr - 3));

  const lo = Math.max(0, Number(minFret) || 0);
  const hi = Math.max(lo, Number(maxFret) || 24);
  let register = 'full';
  if (hi <= 5) register = 'open';
  else if (lo >= 11) register = 'high';
  else if (lo >= 4 && hi <= 14) register = 'mid';

  const kRoot = normPc(keyRootPc);
  const scale = COMPOSER_SCALE_MAP.get(scaleId) || COMPOSER_SCALE_MAP.get('natural_minor');
  const diatonicRootPcs = scale.intervals.map(iv => normPc(kRoot + iv));

  let recommendedQualityIds;
  let zoneTitlePl;
  let zoneHintPl;

  if (activeStringCount <= 3) {
    recommendedQualityIds = ['minor', 'major', '5', '7no3', 'maj7no3', 'sus2', 'sus4'];
    zoneTitlePl = `Wąski układ (${activeStringCount} str., progi ${lo}–${hi})`;
    zoneHintPl = 'Najczyściej wybrzmią triady, 1-5-7 (bez tercji), sus2/sus4 oraz power chordy (5).';
  } else if (activeStringCount <= 4 && !hasLowStrings) {
    recommendedQualityIds = ['minor', 'major', 'm7', 'maj7', '7', '7no3', 'maj7no3', 'add9', 'madd9', 'sus2'];
    zoneTitlePl = `Górne ${activeStringCount} struny (progi ${lo}–${hi})`;
    zoneHintPl = 'Idealne zwarte shell-voicingi, 7(no3), add9 i septymowe bez mulenia najniższego basu.';
  } else if (!hasHighStrings) {
    recommendedQualityIds = ['5', '7no3', 'maj7no3', 'minor', 'major', '7'];
    zoneTitlePl = `Dolne struny riffowe (progi ${lo}–${hi})`;
    zoneHintPl = 'Najlepiej brzmią power chordy (5), 1-5-7 (bez tercji) i zwarte rockowe podziały.';
  } else if (register === 'high') {
    recommendedQualityIds = ['minor', 'major', 'm7', 'maj7', 'add9', 'madd9', 'sus2', '7no3', 'maj7no3'];
    zoneTitlePl = `Wysoki rejestr (progi ${lo}–${hi})`;
    zoneHintPl = 'Stawiaj na lekkie 3–4-dźwiękowe triady, add9 i voicingi melodyczne powyżej 11. progu.';
  } else if (register === 'open') {
    recommendedQualityIds = ['major', 'minor', '7', 'maj7', 'm7', 'sus2', 'sus4', 'add9', 'madd9', '5'];
    zoneTitlePl = `Pozycja otwarta (progi ${lo}–${hi})`;
    zoneHintPl = 'Otwarte struny wzmacniają pełne chwyty dur/moll, sus2/sus4 oraz add9.';
  } else if (register === 'mid') {
    recommendedQualityIds = ['minor', 'major', 'm7', '7', 'maj7', '7no3', 'maj7no3', 'add9', 'madd9', 'm9'];
    zoneTitlePl = `Środek gryfu (progi ${lo}–${hi})`;
    zoneHintPl = 'Najwygodniejsza strefa dla chwytów CAGED, septymowych, nonowych oraz 7(no3)/maj7(no3).';
  } else {
    recommendedQualityIds = ['major', 'minor', 'm7', 'maj7', '7', 'add9', 'madd9', 'sus2', 'sus4', '5'];
    zoneTitlePl = 'Pełny gryf (wszystkie struny)';
    zoneHintPl = 'Dostępne pełne chwyty akordowe, otwarte i barowe w całej rozpiętości.';
  }

  return {
    minFret: lo,
    maxFret: hi,
    enabledStrings,
    activeStringCount,
    register,
    diatonicRootPcs,
    recommendedQualityIds,
    zoneTitlePl,
    zoneHintPl
  };
}

function findPositionsForTargetMidis(targetMidis, openMidis = [40, 45, 50, 55, 59, 64], opts = {}) {
  if (!Array.isArray(targetMidis) || targetMidis.length === 0) return [];
  if (!Array.isArray(openMidis) || openMidis.length === 0) return [];
  const nStr = openMidis.length;
  const capoFret = Math.max(0, Math.min(12, Math.round(Number(opts.capoFret) || 0)));
  const minFret = Math.max(capoFret, Math.round(Number(opts.minFret) || 0));
  const maxFret = Math.max(minFret, Math.min(24, Math.round(opts.maxFret === undefined ? 24 : Number(opts.maxFret))));
  const disabledSet = new Set(Array.isArray(opts.disabledStrings) ? opts.disabledStrings.map(Number) : []);
  const a4Hz = Number.isFinite(Number(opts.a4Hz)) && Number(opts.a4Hz) > 100 ? Number(opts.a4Hz) : 440;
  const maxSpan = Math.max(3, Math.min(6, Math.round(Number(opts.maxSpan) || 5)));

  const sortedMidis = targetMidis.slice().sort((a, b) => a - b);
  const k = sortedMidis.length;
  if (k > nStr) return [];

  // Dla każdej wysokości MIDI wyznacz możliwe (struna, próg)
  const candidatesPerNote = sortedMidis.map(midi => {
    const arr = [];
    for (let s = 0; s < nStr; s++) {
      if (disabledSet.has(s)) continue;
      const f = midi - openMidis[s];
      if (f >= minFret && f <= maxFret) {
        arr.push({ s, f, midi });
      }
    }
    return arr;
  });
  if (candidatesPerNote.some(arr => arr.length === 0)) return [];

  const results = [];
  const seenSig = new Set();
  const curFrets = Array(nStr).fill(-1);
  const usedStr = Array(nStr).fill(false);

  const dfs = (idx, frettedMin, frettedMax, hasFretted, prevStr) => {
    if (results.length >= 96) return;
    if (idx === k) {
      const sig = curFrets.join(',');
      if (seenSig.has(sig)) return;
      seenSig.add(sig);
      let sum = 0;
      let cnt = 0;
      let minF = Infinity;
      let maxF = -Infinity;
      const freqs = Array(nStr).fill(0);
      for (let s = 0; s < nStr; s++) {
        const f = curFrets[s];
        if (f >= 0) {
          sum += f;
          cnt++;
          if (f < minF) minF = f;
          if (f > maxF) maxF = f;
          const m = openMidis[s] + f;
          freqs[s] = +(a4Hz * Math.pow(2, (m - 69) / 12)).toFixed(2);
        }
      }
      const span = hasFretted ? (frettedMax - frettedMin) : 0;
      results.push({
        frets: curFrets.slice(),
        freqs,
        minFret: cnt > 0 ? minF : 0,
        maxFret: cnt > 0 ? maxF : 0,
        avgFret: cnt > 0 ? +(sum / cnt).toFixed(2) : 0,
        span,
        skippedStrings: countSkippedMiddleStrings(curFrets)
      });
      return;
    }

    const optsForNote = candidatesPerNote[idx];
    for (let i = 0; i < optsForNote.length; i++) {
      const { s, f } = optsForNote[i];
      if (usedStr[s]) continue;
      // Wymagaj rosnącego indeksu struny przy powtarzaniu tej samej wysokości albo unikaj krzyżowania
      if (prevStr >= 0 && s < prevStr && sortedMidis[idx] === sortedMidis[idx - 1]) continue;
      const isFretted = f > capoFret;
      const nextMin = isFretted ? (hasFretted ? Math.min(frettedMin, f) : f) : frettedMin;
      const nextMax = isFretted ? (hasFretted ? Math.max(frettedMax, f) : f) : frettedMax;
      const nextHas = hasFretted || isFretted;
      if (nextHas && (nextMax - nextMin) > maxSpan) continue;
      usedStr[s] = true;
      curFrets[s] = f;
      dfs(idx + 1, nextMin, nextMax, nextHas, s);
      curFrets[s] = -1;
      usedStr[s] = false;
    }
  };

  dfs(0, Infinity, -Infinity, false, -1);

  // Preferuj warianty bez krzyżowania kolejności strun (rosnące struny dla rosnących MIDI)
  const isMonotonicStr = (fretsArr) => {
    let lastMidi = -Infinity;
    for (let s = 0; s < fretsArr.length; s++) {
      if (fretsArr[s] >= 0) {
        const m = openMidis[s] + fretsArr[s];
        if (m < lastMidi) return false;
        lastMidi = m;
      }
    }
    return true;
  };
  const mono = results.filter(r => isMonotonicStr(r.frets));
  const pool = mono.length > 0 ? mono : results;

  pool.sort((a, b) => {
    if (a.avgFret !== b.avgFret) return a.avgFret - b.avgFret;
    if (a.skippedStrings !== b.skippedStrings) return a.skippedStrings - b.skippedStrings;
    if (a.span !== b.span) return a.span - b.span;
    return a.minFret - b.minFret;
  });
  return pool;
}

/**
 * Zwraca wszystkie grywalne pozycje na gryfie o IDENTYCZNYM brzmieniu
 * (dokładnie te same wysokości MIDI i oktawy na innych zestawach strun/progów).
 */
export function findExactPitchVoicingPositions(frets, openMidis = [40, 45, 50, 55, 59, 64], opts = {}) {
  if (!Array.isArray(frets) || !Array.isArray(openMidis) || openMidis.length === 0) return [];
  const capoFret = Math.max(0, Math.min(12, Math.round(Number(opts.capoFret) || 0)));
  const targetMidis = [];
  let origMinF = Infinity;
  let origMaxF = -Infinity;
  const nStr = Math.min(frets.length, openMidis.length);
  for (let s = 0; s < nStr; s++) {
    const f = Number(frets[s]);
    if (Number.isFinite(f) && f >= 0) {
      targetMidis.push(openMidis[s] + Math.round(f));
      if (f > capoFret) {
        if (f < origMinF) origMinF = f;
        if (f > origMaxF) origMaxF = f;
      }
    }
  }
  if (targetMidis.length === 0) return [];
  const origSpan = (origMaxF >= origMinF) ? (origMaxF - origMinF) : 0;
  const effMaxSpan = Math.min(6, Math.max(Math.round(Number(opts.maxSpan) || 5), origSpan));
  const list = findPositionsForTargetMidis(targetMidis, openMidis, {
    ...opts,
    maxSpan: effMaxSpan
  });
  // Gwarancja, że bieżący kształt zawsze występuje na liście (np. gdy span > 6)
  const normOrig = Array.from({ length: openMidis.length }, (_, s) => {
    const f = Number(frets[s]);
    return (Number.isFinite(f) && f >= 0) ? Math.round(f) : -1;
  });
  const origSig = normOrig.join(',');
  if (!list.some(item => item.frets.join(',') === origSig)) {
    const a4Hz = Number.isFinite(Number(opts.a4Hz)) && Number(opts.a4Hz) > 100 ? Number(opts.a4Hz) : 440;
    let sum = 0; let cnt = 0; let minF = Infinity; let maxF = -Infinity;
    const freqs = normOrig.map((f, s) => {
      if (f < 0) return 0;
      sum += f; cnt++;
      if (f < minF) minF = f;
      if (f > maxF) maxF = f;
      return +(a4Hz * Math.pow(2, (openMidis[s] + f - 69) / 12)).toFixed(2);
    });
    list.push({
      frets: normOrig,
      freqs,
      minFret: cnt > 0 ? minF : 0,
      maxFret: cnt > 0 ? maxF : 0,
      avgFret: cnt > 0 ? +(sum / cnt).toFixed(2) : 0,
      span: origSpan,
      skippedStrings: countSkippedMiddleStrings(normOrig)
    });
    list.sort((a, b) => a.avgFret - b.avgFret);
  }
  return list;
}

/**
 * Przesuwa cały akord o dokładną oktawę (±12 półtonów) bez dodawania ani gubienia dźwięków.
 */
export function shiftChordVoicingByOctave(frets, semitoneDelta = 12, openMidis = [40, 45, 50, 55, 59, 64], opts = {}) {
  if (!Array.isArray(frets) || !Array.isArray(openMidis) || openMidis.length === 0) {
    return { ok: false, reasonPl: 'Brak aktywnego chwytu do przesunięcia.' };
  }
  const delta = Math.round(Number(semitoneDelta) || 0);
  const capoFret = Math.max(0, Math.min(12, Math.round(Number(opts.capoFret) || 0)));
  const targetMidis = [];
  let origMinF = Infinity;
  let origMaxF = -Infinity;
  const nStr = Math.min(frets.length, openMidis.length);
  for (let s = 0; s < nStr; s++) {
    const f = Number(frets[s]);
    if (Number.isFinite(f) && f >= 0) {
      targetMidis.push(openMidis[s] + Math.round(f) + delta);
      if (f > capoFret) {
        if (f < origMinF) origMinF = f;
        if (f > origMaxF) origMaxF = f;
      }
    }
  }
  if (targetMidis.length === 0) {
    return { ok: false, reasonPl: 'Brak dźwięków do przesunięcia.' };
  }
  const origSpan = (origMaxF >= origMinF) ? (origMaxF - origMinF) : 0;
  const positions = findPositionsForTargetMidis(targetMidis, openMidis, {
    ...opts,
    minFret: 0,
    maxSpan: Math.min(6, Math.max(Math.round(Number(opts.maxSpan) || 5), origSpan))
  });
  if (positions.length === 0) {
    return {
      ok: false,
      reasonPl: delta > 0
        ? 'Akord jest już w najwyższej możliwej oktawie na tym gryfie.'
        : 'Akord jest już w najniższej możliwej oktawie na tym gryfie.'
    };
  }
  const anchorFret = Number.isFinite(Number(opts.anchorFret)) ? Number(opts.anchorFret) : null;
  let selectedIdx = 0;
  let bestScore = Infinity;
  positions.forEach((pos, idx) => {
    let score = pos.skippedStrings * 8 + pos.span * 1.4;
    if (anchorFret !== null) score += Math.abs(pos.avgFret - anchorFret) * 0.25;
    else score += pos.avgFret * 0.08;
    if (score < bestScore) {
      bestScore = score;
      selectedIdx = idx;
    }
  });
  const chosen = positions[selectedIdx];
  return {
    ok: true,
    frets: chosen.frets,
    freqs: chosen.freqs,
    minFret: chosen.minFret,
    maxFret: chosen.maxFret,
    avgFret: chosen.avgFret,
    span: chosen.span,
    positions,
    selectedIdx
  };
}
