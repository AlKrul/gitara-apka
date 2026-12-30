/**
 * Wizualizer 3D Gitary (moduł produkcyjny web/js/neckVisualizer3d.js):
 *  - Prawdziwy renderer WebGL2 3D z wymiarami CAD (mm), radius podstrunnicy, 3D progami i kluczami
 *  - 5 modeli gitar: Superstrat i Superstrat FR (Ibanez RG), Les Paul (Goldtop), Akustyczna (Martin D-28), Bas (Jazz Bass)
 *  - Scenerie 3D za gitarą (sceneBackdrops.js), suwak kąta 0-75° i przesuwanie wzdłuż gryfu środkowym przyciskiem
 *  - Nakładka 2D zsynchronizowana tą samą macierzą viewProj: wyraźne struny z fizyką drgań
 *    od dociśniętego progu do mostka oraz kompaktowe, niezasłaniające znaczniki dźwięków
 */

import {
  GUITAR_MODELS,
  adaptSequenceForBass4,
  fretToPhysicalMm,
  getFretboardEndX,
  getFretboardSurfaceZ,
  getGuitarModel,
  getModelContours,
  getNeckHalfW,
  getStringRestZ,
  getStringYMm
} from './guitar3d/guitarBlueprints.js';
import {
  VIEW_ANGLE_DEFAULT_DEG,
  VIEW_ANGLE_MAX_DEG,
  VIEW_ANGLE_MIN_DEG,
  buildCameraMatrices,
  buildGuitarMesh,
  clampPanMm,
  clampViewAngle,
  panFromDrag,
  projectWorldPoint,
  samplePathCmds
} from './guitar3d/guitarMeshBuilder.js';
import { createGuitarWebGLRenderer } from './guitar3d/guitarWebGL.js';
import { DEFAULT_BACKDROP_ID, SCENE_BACKDROPS, resolveBackdropId } from './guitar3d/sceneBackdrops.js';
import {
  VIZ_DESK_GRID,
  buildVisualizerLibraryCatalog,
  renderVisualizerLibraryHtml,
  resolveVizDesktopDrop
} from './guitar3d/visualizerLibrary.js';
import { cloneSong, durationToQuarterNotes, expandPlaybackTimeline } from './studio/studioModel.js';
import { createStudioPlayer } from './studio/studioPlayer.js';

const NOTE_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const DEFAULT_OPEN_MIDIS = [40, 45, 50, 55, 59, 64]; // s=0 low E2 ... s=5 high e4

const SCALE_INTERVAL_TABLE = {
  major: [0, 2, 4, 5, 7, 9, 11],
  natural_minor: [0, 2, 3, 5, 7, 8, 10],
  harmonic_minor: [0, 2, 3, 5, 7, 8, 11],
  melodic_minor: [0, 2, 3, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  minor_pentatonic: [0, 3, 5, 7, 10],
  major_pentatonic: [0, 2, 4, 7, 9],
  blues: [0, 3, 5, 6, 7, 10]
};

function midiToNoteNameOnly(midi, accMode = 0) {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  const arr = accMode === 1 ? NOTE_FLAT : NOTE_SHARP;
  return arr[pc];
}

function midiToNoteLabel(midi, accMode = 0) {
  const m = Math.round(midi);
  const oct = Math.floor(m / 12) - 1;
  return `${midiToNoteNameOnly(m, accMode)}${oct}`;
}

function defaultFreqFromMidi(midi, a4 = 440) {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

function durationCodeToBeats(durCode, isDotted = false, tuplet = null) {
  const d = Number.isFinite(Number(durCode)) ? Number(durCode) : 0;
  let beats = 4 / Math.pow(2, d + 2);
  if (isDotted) beats *= 1.5;
  if (tuplet && tuplet.enter > 0 && tuplet.times > 0) {
    beats *= tuplet.times / tuplet.enter;
  }
  return Math.max(0.125, Math.min(8, beats));
}

function smoothstep(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function buildScaleRoleSets(rootPc = 4, scaleId = 'natural_minor') {
  const root = ((Math.round(rootPc) % 12) + 12) % 12;
  const intervals = SCALE_INTERVAL_TABLE[scaleId] || SCALE_INTERVAL_TABLE.natural_minor;
  const scalePcs = new Set(intervals.map(iv => (root + iv) % 12));
  const thirdPc = intervals.includes(3) ? (root + 3) % 12 : (intervals.includes(4) ? (root + 4) % 12 : -1);
  const fifthPc = intervals.includes(7) ? (root + 7) % 12 : (intervals.includes(6) ? (root + 6) % 12 : -1);
  const thirdPcs = new Set(thirdPc >= 0 ? [thirdPc] : []);
  const fifthPcs = new Set(fifthPc >= 0 ? [fifthPc] : []);
  const triadPcs = new Set([root]);
  if (thirdPc >= 0) triadPcs.add(thirdPc);
  if (fifthPc >= 0) triadPcs.add(fifthPc);
  return { rootPc: root, scalePcs, thirdPcs, fifthPcs, triadPcs };
}

function resolveFretboardRoleStyle(pc, roles) {
  if (pc === roles.rootPc) {
    return { fillTop: '#f59e0b', fillBottom: '#c2410c', fill: '#f39237', glow: 'rgba(243, 146, 55, 0.35)', stroke: '#fff7ed', text: '#ffffff' };
  }
  if (roles.thirdPcs && roles.thirdPcs.has(pc)) {
    return { fillTop: '#4ade80', fillBottom: '#15803d', fill: '#22c55e', glow: 'rgba(34, 197, 94, 0.32)', stroke: '#dcfce7', text: '#ffffff' };
  }
  if (roles.fifthPcs && roles.fifthPcs.has(pc)) {
    return { fillTop: '#38bdf8', fillBottom: '#0284c7', fill: '#0ea5e9', glow: 'rgba(56, 189, 248, 0.32)', stroke: '#e0f2fe', text: '#ffffff' };
  }
  if (roles.scalePcs.has(pc)) {
    return { fillTop: '#facc15', fillBottom: '#ca8a04', fill: '#eab308', glow: 'rgba(234, 179, 8, 0.30)', stroke: '#fef08a', text: '#171206' };
  }
  return { fillTop: '#c084fc', fillBottom: '#7e22ce', fill: '#a855f7', glow: 'rgba(168, 85, 247, 0.32)', stroke: '#f3e8ff', text: '#ffffff' };
}

function buildBuiltinLessons() {
  return [
    {
      id: 'lesson_pulloff',
      title: 'Lekcja 1: Pentatonika Pull-Off & Vibrato',
      bpm: 92,
      keyRootPc: 4,
      keyScaleId: 'minor_pentatonic',
      openMidis: DEFAULT_OPEN_MIDIS.slice(),
      events: [
        { timeBeats: 0.0, durationBeats: 0.75, measureIdx: 0, notes: [{ string: 4, fret: 7 }], anchorFret: 7 },
        { timeBeats: 0.75, durationBeats: 0.75, measureIdx: 0, notes: [{ string: 3, fret: 9 }], anchorFret: 7 },
        { timeBeats: 1.5, durationBeats: 0.75, measureIdx: 0, notes: [{ string: 4, fret: 7 }], anchorFret: 7 },
        { timeBeats: 2.25, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 3, fret: 9, slurToNext: 'P' }], anchorFret: 7 },
        { timeBeats: 2.75, durationBeats: 0.75, measureIdx: 0, notes: [{ string: 3, fret: 7, techFromPrev: 'P' }], anchorFret: 7 },
        { timeBeats: 3.5, durationBeats: 1.5, measureIdx: 1, notes: [{ string: 2, fret: 9, vibrato: true }], anchorFret: 7 },
        { timeBeats: 5.0, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 2, fret: 7, slurToNext: 'H' }], anchorFret: 7 },
        { timeBeats: 5.5, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 2, fret: 9, techFromPrev: 'H' }], anchorFret: 7 },
        { timeBeats: 6.0, durationBeats: 0.75, measureIdx: 1, notes: [{ string: 3, fret: 7 }], anchorFret: 7 },
        { timeBeats: 6.75, durationBeats: 1.25, measureIdx: 1, notes: [{ string: 3, fret: 9, vibrato: true }], anchorFret: 7 }
      ]
    },
    {
      id: 'lesson_melodic',
      title: 'Lekcja 2: Melodic Rock Legato (Hammer-On + Slide)',
      bpm: 100,
      keyRootPc: 9,
      keyScaleId: 'natural_minor',
      openMidis: DEFAULT_OPEN_MIDIS.slice(),
      events: [
        { timeBeats: 0.0, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 2, fret: 5, slurToNext: 'H' }], anchorFret: 5 },
        { timeBeats: 0.5, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 2, fret: 7, techFromPrev: 'H' }], anchorFret: 5 },
        { timeBeats: 1.0, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 3, fret: 5, slurToNext: 'H' }], anchorFret: 5 },
        { timeBeats: 1.5, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 3, fret: 7, techFromPrev: 'H', slideOut: '/' }], anchorFret: 5 },
        { timeBeats: 2.0, durationBeats: 1.0, measureIdx: 0, notes: [{ string: 3, fret: 9, techFromPrev: '/', vibrato: true }], anchorFret: 7 },
        { timeBeats: 3.0, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 4, fret: 8, slurToNext: 'H' }], anchorFret: 7 },
        { timeBeats: 3.5, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 4, fret: 10, techFromPrev: 'H' }], anchorFret: 7 },
        { timeBeats: 4.0, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 5, fret: 8, slurToNext: 'P' }], anchorFret: 7 },
        { timeBeats: 4.5, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 5, fret: 7, techFromPrev: 'P' }], anchorFret: 7 },
        { timeBeats: 5.0, durationBeats: 1.0, measureIdx: 1, notes: [{ string: 4, fret: 10 }], anchorFret: 7 },
        { timeBeats: 6.0, durationBeats: 2.0, measureIdx: 1, notes: [{ string: 3, fret: 9, vibrato: true }], anchorFret: 7 }
      ]
    },
    {
      id: 'lesson_blues',
      title: 'Lekcja 3: A-Moll Blues Turnaround (Double-Stops)',
      bpm: 84,
      keyRootPc: 9,
      keyScaleId: 'blues',
      openMidis: DEFAULT_OPEN_MIDIS.slice(),
      events: [
        { timeBeats: 0.0, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 3, fret: 7, slideOut: '/' }], anchorFret: 5 },
        { timeBeats: 0.5, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 3, fret: 8, techFromPrev: '/' }, { string: 4, fret: 8 }], anchorFret: 5 },
        { timeBeats: 1.0, durationBeats: 1.0, measureIdx: 0, notes: [{ string: 3, fret: 7 }, { string: 4, fret: 7 }], anchorFret: 5 },
        { timeBeats: 2.0, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 3, fret: 5, slurToNext: 'H' }], anchorFret: 5 },
        { timeBeats: 2.5, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 3, fret: 6, techFromPrev: 'H' }], anchorFret: 5 },
        { timeBeats: 3.0, durationBeats: 1.0, measureIdx: 1, notes: [{ string: 2, fret: 7 }, { string: 3, fret: 7 }], anchorFret: 5 },
        { timeBeats: 4.0, durationBeats: 0.75, measureIdx: 1, notes: [{ string: 1, fret: 7 }], anchorFret: 5 },
        { timeBeats: 4.75, durationBeats: 0.75, measureIdx: 1, notes: [{ string: 2, fret: 5 }], anchorFret: 5 },
        { timeBeats: 5.5, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 2, fret: 7, slurToNext: 'P' }], anchorFret: 5 },
        { timeBeats: 6.0, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 2, fret: 5, techFromPrev: 'P' }], anchorFret: 5 },
        { timeBeats: 6.5, durationBeats: 1.5, measureIdx: 1, notes: [{ string: 1, fret: 7, vibrato: true }, { string: 2, fret: 7 }], anchorFret: 5 }
      ]
    },
    {
      id: 'lesson_sweep_neoclassical',
      title: 'Gotowa melodia: Neoklasyczny Sweep (Am → F → Dm → E)',
      bpm: 96,
      keyRootPc: 9,
      keyScaleId: 'harmonic_minor',
      openMidis: DEFAULT_OPEN_MIDIS.slice(),
      events: [
        { timeBeats: 0.0, durationBeats: 0.33, measureIdx: 0, chordLabel: 'Am', notes: [{ string: 2, fret: 14 }], anchorFret: 12 },
        { timeBeats: 0.33, durationBeats: 0.33, measureIdx: 0, notes: [{ string: 3, fret: 14 }], anchorFret: 12 },
        { timeBeats: 0.66, durationBeats: 0.34, measureIdx: 0, notes: [{ string: 4, fret: 13 }], anchorFret: 12 },
        { timeBeats: 1.0, durationBeats: 0.33, measureIdx: 0, notes: [{ string: 5, fret: 12, slurToNext: 'H' }], anchorFret: 12 },
        { timeBeats: 1.33, durationBeats: 0.33, measureIdx: 0, notes: [{ string: 5, fret: 17, techFromPrev: 'H', slurToNext: 'P' }], anchorFret: 12 },
        { timeBeats: 1.66, durationBeats: 0.34, measureIdx: 0, notes: [{ string: 5, fret: 12, techFromPrev: 'P' }], anchorFret: 12 },
        { timeBeats: 2.0, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 4, fret: 13 }], anchorFret: 12 },
        { timeBeats: 2.5, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 3, fret: 14 }], anchorFret: 12 },
        { timeBeats: 3.0, durationBeats: 0.33, measureIdx: 1, chordLabel: 'F', notes: [{ string: 2, fret: 10 }], anchorFret: 8 },
        { timeBeats: 3.33, durationBeats: 0.33, measureIdx: 1, notes: [{ string: 3, fret: 10 }], anchorFret: 8 },
        { timeBeats: 3.66, durationBeats: 0.34, measureIdx: 1, notes: [{ string: 4, fret: 10 }], anchorFret: 8 },
        { timeBeats: 4.0, durationBeats: 0.33, measureIdx: 1, notes: [{ string: 5, fret: 8, slurToNext: 'H' }], anchorFret: 8 },
        { timeBeats: 4.33, durationBeats: 0.33, measureIdx: 1, notes: [{ string: 5, fret: 13, techFromPrev: 'H', slurToNext: 'P' }], anchorFret: 8 },
        { timeBeats: 4.66, durationBeats: 0.34, measureIdx: 1, notes: [{ string: 5, fret: 8, techFromPrev: 'P' }], anchorFret: 8 },
        { timeBeats: 5.0, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 4, fret: 10 }], anchorFret: 8 },
        { timeBeats: 5.5, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 3, fret: 10 }], anchorFret: 8 },
        { timeBeats: 6.0, durationBeats: 0.33, measureIdx: 2, chordLabel: 'E', notes: [{ string: 2, fret: 9 }], anchorFret: 7 },
        { timeBeats: 6.33, durationBeats: 0.33, measureIdx: 2, notes: [{ string: 3, fret: 9 }], anchorFret: 7 },
        { timeBeats: 6.66, durationBeats: 0.34, measureIdx: 2, notes: [{ string: 4, fret: 9 }], anchorFret: 7 },
        { timeBeats: 7.0, durationBeats: 0.5, measureIdx: 2, notes: [{ string: 5, fret: 7, slurToNext: 'H' }], anchorFret: 7 },
        { timeBeats: 7.5, durationBeats: 1.5, measureIdx: 2, notes: [{ string: 5, fret: 12, techFromPrev: 'H', vibrato: true }], anchorFret: 7 }
      ]
    },
    {
      id: 'lesson_arp_ballad',
      title: 'Gotowa melodia: Ballada Arpeggio (Em – C – G – D)',
      bpm: 78,
      keyRootPc: 4,
      keyScaleId: 'natural_minor',
      openMidis: DEFAULT_OPEN_MIDIS.slice(),
      events: [
        { timeBeats: 0.0, durationBeats: 0.5, measureIdx: 0, chordLabel: 'Em', notes: [{ string: 0, fret: 0 }], anchorFret: 2 },
        { timeBeats: 0.5, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 1, fret: 2 }], anchorFret: 2 },
        { timeBeats: 1.0, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 2, fret: 2 }], anchorFret: 2 },
        { timeBeats: 1.5, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 3, fret: 0 }], anchorFret: 2 },
        { timeBeats: 2.0, durationBeats: 0.5, measureIdx: 0, notes: [{ string: 4, fret: 0 }], anchorFret: 2 },
        { timeBeats: 2.5, durationBeats: 1.5, measureIdx: 0, notes: [{ string: 5, fret: 3, vibrato: true }], anchorFret: 2 },
        { timeBeats: 4.0, durationBeats: 0.5, measureIdx: 1, chordLabel: 'C', notes: [{ string: 1, fret: 3 }], anchorFret: 2 },
        { timeBeats: 4.5, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 2, fret: 2 }], anchorFret: 2 },
        { timeBeats: 5.0, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 3, fret: 0 }], anchorFret: 2 },
        { timeBeats: 5.5, durationBeats: 0.5, measureIdx: 1, notes: [{ string: 4, fret: 1 }], anchorFret: 2 },
        { timeBeats: 6.0, durationBeats: 2.0, measureIdx: 1, notes: [{ string: 5, fret: 0, vibrato: true }], anchorFret: 2 },
        { timeBeats: 8.0, durationBeats: 0.5, measureIdx: 2, chordLabel: 'D', notes: [{ string: 2, fret: 0 }], anchorFret: 2 },
        { timeBeats: 8.5, durationBeats: 0.5, measureIdx: 2, notes: [{ string: 3, fret: 2 }], anchorFret: 2 },
        { timeBeats: 9.0, durationBeats: 0.5, measureIdx: 2, notes: [{ string: 4, fret: 3 }], anchorFret: 2 },
        { timeBeats: 9.5, durationBeats: 0.5, measureIdx: 2, notes: [{ string: 5, fret: 2 }], anchorFret: 2 },
        { timeBeats: 10.0, durationBeats: 2.0, measureIdx: 2, notes: [{ string: 5, fret: 3, vibrato: true }], anchorFret: 2 }
      ]
    }
  ];
}

export function buildEventsFromStudioTrack(song, trackIdx = 0) {
  if (!song || !Array.isArray(song.tracks) || song.tracks.length === 0) return null;
  let tr = song.tracks[trackIdx];
  if (!tr || tr.instrumentType === 'drums' || tr.isPercussion || tr.instrumentType === 'keys') {
    tr = song.tracks.find(t => t && t.instrumentType !== 'drums' && !t.isPercussion && t.instrumentType !== 'keys');
  }
  if (!tr || !Array.isArray(tr.measures)) return null;

  const nStr = Math.max(4, Math.min(8, Number(tr.stringCount) || (Array.isArray(tr.openStringMidis) ? tr.openStringMidis.length : 6) || 6));
  const openMidis = Array.isArray(tr.openStringMidis) && tr.openStringMidis.length >= 4
    ? tr.openStringMidis.slice(0, nStr)
    : DEFAULT_OPEN_MIDIS.slice(0, nStr);
  const capo = Math.max(0, Math.min(12, Number(tr.capo) || 0));

  const expanded = expandPlaybackTimeline(song);
  const timeline = expanded.length > 0
    ? expanded
    : tr.measures.map((m, idx) => ({
      measureIdx: idx,
      startQ: idx * 4,
      lengthQ: 4
    }));

  const events = [];
  let prevNotes = [];
  let cursorBeat = 0;

  for (let tIdx = 0; tIdx < timeline.length; tIdx++) {
    const entry = timeline[tIdx];
    const mIdx = entry.measureIdx;
    const meas = tr.measures[mIdx];
    const beats = Array.isArray(meas?.beats) ? meas.beats : [];
    let localCursor = 0;
    for (let bIdx = 0; bIdx < beats.length; bIdx++) {
      const b = beats[bIdx];
      const durBeats = (b && b.duration !== undefined)
        ? Math.max(0.125, Math.min(8, durationToQuarterNotes(b)))
        : durationCodeToBeats(b?.duration ?? 0, Boolean(b?.dotted || (Number(b?.dots) || 0) > 0), b?.tuplet || null);
      const rawNotes = (!b?.isRest && Array.isArray(b?.notes)) ? b.notes : [];
      const mapped = [];
      for (const n of rawNotes) {
        if (!n) continue;
        const s = Math.max(0, Math.min(nStr - 1, Number(n.string) || 0));
        const f = Math.max(0, Math.min(24, Number(n.fret) || 0));
        if (n.tied) continue;
        let techFromPrev = '';
        if (n.hammerOn) {
          const prevOnStr = prevNotes.find(p => p.string === s);
          if (prevOnStr) {
            techFromPrev = (f < prevOnStr.fret) ? 'P' : 'H';
            prevOnStr.slurToNext = techFromPrev;
          } else {
            techFromPrev = 'H';
          }
        } else if (n.pullOff) {
          const prevOnStr = prevNotes.find(p => p.string === s);
          if (prevOnStr) prevOnStr.slurToNext = 'P';
          techFromPrev = 'P';
        } else if (n.slide) {
          const prevOnStr = prevNotes.find(p => p.string === s);
          const sym = (prevOnStr && f < prevOnStr.fret) ? '\\' : '/';
          if (prevOnStr) prevOnStr.slideOut = sym;
          techFromPrev = sym;
        }
        mapped.push({
          string: s,
          fret: f,
          vibrato: Boolean(n.vibrato),
          bend: Number(n.bend) || (Array.isArray(n.bendPoints) && n.bendPoints.length > 0 ? 1 : 0),
          techFromPrev,
          slurToNext: '',
          slideOut: ''
        });
      }
      if (mapped.length > 0) {
        const fretted = mapped.filter(x => x.fret > 0).map(x => x.fret);
        const anchor = fretted.length > 0 ? Math.min(...fretted) : 1;
        events.push({
          timeBeats: (Number.isFinite(entry.startQ) ? entry.startQ : cursorBeat) + localCursor,
          durationBeats: durBeats,
          measureIdx: mIdx,
          chordLabel: b?.chordSymbol || meas?.sectionMarker || meas?.marker || '',
          notes: mapped,
          anchorFret: anchor
        });
        prevNotes = mapped;
      } else {
        prevNotes = [];
      }
      localCursor += durBeats;
    }
    cursorBeat = (Number.isFinite(entry.startQ) ? entry.startQ : cursorBeat) + (Number.isFinite(entry.lengthQ) ? entry.lengthQ : localCursor);
  }

  if (events.length === 0) return null;
  const lastEntry = timeline[timeline.length - 1];
  const timelineEnd = Number.isFinite(lastEntry?.startQ) && Number.isFinite(lastEntry?.lengthQ)
    ? lastEntry.startQ + lastEntry.lengthQ
    : cursorBeat;
  return {
    id: 'studio_song',
    title: `Studio TAB: ${song.title || 'Utwór'} (${tr.name || 'Gitara'})`,
    bpm: Math.max(40, Math.min(240, Number(song.tempoBpm) || 110)),
    keyRootPc: Number.isInteger(song.keyRootPc) ? song.keyRootPc : 4,
    keyScaleId: song.keyScaleId || 'natural_minor',
    openMidis: openMidis.map(m => m + capo),
    isBass: Boolean(tr.instrumentType === 'bass' || nStr === 4),
    events,
    totalBeats: Math.max(timelineEnd, events[events.length - 1].timeBeats + events[events.length - 1].durationBeats)
  };
}

