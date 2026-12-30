/**
 * Kompilator rytmu i bić dla Kompozytora AI (Lab).
 * Przekształca proste tablice uderzeń w ćwierćnutach (np. [1, 1, 2], [1.5, 1.5, 1])
 * w poprawne metrycznie uderzenia Studio TAB (duration/dotted/tied/palmMute/letRing)
 * oraz zdarzenia audio do odsłuchu na żywo.
 */

import { expandDrumBlockToSteps } from '../studio/studioDrumBlocks.js';

export const RHYTHM_PRESETS = Object.freeze([
  {
    id: 'whole',
    label: 'Cała nuta (1× sustain)',
    meter: '4/4',
    rhythm: [4],
    style: 'strum',
    desc: 'Jeden wybrzmiewający akord przez cały takt.'
  },
  {
    id: 'half_half',
    label: 'Półnuty 2 + 2',
    meter: '4/4',
    rhythm: [2, 2],
    style: 'strum',
    desc: 'Dwa równe uderzenia — świetne do podziału taktu na 2 akordy.'
  },
  {
    id: 'three_sustain',
    label: '3 bicia + sustain (1+1+2)',
    meter: '4/4',
    rhythm: [1, 1, 2],
    style: 'strum',
    desc: 'Dwa krótkie uderzenia i trzecie przedłużone do końca taktu.'
  },
  {
    id: 'syncopated_332',
    label: 'Synkopa rockowa (3+3+2)',
    meter: '4/4',
    rhythm: [1.5, 1.5, 1],
    style: 'palm_mute',
    desc: 'Klasyczny puls 1.5 + 1.5 + 1 ćwierćnuty.'
  },
  {
    id: 'push_bar',
    label: 'Wyprzedzenie (1+1+1.5+0.5)',
    meter: '4/4',
    rhythm: [1, 1, 1.5, 0.5],
    style: 'strum',
    desc: 'Akcentowane uderzenie przed następnym taktem.'
  },
  {
    id: 'rock_8ths_pm',
    label: 'Ósemki palm-mute (8×)',
    meter: '4/4',
    rhythm: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
    style: 'palm_mute',
    desc: 'Równy rockowy/punkowy puls ósemkowy z tłumieniem.'
  },
  {
    id: 'gallop',
    label: 'Galop metalowy',
    meter: '4/4',
    rhythm: [0.5, 0.25, 0.25, 0.5, 0.25, 0.25, 0.5, 0.25, 0.25, 0.5, 0.25, 0.25],
    style: 'gallop',
    desc: 'Ósemka + dwie szesnastki na każdej mierze.'
  },
  {
    id: 'arpeggio_8th',
    label: 'Arpeggio ósemkowe',
    meter: '4/4',
    rhythm: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
    style: 'arpeggio_8th',
    desc: 'Rozłożone dźwięki akordu grane po kolei (1/8).'
  },
  {
    id: 'sweep',
    label: 'Sweep / Arpeggio 1/16',
    meter: '4/4',
    rhythm: Array(16).fill(0.25),
    style: 'sweep',
    desc: 'Szybki przebieg w górę i w dół po składnikach akordu.'
  },
  {
    id: 'waltz_34',
    label: 'Walc 3/4 (1+1+1)',
    meter: '3/4',
    rhythm: [1, 1, 1],
    style: 'strum',
    desc: 'Trzy równe ćwierćnuty w metrum 3/4.'
  },
  {
    id: 'waltz_sustain_34',
    label: '3/4 z sustainem (1+2)',
    meter: '3/4',
    rhythm: [1, 2],
    style: 'strum',
    desc: 'Uderzenie na 1 oraz przedłużony akord na 2–3.'
  }
]);

// Legalne wartości w Studio TAB (posortowane malejąco), w ćwierćnutach
const STUDIO_DURATION_TABLE = Object.freeze([
  { q: 4.0, duration: -2, dotted: false },
  { q: 3.0, duration: -1, dotted: true },
  { q: 2.0, duration: -1, dotted: false },
  { q: 1.5, duration: 0, dotted: true },
  { q: 1.0, duration: 0, dotted: false },
  { q: 0.75, duration: 1, dotted: true },
  { q: 0.5, duration: 1, dotted: false },
  { q: 0.375, duration: 2, dotted: true },
  { q: 0.25, duration: 2, dotted: false },
  { q: 0.125, duration: 3, dotted: false }
]);

const EPS = 1e-4;

export function getBarQuarterLength(numerator = 4, denominator = 4) {
  const num = Math.max(1, Math.min(16, Number(numerator) || 4));
  const den = [1, 2, 4, 8, 16].includes(Number(denominator)) ? Number(denominator) : 4;
  return num * (4 / den);
}

