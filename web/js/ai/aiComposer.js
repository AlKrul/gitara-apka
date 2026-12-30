/**
 * Mózg Asystenta AI (Kompozytor AI Lab) — czysty moduł ES bez zależności DOM.
 * Obsługuje Google AI Studio (Gemini) oraz DeepSeek API (i własne OpenAI-compatible)
 * przez lokalne proxy /api/ai/chat, z lokalnym RAG-iem wzorców gatunkowych,
 * ścisłą walidacją metrum/blokad (kłódek), 1-krokowym Self-Repair oraz Undo.
 */

import { getBarQuarterLength, normalizeRhythmArray } from './rhythmCompiler.js';

export const AI_PROVIDER_PRESETS = Object.freeze({
  google_ai_studio: {
    id: 'google_ai_studio',
    label: 'Google AI Studio (Gemini)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    hintPl: 'Darmowy tier w Google AI Studio (klucz AIza...).'
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek API',
    baseUrl: 'https://api.deepseek.com/chat/completions',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    hintPl: 'Niski koszt tokenów; deepseek-reasoner myśli głębiej nad aranżem.'
  },
  openai: {
    id: 'openai',
    label: 'OpenAI API',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o',
    models: ['gpt-4o', 'gpt-4.1', 'o4-mini'],
    hintPl: 'Klucz API OpenAI (sk-proj-... lub sk-...).'
  },
  openai_compat: {
    id: 'openai_compat',
    label: 'Własny endpoint OpenAI-compatible',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'google/gemini-2.5-flash',
    models: [],
    hintPl: 'Wymagany HTTPS (np. OpenRouter lub OpenAI).'
  }
});

export function detectProviderFromApiKey(apiKey, currentProvider = '') {
  const k = String(apiKey || '').trim();
  if (k.startsWith('AIza') && k.length >= 10) return 'google_ai_studio';
  if (k.startsWith('sk-or-') && k.length >= 10) return 'openai_compat';
  if (k.startsWith('sk-proj-') && k.length >= 12) return 'openai';
  if (k.startsWith('sk-') && k.length >= 20) {
    return currentProvider === 'google_ai_studio' ? 'deepseek' : null;
  }
  return null;
}

const NOTE_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SCALE_INTERVALS = {
  major: [0, 2, 4, 5, 7, 9, 11],
  natural_minor: [0, 2, 3, 5, 7, 8, 10],
  harmonic_minor: [0, 2, 3, 5, 7, 8, 11],
  melodic_minor: [0, 2, 3, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10]
};

const ALLOWED_STYLES = new Set(['strum', 'palm_mute', 'gallop', 'arpeggio_8th', 'arpeggio_16th', 'sweep']);
const ALLOWED_OCTAVES = new Set(['near', 'down', 'up']);
const ALLOWED_ACTION_TYPES = new Set([
  'set_song_params',
  'set_section_chords',
  'replace_slot',
  'add_section',
  'set_slot_rhythm',
  'set_slot_octave',
  'set_drum_groove',
  'generate_sweep',
  'export_to_studio_tab'
]);

const NOTE_NAME_TO_PC = Object.freeze({
  C: 0, 'C#': 1, DB: 1, D: 2, 'D#': 3, EB: 3, E: 4, FB: 4, 'E#': 5,
  F: 5, 'F#': 6, GB: 6, G: 7, 'G#': 8, AB: 8, A: 9, 'A#': 10, BB: 10,
  B: 11, H: 11, CB: 11, 'B#': 0
});

const KNOWN_SCALE_IDS = new Set([
  'major', 'natural_minor', 'harmonic_minor', 'melodic_minor',
  'ionian', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian', 'locrian',
  'major_pentatonic', 'minor_pentatonic', 'blues', 'major_blues',
  'lydian_dominant', 'lydian_sharp2', 'mixolydian_b6', 'phrygian_dominant',
  'altered', 'locrian_nat2', 'bebop_dominant',
  'whole_tone', 'diminished_half_whole', 'diminished_whole_half', 'augmented', 'messiaen_3', 'chromatic',
  'hungarian_minor', 'double_harmonic', 'hirajoshi', 'in_sen'
]);

const SCALE_ID_ALIASES = Object.freeze({
  minor: 'natural_minor',
  aeolian: 'natural_minor',
  ionian: 'major',
  pentatonic_minor: 'minor_pentatonic',
  pentatonic_major: 'major_pentatonic',
  minor_blues: 'blues'
});