function buildEventsFromComposerSnapshot(snap) {
  if (!snap || !Array.isArray(snap.chords) || snap.chords.length === 0) return null;
  const openMidis = Array.isArray(snap.openMidis) && snap.openMidis.length >= 4
    ? snap.openMidis.slice()
    : DEFAULT_OPEN_MIDIS.slice();
  const events = [];
  let cursorBeat = 0;

  snap.chords.forEach((ch, mIdx) => {
    const frets = Array.isArray(ch.frets) ? ch.frets : [];
    const activeNotes = [];
    for (let s = 0; s < Math.min(openMidis.length, frets.length); s++) {
      const f = Number(frets[s]);
      if (Number.isFinite(f) && f >= 0) {
        activeNotes.push({ string: s, fret: Math.round(f) });
      }
    }
    if (activeNotes.length === 0) {
      cursorBeat += 4.0;
      return;
    }
    const fretted = activeNotes.filter(x => x.fret > 0).map(x => x.fret);
    const anchor = fretted.length > 0 ? Math.min(...fretted) : 1;

    events.push({
      timeBeats: cursorBeat,
      durationBeats: 1.5,
      measureIdx: mIdx,
      chordLabel: ch.symbol || '',
      notes: activeNotes.map(n => ({ ...n })),
      anchorFret: anchor
    });
    const arpStep = 2.5 / Math.max(1, activeNotes.length);
    activeNotes.forEach((n, i) => {
      events.push({
        timeBeats: cursorBeat + 1.5 + i * arpStep,
        durationBeats: arpStep,
        measureIdx: mIdx,
        chordLabel: '',
        notes: [{ ...n }],
        anchorFret: anchor
      });
    });
    cursorBeat += 4.0;
  });

  if (events.length === 0) return null;
  return {
    id: snap.id || 'composer_prog',
    title: snap.title ? `Kompozytor: ${snap.title}` : 'Kompozytor: progresja akordów',
    bpm: Math.max(45, Math.min(200, Number(snap.bpm) || 92)),
    keyRootPc: Number.isInteger(snap.keyRootPc) ? snap.keyRootPc : 4,
    keyScaleId: snap.keyScaleId || 'natural_minor',
    openMidis,
    isBass: openMidis.length === 4,
    events,
    totalBeats: cursorBeat
  };
}

function buildEventsFromRawSteps(rawSteps, opts = {}) {
  const list = Array.isArray(rawSteps) ? rawSteps : [];
  if (list.length === 0) return null;
  const openMidis = Array.isArray(opts.openMidis) && opts.openMidis.length >= 4
    ? opts.openMidis.slice()
    : DEFAULT_OPEN_MIDIS.slice();
  const nStr = openMidis.length;
  const events = [];
  let cursorBeat = 0;

  for (let idx = 0; idx < list.length; idx++) {
    const st = list[idx];
    if (!st) continue;
    const isSweep = Boolean(opts.isSweep);
    const durCode = st.duration !== undefined ? st.duration : (st.dur !== undefined ? st.dur : (isSweep ? 2 : 1));
    let durBeats = durationCodeToBeats(durCode, Boolean(st.dotted), st.tuplet ? { enter: st.tuplet, times: st.tuplet === 6 ? 4 : 2 } : null);
    if (isSweep && !st.tuplet && list.length % 6 === 0) {
      durBeats = 0.25;
    }
    const isRest = Boolean(st.rest) || !(Number(st.f) >= 0) || !(Number(st.s) >= 0);
    if (!isRest) {
      const s = Math.max(0, Math.min(nStr - 1, Math.round(Number(st.s))));
      const f = Math.max(0, Math.min(24, Math.round(Number(st.f))));
      const tech = String(st.tech || '-');
      const techFromPrev = (tech === 'H' || tech === 'P' || tech === '/' || tech === '\\') ? tech : '';
      const barIdx = Number.isInteger(st.segIdx) ? st.segIdx : Math.floor(cursorBeat / 4);
      events.push({
        timeBeats: cursorBeat,
        durationBeats: durBeats,
        measureIdx: barIdx,
        chordLabel: st.chordSymbol || st.symbol || '',
        notes: [{
          string: s,
          fret: f,
          vibrato: tech === '~',
          bend: tech === 'B' ? 1 : 0,
          techFromPrev,
          slurToNext: '',
          slideOut: ''
        }],
        anchorFret: Math.max(1, f)
      });
    }
    cursorBeat += durBeats;
  }
  if (events.length === 0) return null;
  return {
    id: opts.id || 'custom_steps',
    title: opts.title || 'Sekwencja',
    bpm: Math.max(40, Math.min(240, Number(opts.bpm) || 110)),
    keyRootPc: Number.isInteger(opts.keyRootPc) ? opts.keyRootPc : 4,
    keyScaleId: opts.keyScaleId || 'natural_minor',
    openMidis,
    isBass: nStr === 4,
    events,
    totalBeats: Math.max(cursorBeat, events[events.length - 1].timeBeats + events[events.length - 1].durationBeats)
  };
}

const VIZ_UI_STORAGE_KEY = 'gitara_viz3d_lib_v1';

/**
 * Oblicza rzutowane metryki pola na gryfie i proporcjonalne promienie znaczników
 * z uwzględnieniem skrótu perspektywicznego pod dowolnym kątem widoku (0°–75°).
 */
export function computeSpotMarkerLayout(camState, model, {
  fret = 1,
  string = 0,
  nStr = 6,
  xMm,
  yMm,
  zMm,
  nextApproach = 0
} = {}) {
  const isOpen = (fret <= 0);
  const scaleLenMm = model.scaleLenMm;
  const effX = Number.isFinite(xMm) ? xMm : (isOpen ? -3.8 : fretToPhysicalMm(fret - 0.48, scaleLenMm));
  const effY = Number.isFinite(yMm) ? yMm : getStringYMm(model, Math.max(0, effX), string, nStr);
  const effZ = Number.isFinite(zMm)
    ? zMm
    : (isOpen
      ? getStringRestZ(model, 0, effY, nStr) + 1.5
      : getFretboardSurfaceZ(model, effX, effY, nStr) + 1.85);

  const nutEndX = getFretboardEndX(model);
  const strGapMm = (Math.max(8, getNeckHalfW(model, Math.max(0, effX), nStr) - 3.6) * 2) / Math.max(1, nStr - 1);
  const fretSpanMm = isOpen
    ? 22
    : Math.max(8, fretToPhysicalMm(fret, scaleLenMm) - fretToPhysicalMm(fret - 1, scaleLenMm));

  const c = projectWorldPoint(camState, effX, effY, effZ);
  const ux = projectWorldPoint(camState, Math.min(nutEndX + 2, effX + 1), effY, effZ);
  const vy = projectWorldPoint(camState, effX, effY + 1, effZ);
  const dux = ux.x - c.x;
  const duy = ux.y - c.y;
  const dvx = vy.x - c.x;
  const dvy = vy.y - c.y;
  const pxPerMmX = Math.hypot(dux, duy) || c.pxPerMm || 1;
  const pxPerMmY = Math.hypot(dvx, dvy) || c.pxPerMm || 1;
  const areaPerMm2 = Math.abs(dux * dvy - duy * dvx);
  const perpPxPerMmY = areaPerMm2 > 1e-4 ? (areaPerMm2 / pxPerMmX) : pxPerMmY;
  const perpPxPerMmX = areaPerMm2 > 1e-4 ? (areaPerMm2 / pxPerMmY) : pxPerMmX;
  const perpStrGap = strGapMm * perpPxPerMmY;
  const perpFretW = fretSpanMm * perpPxPerMmX;
  const angleScale = Math.max(0.22, Math.min(1.0, perpPxPerMmY / Math.max(0.05, c.pxPerMm || 1)));

  const fitR = Math.min(perpStrGap * 0.46, perpFretW * 0.43);
  const scaledR = Math.min(strGapMm * 0.44, 4.4) * perpPxPerMmY;
  const solidR = Math.max(3.2, Math.min(scaledR, fitR));
  const clampedApproach = Math.max(0, Math.min(1, Number(nextApproach) || 0));
  const next1R = Math.max(2.9, solidR * (0.86 + clampedApproach * 0.06));
  const next2R = Math.max(2.5, solidR * 0.74);
  const scaleDotR = Math.max(2.0, Math.min(perpStrGap * 0.30, perpFretW * 0.28, 2.2 * perpPxPerMmY));
  const leadBallR = Math.max(4.4, Math.min(solidR * 1.34, perpStrGap * 0.62, perpFretW * 0.56));

  return {
    c,
    pxPerMmX,
    pxPerMmY,
    perpPxPerMmX,
    perpPxPerMmY,
    perpStrGap,
    perpFretW,
    angleScale,
    neckAng: Math.atan2(duy, dux),
    strGapMm,
    fretSpanMm,
    solidR,
    next1R,
    next2R,
    scaleDotR,
    leadBallR
  };
}

/**
 * Oblicza pozycję i krótki ślad półprzezroczystej kulki śledzącej przebieg leadu.
 */
export function computeLeadBallState({
  events,
  activeEventIdx,
  prevEventIdx = -1,
  playheadBeats = 0,
  totalBeats = 0,
  isPlaying = false,
  loopEnabled = false,
  timeSinceHit = 1,
  model,
  nStr = 6,
  vibWave = 0
} = {}) {
  if (!Array.isArray(events) || events.length === 0 || !model) return null;
  const pickLeadNote = (ev) => {
    const notes = Array.isArray(ev?.notes) ? ev.notes : [];
    if (notes.length === 0) return null;
    let best = notes[0];
    for (let i = 1; i < notes.length; i++) {
      const n = notes[i];
      if (!n) continue;
      if (!best || n.string > best.string || (n.string === best.string && n.fret > best.fret)) {
        best = n;
      }
    }
    return best || null;
  };
  const noteToWorld3D = (note, applyMod = false) => {
    const isOpen = (note.fret <= 0);
    const xMm = isOpen ? -3.8 : fretToPhysicalMm(note.fret - 0.48, model.scaleLenMm);
    const bendDelta = (applyMod && note.bend > 0)
      ? Math.min(0.65, note.bend * 0.32) * (note.string < nStr / 2 ? -1 : 1)
      : 0;
    const vibDelta = (applyMod && note.vibrato) ? (vibWave * 0.28) : 0;
    const sFloat = note.string + bendDelta + vibDelta;
    const yMm = getStringYMm(model, Math.max(0, xMm), sFloat, nStr);
    const zMm = isOpen
      ? getStringRestZ(model, 0, yMm, nStr) + 1.6
      : getFretboardSurfaceZ(model, xMm, yMm, nStr) + 2.05;
    return { xMm, yMm, zMm, fret: note.fret, string: note.string };
  };

  let effIdx = (activeEventIdx >= 0 && activeEventIdx < events.length) ? activeEventIdx : 0;
  let curNote = pickLeadNote(events[effIdx]);
  if (!curNote) {
    const fallbackIdx = events.findIndex(ev => Boolean(pickLeadNote(ev)));
    if (fallbackIdx < 0) return null;
    effIdx = fallbackIdx;
    curNote = pickLeadNote(events[effIdx]);
  }
  const activeEv = events[effIdx];
  const curPos = noteToWorld3D(curNote, true);

  let xMm = curPos.xMm;
  let yMm = curPos.yMm;
  let zMm = curPos.zMm;
  let moveT = 0;
  let targetPos = { xMm: curPos.xMm, yMm: curPos.yMm, zMm: curPos.zMm };

  const interpolateWithArc = (fromPos, toPos, t) => {
    const distMm = Math.hypot(toPos.xMm - fromPos.xMm, toPos.yMm - fromPos.yMm);
    const peakMm = Math.max(11, Math.min(36, 10 + distMm * 0.22));
    const arcLift = 4 * t * (1 - t) * peakMm;
    xMm = fromPos.xMm + (toPos.xMm - fromPos.xMm) * t;
    yMm = fromPos.yMm + (toPos.yMm - fromPos.yMm) * t;
    zMm = fromPos.zMm + (toPos.zMm - fromPos.zMm) * t + arcLift;
    return { arcLift, peakMm, distMm };
  };

  let jumpHeightMm = 0;
  let fromPosOut = { xMm: curPos.xMm, yMm: curPos.yMm, zMm: curPos.zMm };
  let activePeakMm = 14;
  let moveDx = 0;
  let moveDy = 0;

  if (isPlaying) {
    let nextEv = null;
    if (effIdx + 1 < events.length) nextEv = events[effIdx + 1];
    else if (loopEnabled && events.length > 1) nextEv = events[0];
    const nextNote = nextEv ? pickLeadNote(nextEv) : null;
    if (nextEv && nextNote) {
      const nextPos = noteToWorld3D(nextNote, false);
      const effTotal = Math.max(
        Number(totalBeats) || 0,
        (Number(activeEv.timeBeats) || 0) + (Number(activeEv.durationBeats) || 0.25)
      );
      const activeT = Number(activeEv.timeBeats) || 0;
      const nextT = Number(nextEv.timeBeats) || 0;
      const spanBeats = nextT >= activeT ? (nextT - activeT) : (effTotal - activeT + nextT);
      const elapsedBeats = playheadBeats >= activeT ? (playheadBeats - activeT) : (effTotal - activeT + playheadBeats);
      const u = Math.max(0, Math.min(1, elapsedBeats / Math.max(0.05, spanBeats)));
      const holdFrac = 0.24;
      if (u > holdFrac) {
        moveT = smoothstep((u - holdFrac) / (1 - holdFrac));
        const arc = interpolateWithArc(curPos, nextPos, moveT);
        jumpHeightMm = arc.arcLift;
        activePeakMm = arc.peakMm;
        moveDx = nextPos.xMm - curPos.xMm;
        moveDy = nextPos.yMm - curPos.yMm;
      }
      targetPos = { xMm: nextPos.xMm, yMm: nextPos.yMm, zMm: nextPos.zMm };
    }
  } else if (prevEventIdx >= 0 && prevEventIdx !== effIdx && prevEventIdx < events.length && timeSinceHit >= 0 && timeSinceHit < 0.24) {
    const prevNote = pickLeadNote(events[prevEventIdx]);
    if (prevNote) {
      const prevPos = noteToWorld3D(prevNote, false);
      fromPosOut = { xMm: prevPos.xMm, yMm: prevPos.yMm, zMm: prevPos.zMm };
      moveT = smoothstep(timeSinceHit / 0.24);
      const arc = interpolateWithArc(prevPos, curPos, moveT);
      jumpHeightMm = arc.arcLift;
      activePeakMm = arc.peakMm;
      moveDx = curPos.xMm - prevPos.xMm;
      moveDy = curPos.yMm - prevPos.yMm;
    }
  }

  const moving = moveT > 0.02 && moveT < 0.98;
  const surfaceZMm = getFretboardSurfaceZ(model, Math.max(0, xMm), yMm, nStr);
  const heightMm = Math.max(0, zMm - surfaceZMm);
  const hitPulse = (timeSinceHit >= 0 && timeSinceHit < 0.22) ? (1 - timeSinceHit / 0.22) : 0;
  const squash = (!moving && timeSinceHit >= 0 && timeSinceHit < 0.18)
    ? Math.exp(-timeSinceHit * 22) * 0.22
    : (moving ? -Math.sin(Math.PI * moveT) * 0.08 : 0);

  const spinDirX = moveDx >= 0 ? 1 : -1;
  const spinDirY = moveDy >= 0 ? 1 : -1;
  const spinYaw = moving ? (moveT * Math.PI * 1.45 * spinDirX) : (effIdx * 0.65);
  const spinPitch = moving ? (moveT * Math.PI * 0.85 * spinDirY) : (effIdx * 0.35);

  const jumpArcPts = [];
  if (moving) {
    const destForArc = (isPlaying ? targetPos : curPos);
    const arcSamples = 8;
    for (let k = 0; k <= arcSamples; k++) {
      const st = (k / arcSamples) * moveT;
      const ax = fromPosOut.xMm + (destForArc.xMm - fromPosOut.xMm) * st;
      const ay = fromPosOut.yMm + (destForArc.yMm - fromPosOut.yMm) * st;
      const az = fromPosOut.zMm + (destForArc.zMm - fromPosOut.zMm) * st + 4 * st * (1 - st) * activePeakMm;
      jumpArcPts.push({ xMm: ax, yMm: ay, zMm: az });
    }
  }

  const trailPts = [];
  const startTrailIdx = Math.max(0, effIdx - 3);
  for (let i = startTrailIdx; i <= effIdx; i++) {
    const tn = pickLeadNote(events[i]);
    if (!tn) continue;
    const tp = noteToWorld3D(tn, false);
    const prev = trailPts[trailPts.length - 1];
    if (!prev || Math.hypot(tp.xMm - prev.xMm, tp.yMm - prev.yMm) > 0.5) {
      trailPts.push({ xMm: tp.xMm, yMm: tp.yMm, zMm: tp.zMm });
    }
  }
  const lastTrail = trailPts[trailPts.length - 1];
  if (!lastTrail || Math.hypot(xMm - lastTrail.xMm, yMm - lastTrail.yMm) > 0.5) {
    trailPts.push({ xMm, yMm, zMm });
  }

  return {
    xMm,
    yMm,
    zMm,
    surfaceZMm,
    jumpHeightMm,
    heightMm,
    squash,
    spinYaw,
    spinPitch,
    fromPos: fromPosOut,
    jumpArcPts,
    fret: curNote.fret,
    string: curNote.string,
    moving,
    moveT,
    hitPulse,
    targetPos,
    trailPts
  };
}

const vizUiState = {
  activeFolder: '__all__',
  activeSubFolder: '__all__',
  viewMode: 'desktop',
  searchQuery: '',
  desktopPositions: {},
  modelId: 'superstrat',
  vizStyle: 'pro',
  speedPct: 100,
  loopEnabled: true,
  showScaleBg: false,
  showUpcoming: true,
  showLeadBall: true,
  studioBackingMode: 'band',
  autoCenterCam: true,
  guitarZoom: 1.0,
  viewAngleDeg: VIEW_ANGLE_DEFAULT_DEG,
  backdropId: DEFAULT_BACKDROP_ID,
  manualModelChosen: false,
  openSourceGroups: { current: true },
  lastSourceId: '',
  lastTitle: '',
  loadedFromStorage: false
};

function loadVizUiStateOnce() {
  if (vizUiState.loadedFromStorage) return;
  vizUiState.loadedFromStorage = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(VIZ_UI_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    if (typeof parsed.activeFolder === 'string') vizUiState.activeFolder = parsed.activeFolder;
    if (parsed.viewMode === 'grid' || parsed.viewMode === 'desktop') vizUiState.viewMode = parsed.viewMode;
    if (parsed.desktopPositions && typeof parsed.desktopPositions === 'object' && !Array.isArray(parsed.desktopPositions)) {
      vizUiState.desktopPositions = parsed.desktopPositions;
    }
    if (typeof parsed.lastSourceId === 'string') vizUiState.lastSourceId = parsed.lastSourceId;
    if (typeof parsed.lastTitle === 'string') vizUiState.lastTitle = parsed.lastTitle;
    if (typeof parsed.modelId === 'string' && GUITAR_MODELS[parsed.modelId]) vizUiState.modelId = parsed.modelId;
    if (parsed.vizStyle === 'notes' || parsed.vizStyle === 'pro') vizUiState.vizStyle = parsed.vizStyle;
    if (typeof parsed.backdropId === 'string') vizUiState.backdropId = resolveBackdropId(parsed.backdropId);
    if (typeof parsed.showLeadBall === 'boolean') vizUiState.showLeadBall = parsed.showLeadBall;
    if (parsed.studioBackingMode === 'band' || parsed.studioBackingMode === 'solo') {
      vizUiState.studioBackingMode = parsed.studioBackingMode;
    }
  } catch (_) {}
}

function saveVizUiState() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(VIZ_UI_STORAGE_KEY, JSON.stringify({
      activeFolder: vizUiState.activeFolder,
      viewMode: vizUiState.viewMode,
      desktopPositions: vizUiState.desktopPositions,
      lastSourceId: vizUiState.lastSourceId,
      lastTitle: vizUiState.lastTitle,
      modelId: vizUiState.modelId,
      vizStyle: vizUiState.vizStyle,
      backdropId: vizUiState.backdropId,
      showLeadBall: Boolean(vizUiState.showLeadBall),
      studioBackingMode: vizUiState.studioBackingMode === 'solo' ? 'solo' : 'band'
    }));
  } catch (_) {}
}

function safeHostRead(fn, fallback) {
  try {
    const res = fn();
    return res !== undefined && res !== null ? res : fallback;
  } catch (err) {
    console.warn('Visualizer 3D host call failed:', err);
    return fallback;
  }
}

function getAllProgressionsFromHost(hostApi) {
  if (hostApi && typeof hostApi.getAllProgressions === 'function') {
    const list = safeHostRead(() => hostApi.getAllProgressions(), []);
    if (Array.isArray(list) && list.length > 0) return list;
  }
  if (hostApi && typeof hostApi.getLibraryItems === 'function') {
    return safeHostRead(() => hostApi.getLibraryItems('progressions'), []) || [];
  }
  return [];
}

let activeInstance = null;