export function getRhythmPresetById(id) {
  return RHYTHM_PRESETS.find(p => p.id === id) || RHYTHM_PRESETS[0];
}

export function getRhythmPresetsForMeter(numerator = 4, denominator = 4) {
  const barQ = getBarQuarterLength(numerator, denominator);
  if (Math.abs(barQ - 3.0) < EPS) {
    return RHYTHM_PRESETS.filter(p => p.meter === '3/4');
  }
  return RHYTHM_PRESETS.filter(p => p.meter === '4/4');
}

export function normalizeRhythmArray(rhythm, barQuarters = 4) {
  const target = Math.max(0.25, Math.round((Number(barQuarters) || 4) * 8) / 8);
  const raw = Array.isArray(rhythm) ? rhythm : [];
  const cleaned = [];
  let sum = 0;

  for (const val of raw) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0.05) continue;
    // Kwantyzacja do 1/32 (0.125 ćwierćnuty) dla bezpieczeństwa metrum
    const q = Math.max(0.125, Math.round(num * 8) / 8);
    if (sum + q <= target + EPS) {
      cleaned.push(q);
      sum = Math.round((sum + q) * 1000) / 1000;
    } else {
      const rem = Math.round((target - sum) * 8) / 8;
      if (rem >= 0.125) {
        cleaned.push(rem);
        sum = Math.round((sum + rem) * 1000) / 1000;
      }
      break;
    }
  }

  if (cleaned.length === 0) return [target];
  let rem = Math.round((target - sum) * 8) / 8;
  while (rem >= 0.125 - EPS) {
    const add = Math.min(rem, 4.0);
    // Dobierz największą legalną część lub dołóż do ostatniego uderzenia
    if (cleaned.length > 0 && cleaned[cleaned.length - 1] + add <= 4.0) {
      cleaned[cleaned.length - 1] = Math.round((cleaned[cleaned.length - 1] + add) * 1000) / 1000;
    } else {
      cleaned.push(Math.round(add * 1000) / 1000);
    }
    rem = Math.round((rem - add) * 8) / 8;
  }
  return cleaned;
}

export function decomposeLengthToBeats(lenQ, notes = [], opts = {}) {
  let rem = Math.max(0.125, Math.round((Number(lenQ) || 1) * 8) / 8);
  const out = [];
  let isFirst = true;
  const cleanNotes = Array.isArray(notes) ? notes : [];
  const isRest = Boolean(opts.rest) || cleanNotes.length === 0;

  while (rem >= 0.125 - EPS) {
    const tok = STUDIO_DURATION_TABLE.find(d => d.q <= rem + EPS)
      || STUDIO_DURATION_TABLE[STUDIO_DURATION_TABLE.length - 1];
    const tiedPart = !isFirst && !isRest;
    out.push({
      duration: tok.duration,
      dotted: Boolean(tok.dotted),
      rest: isRest,
      chordSymbol: isFirst && opts.chordSymbol ? String(opts.chordSymbol) : '',
      palmMute: Boolean(opts.palmMute && !isRest),
      letRing: Boolean(opts.letRing && !isRest),
      accent: Boolean(isFirst && opts.accent && !isRest),
      notes: isRest
        ? []
        : cleanNotes.map(n => ({
            string: n.string,
            fret: n.fret,
            tied: tiedPart || Boolean(n.tied),
            palmMute: Boolean(opts.palmMute),
            letRing: Boolean(opts.letRing)
          }))
    });
    rem = Math.round((rem - tok.q) * 8) / 8;
    isFirst = false;
    if (out.length >= 16) break;
  }
  return out;
}

export function fretsToStudioNotes(frets) {
  if (!Array.isArray(frets)) return [];
  const notes = [];
  for (let s = 0; s < frets.length; s++) {
    const f = Number(frets[s]);
    if (Number.isFinite(f) && f >= 0) {
      notes.push({ string: s, fret: Math.round(f) });
    }
  }
  return notes;
}

export function notesToFretArray(notes, stringCount = 6) {
  const list = Array.isArray(notes) ? notes : [];
  let maxString = Math.max(0, Math.round(Number(stringCount) || 6) - 1);
  for (const n of list) {
    const s = Math.round(Number(n?.string));
    if (Number.isInteger(s) && s > maxString) maxString = s;
  }
  const out = new Array(maxString + 1).fill(-1);
  for (const n of list) {
    const s = Math.round(Number(n?.string));
    const f = Number(n?.fret);
    if (Number.isInteger(s) && s >= 0 && Number.isFinite(f) && f >= 0) {
      out[s] = Math.round(f);
    }
  }
  return out;
}