const ALLOWED_DENOMINATORS = new Set([1, 2, 4, 8, 16]);

function normalizeKeyRootPcInput(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return ((Math.round(raw) % 12) + 12) % 12;
  }
  const s = String(raw).trim();
  if (/^-?\d+$/.test(s)) {
    return ((parseInt(s, 10) % 12) + 12) % 12;
  }
  const norm = s.replace(/♯/g, '#').replace(/♭/g, 'b').toUpperCase();
  const key = norm.length > 1 ? norm[0] + norm.slice(1).replace(/B/g, 'B') : norm;
  if (Object.prototype.hasOwnProperty.call(NOTE_NAME_TO_PC, key)) {
    return NOTE_NAME_TO_PC[key];
  }
  return undefined;
}

function normalizeScaleIdInput(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const s = String(raw).trim().toLowerCase().replace(/[\s-]+/g, '_');
  const mapped = SCALE_ID_ALIASES[s] || s;
  return KNOWN_SCALE_IDS.has(mapped) ? mapped : undefined;
}

function normalizeSongParamsAction(act) {
  const out = { type: 'set_song_params' };
  let hasAny = false;
  const keyRootPc = normalizeKeyRootPcInput(act.keyRootPc !== undefined ? act.keyRootPc : act.keyRoot);
  if (keyRootPc !== undefined) { out.keyRootPc = keyRootPc; hasAny = true; }
  const scaleId = normalizeScaleIdInput(act.scaleId);
  if (scaleId !== undefined) { out.scaleId = scaleId; hasAny = true; }
  if (act.bpm !== undefined && act.bpm !== null && act.bpm !== '') {
    const bpmNum = Number(act.bpm);
    if (Number.isFinite(bpmNum)) {
      out.bpm = Math.max(40, Math.min(220, Math.round(bpmNum)));
      hasAny = true;
    }
  }
  let numVal = act.numerator;
  let denVal = act.denominator;
  if ((numVal === undefined || denVal === undefined) && typeof act.meter === 'string') {
    const m = act.meter.trim().match(/^(\d{1,2})\s*\/\s*(\d{1,2})$/);
    if (m) {
      if (numVal === undefined) numVal = Number(m[1]);
      if (denVal === undefined) denVal = Number(m[2]);
    }
  }
  if (numVal !== undefined && numVal !== null && numVal !== '') {
    const n = Number(numVal);
    if (Number.isFinite(n)) {
      out.numerator = Math.max(1, Math.min(16, Math.round(n)));
      hasAny = true;
    }
  }
  if (denVal !== undefined && denVal !== null && denVal !== '') {
    const d = Math.round(Number(denVal));
    if (ALLOWED_DENOMINATORS.has(d)) {
      out.denominator = d;
      hasAny = true;
    }
  }
  if (typeof act.genreId === 'string') {
    const gid = act.genreId.trim();
    if (/^[a-z0-9_-]{1,48}$/i.test(gid)) {
      out.genreId = gid;
      hasAny = true;
    }
  }
  return hasAny ? out : null;
}