function mountLibraryView(stageEl, hostApi, lessons) {
  if (hostApi && typeof hostApi.stopAllPreviewVoices === 'function') {
    hostApi.stopAllPreviewVoices();
  }
  let destroyed = false;
  let dragCtx = null;
  let suppressNextClick = false;

  const openInPlayer = (sourceId, autoPlay) => {
    if (!sourceId) return;
    if (autoPlay && hostApi && typeof hostApi.ensureAudioCtx === 'function') {
      try { hostApi.ensureAudioCtx(); } catch (_) {}
    }
    vizUiState.lastSourceId = sourceId;
    saveVizUiState();
    if (hostApi && typeof hostApi.openLabVisualizer === 'function') {
      hostApi.openLabVisualizer({ source: sourceId, autoPlay: Boolean(autoPlay), subtab: 'player' });
    } else {
      mount(stageEl, hostApi, { viewMode: 'player', initialSource: sourceId, autoPlay: Boolean(autoPlay) });
    }
  };

  const openLastPlayer = () => {
    if (hostApi && typeof hostApi.setVisualizerSubtab === 'function') {
      hostApi.setVisualizerSubtab('player');
    } else {
      mount(stageEl, hostApi, { viewMode: 'player', initialSource: vizUiState.lastSourceId || '' });
    }
  };

  const renderLib = (restoreSearchFocus = false) => {
    if (destroyed) return;
    const prevInput = restoreSearchFocus ? stageEl.querySelector('#vizLibSearchInput') : null;
    const selStart = prevInput && typeof prevInput.selectionStart === 'number' ? prevInput.selectionStart : null;
    const selEnd = prevInput && typeof prevInput.selectionEnd === 'number' ? prevInput.selectionEnd : null;

    try {
      const studioDemos = hostApi && typeof hostApi.getStudioDemoSongs === 'function'
        ? safeHostRead(() => hostApi.getStudioDemoSongs(), [])
        : [];
      const studioItems = hostApi && typeof hostApi.getLibraryItems === 'function'
        ? safeHostRead(() => hostApi.getLibraryItems('studio'), [])
        : [];
      const sweepItems = hostApi && typeof hostApi.getLibraryItems === 'function'
        ? safeHostRead(() => hostApi.getLibraryItems('sweeps'), [])
        : [];
      const tabItems = hostApi && typeof hostApi.getLibraryItems === 'function'
        ? safeHostRead(() => hostApi.getLibraryItems('tabs'), [])
        : [];
      const allProgressions = getAllProgressionsFromHost(hostApi);
      const progressionFolderMap = hostApi && typeof hostApi.getProgressionFolderMap === 'function'
        ? safeHostRead(() => hostApi.getProgressionFolderMap(), {})
        : {};
      const workshopExercises = hostApi && typeof hostApi.getWorkshopExercises === 'function'
        ? safeHostRead(() => hostApi.getWorkshopExercises(), [])
        : [];
      const currentSummaries = hostApi && typeof hostApi.getCurrentModuleSummaries === 'function'
        ? safeHostRead(() => hostApi.getCurrentModuleSummaries(), {})
        : {};

      const catalog = buildVisualizerLibraryCatalog({
        studioItems,
        studioDemos,
        allProgressions,
        progressionFolderMap,
        sweepItems,
        tabItems,
        workshopExercises,
        builtinLessons: lessons
      });

      stageEl.innerHTML = renderVisualizerLibraryHtml({
        catalog,
        activeFolder: vizUiState.activeFolder,
        activeSubFolder: vizUiState.activeSubFolder,
        viewMode: vizUiState.viewMode,
        query: vizUiState.searchQuery,
        desktopPositions: vizUiState.desktopPositions,
        currentSummaries,
        activeSourceId: vizUiState.lastSourceId,
        activeTitle: vizUiState.lastTitle
      });
    } catch (err) {
      console.warn('Visualizer 3D library render failed:', err);
      const msg = String(err && err.message ? err.message : err)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      stageEl.innerHTML = `<div class="studio-lib-shell"><div class="studio-lib-panel fullpage"><div class="studio-lib-empty">
        <strong>Nie udało się wyrenderować Biblioteki Wizualizera 3D</strong>
        <span>${msg}</span>
        <button type="button" class="studio-btn sm" data-viz-action="refresh-lib">↻ Spróbuj ponownie</button>
      </div></div></div>`;
    }

    if (restoreSearchFocus) {
      const nextInput = stageEl.querySelector('#vizLibSearchInput');
      if (nextInput) {
        nextInput.focus();
        if (selStart !== null && selEnd !== null && typeof nextInput.setSelectionRange === 'function') {
          try { nextInput.setSelectionRange(selStart, selEnd); } catch (_) {}
        }
      }
    }
  };

  const onStageClick = (e) => {
    if (destroyed) return;
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const playBtn = e.target.closest('[data-viz-play-source]');
    if (playBtn) {
      e.preventDefault();
      e.stopPropagation();
      openInPlayer(playBtn.getAttribute('data-viz-play-source'), true);
      return;
    }
    const openBtn = e.target.closest('[data-viz-open-source]');
    if (openBtn) {
      e.preventDefault();
      e.stopPropagation();
      openInPlayer(openBtn.getAttribute('data-viz-open-source'), false);
      return;
    }
    const actBtn = e.target.closest('[data-viz-action]');
    if (actBtn) {
      const act = actBtn.getAttribute('data-viz-action');
      if (act === 'open-player') {
        openLastPlayer();
      } else if (act === 'refresh-lib') {
        renderLib(false);
      } else if (act === 'reset-desktop-layout') {
        vizUiState.desktopPositions = {};
        saveVizUiState();
        renderLib(false);
      }
      return;
    }
    const modeBtn = e.target.closest('[data-viz-view-mode]');
    if (modeBtn) {
      const nextMode = modeBtn.getAttribute('data-viz-view-mode') === 'grid' ? 'grid' : 'desktop';
      if (vizUiState.viewMode !== nextMode) {
        vizUiState.viewMode = nextMode;
        saveVizUiState();
        renderLib(false);
      }
      return;
    }
    const subBtn = e.target.closest('[data-viz-select-subfolder]');
    if (subBtn) {
      vizUiState.activeSubFolder = subBtn.getAttribute('data-viz-select-subfolder') || '__all__';
      renderLib(false);
      return;
    }
    const folderBtn = e.target.closest('[data-viz-select-folder]');
    if (folderBtn) {
      vizUiState.activeFolder = folderBtn.getAttribute('data-viz-select-folder') || '__all__';
      vizUiState.activeSubFolder = '__all__';
      saveVizUiState();
      renderLib(false);
      return;
    }
    const folderTile = e.target.closest('[data-viz-folder]');
    if (folderTile) {
      vizUiState.activeFolder = folderTile.getAttribute('data-viz-folder') || '__all__';
      vizUiState.activeSubFolder = '__all__';
      saveVizUiState();
      renderLib(false);
    }
  };

  const onStageDblClick = (e) => {
    if (destroyed) return;
    if (e.target.closest('button, input, select')) return;
    const itemTile = e.target.closest('[data-viz-tile-source]');
    if (itemTile) {
      openInPlayer(itemTile.getAttribute('data-viz-tile-source'), true);
    }
  };

  const onStageInput = (e) => {
    if (destroyed) return;
    if (e.target && e.target.id === 'vizLibSearchInput') {
      vizUiState.searchQuery = e.target.value || '';
      renderLib(true);
    }
  };

  const onPointerDown = (e) => {
    if (destroyed || e.button !== 0) return;
    if (e.target.closest('button, input, select, a')) return;
    const tile = e.target.closest('.studio-desk-tile[data-viz-desk-key]');
    if (!tile) return;
    const canvas = tile.closest('#vizDesktopCanvas');
    if (!canvas) return;
    const key = tile.getAttribute('data-viz-desk-key');
    if (!key) return;
    dragCtx = {
      tile,
      canvas,
      key,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: parseFloat(tile.style.left) || 18,
      origTop: parseFloat(tile.style.top) || 18,
      moved: false
    };
  };

  const onPointerMove = (e) => {
    if (!dragCtx || destroyed) return;
    const zoom = (typeof window !== 'undefined' && Number(window.appliedUiZoom) > 0) ? Number(window.appliedUiZoom) : 1;
    const dx = (e.clientX - dragCtx.startX) / zoom;
    const dy = (e.clientY - dragCtx.startY) / zoom;
    if (!dragCtx.moved && Math.hypot(dx, dy) < 5) return;
    if (!dragCtx.moved) {
      dragCtx.moved = true;
      dragCtx.tile.classList.add('is-dragging');
    }
    const nextX = Math.max(8, Math.round(dragCtx.origLeft + dx));
    const nextY = Math.max(8, Math.round(dragCtx.origTop + dy));
    dragCtx.tile.style.left = `${nextX}px`;
    dragCtx.tile.style.top = `${nextY}px`;
  };

  const onPointerUp = () => {
    if (!dragCtx) return;
    const finished = dragCtx;
    dragCtx = null;
    if (finished.moved) {
      finished.tile.classList.remove('is-dragging');
      const finalX = Math.max(8, Math.round(parseFloat(finished.tile.style.left) || finished.origLeft));
      const finalY = Math.max(8, Math.round(parseFloat(finished.tile.style.top) || finished.origTop));
      const cols = Math.max(1, Math.min(6, Math.floor(((finished.canvas.clientWidth || 960) - 18) / VIZ_DESK_GRID.colW)));
      const allKeys = Array.from(finished.canvas.querySelectorAll('.studio-desk-tile[data-viz-desk-key]'))
        .map(el => el.getAttribute('data-viz-desk-key'))
        .filter(Boolean);
      const reservedCells = (vizUiState.activeFolder && vizUiState.activeFolder !== '__all__') ? ['0:0'] : [];
      vizUiState.desktopPositions = resolveVizDesktopDrop(
        vizUiState.desktopPositions,
        finished.key,
        finalX,
        finalY,
        allKeys,
        { cols, reservedCells }
      );
      saveVizUiState();
      suppressNextClick = true;
      renderLib(false);
      setTimeout(() => { suppressNextClick = false; }, 0);
    }
  };

  stageEl.addEventListener('click', onStageClick);
  stageEl.addEventListener('dblclick', onStageDblClick);
  stageEl.addEventListener('input', onStageInput);
  stageEl.addEventListener('pointerdown', onPointerDown);
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  renderLib(false);

  activeInstance = {
    destroy() {
      destroyed = true;
      dragCtx = null;
      stageEl.removeEventListener('click', onStageClick);
      stageEl.removeEventListener('dblclick', onStageDblClick);
      stageEl.removeEventListener('input', onStageInput);
      stageEl.removeEventListener('pointerdown', onPointerDown);
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
      }
    }
  };
}

export function unmount() {
  if (!activeInstance) return;
  activeInstance.destroy();
  activeInstance = null;
}