function buildArpeggioSequence(notes, count, style) {
  if (!Array.isArray(notes) || notes.length === 0 || count <= 0) return [];
  const sorted = notes.slice().sort((a, b) => a.string - b.string);
  if (style === 'sweep' || sorted.length >= 3) {
    const upDown = sorted.length <= 1
      ? sorted
      : [...sorted, ...sorted.slice(1, -1).reverse()];
    return Array.from({ length: count }, (_, i) => upDown[i % upDown.length]);
  }
  return Array.from({ length: count }, (_, i) => sorted[i % sorted.length]);
}

function normalizeStyle(style) {
  const s = String(style || 'strum').toLowerCase().trim();
  if (['strum', 'palm_mute', 'gallop', 'arpeggio_8th', 'arpeggio_16th', 'sweep'].includes(s)) {
    return s;
  }
  if (s === 'arpeggio') return 'arpeggio_8th';
  if (s === 'pm' || s === 'muted') return 'palm_mute';
  return 'strum';
}

export function compileBarToStudioBeats(barSpec, voicingFrets, opts = {}) {
  const barQ = getBarQuarterLength(opts.numerator || 4, opts.denominator || 4);
  const style = normalizeStyle(barSpec?.style);
  const mainNotes = fretsToStudioNotes(voicingFrets);
  const splitFrets = opts.splitVoicingFrets || barSpec?.splitVoicingFrets || null;
  const splitNotes = Array.isArray(splitFrets) ? fretsToStudioNotes(splitFrets) : null;
  const hasSplit = Boolean(splitNotes && splitNotes.length > 0 && barSpec?.splitChord);
  const primarySym = String(barSpec?.chord || '').trim();
  const splitSym = hasSplit ? String(barSpec.splitChord).trim() : '';

  let rawRhythm = Array.isArray(barSpec?.rhythm) && barSpec.rhythm.length > 0
    ? barSpec.rhythm
    : null;
  if (!rawRhythm) {
    if (style === 'gallop' && Math.abs(barQ - 4.0) < EPS) {
      rawRhythm = [0.5, 0.25, 0.25, 0.5, 0.25, 0.25, 0.5, 0.25, 0.25, 0.5, 0.25, 0.25];
    } else if (style === 'arpeggio_16th' || style === 'sweep') {
      rawRhythm = Array(Math.max(1, Math.round(barQ / 0.25))).fill(0.25);
    } else if (style === 'arpeggio_8th' || style === 'palm_mute') {
      rawRhythm = Array(Math.max(1, Math.round(barQ / 0.5))).fill(0.5);
    } else {
      rawRhythm = [barQ];
    }
  }
  const rhythm = normalizeRhythmArray(rawRhythm, barQ);
  const isArp = (style === 'arpeggio_8th' || style === 'arpeggio_16th' || style === 'sweep');
  const isPm = (style === 'palm_mute' || style === 'gallop');
  const isLetRing = (style === 'strum' || isArp);

  const beats = [];
  let cursorQ = 0;
  let shownPrimarySym = false;
  let shownSplitSym = false;
  const arpPrimaryPool = buildArpeggioSequence(mainNotes, rhythm.length, style);
  const arpSplitPool = hasSplit ? buildArpeggioSequence(splitNotes, rhythm.length, style) : [];

  for (let i = 0; i < rhythm.length; i++) {
    const lenQ = rhythm[i];
    const inSecondHalf = hasSplit && (cursorQ >= barQ * 0.5 - EPS);
    let beatNotes = inSecondHalf ? splitNotes : mainNotes;
    if (isArp) {
      const picked = inSecondHalf ? arpSplitPool[i] : arpPrimaryPool[i];
      beatNotes = picked ? [picked] : beatNotes;
    } else if (style === 'gallop' && beatNotes.length > 2) {
      // Galop metalowy na 2–3 najniższych strunach (power chord / chug)
      beatNotes = beatNotes.slice(0, 2);
    }

    let chordSym = '';
    if (!inSecondHalf && !shownPrimarySym && primarySym) {
      chordSym = primarySym;
      shownPrimarySym = true;
    } else if (inSecondHalf && !shownSplitSym && splitSym) {
      chordSym = splitSym;
      shownSplitSym = true;
    }

    const hitAccent = Boolean(barSpec?.accentLast && i === rhythm.length - 1) ||
      (i === 0) ||
      (inSecondHalf && chordSym === splitSym && Boolean(splitSym));

    const pieces = decomposeLengthToBeats(lenQ, beatNotes, {
      chordSymbol: chordSym,
      palmMute: isPm && !(style === 'gallop' && i === rhythm.length - 1 && lenQ >= 1),
      letRing: isLetRing,
      accent: hitAccent
    });
    pieces.forEach(p => beats.push(p));
    cursorQ = Math.round((cursorQ + lenQ) * 1000) / 1000;
  }

  return beats;
}