function cloneDeep(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function normStyle(s) {
  const low = String(s || 'strum').toLowerCase().trim();
  if (ALLOWED_STYLES.has(low)) return low;
  if (low === 'arpeggio') return 'arpeggio_8th';
  if (low === 'pm' || low === 'muted') return 'palm_mute';
  return 'strum';
}

function normOctave(o) {
  const low = String(o || 'near').toLowerCase().trim();
  return ALLOWED_OCTAVES.has(low) ? low : 'near';
}

export function degreeToChordSymbol(rootPc, scaleId, deg, chordType = '') {
  const intervals = SCALE_INTERVALS[scaleId] || SCALE_INTERVALS.natural_minor;
  const idx = ((Math.round(Number(deg) || 1) - 1) % intervals.length + intervals.length) % intervals.length;
  const pc = (((Number(rootPc) || 0) + intervals[idx]) % 12 + 12) % 12;
  const rootName = NOTE_SHARP[pc];
  const t = String(chordType || '').trim();
  if (t === 'minor' || t === 'm') return `${rootName}m`;
  if (t === 'major' || t === '') return rootName;
  if (t === '5') return `${rootName}5`;
  if (t === 'dim') return `${rootName}dim`;
  return `${rootName}${t}`;
}

export function instantiateGenreSectionTemplate(genre, sectionName, { keyRootPc = 9, scaleId = null, numerator = 4, denominator = 4 } = {}) {
  if (!genre || !genre.sectionTemplates) return null;
  const effScale = scaleId || genre.defaultScaleId || 'natural_minor';
  const templates = genre.sectionTemplates;
  const rawBars = templates[sectionName]
    || templates.Zwrotka
    || Object.values(templates)[0];
  if (!Array.isArray(rawBars) || rawBars.length === 0) return null;
  const barQ = getBarQuarterLength(numerator, denominator);

  return rawBars.map(tb => {
    const chord = degreeToChordSymbol(keyRootPc, effScale, tb.deg || 1, tb.chordType || '');
    const splitChord = Number.isFinite(tb.splitDeg)
      ? degreeToChordSymbol(keyRootPc, effScale, tb.splitDeg, tb.splitType || tb.chordType || '')
      : '';
    return {
      chord,
      splitChord,
      rhythm: normalizeRhythmArray(tb.rhythm || [barQ], barQ),
      style: normStyle(tb.style),
      octave: normOctave(tb.octave),
      locked: false
    };
  });
}

export function matchGenrePatterns(genreDb, { genreId = '', scaleId = '' } = {}) {
  const list = Array.isArray(genreDb?.genres) ? genreDb.genres : [];
  if (list.length === 0) return null;
  const byId = list.find(g => g.id === genreId);
  const picked = byId || list.find(g => Array.isArray(g.preferredScales) && g.preferredScales.includes(scaleId)) || list[0];

  const sectionCards = Object.entries(picked.sectionTemplates || {}).slice(0, 4).map(([secName, bars]) => ({
    section: secName,
    bars: (Array.isArray(bars) ? bars : []).slice(0, 4).map(b => ({
      deg: b.deg,
      chordType: b.chordType,
      ...(b.splitDeg ? { splitDeg: b.splitDeg, splitType: b.splitType || b.chordType } : {}),
      rhythm: b.rhythm,
      style: b.style,
      octave: b.octave
    }))
  }));

  return {
    id: picked.id,
    namePl: picked.namePl,
    bpmRange: picked.bpmRange,
    defaultDrumBlockId: picked.defaultDrumBlockId,
    techniquesPl: (picked.techniquesPl || []).slice(0, 4),
    motifTipsPl: (picked.motifTipsPl || []).slice(0, 3),
    sectionCards
  };
}

export function buildAiSongContext(labState, hostContext = {}) {
  const keyRootPc = Number.isInteger(labState?.keyRootPc) ? ((labState.keyRootPc % 12) + 12) % 12 : 9;
  const numerator = Math.max(1, Math.min(16, Number(labState?.numerator) || 4));
  const denominator = [1, 2, 4, 8, 16].includes(Number(labState?.denominator)) ? Number(labState.denominator) : 4;
  return {
    genreId: labState?.genreId || 'classic_rock',
    keyRoot: NOTE_SHARP[keyRootPc],
    keyRootPc,
    scaleId: labState?.scaleId || 'natural_minor',
    bpm: Math.max(40, Math.min(220, Number(labState?.bpm) || 120)),
    meter: `${numerator}/${denominator}`,
    numerator,
    denominator,
    drumBlockId: labState?.drumBlockId || 'hard_rock',
    activeSectionIdx: Number(labState?.activeSectionIdx) || 0,
    guitar: {
      tuningName: hostContext?.tuningName || 'Standard (EADGBE)',
      openStringMidis: Array.isArray(hostContext?.openStringMidis) ? hostContext.openStringMidis : [40, 45, 50, 55, 59, 64],
      capoFret: Number(hostContext?.capoFret) || 0,
      bass4Mode: Boolean(hostContext?.bass4Mode)
    },
    sections: (Array.isArray(labState?.sections) ? labState.sections : []).map((sec, sIdx) => ({
      index: sIdx,
      name: sec.name,
      bars: (Array.isArray(sec.bars) ? sec.bars : []).map((b, bIdx) => ({
        slot: bIdx,
        chord: b.chord,
        ...(b.splitChord ? { splitChord: b.splitChord } : {}),
        rhythm: b.rhythm,
        style: b.style,
        octave: b.octave || 'near',
        locked: Boolean(b.locked)
      }))
    }))
  };
}

export function buildAiSystemPrompt(matchedGenre, songContext) {
  const barQ = getBarQuarterLength(songContext.numerator, songContext.denominator);
  return [
    'Jestes doswiadczonym aranzatorem i kompozytorem gitarowym w aplikacji Apka Gitarowa.',
    'Odpowiadasz wylacznie czystym obiektem JSON (bez komentarzy poza JSON), nawet gdy uzytkownik pyta o pomysl lub burze mozgow — wtedy wpisz porade w "replyPl", a jesli proponujesz konkretna sekcje/zmiane, dodaj ja w "actions":',
    '{',
    '  "replyPl": "zwiezle wyjasnienie po polsku co zmieniles i dlaczego",',
    '  "actions": [ ... ]',
    '}',
    '',
    'Obslugiwane typy akcji:',
    '- {"type":"set_song_params","keyRootPc":2,"scaleId":"natural_minor","bpm":72,"numerator":3,"denominator":4,"genreId":"rock_ballad"}  (keyRootPc: 0=C..11=B, scaleId: major|natural_minor|harmonic_minor|melodic_minor|dorian|phrygian|lydian|mixolydian|locrian|minor_pentatonic|major_pentatonic|blues|phrygian_dominant, genreId: classic_metal_nwobhm|thrash_metal|classic_rock|rock_ballad|neoclassical_shred|blues_rock|prog_rock|pop_punk)',
    '- {"type":"set_section_chords","section":"Zwrotka","respectLocks":true,"bars":[{"chord":"Am","splitChord":"","rhythm":[1,1,2],"style":"strum","octave":"near"}]}',
    '- {"type":"replace_slot","section":"Zwrotka","slot":3,"chord":"E7","splitChord":"","rhythm":[1,1,2],"style":"arpeggio_8th","octave":"up"}',
    '- {"type":"add_section","name":"Refren","bars":[...]}',
    '- {"type":"set_slot_rhythm","section":"Zwrotka","slot":1,"rhythm":[1.5,1.5,1],"style":"palm_mute"}',
    '- {"type":"set_slot_octave","section":"Zwrotka","slot":3,"octave":"up"}',
    '- {"type":"set_drum_groove","drumBlockId":"hard_rock"}  (np. rock_8th, hard_rock, metal_double_kick, blues_shuffle, ballad, half_time, funk, pop)',
    '- {"type":"generate_sweep","section":"Zwrotka"}',
    '- {"type":"export_to_studio_tab","includeBass":true,"includeLead":true}',
    '',
    `Zasady muzyczne i techniczne:`,
    `1. Aktualne metrum taktu wynosi ${songContext.meter} (${barQ} cwiercnuty w takcie). Suma tablicy "rhythm" w kazdym takcie MUSI wynosic dokladnie dlugosc taktu (jesli zmieniasz metrum przez set_song_params, od razu dopasuj rhythm do nowego metrum).`,
    `2. Dozwolone style: "strum", "palm_mute", "gallop", "arpeggio_8th", "arpeggio_16th", "sweep". Dozwolone octave: "near", "down", "up".`,
    `3. Uzywaj notacji miedzynarodowej akordow A-G (B zamiast H, np. Am, F, C, G, E7, Bm, F#5, Dm7, Amadd9, C/E).`,
    `4. Bezwzglednie szanuj pola locked=true w taktach uzytkownika — nie modyfikuj zablokowanych slotow.`,
    `5. Stosuj ciekawe bicia zamiast samych calych nut (np. [1,1,2] = 3 bicia z sustainem, [1.5,1.5,1], [2,2] z splitChord dla 2 akordow w jednym takcie).`,
    `6. Uwzględnij stroj gitary: ${songContext.guitar.tuningName}, kapodaster: ${songContext.guitar.capoFret}, tryb basu 4-str: ${songContext.guitar.bass4Mode}.`,
    matchedGenre ? `\nWskazowki gatunkowe (Lokalny RAG — ${matchedGenre.namePl}):\n${JSON.stringify(matchedGenre)}` : '',
    `\nAktualny stan utworu:\n${JSON.stringify(songContext)}`
  ].filter(Boolean).join('\n');
}

export function extractJsonFromAiReply(rawText) {
  let text = String(rawText || '').trim();
  let reasoning = '';

  // Usun i wyciagnij bloki <think>...</think> (DeepSeek Reasoner)
  const thinkMatches = [];
  text = text.replace(/<think>([\s\S]*?)<\/think>/gi, (_m, inner) => {
    thinkMatches.push(String(inner || '').trim());
    return '';
  }).trim();
  if (thinkMatches.length > 0) reasoning = thinkMatches.join('\n\n');

  // Wyciagnij blok ```json ... ``` jesli model opakowal JSON w markdown
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    text = fenceMatch[1].trim();
  }

  // Znajdz pierwszy pelny obiekt JSON { ... }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return { ok: false, data: null, reasoning, error: 'Model nie zwrocil obiektu JSON.' };
  }
  const slice = text.slice(start, end + 1);
  try {
    const parsed = JSON.parse(slice);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, data: null, reasoning, error: 'Odpowiedz JSON nie jest obiektem.' };
    }
    return { ok: true, data: parsed, reasoning, error: '' };
  } catch (err) {
    return { ok: false, data: null, reasoning, error: `Blad skladni JSON: ${err.message}` };
  }
}