export function mount(stageEl, hostApi = null, mountOpts = {}) {
  unmount();
  if (!stageEl) return;
  loadVizUiStateOnce();

  const lessons = buildBuiltinLessons();
  const requestedView = mountOpts?.viewMode || hostApi?.getState?.()?.visualizerSubtab || 'player';
  if (requestedView === 'library') {
    mountLibraryView(stageEl, hostApi, lessons);
    return;
  }

  let defaultSource = mountOpts?.initialSource || vizUiState.lastSourceId || '';
  if (!defaultSource) {
    const demoSongs = hostApi && typeof hostApi.getStudioDemoSongs === 'function'
      ? safeHostRead(() => hostApi.getStudioDemoSongs(), [])
      : [];
    if (Array.isArray(demoSongs) && demoSongs.some(d => d && d.demoKey === 'paganini_caprice24')) {
      defaultSource = 'demo:paganini_caprice24';
    } else {
      const snap = hostApi && typeof hostApi.getStudioSongSnapshot === 'function'
        ? safeHostRead(() => hostApi.getStudioSongSnapshot(), null)
        : null;
      if (snap?.song && buildEventsFromStudioTrack(snap.song, snap.activeTrackIdx || 0)) {
        defaultSource = 'studio_song';
      } else {
        defaultSource = 'lesson_pulloff';
      }
    }
  }

  const state = {
    sourceId: defaultSource,
    studioTrackIdx: 0,
    studioTracks: [],
    loadedStudioSong: null,
    useStudioAudio: false,
    studioBackingMode: vizUiState.studioBackingMode === 'solo' ? 'solo' : 'band',
    studioMutedTracks: {},
    modelId: GUITAR_MODELS[vizUiState.modelId] ? vizUiState.modelId : 'superstrat',
    vizStyle: vizUiState.vizStyle === 'notes' ? 'notes' : 'pro',
    manualModelChosen: Boolean(vizUiState.manualModelChosen),
    sequence: null,
    isPlaying: false,
    loopEnabled: Boolean(vizUiState.loopEnabled),
    autoCenterCam: Boolean(vizUiState.autoCenterCam),
    showScaleBg: Boolean(vizUiState.showScaleBg),
    showUpcoming: Boolean(vizUiState.showUpcoming),
    showLeadBall: Boolean(vizUiState.showLeadBall),
    speedPct: Math.max(10, Math.min(200, Number(vizUiState.speedPct) || 100)),
    viewAngleDeg: clampViewAngle(vizUiState.viewAngleDeg),
    backdropId: resolveBackdropId(vizUiState.backdropId),
    guitarZoom: Number.isFinite(vizUiState.guitarZoom) ? vizUiState.guitarZoom : 1.0,
    bassAdaptedCache: { src: null, adapted: null },
    playheadBeats: 0,
    activeEventIdx: -1,
    prevEventIdx: -1,
    triggeredEventIdx: -1,
    hitTimeSec: -10,
    lastFrameMs: 0,
    rafId: 0,
    destroyed: false,
    camCenterMm: 185,
    camVelMm: 0,
    targetCenterMm: 185,
    isPanning: false,
    panGlide: false
  };

  stageEl.innerHTML = `
    <div id="labVizRoot" style="display:flex;flex-direction:column;flex:1 1 0;min-height:460px;width:100%;background:var(--bg-main, #110e0c);border:1px solid var(--border, #332b24);border-radius:12px;overflow:hidden;color:var(--text, #f5f2eb);user-select:none;">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:9px 13px;background:var(--bg-panel, #181411);border-bottom:1px solid var(--border, #332b24);flex:0 0 auto;">
        <select id="labVizSourceSelect" style="display:none;"></select>
        <div id="labVizSourcePicker" style="position:relative;flex:0 0 auto;">
          <button id="labVizSourceTrigger" type="button" style="display:inline-flex;align-items:center;justify-content:space-between;gap:8px;background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 10px;font-size:12px;font-weight:600;max-width:290px;cursor:pointer;white-space:nowrap;">
            <span id="labVizSourceTriggerLabel" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Studio TAB: bieżący utwór</span>
            <span style="font-size:10px;opacity:0.75;flex-shrink:0;">▾</span>
          </button>
          <div id="labVizSourcePopover" style="display:none;position:absolute;top:calc(100% + 4px);left:0;min-width:310px;max-width:420px;max-height:420px;overflow-y:auto;z-index:80;background:#1a1511;border:1px solid var(--accent, #f39237);border-radius:9px;box-shadow:0 14px 34px rgba(0,0,0,0.68);padding:6px;"></div>
        </div>
        <select id="labVizTrackSelect" style="display:none;width:auto;flex:0 0 auto;background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:12px;max-width:165px;"></select>
        <button id="labVizMixModeBtn" type="button" style="display:none;background:rgba(243,146,55,0.18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.48);border-radius:7px;padding:5px 8px;font-size:11.5px;font-weight:700;cursor:pointer;flex:0 0 auto;" title="Zespół: słyszysz wszystkie ścieżki utworu jak na Songsterr (perkusja, bas, druga gitara). Solo: słyszysz tylko ścieżkę widoczną na gryfie 3D.">♫ Zespół</button>
        <button id="labVizRefreshBtn" type="button" title="Odśwież źródła z bibliotek, Studio TAB, Kompozytora i Sweep Picking" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 9px;font-size:11.5px;font-weight:700;cursor:pointer;flex:0 0 auto;">↻ Odśwież</button>
        <select id="labVizModelSelect" title="Model gitary 3D" style="width:auto;flex:0 0 auto;background:var(--bg-card, #211c18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.36);border-radius:7px;padding:5px 8px;font-size:12px;font-weight:700;">
          ${Object.values(GUITAR_MODELS).map(m => `<option value="${m.id}">${m.label}</option>`).join('')}
        </select>
        <select id="labVizBackdropSelect" title="Sceneria za gitarą" aria-label="Sceneria za gitarą" style="width:auto;flex:0 0 auto;max-width:210px;background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:12px;font-weight:600;">
          ${SCENE_BACKDROPS.map(b => `<option value="${b.id}">Tło: ${b.label}</option>`).join('')}
        </select>
        <div id="labVizStyleToggle" title="Styl wizualizacji podstrunnicy" style="display:inline-flex;gap:2px;background:var(--bg-main, #110e0c);padding:2px;border-radius:7px;border:1px solid var(--border, #332b24);flex:0 0 auto;">
          <button type="button" class="lab-viz-style-btn" data-viz-style="notes" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;">1: Nuty</button>
          <button type="button" class="lab-viz-style-btn" data-viz-style="pro" style="background:var(--accent, #f39237);color:#14100d;border:none;border-radius:5px;padding:4px 8px;font-size:11px;font-weight:800;cursor:pointer;">2: Progi</button>
        </div>

        <div style="display:flex;align-items:center;gap:4px;margin-left:2px;">
          <button id="labVizPlayBtn" type="button" style="background:var(--accent, #f39237);color:#14100d;font-weight:800;border:none;border-radius:7px;padding:5px 12px;font-size:12px;cursor:pointer;">▶ Start</button>
          <button id="labVizStopBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 9px;font-size:12px;cursor:pointer;">■ Stop</button>
          <button id="labVizPrevBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:12px;cursor:pointer;" title="Poprzedni dźwięk (←)">◀</button>
          <button id="labVizNextBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:12px;cursor:pointer;" title="Następny dźwięk (→)">▶</button>
          <button id="labVizLoopBtn" type="button" style="background:rgba(243,146,55,0.18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.48);border-radius:7px;padding:5px 9px;font-size:11.5px;font-weight:700;cursor:pointer;">⟲ Pętla</button>
        </div>

        <div style="display:flex;align-items:center;gap:6px;margin-left:auto;flex-wrap:wrap;">
          <div style="display:inline-flex;gap:2px;background:var(--bg-main, #110e0c);padding:2px;border-radius:7px;border:1px solid var(--border, #332b24);">
            <button type="button" class="lab-spd-preset" data-speed="50" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:3px 6px;font-size:11px;font-weight:700;cursor:pointer;">50%</button>
            <button type="button" class="lab-spd-preset" data-speed="75" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:3px 6px;font-size:11px;font-weight:700;cursor:pointer;">75%</button>
            <button type="button" class="lab-spd-preset" data-speed="100" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:3px 6px;font-size:11px;font-weight:700;cursor:pointer;">100%</button>
          </div>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted, #9ca3af);" title="Prędkość odtwarzania (10%–200% tempa BPM utworu)">
            <input id="labVizSpeedSlider" type="range" min="10" max="200" step="5" value="${state.speedPct}" style="width:76px;accent-color:var(--accent, #f39237);">
            <span id="labVizSpeedLabel" style="font-variant-numeric:tabular-nums;min-width:86px;white-space:nowrap;font-weight:700;color:var(--accent, #f39237);">100%</span>
          </label>
          <button id="labVizScaleBtn" type="button" style="background:rgba(243,146,55,0.18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.45);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;">Skala</button>
          <button id="labVizUpcomingBtn" type="button" style="background:rgba(56,189,248,0.18);color:#7dd3fc;border:1px solid rgba(56,189,248,0.45);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;" title="Pokaż dyskretną zapowiedź najbliższych dźwięków przed uderzeniem">Zapowiedź</button>
          <button id="labVizLeadBallBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text-muted, #9ca3af);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;" title="Półprzezroczysta kulka z obrysem pokazująca po kolei przebieg leadu bez zasłaniania gryfu">Kulka leadu</button>
        </div>
      </div>

      <div id="labVizMetaStrip" style="display:flex;align-items:center;justify-content:space-between;padding:5px 14px;background:var(--bg-panel, #181411);border-bottom:1px solid var(--border, #332b24);font-size:12px;flex:0 0 auto;">
        <span id="labVizTitleText" style="font-weight:700;color:var(--text, #f5f2eb);"></span>
        <div style="display:flex;align-items:center;gap:12px;">
          <span id="labVizLegendStrip" style="display:inline-flex;align-items:center;gap:8px;font-size:11px;color:var(--text-muted, #9ca3af);">
            <span><b style="color:#f5c56b;">●</b> Aktywny próg</span>
            <span><b style="color:#eab308;">◌</b> Przyszły (przerywany)</span>
            <span><b style="color:#fffbeb;">—</b> Drgająca struna</span>
          </span>
          <span id="labVizReadoutText" style="font-variant-numeric:tabular-nums;color:var(--accent, #f39237);font-weight:700;">Gotowe — naciśnij Start lub Spację</span>
        </div>
      </div>

      <div id="labVizCanvasWrap" style="position:relative;flex:1 1 0;min-height:0;width:100%;overflow:hidden;background:radial-gradient(ellipse at 52% 54%, #201a14 0%, #120f0c 60%, #090706 100%);">
        <canvas id="labVizWebGL" style="position:absolute;inset:0;display:block;width:100%;height:100%;pointer-events:none;"></canvas>
        <canvas id="labVizCanvas" style="position:absolute;inset:0;display:block;width:100%;height:100%;"></canvas>
        <div id="labVizCameraHud" style="position:absolute;left:12px;bottom:12px;z-index:4;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;background:rgba(20,16,13,0.82);backdrop-filter:blur(8px);border:1px solid var(--border, #332b24);border-radius:10px;box-shadow:0 6px 18px rgba(0,0,0,0.42);">
          <button id="labVizCamBtn" type="button" style="background:rgba(243,146,55,0.18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.45);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;">Śledzenie: Auto</button>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted, #9ca3af);" title="Przybliżenie gitary (również kółko myszy na płótnie, dwuklik = reset)">
            Zoom
            <input id="labVizZoomSlider" type="range" min="55" max="165" step="5" value="${Math.round(state.guitarZoom * 100)}" style="width:54px;accent-color:var(--accent, #f39237);">
            <span id="labVizZoomLabel" style="font-variant-numeric:tabular-nums;min-width:34px;font-weight:700;color:var(--accent, #f39237);">100%</span>
          </label>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted, #9ca3af);" title="Kąt pochylenia gitary: 0° = widok na wprost, 75° = widok z ręki grającego. Scroll wciśnięty: góra/dół zmienia kąt, lewo/prawo przesuwa gryf, klik przełącza na Auto (dwuklik = reset widoku)">
            Kąt
            <input id="labVizTiltSlider" type="range" min="${VIEW_ANGLE_MIN_DEG}" max="${VIEW_ANGLE_MAX_DEG}" step="1" value="${Math.round(state.viewAngleDeg)}" style="width:76px;accent-color:var(--accent, #f39237);">
            <span id="labVizTiltLabel" style="font-variant-numeric:tabular-nums;min-width:26px;font-weight:700;color:var(--accent, #f39237);">${Math.round(state.viewAngleDeg)}°</span>
          </label>
          <span id="labVizCameraHint" style="font-size:10.5px;color:var(--text-muted, #9ca3af);padding-left:7px;border-left:1px solid rgba(255,255,255,0.12);white-space:nowrap;" title="Przytrzymaj wciśnięty scroll: góra/dół zmienia kąt kamery, lewo/prawo przesuwa gryf. Krótkie wciśnięcie scrolla przełącza śledzenie ze Stałego na Auto. Dwuklik resetuje widok.">Scroll: ↕ kąt · ↔ gryf · klik Auto</span>
        </div>
        <div id="labVizTracksHud" style="display:none;position:absolute;right:12px;bottom:12px;z-index:4;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;max-width:52%;padding:6px 10px;background:rgba(20,16,13,0.82);backdrop-filter:blur(8px);border:1px solid var(--border, #332b24);border-radius:10px;box-shadow:0 6px 18px rgba(0,0,0,0.42);"></div>
      </div>
    </div>
  `;

  const sourceSelect = stageEl.querySelector('#labVizSourceSelect');
  const sourcePicker = stageEl.querySelector('#labVizSourcePicker');
  const sourceTrigger = stageEl.querySelector('#labVizSourceTrigger');
  const sourceTriggerLabel = stageEl.querySelector('#labVizSourceTriggerLabel');
  const sourcePopover = stageEl.querySelector('#labVizSourcePopover');
  const trackSelect = stageEl.querySelector('#labVizTrackSelect');
  const mixModeBtn = stageEl.querySelector('#labVizMixModeBtn');
  const tracksHud = stageEl.querySelector('#labVizTracksHud');
  const refreshBtn = stageEl.querySelector('#labVizRefreshBtn');
  const modelSelect = stageEl.querySelector('#labVizModelSelect');
  const backdropSelect = stageEl.querySelector('#labVizBackdropSelect');
  const playBtn = stageEl.querySelector('#labVizPlayBtn');
  const stopBtn = stageEl.querySelector('#labVizStopBtn');
  const prevBtn = stageEl.querySelector('#labVizPrevBtn');
  const nextBtn = stageEl.querySelector('#labVizNextBtn');
  const loopBtn = stageEl.querySelector('#labVizLoopBtn');
  const speedSlider = stageEl.querySelector('#labVizSpeedSlider');
  const speedLabel = stageEl.querySelector('#labVizSpeedLabel');
  const speedPresets = stageEl.querySelectorAll('.lab-spd-preset');
  const scaleBtn = stageEl.querySelector('#labVizScaleBtn');
  const styleBtns = stageEl.querySelectorAll('.lab-viz-style-btn');
  const legendStrip = stageEl.querySelector('#labVizLegendStrip');
  const upcomingBtn = stageEl.querySelector('#labVizUpcomingBtn');
  const leadBallBtn = stageEl.querySelector('#labVizLeadBallBtn');
  const camBtn = stageEl.querySelector('#labVizCamBtn');
  const zoomSlider = stageEl.querySelector('#labVizZoomSlider');
  const zoomLabel = stageEl.querySelector('#labVizZoomLabel');
  const tiltSlider = stageEl.querySelector('#labVizTiltSlider');
  const tiltLabel = stageEl.querySelector('#labVizTiltLabel');
  const titleText = stageEl.querySelector('#labVizTitleText');
  const readoutText = stageEl.querySelector('#labVizReadoutText');
  const canvasWrap = stageEl.querySelector('#labVizCanvasWrap');
  const glCanvas = stageEl.querySelector('#labVizWebGL');
  const canvas = stageEl.querySelector('#labVizCanvas');
  const ctx = canvas.getContext('2d');
  const webgl = createGuitarWebGLRenderer(glCanvas);
  const backingPlayer = createStudioPlayer({
    host: hostApi,
    soundFontSynth: typeof window !== 'undefined' ? (window.StudioTab?.getSoundFontSynth?.() || null) : null,
    soundFontEnabled: typeof window !== 'undefined' ? Boolean(window.StudioTab?.isSoundFontEnabled?.()) : false,
    minSpeedPercent: 10,
    maxSpeedPercent: 200
  });
  backingPlayer.setMetronome(false);
  backingPlayer.setCountIn(false);
  backingPlayer.setLoop({ enabled: state.loopEnabled, start: 0, end: 999 });
  backingPlayer.setSpeedPercent(state.speedPct);

  function getSongMeasureTotal(song) {
    if (!song || !Array.isArray(song.tracks) || song.tracks.length === 0) return 1;
    let mx = 1;
    for (const tr of song.tracks) {
      if (tr && Array.isArray(tr.measures) && tr.measures.length > mx) mx = tr.measures.length;
    }
    return mx;
  }

  function getBackingTrackEntries() {
    const song = state.loadedStudioSong;
    if (!song || !Array.isArray(song.tracks) || song.tracks.length <= 1) return [];
    const entries = [];
    for (let idx = 0; idx < song.tracks.length; idx++) {
      const tr = song.tracks[idx];
      if (!tr || idx === state.studioTrackIdx) continue;
      const muted = (state.studioBackingMode === 'solo') || Boolean(state.studioMutedTracks[idx]);
      entries.push({ idx, name: String(tr.name || `Ścieżka ${idx + 1}`), muted });
    }
    return entries;
  }

  function renderTracksHud() {
    if (!tracksHud) return;
    const others = getBackingTrackEntries();
    if (others.length === 0) {
      tracksHud.style.display = 'none';
      tracksHud.innerHTML = '';
      return;
    }
    const activeCount = others.filter(e => !e.muted).length;
    const allMuted = activeCount === 0;
    const dotCol = allMuted ? '#9ca3af' : '#4ade80';
    const statusTxt = allMuted
      ? 'Solo (reszta wył.)'
      : `Podkład gra: ${activeCount}/${others.length}`;
    const toggleLabel = allMuted ? 'Włącz resztę' : 'Wyłącz resztę';
    const pillsHtml = others.map(e => {
      const bg = e.muted ? 'rgba(255,255,255,0.03)' : 'rgba(243,146,55,0.16)';
      const border = e.muted ? 'rgba(255,255,255,0.12)' : 'rgba(243,146,55,0.48)';
      const color = e.muted ? '#7c736b' : '#f5f2eb';
      const mark = e.muted ? '○' : '●';
      const markCol = e.muted ? '#6b7280' : '#4ade80';
      const dec = e.muted ? 'line-through' : 'none';
      return `<button type="button" data-viz-mute-track="${e.idx}" title="${e.muted ? 'Włącz ścieżkę w tle' : 'Wycisz tę ścieżkę'}" style="background:${bg};border:1px solid ${border};color:${color};border-radius:6px;padding:3px 8px;font-size:11px;font-weight:600;cursor:pointer;text-decoration:${dec};white-space:nowrap;"><span style="color:${markCol};margin-right:4px;">${mark}</span>${escOpt(e.name)}</button>`;
    }).join('');

    tracksHud.style.display = 'flex';
    tracksHud.innerHTML = `
      <span style="display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:${allMuted ? '#c2b7a8' : '#d9f99d'};white-space:nowrap;padding-right:4px;">
        <span style="width:7px;height:7px;border-radius:50%;background:${dotCol};display:inline-block;"></span>${statusTxt}
      </span>
      <button type="button" data-viz-tracks-toggle="all" style="background:${allMuted ? 'rgba(74,222,128,0.16)' : 'rgba(255,255,255,0.06)'};border:1px solid ${allMuted ? 'rgba(74,222,128,0.45)' : 'var(--border, #332b24)'};color:${allMuted ? '#86efac' : '#f5f2eb'};border-radius:6px;padding:3px 8px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">${toggleLabel}</button>
      ${pillsHtml}
    `;
  }

  function syncBackingMixSong({ preservePlayback = false, seekQ = null } = {}) {
    if (!state.loadedStudioSong) {
      state.useStudioAudio = false;
      return;
    }
    const mixSong = cloneSong(state.loadedStudioSong);
    if (Array.isArray(mixSong.tracks)) {
      mixSong.tracks.forEach((tr, idx) => {
        if (!tr) return;
        tr.solo = false;
        if (idx === state.studioTrackIdx) {
          tr.muted = false;
        } else {
          tr.muted = (state.studioBackingMode === 'solo') || Boolean(state.studioMutedTracks[idx]);
        }
      });
    }
    const maxM = getSongMeasureTotal(mixSong);
    backingPlayer.setSoundFontEnabled(
      typeof window !== 'undefined' ? Boolean(window.StudioTab?.isSoundFontEnabled?.()) : false
    );
    backingPlayer.setLoop({ enabled: state.loopEnabled, start: 0, end: Math.max(0, maxM - 1) });
    backingPlayer.setSpeedPercent(state.speedPct);
    backingPlayer.loadSong(mixSong, state.studioTrackIdx, { preservePlayback });
    if (seekQ !== null && Number.isFinite(seekQ)) {
      backingPlayer.seekToQ(seekQ);
    }
    state.useStudioAudio = true;
  }

  function escOpt(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function rebuildSourceOptions(selectedVal = state.sourceId) {
    const studioDemos = hostApi && typeof hostApi.getStudioDemoSongs === 'function'
      ? safeHostRead(() => hostApi.getStudioDemoSongs(), [])
      : [];
    const studioLib = hostApi && typeof hostApi.getLibraryItems === 'function'
      ? safeHostRead(() => hostApi.getLibraryItems('studio'), [])
      : [];
    const progLib = getAllProgressionsFromHost(hostApi);
    const sweepLib = hostApi && typeof hostApi.getLibraryItems === 'function'
      ? safeHostRead(() => hostApi.getLibraryItems('sweeps'), [])
      : [];
    const tabLib = hostApi && typeof hostApi.getLibraryItems === 'function'
      ? safeHostRead(() => hostApi.getLibraryItems('tabs'), [])
      : [];
    const wsLib = hostApi && typeof hostApi.getWorkshopExercises === 'function'
      ? safeHostRead(() => hostApi.getWorkshopExercises(), [])
      : [];

    const sourceGroupsData = [
      {
        key: 'current',
        label: 'Bieżące (otwarte teraz)',
        items: [
          { value: 'studio_song', label: 'Studio TAB: bieżący utwór' },
          { value: 'composer_prog', label: 'Kompozytor: bieżąca progresja' },
          { value: 'sweep_current', label: 'Sweep Picking: bieżący układ' },
          { value: 'exercise_current', label: 'Własne ćwiczenie: bieżąca tabulatura' }
        ]
      },
      {
        key: 'demos',
        label: 'Gotowe melodie i Demo',
        items: [
          ...studioDemos.map(d => ({ value: `demo:${d.demoKey}`, label: `Demo TAB: ${d.name}` })),
          ...lessons.map(l => ({ value: l.id, label: l.title }))
        ]
      }
    ];
    if (studioLib.length > 0) {
      sourceGroupsData.push({
        key: 'studio_lib',
        label: 'Biblioteka Studio TAB',
        items: studioLib.map(it => ({ value: `studio_lib:${it.id}`, label: it.song?.title || it.name || it.id }))
      });
    }
    if (progLib.length > 0) {
      sourceGroupsData.push({
        key: 'prog_lib',
        label: 'Biblioteka Kompozytora',
        items: progLib.map(it => ({ value: `prog_lib:${it.id}`, label: it.title || it.name || it.id }))
      });
    }
    if (sweepLib.length > 0) {
      sourceGroupsData.push({
        key: 'sweep_lib',
        label: 'Biblioteka Sweep Picking',
        items: sweepLib.map(it => ({ value: `sweep_lib:${it.id}`, label: it.name || it.title || it.id }))
      });
    }
    if (tabLib.length > 0) {
      sourceGroupsData.push({
        key: 'tab_lib',
        label: 'Biblioteka Własnych ćwiczeń',
        items: tabLib.map(it => ({ value: `tab_lib:${it.id}`, label: it.title || it.name || it.id }))
      });
    }
    if (wsLib.length > 0) {
      sourceGroupsData.push({
        key: 'workshop_ex',
        label: 'Ćwiczenia skalowe',
        items: wsLib.map(it => ({ value: `workshop_ex:${it.id}`, label: it.title || it.name || it.id }))
      });
    }

    const groups = sourceGroupsData.map(g => {
      const grpLabel = g.key === 'current' ? g.label : `${g.label} (${g.items.length})`;
      return `<optgroup label="${escOpt(grpLabel)}">${g.items.map(it => `<option value="${escOpt(it.value)}">${escOpt(it.label)}</option>`).join('')}</optgroup>`;
    });

    sourceSelect.innerHTML = groups.join('');
    const targetVal = selectedVal || state.sourceId || 'studio_song';
    const hasOpt = Array.from(sourceSelect.options || []).some(o => o.value === targetVal);
    sourceSelect.value = hasOpt ? targetVal : 'lesson_pulloff';
    state.sourceId = sourceSelect.value;

    // Znajdź aktywną etykietę oraz grupę (tylko 'current' i aktywna grupa rozwinięte domyślnie)
    if (!vizUiState.openSourceGroups || typeof vizUiState.openSourceGroups !== 'object') {
      vizUiState.openSourceGroups = { current: true };
    }
    let activeLabel = state.sourceId;
    let activeGroupKey = 'current';
    for (const g of sourceGroupsData) {
      const hit = g.items.find(it => it.value === state.sourceId);
      if (hit) {
        activeLabel = hit.label;
        activeGroupKey = g.key;
        break;
      }
    }
    if (sourceTriggerLabel) sourceTriggerLabel.textContent = activeLabel;
    if (sourcePopover) {
      sourcePopover.innerHTML = sourceGroupsData.map(g => {
        const isOpen = Boolean(vizUiState.openSourceGroups[g.key]) || g.key === activeGroupKey;
        const countTxt = g.key === 'current' ? '' : ` <span style="opacity:0.65;font-weight:600;">(${g.items.length})</span>`;
        return `
          <div style="margin-bottom:3px;">
            <button type="button" data-viz-src-grp="${escOpt(g.key)}"
                    style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border:none;border-radius:6px;background:rgba(255,255,255,0.045);color:var(--accent, #f39237);font-size:11.5px;font-weight:800;cursor:pointer;text-align:left;">
              <span>${escOpt(g.label)}${countTxt}</span>
              <span style="font-size:11px;opacity:0.85;">${isOpen ? '▾' : '▸'}</span>
            </button>
            <div data-viz-src-list="${escOpt(g.key)}" style="display:${isOpen ? 'flex' : 'none'};flex-direction:column;gap:2px;padding:3px 0 3px 6px;">
              ${g.items.map(it => {
                const isAct = it.value === state.sourceId;
                return `<button type="button" data-viz-src-val="${escOpt(it.value)}"
                        style="width:100%;text-align:left;padding:5px 8px;border:none;border-radius:5px;background:${isAct ? 'rgba(243,146,55,0.22)' : 'transparent'};color:${isAct ? '#fbd38d' : 'var(--text, #f5f2eb)'};font-size:12px;font-weight:${isAct ? '700' : '500'};cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escOpt(it.label)}</button>`;
              }).join('')}
            </div>
          </div>`;
      }).join('');
    }
  }

  rebuildSourceOptions(state.sourceId);

  function updateToolbarLabels() {
    const seq = state.sequence;
    const baseBpm = seq ? seq.bpm : 92;
    const effBpm = Math.max(1, Math.round(baseBpm * (state.speedPct / 100)));
    speedLabel.textContent = `${state.speedPct}% · ${effBpm} BPM`;
    speedSlider.value = String(state.speedPct);
    speedPresets.forEach(btn => {
      const sp = Number(btn.getAttribute('data-speed'));
      const act = (sp === state.speedPct);
      btn.style.background = act ? 'var(--accent, #f39237)' : 'transparent';
      btn.style.color = act ? '#14100d' : 'var(--text-muted, #9ca3af)';
    });
    playBtn.textContent = state.isPlaying ? '❚❚ Pauza' : '▶ Start';
    loopBtn.style.background = state.loopEnabled ? 'rgba(243,146,55,0.20)' : 'var(--bg-card, #211c18)';
    loopBtn.style.color = state.loopEnabled ? 'var(--accent, #f39237)' : 'var(--text-muted, #9ca3af)';
    loopBtn.style.borderColor = state.loopEnabled ? 'rgba(243,146,55,0.52)' : 'var(--border, #332b24)';
    scaleBtn.style.background = state.showScaleBg ? 'rgba(243,146,55,0.20)' : 'var(--bg-card, #211c18)';
    scaleBtn.style.color = state.showScaleBg ? 'var(--accent, #f39237)' : 'var(--text-muted, #9ca3af)';
    styleBtns.forEach(btn => {
      const sVal = btn.getAttribute('data-viz-style');
      const act = (sVal === state.vizStyle);
      btn.style.background = act ? 'var(--accent, #f39237)' : 'transparent';
      btn.style.color = act ? '#14100d' : 'var(--text-muted, #9ca3af)';
      btn.style.fontWeight = act ? '800' : '700';
    });
    if (canvasWrap) {
      canvasWrap.style.background = 'radial-gradient(ellipse at 52% 54%, #201a14 0%, #120f0c 60%, #090706 100%)';
    }
    if (legendStrip) {
      const leadLegend = state.showLeadBall ? '<span><b style="color:#bae6fd;">◎</b> Przebieg leadu</span>' : '';
      legendStrip.innerHTML = (state.vizStyle === 'pro'
        ? '<span><b style="color:#f5c56b;">●</b> Aktywny próg</span><span><b style="color:#eab308;">◌</b> Przyszły (przerywany)</span><span><b style="color:#fffbeb;">—</b> Drgająca struna</span>'
        : '<span><b style="color:#f39237;">●</b> Pryma</span><span><b style="color:#22c55e;">●</b> Tercja</span><span><b style="color:#38bdf8;">●</b> Kwinta</span><span><b style="color:#eab308;">●</b> Skala</span><span><b style="color:#38bdf8;">◌</b> Następny (#2)</span>')
        + leadLegend;
    }
    if (upcomingBtn) {
      upcomingBtn.style.background = state.showUpcoming ? 'rgba(56,189,248,0.18)' : 'var(--bg-card, #211c18)';
      upcomingBtn.style.color = state.showUpcoming ? '#7dd3fc' : 'var(--text-muted, #9ca3af)';
      upcomingBtn.style.borderColor = state.showUpcoming ? 'rgba(56,189,248,0.45)' : 'var(--border, #332b24)';
    }
    if (leadBallBtn) {
      leadBallBtn.style.background = state.showLeadBall ? 'rgba(125,211,252,0.20)' : 'var(--bg-card, #211c18)';
      leadBallBtn.style.color = state.showLeadBall ? '#bae6fd' : 'var(--text-muted, #9ca3af)';
      leadBallBtn.style.borderColor = state.showLeadBall ? 'rgba(125,211,252,0.55)' : 'var(--border, #332b24)';
    }
    camBtn.style.background = state.autoCenterCam ? 'rgba(243,146,55,0.20)' : 'var(--bg-card, #211c18)';
    camBtn.style.color = state.autoCenterCam ? 'var(--accent, #f39237)' : 'var(--text-muted, #9ca3af)';
    camBtn.textContent = state.autoCenterCam ? 'Śledzenie: Auto' : 'Śledzenie: Stałe';
    if (zoomSlider) zoomSlider.value = String(Math.round(state.guitarZoom * 100));
    if (zoomLabel) zoomLabel.textContent = `${Math.round(state.guitarZoom * 100)}%`;
    if (tiltSlider) tiltSlider.value = String(Math.round(state.viewAngleDeg));
    if (tiltLabel) tiltLabel.textContent = `${Math.round(state.viewAngleDeg)}°`;
    if (backdropSelect) backdropSelect.value = state.backdropId;
    if (mixModeBtn) {
      const others = getBackingTrackEntries();
      const showMix = others.length > 0;
      mixModeBtn.style.display = showMix ? '' : 'none';
      const activeOtherCount = others.filter(e => !e.muted).length;
      const isBand = showMix && activeOtherCount > 0;
      mixModeBtn.textContent = isBand ? `♫ Zespół (${activeOtherCount}/${others.length})` : '♪ Solo';
      mixModeBtn.style.background = isBand ? 'rgba(243,146,55,0.20)' : 'rgba(56,189,248,0.18)';
      mixModeBtn.style.color = isBand ? 'var(--accent, #f39237)' : '#7dd3fc';
      mixModeBtn.style.borderColor = isBand ? 'rgba(243,146,55,0.48)' : 'rgba(56,189,248,0.45)';
    }
    renderTracksHud();
    modelSelect.value = state.modelId;
    if (seq) titleText.textContent = seq.title;
  }

  function computeCenterFretForEvents(evList) {
    const fVals = [];
    for (const ev of evList || []) {
      for (const n of ev.notes || []) {
        if (Number.isFinite(Number(n.fret))) fVals.push(Math.max(0, Number(n.fret)));
      }
    }
    if (fVals.length === 0) return 5.0;
    const nonZero = fVals.filter(f => f > 0);
    const minF = Math.min(...fVals);
    const maxF = Math.max(...fVals);
    const mid = nonZero.length > 0
      ? (nonZero.reduce((a, b) => a + b, 0) / nonZero.length)
      : ((minF + maxF) * 0.5);
    return Math.max(2.5, Math.min(21.5, mid));
  }

  function getActiveSequenceForModel() {
    const seq = state.sequence;
    if (!seq) return null;
    if (state.modelId !== 'bass') return seq;
    if (state.bassAdaptedCache.src !== seq) {
      state.bassAdaptedCache = { src: seq, adapted: adaptSequenceForBass4(seq) };
    }
    return state.bassAdaptedCache.adapted;
  }

  function applySequence(seq) {
    if (!seq || !Array.isArray(seq.events) || seq.events.length === 0) return;
    const lastEv = seq.events[seq.events.length - 1];
    seq.totalBeats = Math.max(
      Number(seq.totalBeats) || 0,
      lastEv.timeBeats + Math.max(0.75, lastEv.durationBeats || 0.75)
    );
    state.sequence = seq;
    state.bassAdaptedCache = { src: null, adapted: null };
    state.playheadBeats = 0;
    state.activeEventIdx = 0;
    state.prevEventIdx = -1;
    state.triggeredEventIdx = -1;

    if (!state.manualModelChosen) {
      if (seq.isBass || (seq.openMidis && seq.openMidis.length === 4)) {
        state.modelId = 'bass';
      } else if (state.modelId === 'bass') {
        state.modelId = 'superstrat';
      }
    }

    const effSeq = getActiveSequenceForModel() || seq;
    const firstMeas = effSeq.events[0]?.measureIdx ?? 0;
    const initSlice = effSeq.events.filter(e => e.measureIdx === firstMeas);
    const initCenterFret = computeCenterFretForEvents(initSlice.length > 0 ? initSlice : effSeq.events.slice(0, 6));
    const model = getGuitarModel(state.modelId);
    const initCenterMm = fretToPhysicalMm(Math.max(0.5, initCenterFret - 0.5), model.scaleLenMm);
    state.camCenterMm = initCenterMm;
    state.camVelMm = 0;
    state.targetCenterMm = initCenterMm;
    vizUiState.lastSourceId = state.sourceId;
    vizUiState.lastTitle = seq.title || '';
    saveVizUiState();
    updateToolbarLabels();
  }

  function loadStudioSongObject(song, preferredTrackIdx = 0, labelPrefix = 'Studio TAB') {
    if (!song || !Array.isArray(song.tracks)) return false;
    const playable = song.tracks
      .map((t, idx) => ({ t, idx }))
      .filter(x => x.t && x.t.instrumentType !== 'drums' && !x.t.isPercussion && x.t.instrumentType !== 'keys');
    if (state.loadedStudioSong !== song) {
      state.studioMutedTracks = {};
    }
    state.loadedStudioSong = song;
    state.studioTracks = playable;
    if (playable.length === 0) return false;
    trackSelect.innerHTML = playable
      .map(x => `<option value="${x.idx}">${x.t.name || `Ścieżka ${x.idx + 1}`}</option>`)
      .join('');
    const preferred = playable.some(x => x.idx === preferredTrackIdx) ? preferredTrackIdx : playable[0].idx;
    state.studioTrackIdx = preferred;
    trackSelect.value = String(preferred);
    trackSelect.style.display = '';
    const parsed = buildEventsFromStudioTrack(song, preferred);
    if (!parsed) return false;
    applySequence(parsed);
    syncBackingMixSong({ preservePlayback: false, seekQ: 0 });
    renderTracksHud();
    const mixSuffix = (song.tracks.length > 1 && state.studioBackingMode !== 'solo')
      ? ` · Zespół (${song.tracks.length} ś.)`
      : '';
    readoutText.textContent = `Wczytano ${parsed.events.length} zdarzeń (${labelPrefix}${mixSuffix})`;
    return true;
  }

  async function loadSource(srcId) {
    rebuildSourceOptions(srcId);
    srcId = state.sourceId;
    state.isPlaying = false;
    backingPlayer.stop();
    state.useStudioAudio = false;
    trackSelect.style.display = 'none';
    if (mixModeBtn) mixModeBtn.style.display = 'none';
    if (tracksHud) { tracksHud.style.display = 'none'; tracksHud.innerHTML = ''; }
    state.loadedStudioSong = null;
    state.studioMutedTracks = {};

    if (srcId === 'studio_song') {
      const snap = hostApi && typeof hostApi.getStudioSongSnapshot === 'function'
        ? hostApi.getStudioSongSnapshot()
        : null;
      if (snap?.song && loadStudioSongObject(snap.song, snap.activeTrackIdx || 0, 'Studio TAB')) {
        return;
      }
      readoutText.textContent = 'Brak nut gitarowych/basowych w Studio TAB — podgląd Lekcji 1';
      applySequence(lessons[0]);
      return;
    }

    if (srcId.startsWith('demo:')) {
      const demoKey = srcId.slice(5);
      const demos = hostApi && typeof hostApi.getStudioDemoSongs === 'function'
        ? (hostApi.getStudioDemoSongs() || [])
        : [];
      const foundDemo = demos.find(d => d.demoKey === demoKey || d.id === srcId);
      if (foundDemo?.song && loadStudioSongObject(foundDemo.song, 0, foundDemo.name || 'Demo TAB')) {
        return;
      }
    }

    if (srcId.startsWith('studio_lib:')) {
      const libId = srcId.slice(11);
      const items = hostApi && typeof hostApi.getLibraryItems === 'function'
        ? (hostApi.getLibraryItems('studio') || [])
        : [];
      const found = items.find(it => it.id === libId);
      if (found?.song && loadStudioSongObject(found.song, 0, found.name || found.song.title || 'Biblioteka TAB')) {
        return;
      }
    }

    if (srcId === 'composer_prog') {
      if (hostApi && typeof hostApi.getComposerProgressionSnapshot === 'function') {
        try {
          const snap = await hostApi.getComposerProgressionSnapshot();
          const parsed = buildEventsFromComposerSnapshot(snap);
          if (parsed) {
            applySequence(parsed);
            readoutText.textContent = `Wczytano ${snap.chords.length} akordów z Kompozytora`;
            return;
          }
        } catch (err) {
          console.warn('Composer visualizer load error:', err);
        }
      }
      readoutText.textContent = 'Brak progresji w Kompozytorze — podgląd Lekcji 1';
      applySequence(lessons[0]);
      return;
    }

    if (srcId.startsWith('prog_lib:')) {
      const progId = srcId.slice(9);
      const items = getAllProgressionsFromHost(hostApi);
      const found = items.find(it => String(it?.id) === String(progId));
      if (found && hostApi && typeof hostApi.buildComposerSnapshotFromLibraryItem === 'function') {
        try {
          const snap = await hostApi.buildComposerSnapshotFromLibraryItem(found);
          const parsed = buildEventsFromComposerSnapshot(snap);
          if (parsed) {
            applySequence(parsed);
            readoutText.textContent = `Wczytano z biblioteki: ${parsed.title}`;
            return;
          }
        } catch (err) {
          console.warn('Composer library visualizer load error:', err);
        }
      }
    }

    if (srcId === 'sweep_current') {
      const snap = hostApi && typeof hostApi.getSweepCurrentSnapshot === 'function'
        ? await hostApi.getSweepCurrentSnapshot()
        : null;
      const parsed = snap ? buildEventsFromRawSteps(snap.steps, { ...snap, id: 'sweep_current', isSweep: true }) : null;
      if (parsed) {
        applySequence(parsed);
        readoutText.textContent = `Wczytano Sweep: ${parsed.events.length} nut`;
        return;
      }
      readoutText.textContent = 'Brak aktywnego układu Sweep — podgląd Lekcji Sweep';
      applySequence(lessons.find(l => l.id === 'lesson_sweep_neoclassical') || lessons[0]);
      return;
    }

    if (srcId.startsWith('sweep_lib:')) {
      const swId = srcId.slice(10);
      const items = hostApi && typeof hostApi.getLibraryItems === 'function'
        ? (hostApi.getLibraryItems('sweeps') || [])
        : [];
      const found = items.find(it => it.id === swId);
      if (found && Array.isArray(found.items)) {
        const flatSteps = [];
        found.items.forEach((seg, segIdx) => {
          (seg.steps || []).forEach((st, stIdx) => {
            flatSteps.push({
              ...st,
              segIdx,
              chordSymbol: stIdx === 0 ? (seg.symbol || '') : ''
            });
          });
        });
        const parsed = buildEventsFromRawSteps(flatSteps, {
          id: srcId,
          title: `Sweep: ${found.name || 'Zapisany układ'}`,
          bpm: 120,
          isSweep: true
        });
        if (parsed) {
          applySequence(parsed);
          readoutText.textContent = `Wczytano Sweep z biblioteki (${parsed.events.length} nut)`;
          return;
        }
      }
    }

    if (srcId === 'exercise_current') {
      const snap = hostApi && typeof hostApi.getExerciseCurrentSnapshot === 'function'
        ? hostApi.getExerciseCurrentSnapshot()
        : null;
      const parsed = snap ? buildEventsFromRawSteps(snap.recordedEvents, { ...snap, id: 'exercise_current' }) : null;
      if (parsed) {
        applySequence(parsed);
        readoutText.textContent = `Wczytano Własne ćwiczenie (${parsed.events.length} nut)`;
        return;
      }
      readoutText.textContent = 'Własne ćwiczenie jest puste — podgląd Lekcji 1';
      applySequence(lessons[0]);
      return;
    }

    if (srcId.startsWith('tab_lib:')) {
      const tabId = srcId.slice(8);
      const items = hostApi && typeof hostApi.getLibraryItems === 'function'
        ? (hostApi.getLibraryItems('tabs') || [])
        : [];
      const found = items.find(it => it.id === tabId);
      if (found && Array.isArray(found.recordedEvents)) {
        const parsed = buildEventsFromRawSteps(found.recordedEvents, {
          id: srcId,
          title: `Ćwiczenie: ${found.title || found.name || 'TAB'}`,
          bpm: found.bpm || 110,
          keyRootPc: found.rootPc,
          openMidis: found.customStringMidis
        });
        if (parsed) {
          applySequence(parsed);
          readoutText.textContent = `Wczytano z biblioteki: ${found.title || found.name}`;
          return;
        }
      }
    }

    if (srcId.startsWith('workshop_ex:')) {
      const exId = srcId.slice(12);
      const items = hostApi && typeof hostApi.getWorkshopExercises === 'function'
        ? (hostApi.getWorkshopExercises() || [])
        : [];
      const found = items.find(it => String(it?.id) === String(exId));
      if (found && hostApi && typeof hostApi.getWorkshopExerciseSnapshot === 'function') {
        try {
          const snap = await hostApi.getWorkshopExerciseSnapshot(found);
          const parsed = snap ? buildEventsFromRawSteps(snap.recordedEvents, { ...snap, id: srcId }) : null;
          if (parsed) {
            applySequence(parsed);
            readoutText.textContent = `Wczytano ćwiczenie: ${found.title || found.name}`;
            return;
          }
        } catch (err) {
          console.warn('Workshop exercise visualizer load error:', err);
        }
      }
    }

    const found = lessons.find(l => l.id === srcId) || lessons[0];
    applySequence(found);
    readoutText.textContent = 'Gotowe — naciśnij Start, Krok lub Spację';
  }

  function updateEventReadout(ev) {
    if (!ev || !Array.isArray(ev.notes)) return;
    const seq = getActiveSequenceForModel() || state.sequence;
    const openMidis = seq?.openMidis || DEFAULT_OPEN_MIDIS;
    const accMode = hostApi?.getState?.()?.accMode || 0;
    const labels = ev.notes.map((n) => {
      const midi = (openMidis[n.string] ?? 40) + n.fret;
      return `${midiToNoteLabel(midi, accMode)} (s.${(openMidis.length - n.string)} pr.${n.fret})`;
    });
    const mLabel = Number.isFinite(ev.measureIdx) ? `T.${ev.measureIdx + 1} · ` : '';
    const prefix = ev.chordLabel ? `[${ev.chordLabel}] ` : '';
    readoutText.textContent = mLabel + prefix + labels.join(' + ');
  }

  function triggerEventAudio(ev) {
    if (!ev || !Array.isArray(ev.notes)) return;
    const seq = getActiveSequenceForModel() || state.sequence;
    const openMidis = seq?.openMidis || DEFAULT_OPEN_MIDIS;
    const a4 = hostApi?.getState?.()?.a4ReferenceHz || 440;

    ev.notes.forEach((n, idx) => {
      const baseMidi = openMidis[n.string] ?? 40;
      const midi = baseMidi + n.fret;
      const freq = hostApi && typeof hostApi.midiToFreq === 'function'
        ? hostApi.midiToFreq(midi)
        : defaultFreqFromMidi(midi, a4);
      const beatSec = 60 / Math.max(6, (seq?.bpm || 92) * (state.speedPct / 100));
      const durSec = Math.max(0.45, Math.min(2.6, (ev.durationBeats || 0.75) * beatSec * 1.15));
      if (hostApi && typeof hostApi.pluckGuitarFrequency === 'function') {
        setTimeout(() => {
          if (!state.destroyed) {
            hostApi.pluckGuitarFrequency(freq, durSec, n.techFromPrev ? 0.62 : 0.85, false);
          }
        }, idx * 14);
      }
    });

    updateEventReadout(ev);
  }

  function stepEvent(delta) {
    const seq = getActiveSequenceForModel();
    if (!seq || seq.events.length === 0) return;
    if (state.useStudioAudio && state.isPlaying) {
      backingPlayer.pause();
    }
    state.isPlaying = false;
    let nextIdx = state.activeEventIdx + delta;
    if (nextIdx < 0) nextIdx = seq.events.length - 1;
    if (nextIdx >= seq.events.length) nextIdx = 0;
    state.prevEventIdx = state.activeEventIdx >= 0 ? state.activeEventIdx : Math.max(0, nextIdx - 1);
    state.activeEventIdx = nextIdx;
    state.triggeredEventIdx = nextIdx;
    state.playheadBeats = seq.events[nextIdx].timeBeats + 0.005;
    state.hitTimeSec = performance.now() / 1000;
    if (state.useStudioAudio) {
      backingPlayer.seekToQ(state.playheadBeats);
    }
    triggerEventAudio(seq.events[nextIdx]);
    updateToolbarLabels();
  }

  function togglePlay() {
    if (!state.sequence || state.sequence.events.length === 0) return;
    if (state.useStudioAudio) {
      if (state.isPlaying) {
        backingPlayer.pause();
        state.isPlaying = false;
      } else {
        if (state.playheadBeats >= state.sequence.totalBeats - 0.05) {
          state.playheadBeats = 0;
          state.triggeredEventIdx = -1;
        }
        backingPlayer.setSpeedPercent(state.speedPct);
        backingPlayer.setLoop({
          enabled: state.loopEnabled,
          start: 0,
          end: Math.max(0, getSongMeasureTotal(state.loadedStudioSong) - 1)
        });
        backingPlayer.play();
        if (state.playheadBeats > 0.05) {
          backingPlayer.seekToQ(state.playheadBeats);
        }
        state.isPlaying = true;
        state.lastFrameMs = performance.now();
      }
      updateToolbarLabels();
      return;
    }
    state.isPlaying = !state.isPlaying;
    if (state.isPlaying) {
      state.lastFrameMs = performance.now();
      if (state.playheadBeats >= state.sequence.totalBeats - 0.05) {
        state.playheadBeats = 0;
        state.triggeredEventIdx = -1;
      }
    }
    updateToolbarLabels();
  }

  function stopPlayback() {
    state.isPlaying = false;
    state.playheadBeats = 0;
    state.activeEventIdx = 0;
    state.prevEventIdx = -1;
    state.triggeredEventIdx = -1;
    if (state.useStudioAudio) {
      backingPlayer.stop();
    } else if (hostApi && typeof hostApi.stopAllPreviewVoices === 'function') {
      hostApi.stopAllPreviewVoices();
    }
    readoutText.textContent = 'Zatrzymano';
    updateToolbarLabels();
  }

  // Rozmiar płótna w fizycznych pikselach ekranu (uwzględnia skalowanie Windows i body.style.zoom),
  // dzięki czemu przeglądarka nie rozciąga obrazu i nakładka 2D pozostaje ostra.
  let devicePx = null;
  let pixelObserver = null;
  if (typeof ResizeObserver === 'function') {
    try {
      pixelObserver = new ResizeObserver((entries) => {
        const box = entries[entries.length - 1]?.devicePixelContentBoxSize?.[0];
        devicePx = box ? { w: box.inlineSize, h: box.blockSize } : null;
      });
      pixelObserver.observe(canvas, { box: 'device-pixel-content-box' });
    } catch (_) {
      pixelObserver = null;
    }
  }

  // Supersampling 3D (na dodatek do MSAA): 2x przy zwykłych ekranach, mniej na 4K,
  // a przy zbyt wolnych klatkach schodzi o stopień w dół.
  const MAX_3D_PIXELS = 9.5e6;
  const perf = { cap: 2, slow: 0, frames: 0 };

  function trackFrameTime(rawDtMs) {
    if (rawDtMs <= 0 || rawDtMs > 250) return; // powrót z tła / przełączenie karty
    perf.frames++;
    if (rawDtMs > 26) perf.slow++;
    if (perf.frames >= 90) {
      if (perf.slow > 45 && perf.cap > 1) perf.cap = Math.max(1, perf.cap - 0.5);
      perf.frames = 0;
      perf.slow = 0;
    }
  }

  function resizeCanvases() {
    const w = Math.max(420, Math.floor(canvasWrap.clientWidth || 960));
    const h = Math.max(320, Math.floor(canvasWrap.clientHeight || 540));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    // Prostokąt na ekranie zawiera już body.style.zoom; obserwator doprecyzowuje tylko zaokrąglenie do piksela
    const rect = canvas.getBoundingClientRect();
    const estW = (rect.width || w) * dpr;
    const estH = (rect.height || h) * dpr;
    const exact = devicePx && Math.abs(devicePx.w - estW) <= 2 && Math.abs(devicePx.h - estH) <= 2;
    const pw = Math.max(1, Math.round(exact ? devicePx.w : estW));
    const ph = Math.max(1, Math.round(exact ? devicePx.h : estH));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const fit = Math.sqrt(MAX_3D_PIXELS / (pw * ph));
    const ss = Math.max(1, Math.min(perf.cap, fit >= 2 ? 2 : (fit >= 1.5 ? 1.5 : 1)));
    webgl.resize(pw * ss, ph * ss);
    return { w, h, scaleX: pw / w, scaleY: ph / h };
  }

  function draw2DFallbackGuitar(camState, model, meshData, nStr) {
    const contours = getModelContours(model, nStr);
    const drawPoly = (pts, zMm, fill, stroke) => {
      const proj = pts.map(p => projectWorldPoint(camState, p[0], p[1], zMm));
      if (proj.some(p => p.behind)) return;
      ctx.beginPath();
      proj.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    };
    const bodyPts = samplePathCmds(contours.bodyCmds, 10);
    const headPts = samplePathCmds(contours.headCmds, 8);
    drawPoly(bodyPts, -2, '#2b241d', '#57534e');
    drawPoly(headPts, -2, '#1d1814', '#57534e');
    const xEnd = getFretboardEndX(model);
    const hw0 = getNeckHalfW(model, 0, nStr);
    const hw1 = getNeckHalfW(model, xEnd, nStr);
    drawPoly([[0, -hw0], [xEnd, -hw1], [xEnd, hw1], [0, hw0]], 3.2, '#221712', '#57534e');
    for (let f = 0; f <= 24; f++) {
      const fx = fretToPhysicalMm(f, model.scaleLenMm);
      const hw = getNeckHalfW(model, fx, nStr);
      const a = projectWorldPoint(camState, fx, -hw, 4.0);
      const b = projectWorldPoint(camState, fx, hw, 4.0);
      if (a.behind || b.behind) continue;
      ctx.strokeStyle = f === 0 ? '#e7dfd6' : '#8b8074';
      ctx.lineWidth = f === 0 ? 3 : 1.3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    void meshData;
  }

  let lastCamState = null;

  function drawScene(nowMs, dtSec) {
    const { w, h, scaleX, scaleY } = resizeCanvases();
    ctx.save();
    ctx.scale(scaleX, scaleY);
    ctx.clearRect(0, 0, w, h);

    const seq = getActiveSequenceForModel();
    if (!seq) {
      ctx.restore();
      return;
    }

    const model = getGuitarModel(state.modelId);
    const nowSec = nowMs / 1000;
    const openMidis = seq.openMidis || DEFAULT_OPEN_MIDIS;
    const nStr = openMidis.length;
    const scaleLenMm = model.scaleLenMm;
    const accMode = hostApi?.getState?.()?.accMode || 0;
    const hostSt = hostApi?.getState?.();
    const roles = buildScaleRoleSets(
      Number.isInteger(seq.keyRootPc) ? seq.keyRootPc : (hostSt?.rootPc ?? 4),
      seq.keyScaleId || hostSt?.scaleId || 'natural_minor'
    );

    const tabTop = 8;
    const tabH = Math.min(122, h * 0.21);
    const tabBottom = tabTop + tabH;
    const stringTopY = tabTop + 23;
    const stringSpanY = tabH - 36;
    const strGap = stringSpanY / Math.max(1, nStr - 1);
    const playheadX = Math.round(w * 0.50);
    const pxPerBeat = Math.max(82, Math.min(118, w * 0.095));

    const events = seq.events;
    const activeEv = state.activeEventIdx >= 0 ? events[state.activeEventIdx] : null;
    const prevEv = state.prevEventIdx >= 0 ? events[state.prevEventIdx] : null;
    const nextEv = (state.activeEventIdx >= 0 && state.activeEventIdx + 1 < events.length)
      ? events[state.activeEventIdx + 1]
      : null;
    const activeStringsSet = new Set((activeEv?.notes || []).map(n => n.string));

    function drawTabOverlay() {
      const isProStyle = (state.vizStyle === 'pro');
      const tabBg = ctx.createLinearGradient(0, 0, 0, tabBottom + 20);
      tabBg.addColorStop(0, isProStyle ? 'rgba(7, 17, 16, 0.94)' : 'rgba(17, 14, 12, 0.96)');
      tabBg.addColorStop(0.80, isProStyle ? 'rgba(7, 17, 16, 0.78)' : 'rgba(17, 14, 12, 0.82)');
      tabBg.addColorStop(1, isProStyle ? 'rgba(7, 17, 16, 0.0)' : 'rgba(17, 14, 12, 0.0)');
      ctx.fillStyle = tabBg;
      ctx.fillRect(0, 0, w, tabBottom + 20);

      ctx.save();
      ctx.fillStyle = isProStyle ? 'rgba(245, 197, 107, 0.08)' : 'rgba(243, 146, 55, 0.08)';
      ctx.fillRect(playheadX - 18, stringTopY - 8, 36, (nStr - 1) * strGap + 16);
      ctx.strokeStyle = isProStyle ? 'rgba(245, 197, 107, 0.58)' : 'rgba(243, 146, 55, 0.54)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(playheadX, tabTop + 16);
      ctx.lineTo(playheadX, tabBottom - 4);
      ctx.stroke();
      ctx.fillStyle = isProStyle ? '#f5c56b' : '#f39237';
      ctx.fillRect(playheadX - 1.5, Math.max(0, tabTop - 5), 3, 7);
      ctx.beginPath();
      ctx.moveTo(playheadX - 5.5, tabBottom - 4);
      ctx.lineTo(playheadX + 5.5, tabBottom - 4);
      ctx.lineTo(playheadX, tabBottom + 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      const strLabels = openMidis.map((m, idx) => {
        const pc = ((m % 12) + 12) % 12;
        const base = NOTE_SHARP[pc];
        return (idx === nStr - 1 && nStr === 6) ? base.toLowerCase() : base;
      });

      for (let visualRow = 0; visualRow < nStr; visualRow++) {
        const sIdx = nStr - 1 - visualRow;
        const y = stringTopY + visualRow * strGap;
        const isLitRow = activeStringsSet.has(sIdx);
        ctx.strokeStyle = isLitRow
          ? (isProStyle ? 'rgba(245, 197, 107, 0.52)' : 'rgba(243, 146, 55, 0.50)')
          : 'rgba(156, 163, 175, 0.22)';
        ctx.lineWidth = isLitRow ? 1.4 : 1;
        ctx.beginPath();
        ctx.moveTo(56, y);
        ctx.lineTo(w - 22, y);
        ctx.stroke();

        ctx.fillStyle = isLitRow ? (isProStyle ? '#f5c56b' : '#f39237') : '#9c9288';
        ctx.font = '700 12px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(strLabels[sIdx] || '', 32, y);
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(56, tabTop - 4, Math.max(40, w - 74), tabH + 22);
      ctx.clip();

      let lastDrawnMeas = -1;
      events.forEach((ev, evIdx) => {
        const x = playheadX + (ev.timeBeats - state.playheadBeats) * pxPerBeat;
        if (x < 48 || x > w + 120) return;
        const isCurrent = (evIdx === state.activeEventIdx);
        const isPast = (ev.timeBeats + 0.05 < state.playheadBeats) && !isCurrent;

        if (Number.isFinite(ev.measureIdx) && ev.measureIdx !== lastDrawnMeas) {
          lastDrawnMeas = ev.measureIdx;
          ctx.save();
          ctx.strokeStyle = isProStyle ? 'rgba(245, 197, 107, 0.16)' : 'rgba(243, 146, 55, 0.16)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x - 16, stringTopY - 6);
          ctx.lineTo(x - 16, stringTopY + (nStr - 1) * strGap + 6);
          ctx.stroke();
          ctx.fillStyle = 'rgba(156, 163, 175, 0.55)';
          ctx.font = '700 10px Inter, system-ui, sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText(`T.${ev.measureIdx + 1}`, x - 19, tabTop + 9);
          ctx.restore();
        }

        if (ev.chordLabel) {
          ctx.save();
          ctx.font = '700 11px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = isCurrent ? (isProStyle ? '#f5c56b' : '#f39237') : 'rgba(209, 213, 219, 0.85)';
          ctx.fillText(ev.chordLabel, x, tabTop + 9);
          ctx.restore();
        }
        if (ev.notes.length > 0 && !ev.chordLabel) {
          const topNote = ev.notes[ev.notes.length - 1];
          const m = (openMidis[topNote.string] ?? 40) + topNote.fret;
          ctx.save();
          ctx.font = '600 10.5px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = isCurrent ? (isProStyle ? '#f5c56b' : '#f39237') : 'rgba(156, 163, 175, 0.62)';
          ctx.fillText(midiToNoteLabel(m, accMode), x, tabTop + 9);
          ctx.restore();
        }

        ev.notes.forEach((n) => {
          const visualRow = nStr - 1 - n.string;
          const y = stringTopY + visualRow * strGap;
          ctx.fillStyle = isProStyle ? '#091514' : '#14100d';
          ctx.fillRect(x - 10, y - 9, 20, 18);

          ctx.save();
          if (isCurrent) {
            ctx.shadowColor = isProStyle ? 'rgba(245, 197, 107, 0.65)' : 'rgba(243, 146, 55, 0.60)';
            ctx.shadowBlur = 7;
            ctx.fillStyle = isProStyle ? '#f5c56b' : '#f39237';
            ctx.font = '800 17px Inter, system-ui, sans-serif';
          } else if (isPast) {
            ctx.fillStyle = 'rgba(245, 242, 235, 0.28)';
            ctx.font = '700 15.5px Inter, system-ui, sans-serif';
          } else {
            ctx.fillStyle = '#f5f2eb';
            ctx.font = '700 16px Inter, system-ui, sans-serif';
          }
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(n.fret), x, y + 0.5);
          ctx.restore();

          const nextEvItem = events[evIdx + 1];
          if (nextEvItem && (n.slurToNext || n.slideOut)) {
            const matchNext = nextEvItem.notes.find(nn => nn.string === n.string);
            if (matchNext) {
              const x2 = playheadX + (nextEvItem.timeBeats - state.playheadBeats) * pxPerBeat;
              if (n.slurToNext) {
                ctx.save();
                ctx.strokeStyle = isPast ? 'rgba(245,242,235,0.26)' : 'rgba(245,242,235,0.82)';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.moveTo(x + 6, y + 8);
                ctx.quadraticCurveTo((x + x2) * 0.5, y + 18, x2 - 6, y + 8);
                ctx.stroke();
                ctx.font = '700 9.5px Inter, system-ui, sans-serif';
                ctx.fillStyle = isPast ? 'rgba(245,242,235,0.32)' : '#f5f2eb';
                ctx.textAlign = 'center';
                ctx.fillText(n.slurToNext, (x + x2) * 0.5, y + 19);
                ctx.restore();
              } else if (n.slideOut) {
                ctx.save();
                ctx.strokeStyle = isPast ? 'rgba(245,242,235,0.26)' : '#f39237';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(x + 9, y + (n.slideOut === '/' ? 4 : -4));
                ctx.lineTo(x2 - 9, y + (n.slideOut === '/' ? -4 : 4));
                ctx.stroke();
                ctx.restore();
              }
            }
          }

          if (n.vibrato) {
            const vibLen = Math.max(38, Math.min(150, (ev.durationBeats || 1) * pxPerBeat * 0.78));
            ctx.save();
            ctx.strokeStyle = isCurrent ? '#f39237' : (isPast ? 'rgba(245,242,235,0.26)' : 'rgba(245,242,235,0.70)');
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            const startVx = x + 14;
            for (let dx = 0; dx <= vibLen; dx += 3) {
              const vy = y + Math.sin(dx * 0.48) * 2.8;
              if (dx === 0) ctx.moveTo(startVx + dx, vy);
              else ctx.lineTo(startVx + dx, vy);
            }
            ctx.stroke();
            ctx.restore();
          }
        });
      });
      ctx.restore();
    }

    // ---------------------------------------------------------
    // 1. PŁYNNE ŚLEDZENIE KAMERY I SYNCHRONIZOWANA MACIERZ 3D
    // ---------------------------------------------------------
    const fretToMm = (f) => fretToPhysicalMm(f, scaleLenMm);
    const curMeasureIdx = activeEv?.measureIdx ?? 0;
    const measureEvents = events.filter((ev, idx) =>
      Number.isFinite(activeEv?.measureIdx)
        ? ev.measureIdx === curMeasureIdx
        : (idx >= Math.max(0, state.activeEventIdx - 1) && idx <= state.activeEventIdx + 4)
    );

    if (state.autoCenterCam && activeEv && activeEv.notes.length > 0) {
      const fActive = activeEv.notes.map(n => Math.max(0, n.fret));
      const fNext = (nextEv?.notes || []).map(n => Math.max(0, n.fret));
      const avgActive = fActive.reduce((a, b) => a + b, 0) / fActive.length;
      const avgNext = fNext.length > 0 ? (fNext.reduce((a, b) => a + b, 0) / fNext.length) : avgActive;
      const weightedFret = avgActive * 0.68 + avgNext * 0.32;
      const desiredMm = fretToMm(Math.max(0.5, weightedFret - 0.5));
      const minTargetMm = fretToMm(2.5);
      const maxTargetMm = fretToMm(21.5);
      const clampedDesired = Math.max(minTargetMm, Math.min(maxTargetMm, desiredMm));
      if (Math.abs(clampedDesired - state.targetCenterMm) > 36) {
        state.targetCenterMm = clampedDesired;
      }
    }

    if (state.isPanning || state.panGlide) {
      // Ręczne przesuwanie: szybkie, wykładnicze dochodzenie do kursora (stabilne przy każdym dt)
      state.camCenterMm += (state.targetCenterMm - state.camCenterMm) * (1 - Math.exp(-dtSec * 20));
      state.camVelMm = 0;
      if (!state.isPanning && Math.abs(state.targetCenterMm - state.camCenterMm) < 0.1) state.panGlide = false;
    } else {
      const stiffness = 16.0;
      const damping = 2.0 * Math.sqrt(stiffness);
      const camDiff = state.targetCenterMm - state.camCenterMm;
      const accel = camDiff * stiffness - state.camVelMm * damping;
      state.camVelMm += accel * dtSec;
      state.camCenterMm += state.camVelMm * dtSec;
      if (Math.abs(camDiff) < 0.25 && Math.abs(state.camVelMm) < 0.5) {
        state.camCenterMm = state.targetCenterMm;
        state.camVelMm = 0;
      }
    }

    const camState = buildCameraMatrices({
      camCenterMm: state.camCenterMm,
      angleDeg: state.viewAngleDeg,
      zoom: state.guitarZoom,
      width: w,
      height: h,
      tabBottom
    });
    lastCamState = camState;

    // ---------------------------------------------------------
    // 2. RENDERING GITARY 3D W WEBGL2 (LUB FALLBACK 2D)
    // ---------------------------------------------------------
    const meshData = buildGuitarMesh(model.id, nStr);
    const glRendered = webgl.isAvailable() && webgl.render(meshData, camState, {
      backdropId: state.backdropId,
      backdropView: { width: w, height: h, tabBottom, panMm: state.camCenterMm, zoom: state.guitarZoom, angleDeg: state.viewAngleDeg }
    });
    if (!glRendered) {
      draw2DFallbackGuitar(camState, model, meshData, nStr);
    }

    // ---------------------------------------------------------
    // 3. WARSTWA 1 (POD STRUNAMI): STATYCZNE TŁO SKALI (BEZ CHAOTYCZNEGO MIGOTANIA)
    // ---------------------------------------------------------
    const activeCellMap = new Map();
    const activeByString = new Map();
    for (const cn of activeEv?.notes || []) {
      activeCellMap.set(`${cn.string}:${cn.fret}`, cn);
      activeByString.set(cn.string, cn);
    }

    const nextEv1 = (state.activeEventIdx >= 0 && state.activeEventIdx + 1 < events.length)
      ? events[state.activeEventIdx + 1]
      : (state.loopEnabled && events.length > 1 ? events[0] : null);
    const nextEv2 = (state.activeEventIdx >= 0 && state.activeEventIdx + 2 < events.length &&
      (events[state.activeEventIdx + 2].timeBeats - (activeEv?.timeBeats ?? 0)) <= 3.0)
      ? events[state.activeEventIdx + 2]
      : null;

    const nextCellMap = new Map();
    for (const nn of nextEv1?.notes || []) {
      nextCellMap.set(`${nn.string}:${nn.fret}`, nn);
    }

    const timeSinceHit = Math.max(0, nowSec - state.hitTimeSec);
    const nutEndX = getFretboardEndX(model);

    if (state.showScaleBg) {
      for (let s = 0; s < nStr; s++) {
        for (let f = 1; f <= 24; f++) {
          const key = `${s}:${f}`;
          if (activeCellMap.has(key)) continue;

          const midi = (openMidis[s] ?? 40) + f;
          const pc = ((midi % 12) + 12) % 12;
          if (!roles.scalePcs.has(pc)) continue;

          const xMm = fretToMm(f - 0.5);
          const yMm = getStringYMm(model, xMm, s, nStr);
          const zMm = getFretboardSurfaceZ(model, xMm, yMm, nStr) + 0.55;
          const m = computeSpotMarkerLayout(camState, model, { fret: f, string: s, nStr, xMm, yMm, zMm });
          const fp = m.c;
          if (fp.behind || fp.x < -30 || fp.x > w + 30 || fp.y < tabBottom - 8 || fp.y > h + 30) continue;

          const noteTxt = midiToNoteNameOnly(midi, accMode);
          const r = m.scaleDotR;
          let bg = 'rgba(18, 15, 12, 0.44)';
          let br = 'rgba(175, 164, 152, 0.24)';
          if (pc === roles.rootPc) {
            bg = 'rgba(243, 146, 55, 0.16)';
            br = 'rgba(243, 146, 55, 0.48)';
          } else if (roles.triadPcs.has(pc)) {
            bg = 'rgba(34, 197, 94, 0.12)';
            br = 'rgba(74, 222, 128, 0.34)';
          }
          ctx.save();
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = bg;
          ctx.fill();
          ctx.lineWidth = Math.max(0.75, Math.min(1.0, r * 0.25));
          ctx.strokeStyle = br;
          ctx.stroke();

          if (r >= 5.5) {
            ctx.fillStyle = 'rgba(229, 223, 214, 0.60)';
            ctx.font = `700 ${Math.max(7, Math.floor(r * (noteTxt.length >= 2 ? 0.80 : 0.92)))}px Inter, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(noteTxt, fp.x, fp.y + 0.4);
          }
          ctx.restore();
        }
      }
    }

    // ---------------------------------------------------------
    // 4. WARSTWA 2: STRUNY Z FIZYKĄ DRGAŃ (DOKŁADNIE OD DRUTU PROGU f DO MOSTKA)
    // ---------------------------------------------------------
    const bridgeX = model.scaleLenMm;
    const isBass = (model.id === 'bass');
    const vibBlend = smoothstep((timeSinceHit - 0.04) / 0.12);
    const vibPhase = Math.max(0, timeSinceHit - 0.04) * 32;
    const vibWave = Math.sin(vibPhase) * vibBlend;
    const tunerLayout = meshData.tunerLayout || [];

    for (let s = 0; s < nStr; s++) {
      const tuner = tunerLayout.find(t => t.stringIdx === s);
      const yNut = getStringYMm(model, 0, s, nStr);
      const zNut = getStringRestZ(model, 0, yNut, nStr);

      // Struna na główce jest częścią siatki 3D; rysujemy ją tylko w trybie awaryjnym 2D
      if (tuner && !glRendered) {
        const pNut = projectWorldPoint(camState, -1.8, yNut, zNut);
        const pPost = projectWorldPoint(camState, tuner.postX, tuner.postY, tuner.postZ + 5.2);
        if (!pNut.behind && !pPost.behind) {
          const headThick = Math.max(1.0, Math.min(2.6, ((isBass ? 0.80 : 0.56) - (s / Math.max(1, nStr - 1)) * 0.28) * pNut.pxPerMm));
          ctx.save();
          ctx.strokeStyle = s < Math.ceil(nStr / 2) ? 'rgba(182, 166, 148, 0.72)' : 'rgba(210, 214, 220, 0.72)';
          ctx.lineWidth = headThick;
          ctx.beginPath();
          ctx.moveTo(pNut.x, pNut.y);
          ctx.lineTo(pPost.x, pPost.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      const activeNote = activeByString.get(s) || null;
      const isStrActive = Boolean(activeNote);
      const activeFret = activeNote ? activeNote.fret : 0;
      const xPress = (isStrActive && activeFret > 0) ? fretToMm(activeFret) : 0;
      const xNote = (isStrActive && activeFret > 0) ? fretToMm(activeFret - 0.48) : 0;

      const bendDelta = (activeNote && activeNote.bend > 0)
        ? Math.min(0.65, activeNote.bend * 0.32) * (s < nStr / 2 ? -1 : 1)
        : 0;
      const vibDelta = (activeNote && activeNote.vibrato) ? (vibWave * 0.28) : 0;
      const pressStrDelta = bendDelta + vibDelta;
      const pluckFade = isStrActive ? Math.exp(-timeSinceHit * 2.0) : 0;

      const evalStringZ = (xMm, yMm) => {
        if (xMm <= nutEndX) {
          let z = getStringRestZ(model, xMm, yMm, nStr);
          if (isStrActive && xPress > 0) {
            const distFromWire = xMm < xNote
              ? (xNote - xMm)
              : (xMm > xPress ? (xMm - xPress) : 0);
            if (distFromWire < 26) {
              const tDip = smoothstep(distFromWire / 26);
              const zPress = getFretboardSurfaceZ(model, xMm, yMm, nStr) + 1.34;
              z = zPress + (z - zPress) * tDip;
            }
          }
          return z;
        }
        return getStringRestZ(model, xMm, yMm, nStr);
      };

      const sampleStringSpan = (xStart, xEnd, steps, isSoundingSegment, isShadow, phaseSign = 1) => {
        const pts = [];
        for (let k = 0; k <= steps; k++) {
          const u = k / steps;
          const xFrac = isSoundingSegment ? (0.35 * u * u + 0.65 * u) : u;
          const xMm = xStart + (xEnd - xStart) * xFrac;
          let sFloat = s;
          if (isStrActive && xPress > 0) {
            if (xMm < xNote) {
              const frac = xMm / Math.max(1, xNote);
              sFloat = s + pressStrDelta * frac;
            } else if (xMm <= xPress) {
              sFloat = s + pressStrDelta;
            } else {
              const frac = 1 - (xMm - xPress) / Math.max(1, bridgeX - xPress);
              sFloat = s + pressStrDelta * frac;
            }
          }
          if (isSoundingSegment && !isShadow && pluckFade > 0.01) {
            const vibFrac = (xMm - xPress) / Math.max(1, bridgeX - xPress);
            if (vibFrac > 0) {
              const env = Math.pow(Math.sin(Math.PI * vibFrac), 0.55);
              const standing = env * pluckFade * 0.16 * phaseSign * Math.sin(nowSec * 46 + s * 1.4);
              sFloat += standing;
            }
          }
          const yMm = getStringYMm(model, xMm, sFloat, nStr);
          const zMm = evalStringZ(xMm, yMm) - (isShadow ? 2.0 : 0);
          const pt = projectWorldPoint(camState, xMm, yMm, zMm);
          if (!pt.behind) pts.push(pt);
        }
        return pts;
      };

      const strokePts = (pts) => {
        if (pts.length < 2) return;
        ctx.beginPath();
        pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      };

      const midPt = projectWorldPoint(camState, bridgeX * 0.35, 0, 5);
      const baseMm = (isBass ? 0.90 : 0.64) - (s / Math.max(1, nStr - 1)) * 0.32;
      const baseThick = Math.max(1.1, Math.min(3.8, baseMm * (midPt.pxPerMm || 1.2)));
      const woundColor = model.id === 'acoustic' ? '#c29258' : '#a8a095';
      const plainColor = '#d4d8df';
      const idleColor = s < Math.ceil(nStr / 2) ? woundColor : plainColor;

      // Wyraźny cień struny na podstrunnicy
      const fullShadow = sampleStringSpan(0, bridgeX, 18, false, true);
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.lineWidth = baseThick + 1.0;
      strokePts(fullShadow);
      ctx.restore();

      if (isStrActive) {
        const midi = (openMidis[s] ?? 40) + activeFret;
        const roleSt = resolveFretboardRoleStyle(((midi % 12) + 12) % 12, roles);
        const isProStyle = (state.vizStyle === 'pro');
        const strAccent = isProStyle ? '#f5bd4b' : roleSt.fill;

        // Odcinek wytłumiony za palcem (0 .. xNote — dokładnie do aktywnej nuty)
        if (xNote > 2) {
          const mutedPts = sampleStringSpan(0, xNote, 12, false, false);
          ctx.save();
          ctx.strokeStyle = 'rgba(110, 102, 94, 0.42)';
          ctx.lineWidth = Math.max(0.9, baseThick * 0.80);
          strokePts(mutedPts);
          ctx.restore();
        }

        // Odcinek brzmiący i drgający przedłużony płynnie do samej nuty (xNote .. bridgeX)
        const soundPts = sampleStringSpan(xNote, bridgeX, 48, true, false, 1);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (isProStyle) {
          ctx.shadowColor = 'rgba(245, 185, 66, 0.55)';
          ctx.shadowBlur = 10;
          ctx.globalAlpha = 0.28;
          ctx.strokeStyle = '#f5b942';
          ctx.lineWidth = baseThick + 6.2;
          strokePts(soundPts);
          ctx.shadowBlur = 0;
        } else {
          ctx.shadowColor = strAccent;
          ctx.shadowBlur = 9;
          ctx.globalAlpha = 0.48;
          ctx.strokeStyle = strAccent;
          ctx.lineWidth = baseThick + 3.8;
          strokePts(soundPts);
          ctx.shadowBlur = 0;
        }

        if (pluckFade > 0.04) {
          const vibGhostA = sampleStringSpan(xNote, bridgeX, 48, true, false, 1.35);
          const vibGhostB = sampleStringSpan(xNote, bridgeX, 48, true, false, -1.35);
          ctx.globalAlpha = (isProStyle ? 0.32 : 0.34) * pluckFade;
          ctx.strokeStyle = isProStyle ? '#fde68a' : strAccent;
          ctx.lineWidth = Math.max(1.0, baseThick * 0.85);
          strokePts(vibGhostA);
          strokePts(vibGhostB);
        }

        ctx.globalAlpha = 0.96;
        ctx.strokeStyle = strAccent;
        ctx.lineWidth = baseThick + (isProStyle ? 2.1 : 1.6);
        strokePts(soundPts);

        ctx.globalAlpha = 0.96;
        ctx.strokeStyle = isProStyle ? '#fffef5' : '#ffffff';
        ctx.lineWidth = Math.max(1.1, baseThick * 0.65);
        strokePts(soundPts);
        ctx.restore();

        // Punkt docisku struny dokładnie na drucie progu f (lub siodełku 0) z jasnym blaskiem styku
        const yPress = getStringYMm(model, Math.min(nutEndX, xPress), s + pressStrDelta, nStr);
        const zWire = getFretboardSurfaceZ(model, Math.min(nutEndX, xPress), yPress, nStr) + (xPress > 0 ? 1.45 : 1.95);
        const pWireA = projectWorldPoint(camState, xPress, yPress - 2.8, zWire);
        const pWireB = projectWorldPoint(camState, xPress, yPress + 2.8, zWire);
        const pPress = projectWorldPoint(camState, xPress, yPress, zWire + 0.25);
        if (!pPress.behind && !pWireA.behind && !pWireB.behind) {
          ctx.save();
          if (isProStyle) {
            const pressLayout = computeSpotMarkerLayout(camState, model, { fret: activeFret, string: s, nStr, xMm: xPress, yMm: yPress, zMm: zWire });
            const flareR = Math.max(4.5, Math.min(14, baseThick * 4.2)) * (0.45 + 0.55 * pressLayout.angleScale);
            const flareGrad = ctx.createRadialGradient(pPress.x, pPress.y, 0.5, pPress.x, pPress.y, flareR);
            flareGrad.addColorStop(0, 'rgba(255, 254, 244, 0.95)');
            flareGrad.addColorStop(0.35, 'rgba(245, 195, 90, 0.55)');
            flareGrad.addColorStop(1, 'rgba(245, 185, 66, 0.0)');
            ctx.fillStyle = flareGrad;
            ctx.beginPath();
            ctx.arc(pPress.x, pPress.y, flareR, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.lineCap = 'round';
          ctx.shadowColor = strAccent;
          ctx.shadowBlur = 7;
          ctx.strokeStyle = isProStyle ? '#fff3cc' : strAccent;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(pWireA.x, pWireA.y);
          ctx.lineTo(pWireB.x, pWireB.y);
          ctx.stroke();

          ctx.shadowBlur = 0;
          ctx.fillStyle = '#fffef7';
          ctx.beginPath();
          ctx.arc(pPress.x, pPress.y, isProStyle ? 2.8 : 2.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else {
        const idlePts = sampleStringSpan(0, bridgeX, 18, false, false);
        const isWound = s < Math.ceil(nStr / 2);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = idleColor;
        ctx.lineWidth = baseThick;
        strokePts(idlePts);
        if (isWound && baseThick >= 1.5) {
          ctx.setLineDash([2.2, 1.6]);
          ctx.strokeStyle = 'rgba(255, 248, 236, 0.24)';
          ctx.lineWidth = Math.max(1.0, baseThick * 0.72);
          strokePts(idlePts);
          ctx.setLineDash([]);
        }
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.54)';
        ctx.lineWidth = Math.max(0.75, baseThick * 0.34);
        strokePts(idlePts);
        ctx.restore();
      }
    }

    // ---------------------------------------------------------
    // 5. WARSTWA 3: SPOKOJNA ZAPOWIEDŹ (PRZERYWANA, BEZ POŚWIATY) ORAZ AKTYWNE NUTY (2 STYLE)
    // ---------------------------------------------------------
    const isProStyle = (state.vizStyle === 'pro');

    const computeUpcomingApproach = () => {
      if (!state.isPlaying || !activeEv || !nextEv1) return 0.35;
      const deltaBeats = nextEv1.timeBeats >= activeEv.timeBeats
        ? Math.max(0.25, nextEv1.timeBeats - activeEv.timeBeats)
        : Math.max(0.25, seq.totalBeats - activeEv.timeBeats);
      const remBeats = nextEv1.timeBeats >= state.playheadBeats
        ? (nextEv1.timeBeats - state.playheadBeats)
        : Math.max(0, seq.totalBeats - state.playheadBeats + nextEv1.timeBeats);
      return Math.max(0, Math.min(1, 1 - remBeats / Math.max(0.25, deltaBeats)));
    };
    const nextApproach = computeUpcomingApproach();

    if (!isProStyle) {
      const projectNotePt = (nn) => {
        const isOpen = (nn.fret === 0);
        const xMm = isOpen ? -3.8 : fretToMm(nn.fret - 0.48);
        const yMm = getStringYMm(model, Math.max(0, xMm), nn.string, nStr);
        const zMm = isOpen
          ? getStringRestZ(model, 0, yMm, nStr) + 1.5
          : getFretboardSurfaceZ(model, xMm, yMm, nStr) + 1.95;
        return projectWorldPoint(camState, xMm, yMm, zMm);
      };
      if (state.showUpcoming && nextEv1 && Array.isArray(nextEv1.notes) && nextEv1.notes.length > 0) {
        const next1Pts = nextEv1.notes.slice().sort((a, b) => a.string - b.string).map(projectNotePt).filter(p => !p.behind);
        if (next1Pts.length >= 2) {
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.54)';
          ctx.lineWidth = 2.0;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          next1Pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
          ctx.restore();
        }
        if (activeEv && Array.isArray(activeEv.notes) && activeEv.notes.length > 0 && next1Pts.length > 0) {
          const actLast = activeEv.notes[activeEv.notes.length - 1];
          const pA = projectNotePt(actLast);
          const pB = next1Pts[0];
          if (!pA.behind && !pB.behind) {
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
            ctx.lineWidth = 1.8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(pA.x, pA.y);
            ctx.lineTo(pB.x, pB.y);
            ctx.stroke();
            ctx.restore();
          }
        }
        if (nextEv2 && Array.isArray(nextEv2.notes) && nextEv2.notes.length > 0 && next1Pts.length > 0) {
          const pN1 = next1Pts[next1Pts.length - 1];
          const pN2 = projectNotePt(nextEv2.notes[0]);
          if (!pN2.behind) {
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(pN1.x, pN1.y);
            ctx.lineTo(pN2.x, pN2.y);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
      if (activeEv && Array.isArray(activeEv.notes) && activeEv.notes.length >= 2) {
        const actPts = activeEv.notes.slice().sort((a, b) => a.string - b.string).map(projectNotePt).filter(p => !p.behind);
        if (actPts.length >= 2) {
          ctx.save();
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = 'rgba(243, 146, 55, 0.68)';
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          actPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    if (state.showUpcoming) {
      if (nextEv2 && Array.isArray(nextEv2.notes)) {
        nextEv2.notes.forEach((nn) => {
          const key = `${nn.string}:${nn.fret}`;
          if (activeCellMap.has(key) || nextCellMap.has(key)) return;
          const isOpen = (nn.fret === 0);
          const xMm = isOpen ? -4.5 : fretToMm(nn.fret - 0.48);
          const yMm = getStringYMm(model, Math.max(0, xMm), nn.string, nStr);
          const zMm = isOpen
            ? getStringRestZ(model, 0, yMm, nStr) + 1.4
            : getFretboardSurfaceZ(model, xMm, yMm, nStr) + 1.85;
          const m = computeSpotMarkerLayout(camState, model, { fret: nn.fret, string: nn.string, nStr, xMm, yMm, zMm, nextApproach });
          const pt = m.c;
          if (pt.behind) return;

          const midi = (openMidis[nn.string] ?? 40) + nn.fret;
          const labelTxt = isProStyle ? String(nn.fret) : midiToNoteNameOnly(midi, accMode);
          const r2 = m.next2R;
          const dash2 = r2 >= 6.5 ? [4, 3] : [2.4, 2];
          const strokeW2 = Math.max(0.9, Math.min(1.5, r2 * 0.20));

          ctx.save();
          ctx.shadowBlur = 0;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r2, 0, Math.PI * 2);
          ctx.fillStyle = isProStyle ? 'rgba(18, 12, 8, 0.82)' : 'rgba(12, 20, 30, 0.84)';
          ctx.fill();
          if (r2 >= 6.5) ctx.setLineDash([4, 3]);
          else ctx.setLineDash(dash2);
          ctx.lineWidth = strokeW2;
          ctx.strokeStyle = isProStyle ? 'rgba(245, 198, 114, 0.56)' : 'rgba(56, 189, 248, 0.56)';
          ctx.stroke();
          ctx.setLineDash([]);

          if (r2 >= 4.2) {
            ctx.fillStyle = isProStyle ? 'rgba(255, 243, 204, 0.74)' : '#bae6fd';
            ctx.font = `800 ${Math.max(6, Math.floor(r2 * (labelTxt.length >= 2 ? 0.88 : 1.06)))}px Inter, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(labelTxt, pt.x, pt.y + 0.4);
          }
          ctx.restore();
        });
      }

      if (nextEv1 && Array.isArray(nextEv1.notes)) {
        nextEv1.notes.forEach((nn) => {
          const key = `${nn.string}:${nn.fret}`;
          if (activeCellMap.has(key)) return;
          const isOpen = (nn.fret === 0);
          const xMm = isOpen ? -4.5 : fretToMm(nn.fret - 0.48);
          const yMm = getStringYMm(model, Math.max(0, xMm), nn.string, nStr);
          const zMm = isOpen
            ? getStringRestZ(model, 0, yMm, nStr) + 1.45
            : getFretboardSurfaceZ(model, xMm, yMm, nStr) + 1.85;
          const m = computeSpotMarkerLayout(camState, model, { fret: nn.fret, string: nn.string, nStr, xMm, yMm, zMm, nextApproach });
          const pt = m.c;
          if (pt.behind) return;

          const midi = (openMidis[nn.string] ?? 40) + nn.fret;
          const labelTxt = isProStyle ? String(nn.fret) : midiToNoteNameOnly(midi, accMode);
          const rNext = m.next1R;
          const strokeWNext = Math.max(1.0, Math.min(2.0, rNext * 0.22));
          const approachGap = Math.max(1.5, rNext * 0.28);

          ctx.save();
          ctx.shadowBlur = 0;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, rNext, 0, Math.PI * 2);
          ctx.fillStyle = isProStyle ? 'rgba(18, 12, 8, 0.92)' : 'rgba(12, 20, 30, 0.92)';
          ctx.fill();
          if (rNext >= 6.5) ctx.setLineDash([4, 3]);
          else ctx.setLineDash([2.4, 2]);
          ctx.lineWidth = strokeWNext;
          ctx.strokeStyle = isProStyle ? '#f5c672' : '#38bdf8';
          ctx.stroke();
          ctx.setLineDash([]);

          if (nextApproach > 0.02) {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, rNext + approachGap, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * nextApproach);
            ctx.strokeStyle = isProStyle ? 'rgba(253, 230, 138, 0.88)' : 'rgba(125, 211, 252, 0.88)';
            ctx.lineWidth = Math.max(0.9, Math.min(1.75, rNext * 0.19));
            ctx.lineCap = 'round';
            ctx.stroke();
          }

          if (rNext >= 4.2) {
            ctx.fillStyle = isProStyle ? '#fff3cc' : '#bae6fd';
            ctx.font = `800 ${Math.max(6, Math.floor(rNext * (labelTxt.length >= 2 ? 0.88 : 1.08)))}px Inter, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(labelTxt, pt.x, pt.y + 0.4);
          }
          ctx.restore();
        });
      }
    }

    if (activeEv && activeEv.notes.length > 0) {
      activeEv.notes.forEach((cn) => {
        const midi = (openMidis[cn.string] ?? 40) + cn.fret;
        const pc = ((midi % 12) + 12) % 12;
        const roleSt = resolveFretboardRoleStyle(pc, roles);

        const isOpen = (cn.fret === 0);
        const destX = isOpen ? -3.8 : fretToMm(cn.fret - 0.48);
        const bendDelta = cn.bend > 0 ? Math.min(0.65, cn.bend * 0.32) * (cn.string < nStr / 2 ? -1 : 1) : 0;
        const vibDelta = cn.vibrato ? (vibWave * 0.28) : 0;
        const destS = cn.string + bendDelta + vibDelta;
        const destY = getStringYMm(model, Math.max(0, destX), destS, nStr);
        const destZ = isOpen
          ? getStringRestZ(model, 0, destY, nStr) + 1.5
          : getFretboardSurfaceZ(model, destX, destY, nStr) + 1.85;
        const m = computeSpotMarkerLayout(camState, model, { fret: cn.fret, string: cn.string, nStr, xMm: destX, yMm: destY, zMm: destZ, nextApproach });
        const pt = m.c;
        if (pt.behind) return;

        const solidR = m.solidR;
        const strokeW = Math.max(1.0, Math.min(isOpen ? 2.2 : 2.0, solidR * 0.22));
        const sharedGap = Math.max(1.5, solidR * 0.28);
        const approachGap = Math.max(2.8, solidR * 0.48);

        if (timeSinceHit < 0.26) {
          const rt = timeSinceHit / 0.26;
          const rippleR = solidR + rt * Math.max(3, solidR * 0.65);
          ctx.save();
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, rippleR, 0, Math.PI * 2);
          ctx.strokeStyle = isProStyle ? '#f5b942' : roleSt.fill;
          ctx.globalAlpha = (1 - rt) * 0.55;
          ctx.lineWidth = Math.max(0.9, Math.min(1.8, solidR * 0.20)) * (1 - rt * 0.5);
          ctx.stroke();
          ctx.restore();
        }

        if (state.showUpcoming && nextCellMap.has(`${cn.string}:${cn.fret}`)) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, solidR + sharedGap, 0, Math.PI * 2);
          if (solidR >= 6.5) ctx.setLineDash([4, 3]);
          else ctx.setLineDash([2.4, 2]);
          ctx.strokeStyle = isProStyle ? '#f5c672' : '#38bdf8';
          ctx.lineWidth = Math.max(1.0, Math.min(2.0, solidR * 0.22));
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.setLineDash([]);
          if (nextApproach > 0.02) {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, solidR + approachGap, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * nextApproach);
            ctx.strokeStyle = isProStyle ? 'rgba(253, 230, 138, 0.82)' : 'rgba(125, 211, 252, 0.78)';
            ctx.lineWidth = Math.max(0.85, Math.min(1.5, solidR * 0.16));
            ctx.stroke();
          }
          ctx.restore();
        }

        // Pełny, czytelny gradientowy dysk spójny dla obu stylów (2: Progi oraz 1: Nuty)
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
        ctx.shadowBlur = Math.max(2, Math.min(6, solidR * 0.6));
        ctx.shadowOffsetY = Math.max(0.5, Math.min(1.5, solidR * 0.15));
        const ballGrad = ctx.createLinearGradient(pt.x, pt.y - solidR, pt.x, pt.y + solidR);
        if (isProStyle) {
          ballGrad.addColorStop(0, '#fbd36b');
          ballGrad.addColorStop(1, '#d4881c');
        } else {
          ballGrad.addColorStop(0, roleSt.fillTop || roleSt.fill);
          ballGrad.addColorStop(1, roleSt.fillBottom || roleSt.fill);
        }
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, solidR, 0, Math.PI * 2);
        ctx.fillStyle = ballGrad;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        ctx.lineWidth = strokeW;
        ctx.strokeStyle = isProStyle ? '#fff3cc' : (roleSt.stroke || '#fff7ed');
        ctx.stroke();

        if (solidR >= 4.2) {
          const labelTxt = isProStyle ? String(cn.fret) : midiToNoteNameOnly(midi, accMode);
          const fontPx = Math.max(6, Math.floor(solidR * (labelTxt.length >= 2 ? 0.88 : 1.08)));
          ctx.fillStyle = isProStyle ? '#1a1006' : (roleSt.text || '#ffffff');
          ctx.font = `900 ${fontPx}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(labelTxt, pt.x, pt.y + 0.4);
        }
        ctx.restore();
      });
    }

    // Czysta, gładka szklana sfera 3D z cieniem na gryfie, refrakcją i kaustyką
    if (state.showLeadBall && events.length > 0) {
      const orb = computeLeadBallState({
        events,
        activeEventIdx: state.activeEventIdx,
        prevEventIdx: state.prevEventIdx,
        playheadBeats: state.playheadBeats,
        totalBeats: seq.totalBeats,
        isPlaying: state.isPlaying,
        loopEnabled: state.loopEnabled,
        timeSinceHit,
        model,
        nStr,
        vibWave
      });
      if (orb) {
        const orbLayout = computeSpotMarkerLayout(camState, model, {
          fret: orb.fret,
          string: orb.string,
          nStr,
          xMm: orb.xMm,
          yMm: orb.yMm,
          zMm: orb.zMm
        });
        const pt = orbLayout.c;
        if (!pt.behind) {
          const rBase = orbLayout.leadBallR * (1 + orb.hitPulse * 0.12);
          const heightScale = 1 + Math.min(0.28, orb.jumpHeightMm * 0.0085);
          const r = rBase * heightScale;
          const ba = model?.colors?.boardA || [0.1, 0.1, 0.1];
          const isLightBoard = (ba[0] * 0.299 + ba[1] * 0.587 + ba[2] * 0.114) > 0.32;
          const accentRgb = isLightBoard ? '2, 132, 199' : '56, 189, 248';
          const rimDarkRgba = isLightBoard ? 'rgba(6, 22, 42, 0.90)' : 'rgba(6, 16, 32, 0.78)';

          // A. Miękki, wielowarstwowy cień rzutowany 3D na powierzchni podstrunnicy pod unoszącą się kulką
          const shadowRadMm = Math.max(2.9, 6.2 - orb.jumpHeightMm * 0.06);
          const shadowAlpha = (isLightBoard ? 0.58 : 0.48) / (1 + orb.jumpHeightMm * 0.042);
          const shadowCenterZ = getFretboardSurfaceZ(model, Math.max(0, orb.xMm), orb.yMm, nStr) + 0.35;
          const shadowCenterPt = projectWorldPoint(camState, orb.xMm, orb.yMm, shadowCenterZ);
          const shadowPts = [];
          for (let k = 0; k < 18; k++) {
            const ang = (k / 18) * Math.PI * 2;
            const sx = orb.xMm + Math.cos(ang) * shadowRadMm;
            const sy = orb.yMm + Math.sin(ang) * shadowRadMm;
            const sz = getFretboardSurfaceZ(model, Math.max(0, sx), sy, nStr) + 0.35;
            const sp = projectWorldPoint(camState, sx, sy, sz);
            if (!sp.behind) shadowPts.push(sp);
          }
          if (shadowPts.length >= 6 && !shadowCenterPt.behind) {
            ctx.save();
            ctx.beginPath();
            shadowPts.forEach((sp, idx) => (idx === 0 ? ctx.moveTo(sp.x, sp.y) : ctx.lineTo(sp.x, sp.y)));
            ctx.closePath();
            const shRadPx = Math.max(4, shadowPts.reduce((mx, sp) => Math.max(mx, Math.hypot(sp.x - shadowCenterPt.x, sp.y - shadowCenterPt.y)), 4));
            const shGrad = ctx.createRadialGradient(shadowCenterPt.x, shadowCenterPt.y, 0, shadowCenterPt.x, shadowCenterPt.y, shRadPx);
            shGrad.addColorStop(0.0, `rgba(0, 0, 0, ${shadowAlpha.toFixed(3)})`);
            shGrad.addColorStop(0.55, `rgba(0, 0, 0, ${(shadowAlpha * 0.45).toFixed(3)})`);
            shGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = shGrad;
            ctx.fill();
            ctx.restore();
          }

          // B. Pierścień lądowania 3D na płaszczyźnie podstrunnicy
          if (!orb.moving && orb.hitPulse > 0.05) {
            const ringRadMm = 4.2 + (1 - orb.hitPulse) * 8.8;
            const ringPts = [];
            for (let k = 0; k < 20; k++) {
              const ang = (k / 20) * Math.PI * 2;
              const rx = orb.xMm + Math.cos(ang) * ringRadMm;
              const ry = orb.yMm + Math.sin(ang) * ringRadMm;
              const rz = getFretboardSurfaceZ(model, Math.max(0, rx), ry, nStr) + 0.55;
              const rp = projectWorldPoint(camState, rx, ry, rz);
              if (!rp.behind) ringPts.push(rp);
            }
            if (ringPts.length >= 8) {
              ctx.save();
              ctx.beginPath();
              ringPts.forEach((rp, idx) => (idx === 0 ? ctx.moveTo(rp.x, rp.y) : ctx.lineTo(rp.x, rp.y)));
              ctx.closePath();
              ctx.strokeStyle = `rgba(6, 22, 42, ${(orb.hitPulse * (isLightBoard ? 0.46 : 0.28)).toFixed(3)})`;
              ctx.lineWidth = Math.max(2.2, rBase * 0.26);
              ctx.stroke();
              ctx.strokeStyle = `rgba(${accentRgb}, ${(orb.hitPulse * 0.85).toFixed(3)})`;
              ctx.lineWidth = Math.max(1.2, rBase * 0.15);
              ctx.stroke();
              ctx.restore();
            }
          }

          // C. Kontrastowy 3D łuk skoku lub ślad przebiegu (widoczny też na białym klonie)
          const arcSource = (orb.moving && orb.jumpArcPts && orb.jumpArcPts.length >= 2)
            ? orb.jumpArcPts
            : orb.trailPts;
          if (arcSource && arcSource.length >= 2) {
            const projTrail = arcSource
              .map(tp => projectWorldPoint(camState, tp.xMm, tp.yMm, tp.zMm))
              .filter(p => !p.behind);
            if (projTrail.length >= 2) {
              ctx.save();
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.setLineDash(orb.moving ? [5, 3] : []);
              const trailW = Math.max(1.6, r * 0.18);
              const segCount = projTrail.length - 1;
              for (let i = 0; i < segCount; i++) {
                const frac = segCount <= 1 ? 1 : i / (segCount - 1);
                const haloA = (0.14 + frac * 0.34) * (isLightBoard ? 1.15 : 0.72);
                const coreA = 0.24 + frac * 0.62;
                ctx.strokeStyle = `rgba(6, 16, 32, ${haloA.toFixed(3)})`;
                ctx.lineWidth = trailW * (1.45 + 0.35 * frac);
                ctx.beginPath();
                ctx.moveTo(projTrail[i].x, projTrail[i].y);
                ctx.lineTo(projTrail[i + 1].x, projTrail[i + 1].y);
                ctx.stroke();
                ctx.strokeStyle = `rgba(${accentRgb}, ${coreA.toFixed(3)})`;
                ctx.lineWidth = trailW * (0.72 + 0.32 * frac);
                ctx.beginPath();
                ctx.moveTo(projTrail[i].x, projTrail[i].y);
                ctx.lineTo(projTrail[i + 1].x, projTrail[i + 1].y);
                ctx.stroke();
              }
              ctx.restore();
            }
          }

          // D. Czysta, gładka szklana sfera 3D (bez kresek w środku — progi, struna i nuta w 100% czytelne)
          const sx = 1 + (orb.squash || 0) * 0.42;
          const sy = 1 - (orb.squash || 0) * 0.36;

          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.scale(sx, sy);

          // Krystaliczny Fresnel: całkowicie przejrzysty środek (0..62%), zagęszczone szkło przy krawędzi
          const glassGrad = ctx.createRadialGradient(-r * 0.24, -r * 0.26, r * 0.08, 0, 0, r);
          if (isLightBoard) {
            glassGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
            glassGrad.addColorStop(0.62, 'rgba(14, 165, 233, 0.035)');
            glassGrad.addColorStop(0.84, 'rgba(3, 105, 161, 0.34)');
            glassGrad.addColorStop(1.0, 'rgba(12, 74, 110, 0.68)');
          } else {
            glassGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
            glassGrad.addColorStop(0.62, 'rgba(56, 189, 248, 0.04)');
            glassGrad.addColorStop(0.86, 'rgba(14, 165, 233, 0.26)');
            glassGrad.addColorStop(1.0, 'rgba(186, 230, 253, 0.48)');
          }
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fillStyle = glassGrad;
          ctx.fill();

          // Wewnętrzna kaustyka szkła (subtelny półksiężyc światła skupionego na dolnej prawej krawędzi)
          ctx.save();
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
          ctx.clip();
          const causticGrad = ctx.createRadialGradient(r * 0.34, r * 0.42, r * 0.04, r * 0.34, r * 0.42, r * 0.62);
          causticGrad.addColorStop(0.0, isLightBoard ? 'rgba(224, 242, 254, 0.42)' : 'rgba(224, 242, 254, 0.34)');
          causticGrad.addColorStop(0.45, isLightBoard ? 'rgba(56, 189, 248, 0.16)' : 'rgba(56, 189, 248, 0.12)');
          causticGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = causticGrad;
          ctx.fillRect(-r, -r, r * 2, r * 2);
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.80, Math.PI * 0.12, Math.PI * 0.44);
          ctx.strokeStyle = isLightBoard ? 'rgba(224, 242, 254, 0.68)' : 'rgba(224, 242, 254, 0.56)';
          ctx.lineWidth = Math.max(1.0, r * 0.10);
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.restore();

          // Gładki obrys refrakcji krawędzi (czytelny na jasnym klonie i ciemnym hebanie)
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.strokeStyle = isLightBoard ? 'rgba(6, 20, 38, 0.72)' : 'rgba(6, 20, 38, 0.55)';
          ctx.lineWidth = Math.max(1.3, Math.min(2.2, r * 0.145));
          ctx.stroke();

          ctx.strokeStyle = isLightBoard ? 'rgba(186, 230, 253, 0.78)' : 'rgba(224, 242, 254, 0.82)';
          ctx.lineWidth = Math.max(0.85, Math.min(1.4, r * 0.085));
          ctx.stroke();

          // Zakrzywiony łuk odblasku na szkle + ostry punkt świetlny w lewej górnej ćwiartce
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.72, -Math.PI * 0.86, -Math.PI * 0.44);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.lineWidth = Math.max(1.0, Math.min(2.0, r * 0.11));
          ctx.lineCap = 'round';
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(-r * 0.34, -r * 0.38, Math.max(1.0, r * 0.095), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
          ctx.fill();

          ctx.restore();
        }
      }
    }

    // ---------------------------------------------------------
    // 6. NUMERY PROGÓW WZDŁUŻ GÓRNEJ KRAWĘDZI PODSTRUNNICY
    // ---------------------------------------------------------
    const activeFretsSet = new Set((activeEv?.notes || []).map(n => n.fret));
    for (let f = 1; f <= 24; f++) {
      const midX = fretToMm(f - 0.5);
      const numPt = projectWorldPoint(camState, midX, -getNeckHalfW(model, midX, nStr) - 13.5, 2.0);
      if (!numPt.behind && numPt.x > 16 && numPt.x < w - 16 && numPt.y > tabBottom + 10 && numPt.y < h - 10) {
        const isLit = activeFretsSet.has(f);
        const fSize = Math.max(11, Math.round((isLit ? 6.4 : 4.6) * numPt.pxPerMm));
        ctx.save();
        ctx.font = `${isLit ? 800 : 700} ${fSize}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = isLit ? (isProStyle ? '#f5c56b' : '#f39237') : '#c2b7a8';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (state.backdropId !== 'plain') {
          ctx.strokeStyle = 'rgba(8, 6, 5, 0.82)';
          ctx.lineWidth = Math.max(3, fSize * 0.24);
          ctx.lineJoin = 'round';
          ctx.strokeText(String(f), numPt.x, numPt.y);
        }
        ctx.fillText(String(f), numPt.x, numPt.y);
        ctx.restore();
      }
    }

    // ---------------------------------------------------------
    // 7. GÓRNY PASEK PRZEWIJANEJ TABULATURY NA WIERZCHU SCENY
    // ---------------------------------------------------------
    drawTabOverlay();

    ctx.restore();
  }

  function tick(nowMs) {
    if (state.destroyed) return;
    if (state.lastFrameMs <= 0) state.lastFrameMs = nowMs;
    const dtSec = Math.min(0.06, Math.max(0.008, (nowMs - state.lastFrameMs) / 1000));
    trackFrameTime(nowMs - state.lastFrameMs);
    state.lastFrameMs = nowMs;

    const seq = getActiveSequenceForModel();
    if (state.isPlaying && seq && seq.events.length > 0) {
      if (state.useStudioAudio) {
        const snap = backingPlayer.getSnapshot();
        if (!snap.isPlaying && !state.loopEnabled) {
          state.isPlaying = false;
          updateToolbarLabels();
        } else {
          state.playheadBeats = backingPlayer.getCurrentPositionQ();
          for (let i = 0; i < seq.events.length; i++) {
            const ev = seq.events[i];
            const nextT = (i + 1 < seq.events.length) ? seq.events[i + 1].timeBeats : seq.totalBeats;
            if (state.playheadBeats >= ev.timeBeats && state.playheadBeats < nextT) {
              if (state.triggeredEventIdx !== i) {
                state.prevEventIdx = state.activeEventIdx >= 0 ? state.activeEventIdx : Math.max(0, i - 1);
                state.activeEventIdx = i;
                state.triggeredEventIdx = i;
                state.hitTimeSec = nowMs / 1000;
                updateEventReadout(ev);
              }
              break;
            }
          }
        }
      } else {
        const effBpm = Math.max(6, seq.bpm * (state.speedPct / 100));
        const beatsPerSec = effBpm / 60;
        state.playheadBeats += dtSec * beatsPerSec;

        if (state.playheadBeats >= seq.totalBeats) {
          if (state.loopEnabled) {
            state.playheadBeats = state.playheadBeats % Math.max(0.5, seq.totalBeats);
            state.triggeredEventIdx = -1;
          } else {
            state.playheadBeats = seq.totalBeats;
            state.isPlaying = false;
            updateToolbarLabels();
          }
        }

        for (let i = 0; i < seq.events.length; i++) {
          const ev = seq.events[i];
          const nextT = (i + 1 < seq.events.length) ? seq.events[i + 1].timeBeats : seq.totalBeats;
          if (state.playheadBeats >= ev.timeBeats && state.playheadBeats < nextT) {
            if (state.triggeredEventIdx !== i) {
              state.prevEventIdx = state.activeEventIdx >= 0 ? state.activeEventIdx : Math.max(0, i - 1);
              state.activeEventIdx = i;
              state.triggeredEventIdx = i;
              state.hitTimeSec = nowMs / 1000;
              triggerEventAudio(ev);
            }
            break;
          }
        }
      }
    }

    drawScene(nowMs, dtSec);
    state.rafId = requestAnimationFrame(tick);
  }

  const closeSourcePopover = () => {
    if (sourcePopover) sourcePopover.style.display = 'none';
  };
  const onSourceTriggerClick = (e) => {
    e.stopPropagation();
    if (!sourcePopover) return;
    const willOpen = sourcePopover.style.display !== 'block';
    sourcePopover.style.display = willOpen ? 'block' : 'none';
    if (willOpen) rebuildSourceOptions(state.sourceId);
  };
  const onSourcePopoverClick = (e) => {
    e.stopPropagation();
    const grpBtn = e.target?.closest?.('[data-viz-src-grp]');
    if (grpBtn) {
      const key = grpBtn.getAttribute('data-viz-src-grp');
      if (!vizUiState.openSourceGroups || typeof vizUiState.openSourceGroups !== 'object') {
        vizUiState.openSourceGroups = { current: true };
      }
      const listEl = sourcePopover?.querySelector?.(`[data-viz-src-list="${key}"]`);
      const nextOpen = listEl ? listEl.style.display === 'none' : !vizUiState.openSourceGroups[key];
      vizUiState.openSourceGroups[key] = nextOpen;
      if (listEl) listEl.style.display = nextOpen ? 'flex' : 'none';
      const arrowSpan = grpBtn.querySelector?.('span:last-child');
      if (arrowSpan) arrowSpan.textContent = nextOpen ? '▾' : '▸';
      return;
    }
    const itemBtn = e.target?.closest?.('[data-viz-src-val]');
    if (itemBtn) {
      const val = itemBtn.getAttribute('data-viz-src-val');
      closeSourcePopover();
      if (val) {
        sourceSelect.value = val;
        loadSource(val);
      }
    }
  };
  const onDocClickCloseSource = (e) => {
    if (sourcePopover && sourcePopover.style.display === 'block') {
      if (sourcePicker && typeof sourcePicker.contains === 'function' && sourcePicker.contains(e.target)) return;
      closeSourcePopover();
    }
  };
  const onSourceChange = () => loadSource(sourceSelect.value);
  const onRefreshClick = () => loadSource(state.sourceId);
  const centerOnActiveEvent = () => {
    const effSeq = getActiveSequenceForModel();
    if (!effSeq || effSeq.events.length === 0) return;
    const ev = effSeq.events[Math.max(0, state.activeEventIdx)] || effSeq.events[0];
    const cf = computeCenterFretForEvents([ev]);
    state.targetCenterMm = fretToPhysicalMm(Math.max(0.5, cf - 0.5), getGuitarModel(state.modelId).scaleLenMm);
  };
  const onModelChange = () => {
    state.modelId = GUITAR_MODELS[modelSelect.value] ? modelSelect.value : 'superstrat';
    state.manualModelChosen = true;
    vizUiState.modelId = state.modelId;
    vizUiState.manualModelChosen = true;
    saveVizUiState();
    if (state.autoCenterCam) centerOnActiveEvent();
    else state.targetCenterMm = clampPanMm(state.targetCenterMm, getGuitarModel(state.modelId).scaleLenMm);
    updateToolbarLabels();
  };
  const onTrackChange = () => {
    const srcSong = state.loadedStudioSong || hostApi?.getStudioSongSnapshot?.()?.song;
    const idx = parseInt(trackSelect.value, 10) || 0;
    const parsed = srcSong ? buildEventsFromStudioTrack(srcSong, idx) : null;
    if (parsed) {
      const wasPlaying = state.isPlaying && state.useStudioAudio;
      const curQ = wasPlaying ? backingPlayer.getCurrentPositionQ() : state.playheadBeats;
      state.studioTrackIdx = idx;
      applySequence(parsed);
      if (state.loadedStudioSong) {
        syncBackingMixSong({ preservePlayback: wasPlaying, seekQ: curQ });
      }
      if (wasPlaying) {
        state.isPlaying = true;
        state.playheadBeats = curQ;
        state.triggeredEventIdx = -1;
        updateToolbarLabels();
      }
    }
  };
  const onMixModeClick = () => {
    const others = getBackingTrackEntries();
    const anyActive = others.some(e => !e.muted);
    if (anyActive) {
      state.studioBackingMode = 'solo';
    } else {
      state.studioBackingMode = 'band';
      state.studioMutedTracks = {};
    }
    vizUiState.studioBackingMode = state.studioBackingMode;
    saveVizUiState();
    if (state.loadedStudioSong) {
      const wasPlaying = state.isPlaying && state.useStudioAudio;
      const curQ = wasPlaying ? backingPlayer.getCurrentPositionQ() : state.playheadBeats;
      syncBackingMixSong({ preservePlayback: wasPlaying, seekQ: curQ });
    }
    updateToolbarLabels();
  };
  const onTracksHudClick = (e) => {
    const toggleAllBtn = e.target.closest ? e.target.closest('[data-viz-tracks-toggle="all"]') : null;
    if (toggleAllBtn) {
      onMixModeClick();
      return;
    }
    const muteBtn = e.target.closest ? e.target.closest('[data-viz-mute-track]') : null;
    if (!muteBtn || !state.loadedStudioSong) return;
    const tIdx = parseInt(muteBtn.getAttribute('data-viz-mute-track'), 10);
    if (!Number.isFinite(tIdx) || tIdx === state.studioTrackIdx) return;

    if (state.studioBackingMode === 'solo') {
      state.studioBackingMode = 'band';
      const nextMuted = {};
      state.loadedStudioSong.tracks.forEach((tr, idx) => {
        if (tr && idx !== state.studioTrackIdx && idx !== tIdx) nextMuted[idx] = true;
      });
      state.studioMutedTracks = nextMuted;
    } else {
      state.studioMutedTracks[tIdx] = !state.studioMutedTracks[tIdx];
      const others = state.loadedStudioSong.tracks
        .map((tr, idx) => (tr && idx !== state.studioTrackIdx ? idx : -1))
        .filter(idx => idx >= 0);
      if (others.length > 0 && others.every(idx => Boolean(state.studioMutedTracks[idx]))) {
        state.studioBackingMode = 'solo';
        state.studioMutedTracks = {};
      }
    }
    vizUiState.studioBackingMode = state.studioBackingMode;
    saveVizUiState();
    const wasPlaying = state.isPlaying && state.useStudioAudio;
    const curQ = wasPlaying ? backingPlayer.getCurrentPositionQ() : state.playheadBeats;
    syncBackingMixSong({ preservePlayback: wasPlaying, seekQ: curQ });
    updateToolbarLabels();
  };
  const onSpeedInput = () => {
    state.speedPct = Math.max(10, Math.min(200, parseInt(speedSlider.value, 10) || 100));
    vizUiState.speedPct = state.speedPct;
    if (state.useStudioAudio) backingPlayer.setSpeedPercent(state.speedPct);
    updateToolbarLabels();
  };
  const onZoomInput = () => {
    const parsed = parseInt(zoomSlider.value, 10);
    state.guitarZoom = Number.isFinite(parsed) ? Math.max(0.55, Math.min(1.65, parsed / 100)) : 1.0;
    vizUiState.guitarZoom = state.guitarZoom;
    updateToolbarLabels();
  };
  const onTiltInput = () => {
    state.viewAngleDeg = clampViewAngle(parseInt(tiltSlider.value, 10));
    vizUiState.viewAngleDeg = state.viewAngleDeg;
    updateToolbarLabels();
  };
  const onBackdropChange = () => {
    state.backdropId = resolveBackdropId(backdropSelect.value);
    vizUiState.backdropId = state.backdropId;
    saveVizUiState();
  };
  const enableAutoCenterCam = () => {
    state.autoCenterCam = true;
    state.panGlide = false;
    vizUiState.autoCenterCam = true;
    centerOnActiveEvent();
    updateToolbarLabels();
  };
  const onCanvasWheel = (e) => {
    e.preventDefault();
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      if (!lastCamState || e.deltaX === 0) return;
      const rect = canvas.getBoundingClientRect();
      const cssPerClient = rect.width > 0 ? (canvas.clientWidth || rect.width) / rect.width : 1;
      const unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? (canvas.clientWidth || 400) : 1);
      const dx = -e.deltaX * unit * cssPerClient;
      if (!state.isPanning && !state.panGlide) {
        state.targetCenterMm = state.camCenterMm;
      }
      state.panGlide = true;
      if (state.autoCenterCam) {
        state.autoCenterCam = false;
        vizUiState.autoCenterCam = false;
        updateToolbarLabels();
      }
      state.targetCenterMm = clampPanMm(
        state.targetCenterMm + panFromDrag(lastCamState, dx),
        getGuitarModel(state.modelId).scaleLenMm
      );
      return;
    }
    if (e.deltaY === 0) return;
    const delta = e.deltaY < 0 ? 0.07 : -0.07;
    state.guitarZoom = Math.max(0.55, Math.min(1.65, Math.round((state.guitarZoom + delta) * 100) / 100));
    vizUiState.guitarZoom = state.guitarZoom;
    updateToolbarLabels();
  };
  // Przesuwanie i pochylenie: przytrzymany scroll góra/dół zmienia kąt kamery,
  // lewo/prawo przesuwa wzdłuż gryfu. Krótki klik scrolla przełącza śledzenie ze Stałego na Auto.
  let panDrag = null;
  const onPanDown = (e) => {
    if (e.button !== 1 || panDrag) return;
    e.preventDefault();
    panDrag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      mode: null
    };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  };
  const onPanMove = (e) => {
    if (!panDrag || e.pointerId !== panDrag.id) return;
    if (!(e.buttons & 4)) return onPanEnd(e); // środkowy puszczony, gdy inny przycisk nadal wciśnięty
    if (!panDrag.moved) {
      const totalDx = e.clientX - panDrag.startX;
      const totalDy = e.clientY - panDrag.startY;
      if (Math.hypot(totalDx, totalDy) < 4) return;
      panDrag.moved = true;
      const adx = Math.abs(totalDx);
      const ady = Math.abs(totalDy);
      panDrag.mode = ady > adx * 1.25 ? 'tilt' : (adx > ady * 1.25 ? 'pan' : 'both');
      canvas.style.cursor = panDrag.mode === 'tilt' ? 'ns-resize' : (panDrag.mode === 'pan' ? 'ew-resize' : 'grabbing');
    }
    const rect = canvas.getBoundingClientRect();
    const cssPerClient = rect.width > 0 ? (canvas.clientWidth || rect.width) / rect.width : 1; // body.style.zoom
    const dx = (e.clientX - panDrag.x) * cssPerClient;
    const dy = (e.clientY - panDrag.y) * cssPerClient;
    panDrag.x = e.clientX;
    panDrag.y = e.clientY;
    if ((panDrag.mode === 'tilt' || panDrag.mode === 'both') && dy !== 0) {
      state.viewAngleDeg = clampViewAngle(state.viewAngleDeg - dy * 0.32);
      vizUiState.viewAngleDeg = state.viewAngleDeg;
      updateToolbarLabels();
    }
    if ((panDrag.mode === 'pan' || panDrag.mode === 'both') && dx !== 0 && lastCamState) {
      if (!state.isPanning) {
        state.isPanning = true;
        state.targetCenterMm = state.camCenterMm;
        if (state.autoCenterCam) {
          state.autoCenterCam = false;
          vizUiState.autoCenterCam = false;
          updateToolbarLabels();
        }
      }
      state.targetCenterMm = clampPanMm(state.targetCenterMm + panFromDrag(lastCamState, dx), getGuitarModel(state.modelId).scaleLenMm);
    }
  };
  const onPanEnd = (e) => {
    if (!panDrag || e.pointerId !== panDrag.id) return;
    const wasClick = !panDrag.moved && e.type !== 'pointercancel' && e.type !== 'lostpointercapture';
    const didTilt = panDrag.mode === 'tilt' || panDrag.mode === 'both';
    panDrag = null;
    canvas.style.cursor = '';
    if (wasClick) {
      enableAutoCenterCam();
      saveVizUiState();
    } else {
      state.panGlide = state.isPanning;
      state.isPanning = false;
      if (didTilt) saveVizUiState();
    }
  };
  const onCanvasContextMenu = (e) => {
    e.preventDefault();
    enableAutoCenterCam();
  };
  const onCanvasMouseDown = (e) => {
    if (e.button === 1) e.preventDefault(); // bez systemowego autoprzewijania
  };
  const onCanvasDblClick = () => {
    state.guitarZoom = 1.0;
    state.viewAngleDeg = VIEW_ANGLE_DEFAULT_DEG;
    state.autoCenterCam = true;
    state.panGlide = false;
    vizUiState.guitarZoom = 1.0;
    vizUiState.viewAngleDeg = VIEW_ANGLE_DEFAULT_DEG;
    vizUiState.autoCenterCam = true;
    centerOnActiveEvent();
    updateToolbarLabels();
  };
  const onLoopClick = () => {
    state.loopEnabled = !state.loopEnabled;
    vizUiState.loopEnabled = state.loopEnabled;
    if (state.useStudioAudio) {
      backingPlayer.setLoop({
        enabled: state.loopEnabled,
        start: 0,
        end: Math.max(0, getSongMeasureTotal(state.loadedStudioSong) - 1)
      });
    }
    updateToolbarLabels();
  };
  const onScaleClick = () => {
    state.showScaleBg = !state.showScaleBg;
    vizUiState.showScaleBg = state.showScaleBg;
    updateToolbarLabels();
  };
  const onUpcomingClick = () => {
    state.showUpcoming = !state.showUpcoming;
    vizUiState.showUpcoming = state.showUpcoming;
    updateToolbarLabels();
  };
  const onLeadBallClick = () => {
    state.showLeadBall = !state.showLeadBall;
    vizUiState.showLeadBall = state.showLeadBall;
    saveVizUiState();
    updateToolbarLabels();
  };
  const onCamClick = () => {
    state.autoCenterCam = !state.autoCenterCam;
    vizUiState.autoCenterCam = state.autoCenterCam;
    if (state.autoCenterCam) centerOnActiveEvent();
    updateToolbarLabels();
  };
  const onPrevClick = () => stepEvent(-1);
  const onNextClick = () => stepEvent(1);
  const onKeyDown = (e) => {
    if (e.key === 'Escape' && sourcePopover && sourcePopover.style.display === 'block') {
      closeSourcePopover();
      return;
    }
    if (state.destroyed) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      stepEvent(-1);
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      stepEvent(1);
    }
  };

  sourceSelect.addEventListener('change', onSourceChange);
  if (sourceTrigger) sourceTrigger.addEventListener('click', onSourceTriggerClick);
  if (sourcePopover) sourcePopover.addEventListener('click', onSourcePopoverClick);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', onDocClickCloseSource);
  }
  refreshBtn.addEventListener('click', onRefreshClick);
  modelSelect.addEventListener('change', onModelChange);
  if (backdropSelect) backdropSelect.addEventListener('change', onBackdropChange);
  trackSelect.addEventListener('change', onTrackChange);
  if (mixModeBtn) mixModeBtn.addEventListener('click', onMixModeClick);
  if (tracksHud) tracksHud.addEventListener('click', onTracksHudClick);
  playBtn.addEventListener('click', togglePlay);
  stopBtn.addEventListener('click', stopPlayback);
  prevBtn.addEventListener('click', onPrevClick);
  nextBtn.addEventListener('click', onNextClick);
  loopBtn.addEventListener('click', onLoopClick);
  scaleBtn.addEventListener('click', onScaleClick);
  styleBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const nextStyle = btn.getAttribute('data-viz-style') === 'notes' ? 'notes' : 'pro';
      if (state.vizStyle !== nextStyle) {
        state.vizStyle = nextStyle;
        state.showScaleBg = (nextStyle === 'notes');
        vizUiState.vizStyle = nextStyle;
        vizUiState.showScaleBg = state.showScaleBg;
        saveVizUiState();
        updateToolbarLabels();
      }
    });
  });
  if (upcomingBtn) upcomingBtn.addEventListener('click', onUpcomingClick);
  if (leadBallBtn) leadBallBtn.addEventListener('click', onLeadBallClick);
  camBtn.addEventListener('click', onCamClick);
  speedSlider.addEventListener('input', onSpeedInput);
  speedPresets.forEach(btn => {
    btn.addEventListener('click', () => {
      state.speedPct = Math.max(10, Math.min(200, Number(btn.getAttribute('data-speed')) || 100));
      vizUiState.speedPct = state.speedPct;
      if (state.useStudioAudio) backingPlayer.setSpeedPercent(state.speedPct);
      updateToolbarLabels();
    });
  });
  zoomSlider.addEventListener('input', onZoomInput);
  tiltSlider.addEventListener('input', onTiltInput);
  canvas.addEventListener('wheel', onCanvasWheel, { passive: false });
  canvas.addEventListener('contextmenu', onCanvasContextMenu);
  canvas.addEventListener('dblclick', onCanvasDblClick);
  canvas.addEventListener('mousedown', onCanvasMouseDown);
  canvas.addEventListener('pointerdown', onPanDown);
  canvas.addEventListener('pointermove', onPanMove);
  canvas.addEventListener('pointerup', onPanEnd);
  canvas.addEventListener('pointercancel', onPanEnd);
  canvas.addEventListener('lostpointercapture', onPanEnd);
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown);

  loadSource(state.sourceId).then(() => {
    if (mountOpts?.autoPlay && !state.destroyed && state.sequence?.events?.length > 0) {
      if (state.useStudioAudio) {
        backingPlayer.setSpeedPercent(state.speedPct);
        backingPlayer.setLoop({
          enabled: state.loopEnabled,
          start: 0,
          end: Math.max(0, getSongMeasureTotal(state.loadedStudioSong) - 1)
        });
        backingPlayer.play();
      }
      state.isPlaying = true;
      state.lastFrameMs = performance.now();
      state.triggeredEventIdx = -1;
      updateToolbarLabels();
    }
  });
  state.rafId = requestAnimationFrame(tick);

  activeInstance = {
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown);
      sourceSelect.removeEventListener('change', onSourceChange);
      if (sourceTrigger) sourceTrigger.removeEventListener('click', onSourceTriggerClick);
      if (sourcePopover) sourcePopover.removeEventListener('click', onSourcePopoverClick);
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('click', onDocClickCloseSource);
      }
      refreshBtn.removeEventListener('click', onRefreshClick);
      modelSelect.removeEventListener('change', onModelChange);
      if (backdropSelect) backdropSelect.removeEventListener('change', onBackdropChange);
      trackSelect.removeEventListener('change', onTrackChange);
      if (mixModeBtn) mixModeBtn.removeEventListener('click', onMixModeClick);
      if (tracksHud) tracksHud.removeEventListener('click', onTracksHudClick);
      playBtn.removeEventListener('click', togglePlay);
      stopBtn.removeEventListener('click', stopPlayback);
      prevBtn.removeEventListener('click', onPrevClick);
      nextBtn.removeEventListener('click', onNextClick);
      loopBtn.removeEventListener('click', onLoopClick);
      scaleBtn.removeEventListener('click', onScaleClick);
      if (upcomingBtn) upcomingBtn.removeEventListener('click', onUpcomingClick);
      if (leadBallBtn) leadBallBtn.removeEventListener('click', onLeadBallClick);
      camBtn.removeEventListener('click', onCamClick);
      speedSlider.removeEventListener('input', onSpeedInput);
      zoomSlider.removeEventListener('input', onZoomInput);
      tiltSlider.removeEventListener('input', onTiltInput);
      canvas.removeEventListener('wheel', onCanvasWheel);
      canvas.removeEventListener('contextmenu', onCanvasContextMenu);
      canvas.removeEventListener('dblclick', onCanvasDblClick);
      canvas.removeEventListener('mousedown', onCanvasMouseDown);
      canvas.removeEventListener('pointerdown', onPanDown);
      canvas.removeEventListener('pointermove', onPanMove);
      canvas.removeEventListener('pointerup', onPanEnd);
      canvas.removeEventListener('pointercancel', onPanEnd);
      canvas.removeEventListener('lostpointercapture', onPanEnd);
      pixelObserver?.disconnect();
      backingPlayer.destroy();
      webgl.dispose();
    }
  };
}