export function compileSectionToPlaybackEvents(bars, bpm = 100, opts = {}) {
  const safeBpm = Math.max(40, Math.min(220, Number(bpm) || 100));
  const secPerQ = 60 / safeBpm;
  const barQ = getBarQuarterLength(opts.numerator || 4, opts.denominator || 4);
  const events = [];
  let barStartSec = 0;

  (Array.isArray(bars) ? bars : []).forEach((bar, barIdx) => {
    const style = normalizeStyle(bar?.style);
    const mainFrets = Array.isArray(bar?.voicingFrets) ? bar.voicingFrets : [];
    const splitFrets = Array.isArray(bar?.splitVoicingFrets) ? bar.splitVoicingFrets : null;
    const hasSplit = Boolean(splitFrets && splitFrets.length > 0 && bar?.splitChord);
    const mainNotes = fretsToStudioNotes(mainFrets);
    const splitNotes = hasSplit ? fretsToStudioNotes(splitFrets) : [];
    const isArp = (style === 'arpeggio_8th' || style === 'arpeggio_16th' || style === 'sweep');
    const isPm = (style === 'palm_mute' || style === 'gallop');
    const rhythm = normalizeRhythmArray(bar?.rhythm || [barQ], barQ);
    const arpMain = buildArpeggioSequence(mainNotes, rhythm.length, style);
    const arpSplit = hasSplit ? buildArpeggioSequence(splitNotes, rhythm.length, style) : [];

    let cursorQ = 0;
    rhythm.forEach((lenQ, hitIdx) => {
      const inSecondHalf = hasSplit && (cursorQ >= barQ * 0.5 - EPS);
      const durSec = lenQ * secPerQ;
      const baseFrets = inSecondHalf ? splitFrets : mainFrets;
      const strCount = Math.max(6, Array.isArray(baseFrets) ? baseFrets.length : 6);
      let hitNotes = inSecondHalf ? splitNotes : mainNotes;
      let hitFrets = baseFrets.slice();
      if (isArp) {
        const picked = inSecondHalf ? arpSplit[hitIdx] : arpMain[hitIdx];
        if (picked) {
          hitNotes = [picked];
          hitFrets = notesToFretArray(hitNotes, strCount);
        }
      } else if (style === 'gallop' && hitNotes.length > 2) {
        hitNotes = hitNotes.slice(0, 2);
        hitFrets = notesToFretArray(hitNotes, strCount);
      }
      events.push({
        timeSec: barStartSec + cursorQ * secPerQ,
        durationSec: isPm ? Math.min(durSec * 0.55, 0.24) : Math.max(0.14, durSec * 0.94),
        barIdx,
        hitIdx,
        style,
        palmMute: isPm,
        isArpNote: isArp,
        chordSymbol: inSecondHalf ? (bar.splitChord || bar.chord || '') : (bar.chord || ''),
        notes: hitNotes,
        frets: hitFrets
      });
      cursorQ = Math.round((cursorQ + lenQ) * 1000) / 1000;
    });

    barStartSec += barQ * secPerQ;
  });

  return {
    events,
    totalDurationSec: barStartSec
  };
}

export function compileSectionDrumPlaybackEvents(barCount, drumBlockId = 'hard_rock', bpm = 100, opts = {}) {
  const safeBars = Math.max(0, Math.round(Number(barCount) || 0));
  const safeBpm = Math.max(40, Math.min(220, Number(bpm) || 100));
  const numerator = Math.max(1, Math.min(16, Number(opts.numerator) || 4));
  const denominator = [1, 2, 4, 8, 16].includes(Number(opts.denominator)) ? Number(opts.denominator) : 4;
  const secPerQ = 60 / safeBpm;
  const barQ = getBarQuarterLength(numerator, denominator);
  const crashOnOne = opts.crashOnOne !== false;
  const autoFillLastBar = opts.autoFillLastBar !== false;
  const events = [];

  for (let barIdx = 0; barIdx < safeBars; barIdx++) {
    const steps = expandDrumBlockToSteps(drumBlockId || 'hard_rock', {
      numerator,
      denominator,
      isBarOne: barIdx === 0,
      isFillBar: autoFillLastBar && safeBars >= 4 && barIdx === safeBars - 1,
      crashOnOne
    });
    const barStartSec = barIdx * barQ * secPerQ;
    for (const st of steps) {
      events.push({
        timeSec: barStartSec + st.beatOffsetQ * secPerQ,
        barIdx,
        beatOffsetQ: st.beatOffsetQ,
        hits: st.hits
      });
    }
  }

  return {
    events,
    totalDurationSec: safeBars * barQ * secPerQ
  };
}