function isValidChordSymbol(sym, parseChordFn) {
  const s = String(sym || '').trim();
  if (!s || s.length > 24) return false;
  if (typeof parseChordFn === 'function') {
    const parsed = parseChordFn(s);
    return Boolean(parsed && Number.isInteger(parsed.rootPc));
  }
  return /^[A-GH][#b♭♯]?[a-zA-Z0-9#b()/+]*$/.test(s);
}

function normalizeAiBarSpec(rawBar, barQ, parseChordFn, fallbackBar = null) {
  const chord = isValidChordSymbol(rawBar?.chord, parseChordFn)
    ? String(rawBar.chord).trim()
    : (fallbackBar?.chord || 'Am');
  const splitChord = (rawBar?.splitChord && isValidChordSymbol(rawBar.splitChord, parseChordFn))
    ? String(rawBar.splitChord).trim()
    : '';
  const style = normStyle(rawBar?.style || fallbackBar?.style || 'strum');
  const octave = normOctave(rawBar?.octave || fallbackBar?.octave || 'near');
  const rawRhythm = Array.isArray(rawBar?.rhythm) && rawBar.rhythm.length > 0
    ? rawBar.rhythm
    : (fallbackBar?.rhythm || [barQ]);
  const rhythm = normalizeRhythmArray(rawRhythm, barQ);
  return { chord, splitChord, rhythm, style, octave, locked: false };
}

export function validateAndNormalizeAiPlan(plan, songContext, parseChordFn = null) {
  if (!plan || typeof plan !== 'object') {
    return { ok: false, replyPl: '', actions: [], warnings: ['Brak obiektu planu AI.'] };
  }
  const replyPl = String(plan.replyPl || plan.reply || 'Zastosowano propozycje AI.').trim();
  const rawActions = Array.isArray(plan.actions) ? plan.actions : [];
  const warnings = [];
  const actions = [];

  // Najpierw wyznacz efektywne metrum z ewentualnej akcji set_song_params,
  // aby rytmy z tej samej odpowiedzi (np. zmiana 4/4 -> 3/4 + nowe takty [1,2]) nie zostaly przyciete do starego metrum.
  let effNum = Number(songContext?.numerator) || 4;
  let effDen = Number(songContext?.denominator) || 4;
  const paramActions = [];
  const otherRawActions = [];
  for (const act of rawActions) {
    if (!act || typeof act !== 'object') continue;
    const type = String(act.type || '').trim();
    if (type === 'set_song_params') {
      const normP = normalizeSongParamsAction(act);
      if (normP) {
        if (normP.numerator !== undefined) effNum = normP.numerator;
        if (normP.denominator !== undefined) effDen = normP.denominator;
        paramActions.push(normP);
      } else {
        warnings.push('Pominieto puste lub niepoprawne set_song_params');
      }
    } else {
      otherRawActions.push(act);
    }
  }
  actions.push(...paramActions);
  const barQ = getBarQuarterLength(effNum, effDen);

  for (const act of otherRawActions) {
    const type = String(act.type || '').trim();
    if (!ALLOWED_ACTION_TYPES.has(type)) {
      warnings.push(`Pominieto nieznana akcje: ${type}`);
      continue;
    }
    if (type === 'set_section_chords' || type === 'add_section') {
      const barsIn = Array.isArray(act.bars) ? act.bars.slice(0, 16) : [];
      if (barsIn.length === 0) continue;
      actions.push({
        type,
        section: String(act.section || act.name || '').trim(),
        name: String(act.name || act.section || 'Nowa sekcja').trim(),
        respectLocks: act.respectLocks !== false,
        bars: barsIn.map(b => normalizeAiBarSpec(b, barQ, parseChordFn))
      });
    } else if (type === 'replace_slot') {
      const slot = Math.max(0, Math.round(Number(act.slot) || 0));
      actions.push({
        type,
        section: String(act.section || '').trim(),
        slot,
        chord: isValidChordSymbol(act.chord, parseChordFn) ? String(act.chord).trim() : null,
        splitChord: (act.splitChord !== undefined)
          ? (act.splitChord && isValidChordSymbol(act.splitChord, parseChordFn) ? String(act.splitChord).trim() : '')
          : undefined,
        rhythm: Array.isArray(act.rhythm) && act.rhythm.length > 0 ? normalizeRhythmArray(act.rhythm, barQ) : null,
        style: act.style ? normStyle(act.style) : null,
        octave: act.octave ? normOctave(act.octave) : null
      });
    } else if (type === 'set_slot_rhythm') {
      const slot = Math.max(0, Math.round(Number(act.slot) || 0));
      if (!Array.isArray(act.rhythm) || act.rhythm.length === 0) continue;
      actions.push({
        type,
        section: String(act.section || '').trim(),
        slot,
        rhythm: normalizeRhythmArray(act.rhythm, barQ),
        style: act.style ? normStyle(act.style) : null
      });
    } else if (type === 'set_slot_octave') {
      actions.push({
        type,
        section: String(act.section || '').trim(),
        slot: Math.max(0, Math.round(Number(act.slot) || 0)),
        octave: normOctave(act.octave)
      });
    } else if (type === 'set_drum_groove') {
      const drumId = String(act.drumBlockId || 'hard_rock').trim();
      actions.push({ type, drumBlockId: drumId });
    } else if (type === 'generate_sweep') {
      actions.push({ type, section: String(act.section || '').trim() });
    } else if (type === 'export_to_studio_tab') {
      actions.push({
        type,
        includeBass: act.includeBass !== false,
        includeLead: act.includeLead !== false
      });
    }
  }

  return { ok: true, replyPl, actions, warnings };
}

export function applyAiActionsToLabState(labState, normalizedPlan) {
  const undoSnapshot = cloneDeep(labState);
  const nextState = cloneDeep(labState);
  if (!Array.isArray(nextState.sections)) nextState.sections = [];
  const applied = [];
  const postActions = [];

  const findSectionIdx = (name) => {
    if (!name) return Math.max(0, Math.min(nextState.sections.length - 1, nextState.activeSectionIdx || 0));
    const norm = String(name).trim().toLowerCase();
    const idx = nextState.sections.findIndex(s => String(s?.name || '').trim().toLowerCase() === norm);
    return idx >= 0 ? idx : Math.max(0, Math.min(nextState.sections.length - 1, nextState.activeSectionIdx || 0));
  };

  for (const act of (normalizedPlan?.actions || [])) {
    if (act.type === 'set_song_params') {
      const parts = [];
      const prevNum = nextState.numerator;
      const prevDen = nextState.denominator;
      if (act.keyRootPc !== undefined) {
        nextState.keyRootPc = act.keyRootPc;
        parts.push(`tonacja ${NOTE_SHARP[act.keyRootPc] || act.keyRootPc}`);
      }
      if (act.scaleId !== undefined) {
        nextState.scaleId = act.scaleId;
        parts.push(`skala ${act.scaleId}`);
      }
      if (act.bpm !== undefined) {
        nextState.bpm = act.bpm;
        parts.push(`${act.bpm} BPM`);
      }
      if (act.numerator !== undefined) nextState.numerator = act.numerator;
      if (act.denominator !== undefined) nextState.denominator = act.denominator;
      if (act.numerator !== undefined || act.denominator !== undefined) {
        const meterChanged = (nextState.numerator !== prevNum || nextState.denominator !== prevDen);
        if (meterChanged) {
          const newBarQ = getBarQuarterLength(nextState.numerator, nextState.denominator);
          nextState.sections.forEach(sec => {
            if (!sec || !Array.isArray(sec.bars)) return;
            sec.bars.forEach(b => {
              if (b) b.rhythm = normalizeRhythmArray(b.rhythm, newBarQ);
            });
          });
        }
        parts.push(`metrum ${nextState.numerator}/${nextState.denominator}`);
      }
      if (act.genreId !== undefined) {
        nextState.genreId = act.genreId;
        parts.push(`gatunek ${act.genreId}`);
      }
      if (parts.length > 0) applied.push(`Parametry: ${parts.join(', ')}`);
    } else if (act.type === 'set_section_chords') {
      const sIdx = findSectionIdx(act.section);
      const sec = nextState.sections[sIdx];
      if (!sec) continue;
      const oldBars = Array.isArray(sec.bars) ? sec.bars : [];
      const maxLen = Math.max(oldBars.length, act.bars.length);
      const merged = [];
      let keptLocked = 0;
      for (let i = 0; i < maxLen; i++) {
        if (act.respectLocks && oldBars[i]?.locked) {
          merged.push(cloneDeep(oldBars[i]));
          keptLocked++;
        } else if (act.bars[i]) {
          merged.push({ ...cloneDeep(act.bars[i]), locked: false });
        } else if (oldBars[i] && act.respectLocks && oldBars[i].locked) {
          merged.push(cloneDeep(oldBars[i]));
        }
      }
      if (merged.length > 0) {
        sec.bars = merged;
        nextState.activeSectionIdx = sIdx;
        applied.push(`Sekcja „${sec.name}” (${merged.length}t${keptLocked > 0 ? `, zachowano ${keptLocked} zabl.` : ''})`);
      }
    } else if (act.type === 'add_section') {
      const cleanName = act.name || `Sekcja ${nextState.sections.length + 1}`;
      nextState.sections.push({
        id: `sec_${Date.now()}_${nextState.sections.length}`,
        name: cleanName,
        bars: act.bars.map(b => ({ ...cloneDeep(b), locked: false }))
      });
      nextState.activeSectionIdx = nextState.sections.length - 1;
      applied.push(`Dodano sekcję „${cleanName}” (${act.bars.length}t)`);
    } else if (act.type === 'replace_slot') {
      const sIdx = findSectionIdx(act.section);
      const sec = nextState.sections[sIdx];
      const bar = sec?.bars?.[act.slot];
      if (!bar || bar.locked) continue;
      if (act.chord) bar.chord = act.chord;
      if (act.splitChord !== undefined) bar.splitChord = act.splitChord;
      if (act.rhythm) bar.rhythm = act.rhythm.slice();
      if (act.style) bar.style = act.style;
      if (act.octave) bar.octave = act.octave;
      applied.push(`Takt ${act.slot + 1} w „${sec.name}” → ${bar.chord}`);
    } else if (act.type === 'set_slot_rhythm') {
      const sIdx = findSectionIdx(act.section);
      const sec = nextState.sections[sIdx];
      const bar = sec?.bars?.[act.slot];
      if (!bar || bar.locked) continue;
      bar.rhythm = act.rhythm.slice();
      if (act.style) bar.style = act.style;
      applied.push(`Bicie taktu ${act.slot + 1} w „${sec.name}”`);
    } else if (act.type === 'set_slot_octave') {
      const sIdx = findSectionIdx(act.section);
      const sec = nextState.sections[sIdx];
      const bar = sec?.bars?.[act.slot];
      if (!bar || bar.locked) continue;
      bar.octave = act.octave;
      applied.push(`Oktawa taktu ${act.slot + 1} → ${act.octave}`);
    } else if (act.type === 'set_drum_groove') {
      nextState.drumBlockId = act.drumBlockId;
      applied.push(`Perkusja → ${act.drumBlockId}`);
    } else if (act.type === 'generate_sweep' || act.type === 'export_to_studio_tab') {
      postActions.push(act);
    }
  }

  return {
    nextState,
    undoSnapshot,
    appliedSummaryPl: applied.join(' · '),
    postActions
  };
}

export async function runAiComposerTurn({
  userMessage,
  labState,
  hostContext = {},
  chatHistory = [],
  genreDb = null,
  fetchFn = null,
  parseChordFn = null,
  signal = undefined
}) {
  if (typeof fetchFn !== 'function') {
    return { ok: false, errorPl: 'Brak funkcji fetch do komunikacji z /api/ai/chat.' };
  }
  const songContext = buildAiSongContext(labState, hostContext);
  const matchedGenre = matchGenrePatterns(genreDb, {
    genreId: songContext.genreId,
    scaleId: songContext.scaleId
  });
  const sysPrompt = buildAiSystemPrompt(matchedGenre, songContext);
  const recent = (Array.isArray(chatHistory) ? chatHistory : []).slice(-6).map(m => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: String(m.content || '')
  }));
  const messages = [
    { role: 'system', content: sysPrompt },
    ...recent,
    { role: 'user', content: String(userMessage || '') }
  ];

  const extractTextParts = (raw) => {
    if (typeof raw === 'string') return raw;
    if (Array.isArray(raw)) {
      return raw.map(part => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      }).filter(Boolean).join('\n');
    }
    if (raw && typeof raw.text === 'string') return raw.text;
    return '';
  };

  const stripThinkBlocks = (raw) => {
    const thinks = [];
    const cleaned = String(raw || '').replace(/<think>([\s\S]*?)<\/think>/gi, (_m, inner) => {
      const t = String(inner || '').trim();
      if (t) thinks.push(t);
      return '';
    }).trim();
    return { cleaned, reasoning: thinks.join('\n\n') };
  };

  const callProxy = async (msgs) => {
    const res = await fetchFn('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, responseJson: true }),
      signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, errorPl: data?.errorPl || `Blad HTTP ${res.status}` };
    }
    const choiceMsg = data?.response?.choices?.[0]?.message || {};
    let content = extractTextParts(choiceMsg.content);
    if (!content && Array.isArray(data?.response?.candidates?.[0]?.content?.parts)) {
      content = extractTextParts(data.response.candidates[0].content.parts);
    }
    const reasoning = String(choiceMsg.reasoning_content || choiceMsg.reasoning || '');
    return {
      ok: true,
      content,
      reasoning,
      model: String(data.model || '')
    };
  };

  let resp = await callProxy(messages);
  if (!resp.ok) return { ok: false, errorPl: resp.errorPl };

  const firstRawContent = resp.content;
  const firstStripped = stripThinkBlocks(firstRawContent);
  let extracted = extractJsonFromAiReply(resp.content);
  let combinedReasoning = resp.reasoning || extracted.reasoning || firstStripped.reasoning || '';

  // 1-krokowy Self-Repair jesli model zwrocil uszkodzony JSON
  if (!extracted.ok) {
    const repairMsgs = [
      ...messages,
      { role: 'assistant', content: resp.content.slice(0, 1200) },
      {
        role: 'user',
        content: `Twoja poprzednia odpowiedz nie byla poprawnym JSON (${extracted.error}). Zwroc WYLACZNIE poprawny obiekt JSON { "replyPl": "...", "actions": [...] }.`
      }
    ];
    const retryResp = await callProxy(repairMsgs);
    if (!retryResp.ok) return { ok: false, errorPl: retryResp.errorPl };
    resp = retryResp;
    const retryStripped = stripThinkBlocks(resp.content);
    extracted = extractJsonFromAiReply(resp.content);
    if (!combinedReasoning) combinedReasoning = resp.reasoning || extracted.reasoning || retryStripped.reasoning || '';
    if (!extracted.ok) {
      const fallbackText = firstStripped.cleaned || retryStripped.cleaned || combinedReasoning;
      if (fallbackText) {
        return {
          ok: true,
          replyPl: fallbackText,
          reasoning: combinedReasoning,
          model: resp.model,
          warnings: ['Odpowiedź tekstowa (bez automatycznej edycji taktów).'],
          nextState: cloneDeep(labState),
          undoSnapshot: null,
          appliedSummaryPl: '',
          postActions: []
        };
      }
      return { ok: false, errorPl: `Nie udalo sie odczytac odpowiedzi JSON AI: ${extracted.error}` };
    }
  }

  const normalized = validateAndNormalizeAiPlan(extracted.data, songContext, parseChordFn);
  const applied = applyAiActionsToLabState(labState, normalized);
  return {
    ok: true,
    replyPl: normalized.replyPl,
    reasoning: combinedReasoning,
    model: resp.model,
    warnings: normalized.warnings,
    ...applied
  };
}
