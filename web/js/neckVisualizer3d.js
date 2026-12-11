/**
 * Wizualizer 3D Gitary (moduł produkcyjny web/js/neckVisualizer3d.js):
 *  - Spójny styl "Warm Luthier Studio" dopasowany do kolorystyki gryfu w Skalach i Studio TAB
 *  - 4 modele gitar 3D: Superstrat (Obsidian), Les Paul (Smoked Amber), Akustyk (Cedar), Bas 4-str. (Graphite)
 *  - Warstwa pól podstrunnicy IDENTYCZNA z gryfem w apce (tonika/tercja/skala/chroma/następna)
 *    + osobna lekka kulka 3D płynnie skacząca PONAD polami gryfu
 *  - Łagodne przejścia kamery (tłumiona sprężyna), subtelne struny bez nadmiernej poświaty
 */

const NOTE_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const DEFAULT_OPEN_MIDIS = [40, 45, 50, 55, 59, 64]; // s=0 low E2 ... s=5 high e4
const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
const NECK_WINDOW_SPAN = 7.0;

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

const GUITAR_MODELS = {
  superstrat: {
    id: 'superstrat',
    label: 'Elektryczna · Superstrat',
    bodyStyle: 'doublecut',
    headStyle: 'inline6',
    bodyColorA: '#24201d',
    bodyColorB: '#110f0d',
    bodyEdge: '#4c4239',
    boardWoodA: '#181411',
    boardWoodB: '#120e0b',
    sideWoodA: '#3b3027',
    sideWoodB: '#211a14',
    bindingCol: '#453a30',
    inlayShape: 'dot',
    inlayCol: 'rgba(245, 240, 232, 0.22)',
    joinFret: 16.2
  },
  lespaul: {
    id: 'lespaul',
    label: 'Elektryczna · Les Paul',
    bodyStyle: 'singlecut',
    headStyle: '3x3',
    bodyColorA: '#4a2f1d',
    bodyColorB: '#17110d',
    bodyEdge: '#8a613f',
    boardWoodA: '#1a130f',
    boardWoodB: '#120d0a',
    sideWoodA: '#4a3020',
    sideWoodB: '#26170e',
    bindingCol: '#9b8368',
    inlayShape: 'trapezoid',
    inlayCol: 'rgba(245, 240, 232, 0.20)',
    joinFret: 15.3
  },
  acoustic: {
    id: 'acoustic',
    label: 'Akustyczna · Dreadnought',
    bodyStyle: 'acoustic',
    headStyle: '3x3',
    bodyColorA: '#654832',
    bodyColorB: '#291c12',
    bodyEdge: '#a88462',
    boardWoodA: '#19130f',
    boardWoodB: '#110d0a',
    sideWoodA: '#462c1c',
    sideWoodB: '#26170e',
    bindingCol: '#b69c7f',
    inlayShape: 'dot',
    inlayCol: 'rgba(245, 240, 232, 0.22)',
    joinFret: 14.0
  },
  bass: {
    id: 'bass',
    label: 'Bas 4-str. · Jazz Bass',
    bodyStyle: 'offsetbass',
    headStyle: 'inline4',
    bodyColorA: '#27292e',
    bodyColorB: '#111316',
    bodyEdge: '#4e545f',
    boardWoodA: '#17191e',
    boardWoodB: '#101216',
    sideWoodA: '#343840',
    sideWoodB: '#1c1f24',
    bindingCol: '#505662',
    inlayShape: 'block',
    inlayCol: 'rgba(235, 240, 248, 0.16)',
    joinFret: 15.8
  }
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

function fretToScaleMetric(f) {
  const clamped = Math.max(-7, Math.min(48, Number(f) || 0));
  if (clamped >= 0) {
    return 1 - Math.pow(2, -clamped / 12);
  }
  return clamped * (Math.LN2 / 12);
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
  const triadPcs = new Set([root]);
  if (thirdPc >= 0) triadPcs.add(thirdPc);
  if (fifthPc >= 0) triadPcs.add(fifthPc);
  return { rootPc: root, scalePcs, triadPcs };
}

function resolveFretboardRoleStyle(pc, roles) {
  if (pc === roles.rootPc) {
    return { fill: '#f39237', stroke: '#fff5eb', text: '#14100d' };
  }
  if (roles.triadPcs.has(pc)) {
    return { fill: '#22c55e', stroke: '#bbf7d0', text: '#052e16' };
  }
  if (roles.scalePcs.has(pc)) {
    return { fill: '#eab308', stroke: '#fef08a', text: '#14100d' };
  }
  return { fill: '#a855f7', stroke: '#e9d5ff', text: '#ffffff' };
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
    }
  ];
}

function buildEventsFromStudioTrack(song, trackIdx = 0) {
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

  const events = [];
  let cursorBeat = 0;
  let prevNotes = [];

  for (let mIdx = 0; mIdx < tr.measures.length; mIdx++) {
    const meas = tr.measures[mIdx];
    const beats = Array.isArray(meas?.beats) ? meas.beats : [];
    for (let bIdx = 0; bIdx < beats.length; bIdx++) {
      const b = beats[bIdx];
      const isDotted = Boolean(b?.dotted || (Number(b?.dots) || 0) > 0);
      const durBeats = durationCodeToBeats(b?.duration ?? 0, isDotted, b?.tuplet || null);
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
          bend: Number(n.bend) || 0,
          techFromPrev,
          slurToNext: '',
          slideOut: ''
        });
      }
      if (mapped.length > 0) {
        const fretted = mapped.filter(x => x.fret > 0).map(x => x.fret);
        const anchor = fretted.length > 0 ? Math.min(...fretted) : 1;
        events.push({
          timeBeats: cursorBeat,
          durationBeats: durBeats,
          measureIdx: mIdx,
          chordLabel: b?.chordSymbol || meas?.marker || '',
          notes: mapped,
          anchorFret: anchor
        });
        prevNotes = mapped;
      } else {
        prevNotes = [];
      }
      cursorBeat += durBeats;
    }
  }

  if (events.length === 0) return null;
  return {
    id: 'studio_song',
    title: `Studio TAB: ${song.title || 'Utwór'} (${tr.name || 'Gitara'})`,
    bpm: Math.max(40, Math.min(240, Number(song.tempoBpm) || 110)),
    keyRootPc: Number.isInteger(song.keyRootPc) ? song.keyRootPc : 4,
    keyScaleId: song.keyScaleId || 'natural_minor',
    openMidis: openMidis.map(m => m + capo),
    isBass: Boolean(tr.instrumentType === 'bass' || nStr === 4),
    events,
    totalBeats: Math.max(cursorBeat, events[events.length - 1].timeBeats + events[events.length - 1].durationBeats)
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
    id: 'composer_prog',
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

let activeInstance = null;

export function unmount() {
  if (!activeInstance) return;
  activeInstance.destroy();
  activeInstance = null;
}

export function mount(stageEl, hostApi = null, mountOpts = {}) {
  unmount();
  if (!stageEl) return;

  const lessons = buildBuiltinLessons();
  let defaultSource = mountOpts?.initialSource || '';
  if (!defaultSource) {
    const snap = hostApi && typeof hostApi.getStudioSongSnapshot === 'function'
      ? hostApi.getStudioSongSnapshot()
      : null;
    if (snap?.song && buildEventsFromStudioTrack(snap.song, snap.activeTrackIdx || 0)) {
      defaultSource = 'studio_song';
    } else {
      defaultSource = 'lesson_pulloff';
    }
  }

  const state = {
    sourceId: defaultSource,
    studioTrackIdx: 0,
    studioTracks: [],
    modelId: 'superstrat',
    manualModelChosen: false,
    sequence: null,
    isPlaying: false,
    loopEnabled: true,
    autoCenterCam: true,
    showScaleBg: true,
    speedPct: 85,
    showNoteNames: true,
    showFingers: false,
    cameraTilt: 0.62,
    playheadBeats: 0,
    activeEventIdx: -1,
    prevEventIdx: -1,
    triggeredEventIdx: -1,
    hitTimeSec: -10,
    lastFrameMs: 0,
    rafId: 0,
    destroyed: false,
    camStartFret: 3,
    camVel: 0,
    targetStartFret: 3
  };

  stageEl.innerHTML = `
    <div id="labVizRoot" style="display:flex;flex-direction:column;height:100%;min-height:600px;background:var(--bg-main, #110e0c);border:1px solid var(--border, #332b24);border-radius:12px;overflow:hidden;color:var(--text, #f5f2eb);user-select:none;">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:9px 13px;background:var(--bg-panel, #181411);border-bottom:1px solid var(--border, #332b24);">
        <span style="font-size:11px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--accent, #f39237);background:rgba(243,146,55,0.12);border:1px solid rgba(243,146,55,0.38);border-radius:999px;padding:3px 9px;">Wizualizer 3D</span>
        <select id="labVizSourceSelect" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 9px;font-size:12px;font-weight:600;max-width:250px;">
          <option value="studio_song">Studio TAB: bieżący utwór</option>
          <option value="composer_prog">Kompozytor: bieżąca progresja</option>
          ${lessons.map(l => `<option value="${l.id}">${l.title}</option>`).join('')}
        </select>
        <select id="labVizTrackSelect" style="display:none;background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:12px;max-width:165px;"></select>
        <button id="labVizRefreshBtn" type="button" title="Pobierz aktualny utwór ze Studio TAB / Kompozytora" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 9px;font-size:11.5px;font-weight:700;cursor:pointer;">↻ Odśwież</button>
        <select id="labVizModelSelect" title="Model gitary 3D" style="background:var(--bg-card, #211c18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.36);border-radius:7px;padding:5px 8px;font-size:12px;font-weight:700;">
          ${Object.values(GUITAR_MODELS).map(m => `<option value="${m.id}">${m.label}</option>`).join('')}
        </select>

        <div style="display:flex;align-items:center;gap:4px;margin-left:2px;">
          <button id="labVizPlayBtn" type="button" style="background:var(--accent, #f39237);color:#14100d;font-weight:800;border:none;border-radius:7px;padding:5px 12px;font-size:12px;cursor:pointer;">▶ Start</button>
          <button id="labVizStopBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 9px;font-size:12px;cursor:pointer;">■ Stop</button>
          <button id="labVizPrevBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:12px;cursor:pointer;" title="Poprzedni dźwięk (←)">◀</button>
          <button id="labVizNextBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:12px;cursor:pointer;" title="Następny dźwięk (→)">▶</button>
          <button id="labVizLoopBtn" type="button" style="background:rgba(243,146,55,0.18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.48);border-radius:7px;padding:5px 9px;font-size:11.5px;font-weight:700;cursor:pointer;">⟲ Pętla</button>
        </div>

        <div style="display:flex;align-items:center;gap:5px;margin-left:auto;flex-wrap:wrap;">
          <div style="display:inline-flex;gap:2px;background:var(--bg-main, #110e0c);padding:2px;border-radius:7px;border:1px solid var(--border, #332b24);">
            <button type="button" class="lab-spd-preset" data-speed="50" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:3px 6px;font-size:11px;font-weight:700;cursor:pointer;">50%</button>
            <button type="button" class="lab-spd-preset" data-speed="75" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:3px 6px;font-size:11px;font-weight:700;cursor:pointer;">75%</button>
            <button type="button" class="lab-spd-preset" data-speed="100" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:3px 6px;font-size:11px;font-weight:700;cursor:pointer;">100%</button>
          </div>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted, #9ca3af);">
            <input id="labVizSpeedSlider" type="range" min="25" max="125" step="5" value="${state.speedPct}" style="width:62px;accent-color:var(--accent, #f39237);">
            <span id="labVizSpeedLabel" style="font-variant-numeric:tabular-nums;min-width:58px;font-weight:700;color:var(--accent, #f39237);">85%</span>
          </label>
          <button id="labVizScaleBtn" type="button" style="background:rgba(243,146,55,0.18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.45);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;">Skala</button>
          <button id="labVizCamBtn" type="button" style="background:rgba(243,146,55,0.18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.45);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;">Śledzenie: Auto</button>
          <button id="labVizNotesBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;">Nuty</button>
          <button id="labVizFingersBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text-muted, #9ca3af);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;">Palce 1–4</button>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted, #9ca3af);">
            Kąt 3D
            <input id="labVizTiltSlider" type="range" min="35" max="90" step="1" value="${Math.round(state.cameraTilt * 100)}" style="width:46px;accent-color:var(--accent, #f39237);">
          </label>
        </div>
      </div>

      <div id="labVizMetaStrip" style="display:flex;align-items:center;justify-content:space-between;padding:5px 14px;background:var(--bg-panel, #181411);border-bottom:1px solid var(--border, #332b24);font-size:12px;">
        <span id="labVizTitleText" style="font-weight:700;color:var(--text, #f5f2eb);"></span>
        <div style="display:flex;align-items:center;gap:12px;">
          <span style="display:inline-flex;align-items:center;gap:8px;font-size:11px;color:var(--text-muted, #9ca3af);">
            <span><b style="color:#f39237;">●</b> Tonika</span>
            <span><b style="color:#22c55e;">●</b> Tercja/Kwinta</span>
            <span><b style="color:#eab308;">●</b> Skala</span>
            <span><b style="color:#a855f7;">●</b> Spoza</span>
          </span>
          <span id="labVizReadoutText" style="font-variant-numeric:tabular-nums;color:var(--accent, #f39237);font-weight:700;">Gotowe — naciśnij Start lub Spację</span>
        </div>
      </div>

      <div id="labVizCanvasWrap" style="position:relative;flex:1 1 auto;min-height:500px;background:radial-gradient(ellipse at 52% 48%, #1d1713 0%, #110e0c 62%, #0a0807 100%);">
        <canvas id="labVizCanvas" style="display:block;width:100%;height:100%;"></canvas>
      </div>
    </div>
  `;

  const sourceSelect = stageEl.querySelector('#labVizSourceSelect');
  const trackSelect = stageEl.querySelector('#labVizTrackSelect');
  const refreshBtn = stageEl.querySelector('#labVizRefreshBtn');
  const modelSelect = stageEl.querySelector('#labVizModelSelect');
  const playBtn = stageEl.querySelector('#labVizPlayBtn');
  const stopBtn = stageEl.querySelector('#labVizStopBtn');
  const prevBtn = stageEl.querySelector('#labVizPrevBtn');
  const nextBtn = stageEl.querySelector('#labVizNextBtn');
  const loopBtn = stageEl.querySelector('#labVizLoopBtn');
  const speedSlider = stageEl.querySelector('#labVizSpeedSlider');
  const speedLabel = stageEl.querySelector('#labVizSpeedLabel');
  const speedPresets = stageEl.querySelectorAll('.lab-spd-preset');
  const scaleBtn = stageEl.querySelector('#labVizScaleBtn');
  const camBtn = stageEl.querySelector('#labVizCamBtn');
  const notesBtn = stageEl.querySelector('#labVizNotesBtn');
  const fingersBtn = stageEl.querySelector('#labVizFingersBtn');
  const tiltSlider = stageEl.querySelector('#labVizTiltSlider');
  const titleText = stageEl.querySelector('#labVizTitleText');
  const readoutText = stageEl.querySelector('#labVizReadoutText');
  const canvasWrap = stageEl.querySelector('#labVizCanvasWrap');
  const canvas = stageEl.querySelector('#labVizCanvas');
  const ctx = canvas.getContext('2d');

  sourceSelect.value = state.sourceId;

  function updateToolbarLabels() {
    const seq = state.sequence;
    const baseBpm = seq ? seq.bpm : 92;
    const effBpm = Math.round(baseBpm * (state.speedPct / 100));
    speedLabel.textContent = `${state.speedPct}% (${effBpm})`;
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
    camBtn.style.background = state.autoCenterCam ? 'rgba(243,146,55,0.20)' : 'var(--bg-card, #211c18)';
    camBtn.style.color = state.autoCenterCam ? 'var(--accent, #f39237)' : 'var(--text-muted, #9ca3af)';
    camBtn.textContent = state.autoCenterCam ? 'Śledzenie: Auto' : 'Śledzenie: Stałe';
    notesBtn.style.background = state.showNoteNames ? 'rgba(243,146,55,0.18)' : 'var(--bg-card, #211c18)';
    notesBtn.style.color = state.showNoteNames ? 'var(--accent, #f39237)' : 'var(--text-muted, #9ca3af)';
    fingersBtn.style.background = state.showFingers ? 'rgba(34,197,94,0.18)' : 'var(--bg-card, #211c18)';
    fingersBtn.style.color = state.showFingers ? '#4ade80' : 'var(--text-muted, #9ca3af)';
    modelSelect.value = state.modelId;
    if (seq) titleText.textContent = seq.title;
  }

  function computeWindowStartForEvents(evList) {
    const fVals = [];
    for (const ev of evList || []) {
      for (const n of ev.notes || []) {
        if (Number.isFinite(Number(n.fret))) fVals.push(Math.max(0, Number(n.fret)));
      }
    }
    if (fVals.length === 0) return 0;
    const nonZero = fVals.filter(f => f > 0);
    const minF = Math.min(...fVals);
    const maxF = Math.max(...fVals);
    const span = maxF - minF;
    const mid = nonZero.length > 0
      ? (nonZero.reduce((a, b) => a + b, 0) / nonZero.length)
      : ((minF + maxF) * 0.5);
    let desired = mid - NECK_WINDOW_SPAN * 0.46;
    if (span <= NECK_WINDOW_SPAN - 1.6) {
      if (minF - desired < 0.85) desired = minF - 0.9;
      if (maxF - desired > NECK_WINDOW_SPAN - 0.85) desired = maxF - NECK_WINDOW_SPAN + 0.9;
    }
    if (minF <= 3 && maxF <= NECK_WINDOW_SPAN - 0.6) desired = 0;
    return Math.max(0, Math.min(17, desired));
  }

  function applySequence(seq) {
    if (!seq || !Array.isArray(seq.events) || seq.events.length === 0) return;
    const lastEv = seq.events[seq.events.length - 1];
    seq.totalBeats = Math.max(
      Number(seq.totalBeats) || 0,
      lastEv.timeBeats + Math.max(0.75, lastEv.durationBeats || 0.75)
    );
    state.sequence = seq;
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

    const firstMeas = seq.events[0]?.measureIdx ?? 0;
    const initSlice = seq.events.filter(e => e.measureIdx === firstMeas);
    const initStart = computeWindowStartForEvents(initSlice.length > 0 ? initSlice : seq.events.slice(0, 6));
    state.camStartFret = initStart;
    state.camVel = 0;
    state.targetStartFret = initStart;
    updateToolbarLabels();
  }

  async function loadSource(srcId) {
    state.sourceId = srcId;
    sourceSelect.value = srcId;
    state.isPlaying = false;
    trackSelect.style.display = 'none';

    if (srcId === 'studio_song') {
      const snap = hostApi && typeof hostApi.getStudioSongSnapshot === 'function'
        ? hostApi.getStudioSongSnapshot()
        : null;
      const song = snap?.song;
      if (song && Array.isArray(song.tracks)) {
        const playable = song.tracks
          .map((t, idx) => ({ t, idx }))
          .filter(x => x.t && x.t.instrumentType !== 'drums' && !x.t.isPercussion && x.t.instrumentType !== 'keys');
        state.studioTracks = playable;
        if (playable.length > 0) {
          trackSelect.innerHTML = playable
            .map(x => `<option value="${x.idx}">${x.t.name || `Ścieżka ${x.idx + 1}`}</option>`)
            .join('');
          const preferred = playable.some(x => x.idx === snap.activeTrackIdx) ? snap.activeTrackIdx : playable[0].idx;
          state.studioTrackIdx = preferred;
          trackSelect.value = String(preferred);
          trackSelect.style.display = '';
          const parsed = buildEventsFromStudioTrack(song, preferred);
          if (parsed) {
            applySequence(parsed);
            readoutText.textContent = `Wczytano ${parsed.events.length} zdarzeń ze Studio TAB`;
            return;
          }
        }
      }
      readoutText.textContent = 'Brak nut gitarowych/basowych w Studio TAB — podgląd Lekcji 1';
      applySequence(lessons[0]);
      return;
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

    const found = lessons.find(l => l.id === srcId) || lessons[0];
    applySequence(found);
    readoutText.textContent = 'Gotowe — naciśnij Start, Krok lub Spację';
  }

  function triggerEventAudio(ev) {
    if (!ev || !Array.isArray(ev.notes)) return;
    const seq = state.sequence;
    const openMidis = seq?.openMidis || DEFAULT_OPEN_MIDIS;
    const accMode = hostApi?.getState?.()?.accMode || 0;
    const a4 = hostApi?.getState?.()?.a4ReferenceHz || 440;
    const labels = [];

    ev.notes.forEach((n, idx) => {
      const baseMidi = openMidis[n.string] ?? 40;
      const midi = baseMidi + n.fret;
      const freq = hostApi && typeof hostApi.midiToFreq === 'function'
        ? hostApi.midiToFreq(midi)
        : defaultFreqFromMidi(midi, a4);
      const beatSec = 60 / Math.max(40, (seq?.bpm || 92) * (state.speedPct / 100));
      const durSec = Math.max(0.45, Math.min(2.6, (ev.durationBeats || 0.75) * beatSec * 1.15));
      if (hostApi && typeof hostApi.pluckGuitarFrequency === 'function') {
        setTimeout(() => {
          if (!state.destroyed) {
            hostApi.pluckGuitarFrequency(freq, durSec, n.techFromPrev ? 0.62 : 0.85, false);
          }
        }, idx * 14);
      }
      labels.push(`${midiToNoteLabel(midi, accMode)} (s.${(openMidis.length - n.string)} pr.${n.fret})`);
    });

    const mLabel = Number.isFinite(ev.measureIdx) ? `T.${ev.measureIdx + 1} · ` : '';
    const prefix = ev.chordLabel ? `[${ev.chordLabel}] ` : '';
    readoutText.textContent = mLabel + prefix + labels.join(' + ');
  }

  function stepEvent(delta) {
    const seq = state.sequence;
    if (!seq || seq.events.length === 0) return;
    state.isPlaying = false;
    let nextIdx = state.activeEventIdx + delta;
    if (nextIdx < 0) nextIdx = seq.events.length - 1;
    if (nextIdx >= seq.events.length) nextIdx = 0;
    state.prevEventIdx = state.activeEventIdx >= 0 ? state.activeEventIdx : Math.max(0, nextIdx - 1);
    state.activeEventIdx = nextIdx;
    state.triggeredEventIdx = nextIdx;
    state.playheadBeats = seq.events[nextIdx].timeBeats + 0.005;
    state.hitTimeSec = performance.now() / 1000;
    triggerEventAudio(seq.events[nextIdx]);
    updateToolbarLabels();
  }

  function togglePlay() {
    if (!state.sequence || state.sequence.events.length === 0) return;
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
    if (hostApi && typeof hostApi.stopAllPreviewVoices === 'function') {
      hostApi.stopAllPreviewVoices();
    }
    readoutText.textContent = 'Zatrzymano';
    updateToolbarLabels();
  }

  function resizeCanvas() {
    const rect = canvasWrap.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(640, Math.floor(rect.width || 960));
    const h = Math.max(480, Math.floor(rect.height || 540));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    return { w, h, dpr };
  }

  function drawScene(nowMs, dtSec) {
    const { w, h, dpr } = resizeCanvas();
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const seq = state.sequence;
    if (!seq) {
      ctx.restore();
      return;
    }

    const model = GUITAR_MODELS[state.modelId] || GUITAR_MODELS.superstrat;
    const nowSec = nowMs / 1000;
    const openMidis = seq.openMidis || DEFAULT_OPEN_MIDIS;
    const nStr = openMidis.length;
    const accMode = hostApi?.getState?.()?.accMode || 0;
    const hostSt = hostApi?.getState?.();
    const roles = buildScaleRoleSets(
      Number.isInteger(seq.keyRootPc) ? seq.keyRootPc : (hostSt?.rootPc ?? 4),
      seq.keyScaleId || hostSt?.scaleId || 'natural_minor'
    );

    // ---------------------------------------------------------
    // 1. GÓRNA STREFA: PRZEWIJANA TABULATURA
    // ---------------------------------------------------------
    const tabTop = 10;
    const tabH = Math.min(140, h * 0.235);
    const tabBottom = tabTop + tabH;
    const stringTopY = tabTop + 26;
    const stringSpanY = tabH - 42;
    const strGap = stringSpanY / Math.max(1, nStr - 1);
    const playheadX = Math.min(w * 0.34, 310);
    const pxPerBeat = Math.max(82, Math.min(126, w * 0.11));

    const tabBg = ctx.createLinearGradient(0, 0, 0, tabBottom + 14);
    tabBg.addColorStop(0, 'rgba(17, 14, 12, 0.96)');
    tabBg.addColorStop(0.85, 'rgba(17, 14, 12, 0.70)');
    tabBg.addColorStop(1, 'rgba(17, 14, 12, 0.0)');
    ctx.fillStyle = tabBg;
    ctx.fillRect(0, 0, w, tabBottom + 14);

    ctx.save();
    ctx.strokeStyle = 'rgba(243, 146, 55, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(playheadX, tabTop + 10);
    ctx.lineTo(playheadX, tabBottom - 4);
    ctx.stroke();
    ctx.fillStyle = '#f39237';
    ctx.fillRect(playheadX - 1.5, tabTop + 2, 3, 9);
    ctx.fillRect(playheadX - 1.5, tabBottom - 4, 3, 9);
    ctx.restore();

    const strLabels = openMidis.map((m, idx) => {
      const pc = ((m % 12) + 12) % 12;
      const base = NOTE_SHARP[pc];
      return (idx === nStr - 1 && nStr === 6) ? base.toLowerCase() : base;
    });

    const activeEv = state.activeEventIdx >= 0 ? seq.events[state.activeEventIdx] : null;
    const prevEv = state.prevEventIdx >= 0 ? seq.events[state.prevEventIdx] : null;
    const nextEv = (state.activeEventIdx >= 0 && state.activeEventIdx + 1 < seq.events.length)
      ? seq.events[state.activeEventIdx + 1]
      : null;
    const activeStringsSet = new Set((activeEv?.notes || []).map(n => n.string));

    for (let visualRow = 0; visualRow < nStr; visualRow++) {
      const sIdx = nStr - 1 - visualRow;
      const y = stringTopY + visualRow * strGap;
      const isLitRow = activeStringsSet.has(sIdx);
      ctx.strokeStyle = isLitRow ? 'rgba(243, 146, 55, 0.50)' : 'rgba(156, 163, 175, 0.22)';
      ctx.lineWidth = isLitRow ? 1.4 : 1;
      ctx.beginPath();
      ctx.moveTo(56, y);
      ctx.lineTo(w - 22, y);
      ctx.stroke();

      ctx.fillStyle = isLitRow ? '#f39237' : '#9c9288';
      ctx.font = '700 12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(strLabels[sIdx] || '', 32, y);
    }

    const events = seq.events;
    let lastDrawnMeas = -1;
    events.forEach((ev, evIdx) => {
      const x = playheadX + (ev.timeBeats - state.playheadBeats) * pxPerBeat;
      if (x < 48 || x > w + 120) return;
      const isCurrent = (evIdx === state.activeEventIdx);
      const isPast = (ev.timeBeats + 0.05 < state.playheadBeats) && !isCurrent;

      if (Number.isFinite(ev.measureIdx) && ev.measureIdx !== lastDrawnMeas) {
        lastDrawnMeas = ev.measureIdx;
        ctx.save();
        ctx.strokeStyle = 'rgba(243, 146, 55, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - 16, stringTopY - 6);
        ctx.lineTo(x - 16, stringTopY + (nStr - 1) * strGap + 6);
        ctx.stroke();
        ctx.fillStyle = 'rgba(156, 163, 175, 0.55)';
        ctx.font = '700 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`T.${ev.measureIdx + 1}`, x - 13, tabTop + 8);
        ctx.restore();
      }

      if (ev.chordLabel) {
        ctx.save();
        ctx.font = '700 11px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = isCurrent ? '#f39237' : 'rgba(209, 213, 219, 0.85)';
        ctx.fillText(ev.chordLabel, x, tabTop + 9);
        ctx.restore();
      }
      if (state.showNoteNames && ev.notes.length > 0 && !ev.chordLabel) {
        const topNote = ev.notes[ev.notes.length - 1];
        const m = (openMidis[topNote.string] ?? 40) + topNote.fret;
        ctx.save();
        ctx.font = '600 10.5px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = isCurrent ? '#f39237' : 'rgba(156, 163, 175, 0.62)';
        ctx.fillText(midiToNoteLabel(m, accMode), x, tabTop + 9);
        ctx.restore();
      }

      ev.notes.forEach((n) => {
        const visualRow = nStr - 1 - n.string;
        const y = stringTopY + visualRow * strGap;
        ctx.fillStyle = '#14100d';
        ctx.fillRect(x - 10, y - 9, 20, 18);

        ctx.save();
        if (isCurrent) {
          ctx.shadowColor = 'rgba(243, 146, 55, 0.60)';
          ctx.shadowBlur = 7;
          ctx.fillStyle = '#f39237';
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

    // ---------------------------------------------------------
    // 2. KAMERA 3D: JEDWABISTE ŚLEDZENIE (SPRĘŻYNA KRYTYCZNIE TŁUMIONA)
    // ---------------------------------------------------------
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
      const weightedCenter = avgActive * 0.65 + avgNext * 0.35;

      const minAct = Math.min(...fActive);
      const maxAct = Math.max(...fActive);
      const curStart = state.targetStartFret;
      const curEnd = curStart + NECK_WINDOW_SPAN;
      const margin = 1.25;
      const distFromCenter = Math.abs(weightedCenter - (curStart + NECK_WINDOW_SPAN * 0.48));
      if (minAct < curStart + margin || maxAct > curEnd - margin || distFromCenter > 2.0) {
        let desired = weightedCenter - NECK_WINDOW_SPAN * 0.46;
        if (minAct <= 2.5 && maxAct <= NECK_WINDOW_SPAN - 0.5) desired = 0;
        state.targetStartFret = Math.max(0, Math.min(17, desired));
      }
    }

    // Sprężyna krytycznie tłumiona: bez szarpania i natychmiastowego skakania
    const stiffness = 18.0;
    const damping = 2.0 * Math.sqrt(stiffness);
    const camDiff = state.targetStartFret - state.camStartFret;
    const accel = camDiff * stiffness - state.camVel * damping;
    state.camVel += accel * dtSec;
    state.camStartFret += state.camVel * dtSec;
    if (Math.abs(camDiff) < 0.002 && Math.abs(state.camVel) < 0.005) {
      state.camStartFret = state.targetStartFret;
      state.camVel = 0;
    }

    const winStartF = state.camStartFret;
    const winEndF = winStartF + NECK_WINDOW_SPAN;
    const mWinStart = fretToScaleMetric(winStartF);
    const mWinEnd = fretToScaleMetric(winEndF);
    const mWinSpan = Math.max(0.055, mWinEnd - mWinStart);

    const tilt = state.cameraTilt;
    const startX = w * 0.085;
    const startY = Math.max(tabBottom + 72, h * 0.48);
    const endX = w * 0.915;
    const endY = Math.min(h - 72, startY + (tilt - 0.55) * 165 + 44);
    const dAxisX = endX - startX;
    const dAxisY = endY - startY;
    const axisLen = Math.hypot(dAxisX, dAxisY) || 1;
    const ux = dAxisX / axisLen;
    const uy = dAxisY / axisLen;
    const vx = -uy;
    const vy = ux;
    const neckHalfWBase = Math.min(116, Math.max(72, h * 0.168));

    function projectGuitar3D(fretFloat, stringFloat, zHeight = 0) {
      const mPos = fretToScaleMetric(fretFloat);
      const rel = (mPos - mWinStart) / mWinSpan;
      const taper = 0.86 + Math.max(0, Math.min(1.0, mPos / 0.78)) * 0.22;
      const persp = 0.92 + Math.max(-0.25, Math.min(1.3, rel)) * 0.18;
      const dist = rel * axisLen;
      const strNorm = 0.5 - (stringFloat / Math.max(1, nStr - 1));
      const halfW = neckHalfWBase * taper * persp;
      const lateral = strNorm * (halfW * 1.72);
      const liftX = -zHeight * 12 * persp * tilt;
      const liftY = -zHeight * 42 * persp * tilt;
      return {
        x: startX + ux * dist + vx * lateral + liftX,
        y: startY + uy * dist + vy * lateral + liftY,
        persp,
        halfW,
        rel
      };
    }

    function projectScaleMetric3D(metricPos, lateralNorm, zHeight = 0) {
      const rel = (metricPos - mWinStart) / mWinSpan;
      const persp = 0.92 + Math.max(-0.25, Math.min(1.3, rel)) * 0.18;
      const dist = rel * axisLen;
      const halfW = neckHalfWBase * 1.06 * persp;
      const lateral = lateralNorm * halfW;
      const liftX = -zHeight * 12 * persp * tilt;
      const liftY = -zHeight * 42 * persp * tilt;
      return {
        x: startX + ux * dist + vx * lateral + liftX,
        y: startY + uy * dist + vy * lateral + liftY,
        persp
      };
    }

    function polyPoint(arr, fn) {
      ctx.beginPath();
      arr.forEach((pt, idx) => {
        const p = fn(pt[0], pt[1], pt[2] || 0);
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
    }

    // ---------------------------------------------------------
    // 3. KORPUS GITARY 3D
    // ---------------------------------------------------------
    const joinMetric = fretToScaleMetric(model.joinFret);
    const bodyCheck = projectScaleMetric3D(joinMetric, 0, 0);
    if (bodyCheck.x < w + 260) {
      const mJ = joinMetric;
      let contour = [];
      if (model.bodyStyle === 'acoustic') {
        contour = [
          [mJ, -1.0],
          [mJ + 0.06, -2.55],
          [mJ + 0.14, -3.15],
          [mJ + 0.22, -2.65],
          [mJ + 0.29, -3.55],
          [mJ + 0.41, -3.65],
          [mJ + 0.48, -2.2],
          [mJ + 0.50, 0.0],
          [mJ + 0.48, 2.2],
          [mJ + 0.41, 3.65],
          [mJ + 0.29, 3.55],
          [mJ + 0.22, 2.65],
          [mJ + 0.14, 3.15],
          [mJ + 0.06, 2.55],
          [mJ, 1.0]
        ];
      } else if (model.bodyStyle === 'singlecut') {
        contour = [
          [mJ, -0.95],
          [mJ - 0.01, -2.05],
          [mJ + 0.07, -2.55],
          [mJ + 0.16, -2.15],
          [mJ + 0.24, -3.15],
          [mJ + 0.37, -3.20],
          [mJ + 0.46, -1.80],
          [mJ + 0.48, 0.0],
          [mJ + 0.46, 2.1],
          [mJ + 0.35, 3.35],
          [mJ + 0.22, 2.75],
          [mJ + 0.13, 2.15],
          [mJ + 0.02, 2.35],
          [mJ - 0.05, 1.85],
          [mJ, 0.95]
        ];
      } else {
        const hornShift = model.bodyStyle === 'offsetbass' ? -0.10 : -0.065;
        contour = [
          [mJ, -0.95],
          [mJ + hornShift, -2.15],
          [mJ - 0.02, -2.60],
          [mJ + 0.07, -2.05],
          [mJ + 0.16, -2.75],
          [mJ + 0.31, -3.10],
          [mJ + 0.43, -2.10],
          [mJ + 0.47, 0.0],
          [mJ + 0.43, 2.25],
          [mJ + 0.30, 3.15],
          [mJ + 0.15, 2.55],
          [mJ + 0.06, 2.05],
          [mJ - 0.01, 2.35],
          [mJ + hornShift * 0.55, 1.85],
          [mJ, 0.95]
        ];
      }

      ctx.save();
      polyPoint(contour, (m, lat) => {
        const p = projectScaleMetric3D(m, lat, -0.65);
        return { x: p.x - 10, y: p.y + 18 };
      });
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fill();

      polyPoint(contour, (m, lat) => projectScaleMetric3D(m, lat, -0.52));
      ctx.fillStyle = model.bodyColorB;
      ctx.fill();

      const pBodyCenter = projectScaleMetric3D(mJ + 0.22, 0, -0.14);
      const pBodyRim = projectScaleMetric3D(mJ + 0.42, 3.0, -0.14);
      const rad = Math.max(80, Math.hypot(pBodyRim.x - pBodyCenter.x, pBodyRim.y - pBodyCenter.y));
      const bodyGrad = ctx.createRadialGradient(pBodyCenter.x, pBodyCenter.y, rad * 0.12, pBodyCenter.x, pBodyCenter.y, rad);
      bodyGrad.addColorStop(0, model.bodyColorA);
      bodyGrad.addColorStop(1, model.bodyColorB);
      polyPoint(contour, (m, lat) => projectScaleMetric3D(m, lat, -0.14));
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = model.bodyEdge;
      ctx.stroke();

      if (model.bodyStyle === 'acoustic') {
        const holePt = projectScaleMetric3D(mJ + 0.11, 0, -0.13);
        const holeR = 60 * holePt.persp;
        ctx.beginPath();
        ctx.ellipse(holePt.x, holePt.y, holeR, holeR * 0.88, Math.atan2(uy, ux), 0, Math.PI * 2);
        ctx.fillStyle = '#0c0806';
        ctx.fill();
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = '#c9bfb2';
        ctx.stroke();
      } else {
        const pickups = model.bodyStyle === 'offsetbass'
          ? [mJ + 0.16, mJ + 0.27]
          : [mJ + 0.08, mJ + 0.19, mJ + 0.28];
        pickups.forEach((pm, pIdx) => {
          const isSingle = (model.id === 'superstrat' && pIdx === 1);
          const halfM = isSingle ? 0.011 : 0.018;
          polyPoint([
            [pm - halfM, -1.02],
            [pm + halfM, -1.02],
            [pm + halfM, 1.02],
            [pm - halfM, 1.02]
          ], (m, lat) => projectScaleMetric3D(m, lat, -0.10));
          ctx.fillStyle = model.id === 'lespaul' ? '#9ca3af' : '#171310';
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = model.id === 'lespaul' ? '#52525b' : '#3d342d';
          ctx.stroke();

          for (let s = 0; s < nStr; s++) {
            const sp = projectScaleMetric3D(pm, (0.5 - s / Math.max(1, nStr - 1)) * 1.65, -0.09);
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 2.0 * sp.persp, 0, Math.PI * 2);
            ctx.fillStyle = '#d4d4d8';
            ctx.fill();
          }
        });
      }

      const bridgeM = Math.max(mJ + 0.34, 0.99);
      polyPoint([
        [bridgeM - 0.018, -1.12],
        [bridgeM + 0.022, -1.12],
        [bridgeM + 0.022, 1.12],
        [bridgeM - 0.018, 1.12]
      ], (m, lat) => projectScaleMetric3D(m, lat, -0.08));
      ctx.fillStyle = model.bodyStyle === 'acoustic' ? '#241710' : '#9ca3af';
      ctx.fill();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.stroke();

      if (model.bodyStyle !== 'acoustic') {
        const knobCoords = model.id === 'lespaul'
          ? [[mJ + 0.31, 1.85], [mJ + 0.38, 1.65], [mJ + 0.30, 2.35], [mJ + 0.37, 2.15]]
          : [[mJ + 0.25, 1.85], [mJ + 0.31, 1.65], [mJ + 0.36, 1.95]];
        knobCoords.forEach(([km, kl]) => {
          const kp = projectScaleMetric3D(km, kl, -0.08);
          ctx.beginPath();
          ctx.arc(kp.x, kp.y, 7.0 * kp.persp, 0, Math.PI * 2);
          ctx.fillStyle = model.id === 'lespaul' ? '#b45309' : '#181411';
          ctx.fill();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = '#a8a29e';
          ctx.stroke();
        });
      }
      ctx.restore();
    }

    // ---------------------------------------------------------
    // 4. GŁÓWKA GITARY 3D
    // ---------------------------------------------------------
    const nutCheck = projectGuitar3D(0, 0, 0);
    if (nutCheck.x > -180) {
      const headContour = model.headStyle === '3x3'
        ? [[-0.2, -0.88], [-1.6, -1.18], [-4.5, -1.32], [-4.9, 0], [-4.5, 1.32], [-1.6, 1.18], [-0.2, 0.88]]
        : [[-0.2, -0.88], [-1.4, -1.55], [-5.2, -1.15], [-5.4, -0.1], [-4.6, 0.85], [-0.2, 0.88]];
      ctx.save();
      polyPoint(headContour, (ff, lat) => projectScaleMetric3D(fretToScaleMetric(ff), lat * 0.92, -0.18));
      ctx.fillStyle = model.sideWoodB;
      ctx.fill();
      polyPoint(headContour, (ff, lat) => projectScaleMetric3D(fretToScaleMetric(ff), lat * 0.92, -0.02));
      ctx.fillStyle = model.boardWoodA;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = model.bindingCol;
      ctx.stroke();

      for (let tIdx = 0; tIdx < nStr; tIdx++) {
        const ff = model.headStyle === '3x3' ? (-1.5 - (tIdx % 3) * 1.15) : (-1.4 - tIdx * 0.72);
        const side = model.headStyle === '3x3' ? (tIdx < Math.ceil(nStr / 2) ? 1.35 : -1.35) : -1.48;
        const tp = projectScaleMetric3D(fretToScaleMetric(ff), side, -0.02);
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, 4.8 * tp.persp, 0, Math.PI * 2);
        ctx.fillStyle = '#d6d3d1';
        ctx.fill();
        ctx.lineWidth = 1.0;
        ctx.strokeStyle = '#3f3f46';
        ctx.stroke();
      }
      ctx.restore();
    }

    // ---------------------------------------------------------
    // 5. PODSTRUNNICA LUTNICZA W KOLORACH GRYFU APKI (#14100d / #181411)
    // ---------------------------------------------------------
    const fMinNeck = Math.max(-0.25, Math.floor(winStartF) - 1.5);
    const fMaxNeck = Math.min(24.4, Math.ceil(winEndF) + 1.5);
    const drawMinF = Math.max(0, Math.floor(winStartF));
    const drawMaxF = Math.min(24, Math.ceil(winEndF));

    const pStartTop = projectGuitar3D(fMinNeck, nStr - 0.56, 0);
    const pStartBot = projectGuitar3D(fMinNeck, -0.56, 0);
    const pEndTop = projectGuitar3D(fMaxNeck, nStr - 0.56, 0);
    const pEndBot = projectGuitar3D(fMaxNeck, -0.56, 0);
    const pStartSide = projectGuitar3D(fMinNeck, -0.56, -0.40);
    const pEndSide = projectGuitar3D(fMaxNeck, -0.56, -0.40);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pStartSide.x - 10, pStartSide.y + 15);
    ctx.lineTo(pEndSide.x - 10, pEndSide.y + 18);
    ctx.lineTo(pEndTop.x + 8, pEndTop.y + 14);
    ctx.lineTo(pStartTop.x + 6, pStartTop.y + 11);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0,0,0,0.46)';
    ctx.fill();

    const sideGrad = ctx.createLinearGradient(pStartBot.x, pStartBot.y, pEndSide.x, pEndSide.y);
    sideGrad.addColorStop(0, model.sideWoodA);
    sideGrad.addColorStop(1, model.sideWoodB);
    ctx.beginPath();
    ctx.moveTo(pStartBot.x, pStartBot.y);
    ctx.lineTo(pEndBot.x, pEndBot.y);
    ctx.lineTo(pEndSide.x, pEndSide.y);
    ctx.lineTo(pStartSide.x, pStartSide.y);
    ctx.closePath();
    ctx.fillStyle = sideGrad;
    ctx.fill();

    for (let f = drawMinF + 1; f <= drawMaxF; f++) {
      if (INLAY_FRETS.has(f)) {
        const sp = projectGuitar3D(f - 0.5, -0.56, -0.19);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.2 * sp.persp, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 242, 235, 0.72)';
        ctx.fill();
      }
    }

    const woodGrad = ctx.createLinearGradient(pStartTop.x, pStartTop.y, pEndBot.x, pEndBot.y);
    woodGrad.addColorStop(0, model.boardWoodA);
    woodGrad.addColorStop(0.55, model.boardWoodA);
    woodGrad.addColorStop(1, model.boardWoodB);
    ctx.beginPath();
    ctx.moveTo(pStartTop.x, pStartTop.y);
    ctx.lineTo(pEndTop.x, pEndTop.y);
    ctx.lineTo(pEndBot.x, pEndBot.y);
    ctx.lineTo(pStartBot.x, pStartBot.y);
    ctx.closePath();
    ctx.fillStyle = woodGrad;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = model.bindingCol;
    ctx.stroke();

    ctx.save();
    ctx.clip();
    for (let g = 0; g < 12; g++) {
      const sF = -0.55 + (g / 11) * nStr;
      const a = projectGuitar3D(fMinNeck, sF, 0);
      const b = projectGuitar3D(fMaxNeck, sF, 0);
      ctx.strokeStyle = g % 2 === 0 ? 'rgba(0, 0, 0, 0.16)' : 'rgba(255, 255, 255, 0.015)';
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();

    // Markery, progi (stonowane jak na gryfie apki) i numery progów
    const activeFretsSet = new Set((activeEv?.notes || []).map(n => n.fret));
    for (let f = drawMinF; f <= drawMaxF; f++) {
      if (f > 0 && INLAY_FRETS.has(f)) {
        const midF = f - 0.5;
        if (model.inlayShape === 'trapezoid' || model.inlayShape === 'block') {
          const inset = model.inlayShape === 'block' ? 0.52 : 0.72;
          polyPoint([
            [f - 0.72, nStr - 1 - inset],
            [f - 0.28, nStr - 1 - inset - 0.10],
            [f - 0.28, inset + 0.10],
            [f - 0.72, inset]
          ], (ff, ss) => projectGuitar3D(ff, ss, 0.004));
          ctx.fillStyle = model.inlayCol;
          ctx.fill();
        } else {
          const targets = (f === 12 || f === 24) ? [1.25, nStr - 2.25] : [(nStr - 1) * 0.5];
          targets.forEach(sm => {
            const mp = projectGuitar3D(midF, sm, 0.004);
            ctx.beginPath();
            ctx.arc(mp.x, mp.y, 4.6 * mp.persp, 0, Math.PI * 2);
            ctx.fillStyle = model.inlayCol;
            ctx.fill();
          });
        }
      }

      const topW = projectGuitar3D(f, nStr - 0.56, 0.008);
      const botW = projectGuitar3D(f, -0.56, 0.008);
      const topSh = projectGuitar3D(f, nStr - 0.56, 0);
      const botSh = projectGuitar3D(f, -0.56, 0);
      ctx.save();
      if (f === 0) {
        ctx.strokeStyle = '#d6cfc2';
        ctx.lineWidth = 4.8;
      } else {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = 3.2 * topW.persp;
        ctx.beginPath();
        ctx.moveTo(topSh.x + 1.2, topSh.y + 1.2);
        ctx.lineTo(botSh.x + 1.2, botSh.y + 1.2);
        ctx.stroke();
        ctx.strokeStyle = '#5c5147';
        ctx.lineWidth = 1.9 * topW.persp;
      }
      ctx.beginPath();
      ctx.moveTo(topW.x, topW.y);
      ctx.lineTo(botW.x, botW.y);
      ctx.stroke();
      ctx.restore();

      if (f > 0 && f <= 24) {
        const numPt = projectGuitar3D(f - 0.5, nStr + 0.42, 0.02);
        if (numPt.x > 16 && numPt.x < w - 16 && numPt.y > tabBottom + 8 && numPt.y < h - 8) {
          const isLit = activeFretsSet.has(f);
          ctx.save();
          ctx.font = isLit ? '800 17px Inter, system-ui, sans-serif' : '700 13.5px Inter, system-ui, sans-serif';
          ctx.fillStyle = isLit ? '#f39237' : '#9c9288';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(f), numPt.x, numPt.y);
          ctx.restore();
        }
      }
    }

    // ---------------------------------------------------------
    // 6. WARSTWA A: POLA PODSTRUNNICY JAK NA GRYFIE W APCE
    //    (subtelne tło skali + pola zagrywki z taktu + aktywne + następne)
    // ---------------------------------------------------------
    const activeCellMap = new Map();
    for (const cn of activeEv?.notes || []) {
      activeCellMap.set(`${cn.string}:${cn.fret}`, cn);
    }
    const nextCellMap = new Map();
    for (const nn of nextEv?.notes || []) {
      nextCellMap.set(`${nn.string}:${nn.fret}`, nn);
    }
    const phraseCellMap = new Map();
    for (const me of measureEvents) {
      for (const mn of me.notes || []) {
        const key = `${mn.string}:${mn.fret}`;
        if (!phraseCellMap.has(key)) phraseCellMap.set(key, mn);
      }
    }

    // Płynny obwiednia ataku/wybrzmienia aktywnej i poprzedniej nuty (bez skoków!)
    const timeSinceHit = Math.max(0, nowSec - state.hitTimeSec);
    const attackBlend = smoothstep(timeSinceHit / 0.055);
    const prevFade = Math.max(0, 1 - timeSinceHit / 0.34);
    const prevCellSet = new Set((prevEv && prevEv !== activeEv ? prevEv.notes : []).map(n => `${n.string}:${n.fret}`));

    // Delikatna linia prowadząca zagrywkę bieżącego taktu na gryfie
    if (measureEvents.length > 1) {
      const phrasePts = [];
      for (const me of measureEvents) {
        const firstN = me.notes?.[0];
        if (!firstN) continue;
        phrasePts.push(projectGuitar3D(Math.max(0.18, firstN.fret - 0.5), firstN.string, 0.015));
      }
      if (phrasePts.length > 1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(243, 146, 55, 0.24)';
        ctx.lineWidth = 2.0;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        phrasePts.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // Rysuj pola bezpośrednio na podstrunnicy (identyczne kolory co drawFretboard / Studio TAB)
    for (let s = 0; s < nStr; s++) {
      for (let f = drawMinF; f <= drawMaxF; f++) {
        const key = `${s}:${f}`;
        const midi = (openMidis[s] ?? 40) + f;
        const pc = ((midi % 12) + 12) % 12;
        const isActive = activeCellMap.has(key);
        const isNext = nextCellMap.has(key);
        const isPhrase = phraseCellMap.has(key);
        const isPrevFade = prevCellSet.has(key) && prevFade > 0.03;
        const inScale = roles.scalePcs.has(pc);

        if (!isActive && !isNext && !isPhrase && !isPrevFade && !(state.showScaleBg && inScale)) continue;

        const fp = projectGuitar3D(Math.max(0.18, f - 0.5), s, 0.018);
        const roleSt = resolveFretboardRoleStyle(pc, roles);
        const labelTxt = state.showFingers && isActive
          ? String(1 + Math.max(0, Math.min(3, f - (activeEv.anchorFret || 1))))
          : (state.showNoteNames && (isActive || isNext || isPhrase)
              ? midiToNoteNameOnly(midi, accMode)
              : String(f));

        if (isActive) {
          const r = (13.2 + attackBlend * 1.4) * fp.persp;
          ctx.save();
          if (isNext) {
            ctx.beginPath();
            ctx.arc(fp.x, fp.y, r + 3.2, 0, Math.PI * 2);
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([3.5, 2.5]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = roleSt.fill;
          ctx.fill();
          ctx.lineWidth = 2.1;
          ctx.strokeStyle = roleSt.stroke;
          ctx.stroke();

          ctx.fillStyle = roleSt.text;
          ctx.font = `900 ${Math.round(11.5 * fp.persp)}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(labelTxt, fp.x, fp.y + 0.5);
          ctx.restore();
        } else if (isPhrase || isPrevFade) {
          const r = 11.4 * fp.persp;
          const alpha = isPrevFade ? (0.45 + prevFade * 0.45) : 0.72;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = roleSt.fill;
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = isNext ? '#38bdf8' : roleSt.stroke;
          if (isNext) ctx.setLineDash([3.5, 2.5]);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = roleSt.text;
          ctx.font = `800 ${Math.round(10.5 * fp.persp)}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(labelTxt, fp.x, fp.y + 0.5);
          ctx.restore();
        } else if (isNext) {
          const r = 11.2 * fp.persp;
          ctx.save();
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(17, 14, 12, 0.85)';
          ctx.fill();
          ctx.lineWidth = 1.9;
          ctx.strokeStyle = '#38bdf8';
          ctx.setLineDash([3.5, 2.5]);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = '#7dd3fc';
          ctx.font = `800 ${Math.round(10.5 * fp.persp)}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(labelTxt, fp.x, fp.y + 0.5);
          ctx.restore();
        } else if (state.showScaleBg && inScale) {
          const r = 9.4 * fp.persp;
          let bg = 'rgba(148, 163, 184, 0.11)';
          let br = 'rgba(156, 146, 136, 0.34)';
          if (pc === roles.rootPc) {
            bg = 'rgba(243, 146, 55, 0.22)';
            br = 'rgba(243, 146, 55, 0.65)';
          } else if (roles.triadPcs.has(pc)) {
            bg = 'rgba(34, 197, 94, 0.15)';
            br = 'rgba(74, 222, 128, 0.45)';
          }
          ctx.save();
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = bg;
          ctx.fill();
          ctx.lineWidth = 1.1;
          ctx.strokeStyle = br;
          ctx.stroke();

          ctx.fillStyle = '#9c9288';
          ctx.font = `700 ${Math.round(9.2 * fp.persp)}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(midiToNoteNameOnly(midi, accMode), fp.x, fp.y + 0.4);
          ctx.restore();
        }
      }
    }

    // ---------------------------------------------------------
    // 7. STRUNY (STONOWANA STAL + BARDZO SUBTELNA POŚWIATA SZARPNIĘTEJ)
    // ---------------------------------------------------------
    const vibByString = new Map();
    const bendByString = new Map();
    if (activeEv && Array.isArray(activeEv.notes)) {
      for (const cn of activeEv.notes) {
        if (cn.vibrato) vibByString.set(cn.string, cn);
        if (cn.bend > 0) bendByString.set(cn.string, cn);
      }
    }
    const vibBlend = smoothstep((timeSinceHit - 0.04) / 0.12);
    const vibPhase = Math.max(0, timeSinceHit - 0.04) * 32;
    const vibWave = Math.sin(vibPhase) * vibBlend;

    const strBridgeFret = Math.max(fMaxNeck, 26);
    for (let s = 0; s < nStr; s++) {
      const shA = projectGuitar3D(fMinNeck, s, 0);
      const shB = projectGuitar3D(strBridgeFret, s, 0);
      const a = projectGuitar3D(fMinNeck, s, 0.055);
      const b = projectGuitar3D(strBridgeFret, s, 0.055);
      const isStrActive = activeStringsSet.has(s);
      const vibNote = vibByString.get(s) || null;
      const bendNote = bendByString.get(s) || null;
      const bendDelta = bendNote ? Math.min(0.65, bendNote.bend * 0.32) * (s < nStr / 2 ? -1 : 1) : 0;
      const pluckFade = isStrActive ? Math.exp(-timeSinceHit * 2.4) : 0;
      const vibAmp = pluckFade * 2.3;
      const vibOff = vibAmp * Math.sin(nowSec * 36 + s);
      const baseThick = (seq.isBass ? 3.2 : 2.5) - (s / Math.max(1, nStr - 1)) * 1.3;

      const modNote = vibNote || bendNote;
      let vibFret = 0;
      let modStrDelta = 0;
      let pMid = null;
      let shMid = null;
      let pBridgeCtrl = null;
      if (modNote) {
        vibFret = Math.max(0.25, modNote.fret - 0.5);
        modStrDelta = (vibNote ? vibWave * 0.32 : 0) + bendDelta;
        pMid = projectGuitar3D(vibFret, s + modStrDelta, 0.055);
        shMid = projectGuitar3D(vibFret, s + modStrDelta, 0);
        pBridgeCtrl = projectGuitar3D(Math.min(strBridgeFret, (vibFret + strBridgeFret) * 0.5), s + modStrDelta * 1.12, 0.055);
      }

      ctx.save();
      // Cień struny
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
      ctx.lineWidth = baseThick + 0.6;
      ctx.beginPath();
      ctx.moveTo(shA.x, shA.y);
      if (shMid) {
        const shBridgeCtrl = projectGuitar3D(Math.min(strBridgeFret, (vibFret + strBridgeFret) * 0.5), s + modStrDelta * 1.12, 0);
        ctx.lineTo(shMid.x, shMid.y);
        ctx.quadraticCurveTo(shBridgeCtrl.x, shBridgeCtrl.y, shB.x, shB.y);
      } else {
        ctx.lineTo(shB.x, shB.y);
      }
      ctx.stroke();

      if (isStrActive) {
        // Subtelna, wąska poświata aktywnej struny (zero ciężkiego neonu!)
        const glowAlpha = (0.14 + pluckFade * 0.22).toFixed(3);
        ctx.save();
        ctx.shadowColor = `rgba(243, 146, 55, ${(0.25 + pluckFade * 0.30).toFixed(2)})`;
        ctx.shadowBlur = 4;
        ctx.strokeStyle = `rgba(243, 146, 55, ${glowAlpha})`;
        ctx.lineWidth = baseThick + 1.6;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        if (pMid && pBridgeCtrl) {
          ctx.lineTo(pMid.x, pMid.y);
          ctx.quadraticCurveTo(pBridgeCtrl.x, pBridgeCtrl.y, b.x, b.y);
        } else {
          ctx.quadraticCurveTo((a.x + b.x) * 0.5 + vx * vibOff, (a.y + b.y) * 0.5 + vy * vibOff, b.x, b.y);
        }
        ctx.stroke();

        // Wyraźny metaliczny rdzeń szarpniętej struny
        ctx.shadowBlur = 0;
        ctx.strokeStyle = pluckFade > 0.35 ? '#fde68a' : '#e7dfd6';
        ctx.lineWidth = baseThick + 0.55;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        if (pMid && pBridgeCtrl) {
          ctx.lineTo(pMid.x, pMid.y);
          ctx.quadraticCurveTo(pBridgeCtrl.x, pBridgeCtrl.y, b.x, b.y);
        } else {
          ctx.quadraticCurveTo((a.x + b.x) * 0.5 + vx * vibOff, (a.y + b.y) * 0.5 + vy * vibOff, b.x, b.y);
        }
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.strokeStyle = s < 3 ? '#766a5e' : '#8b8074';
        ctx.lineWidth = baseThick;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // ---------------------------------------------------------
    // 8. WARSTWA B: OSOBNA KULKA 3D SKACZĄCA NAD POLAMI GRYFU
    // ---------------------------------------------------------
    if (activeEv && activeEv.notes.length > 0) {
      const beatSec = 60 / Math.max(40, (seq.bpm || 92) * (state.speedPct / 100));
      const evDurSec = Math.max(0.18, (activeEv.durationBeats || 0.75) * beatSec);
      const jumpWindowSec = Math.min(0.30, Math.max(0.10, evDurSec * 0.72));
      const rawT = Math.min(1, timeSinceHit / jumpWindowSec);
      const smoothT = smoothstep(rawT);

      activeEv.notes.forEach((cn, idx) => {
        const destFret = Math.max(0.18, cn.fret - 0.5);
        const destStr = cn.string;
        const midi = (openMidis[destStr] ?? 40) + cn.fret;
        const pc = ((midi % 12) + 12) % 12;
        const roleSt = resolveFretboardRoleStyle(pc, roles);

        const prevVoice = prevEv?.notes?.[Math.min(idx, (prevEv?.notes?.length || 1) - 1)] || null;
        let orbFret = destFret;
        let orbStr = destStr;
        let orbZ = 0.25; // unosi się czysto NAD polami podstrunnicy!
        let pStartTrail = null;

        if (prevVoice && prevEv !== activeEv) {
          const srcFret = Math.max(0.18, prevVoice.fret - 0.5);
          const srcStr = prevVoice.string;
          orbFret = srcFret + (destFret - srcFret) * smoothT;
          orbStr = srcStr + (destStr - srcStr) * smoothT;
          const jumpDist = Math.hypot(destFret - srcFret, (destStr - srcStr) * 0.7);
          const arcBoost = Math.min(0.24, 0.08 + jumpDist * 0.032);
          orbZ = 0.25 + Math.sin(rawT * Math.PI) * arcBoost;
          pStartTrail = projectGuitar3D(srcFret, srcStr, 0.25);
        }
        const noteVibDelta = cn.vibrato ? (vibWave * 0.30) : 0;
        const noteBendDelta = cn.bend > 0 ? Math.min(0.65, cn.bend * 0.32) * (destStr < nStr / 2 ? -1 : 1) : 0;
        orbStr += noteVibDelta + noteBendDelta;

        const orbShadow = projectGuitar3D(orbFret, orbStr, 0.02);
        const orbPt = projectGuitar3D(orbFret, orbStr, orbZ);

        // Smuga łuku skoku między poprzednią pozycją a kulką (łagodnie wygasa po wylądowaniu)
        const trailAlpha = prevVoice && prevEv !== activeEv ? Math.max(0, 1 - rawT * 0.65) : 0;
        if (pStartTrail && trailAlpha > 0.04) {
          const distTrail = Math.hypot(orbPt.x - pStartTrail.x, orbPt.y - pStartTrail.y);
          if (distTrail > 4) {
            const beam = ctx.createLinearGradient(pStartTrail.x, pStartTrail.y, orbPt.x, orbPt.y);
            beam.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
            beam.addColorStop(0.55, `rgba(243, 146, 55, ${(0.28 * trailAlpha).toFixed(3)})`);
            beam.addColorStop(1, `rgba(255, 250, 235, ${(0.72 * trailAlpha).toFixed(3)})`);
            const ctrlX = (pStartTrail.x + orbPt.x) * 0.5 + vx * -8;
            const ctrlY = (pStartTrail.y + orbPt.y) * 0.5 + vy * -8 - 14;

            ctx.save();
            ctx.strokeStyle = beam;
            ctx.lineWidth = 4.2 * orbPt.persp;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(pStartTrail.x, pStartTrail.y);
            ctx.quadraticCurveTo(ctrlX, ctrlY, orbPt.x, orbPt.y);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Cień skaczącej kulki na podstrunnicy pod nią
        const shR = 7.2 * orbShadow.persp;
        ctx.beginPath();
        ctx.arc(orbShadow.x + 1, orbShadow.y + 1.5, shR, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.fill();

        // Osobna kompaktowa kulka 3D nad polami (nie zasłania płaskiego koła gryfu pod nią!)
        const orbR = 8.4 * orbPt.persp;
        const halo = ctx.createRadialGradient(orbPt.x, orbPt.y, orbR * 0.2, orbPt.x, orbPt.y, orbR * 1.9);
        halo.addColorStop(0, 'rgba(255, 252, 240, 0.65)');
        halo.addColorStop(0.45, 'rgba(243, 146, 55, 0.28)');
        halo.addColorStop(1, 'rgba(243, 146, 55, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(orbPt.x, orbPt.y, orbR * 1.9, 0, Math.PI * 2);
        ctx.fill();

        const sphereGrad = ctx.createRadialGradient(
          orbPt.x - orbR * 0.34, orbPt.y - orbR * 0.34, orbR * 0.12,
          orbPt.x, orbPt.y, orbR
        );
        sphereGrad.addColorStop(0, '#ffffff');
        sphereGrad.addColorStop(0.48, '#fef3c7');
        sphereGrad.addColorStop(0.88, roleSt.fill);
        sphereGrad.addColorStop(1, '#451a03');
        ctx.beginPath();
        ctx.arc(orbPt.x, orbPt.y, orbR, 0, Math.PI * 2);
        ctx.fillStyle = sphereGrad;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.stroke();

        // Cyfra progu na samej kulce dla szybkiej orientacji nad struną
        ctx.fillStyle = '#14100d';
        ctx.font = `900 ${Math.round(9.2 * orbPt.persp)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(cn.fret), orbPt.x, orbPt.y + 0.4);
      });
    }

    ctx.restore();
  }

  function tick(nowMs) {
    if (state.destroyed) return;
    if (state.lastFrameMs <= 0) state.lastFrameMs = nowMs;
    const dtSec = Math.min(0.06, Math.max(0.008, (nowMs - state.lastFrameMs) / 1000));
    state.lastFrameMs = nowMs;

    const seq = state.sequence;
    if (state.isPlaying && seq && seq.events.length > 0) {
      const effBpm = Math.max(25, seq.bpm * (state.speedPct / 100));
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

    drawScene(nowMs, dtSec);
    state.rafId = requestAnimationFrame(tick);
  }

  const onSourceChange = () => loadSource(sourceSelect.value);
  const onRefreshClick = () => loadSource(state.sourceId);
  const onModelChange = () => {
    state.modelId = GUITAR_MODELS[modelSelect.value] ? modelSelect.value : 'superstrat';
    state.manualModelChosen = true;
    updateToolbarLabels();
  };
  const onTrackChange = () => {
    const snap = hostApi?.getStudioSongSnapshot?.();
    const idx = parseInt(trackSelect.value, 10) || 0;
    const parsed = snap?.song ? buildEventsFromStudioTrack(snap.song, idx) : null;
    if (parsed) {
      state.studioTrackIdx = idx;
      applySequence(parsed);
    }
  };
  const onSpeedInput = () => {
    state.speedPct = parseInt(speedSlider.value, 10) || 85;
    updateToolbarLabels();
  };
  const onTiltInput = () => {
    state.cameraTilt = (parseInt(tiltSlider.value, 10) || 62) / 100;
  };
  const onLoopClick = () => {
    state.loopEnabled = !state.loopEnabled;
    updateToolbarLabels();
  };
  const onScaleClick = () => {
    state.showScaleBg = !state.showScaleBg;
    updateToolbarLabels();
  };
  const onCamClick = () => {
    state.autoCenterCam = !state.autoCenterCam;
    updateToolbarLabels();
  };
  const onNotesClick = () => {
    state.showNoteNames = !state.showNoteNames;
    updateToolbarLabels();
  };
  const onFingersClick = () => {
    state.showFingers = !state.showFingers;
    updateToolbarLabels();
  };
  const onPrevClick = () => stepEvent(-1);
  const onNextClick = () => stepEvent(1);
  const onKeyDown = (e) => {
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
  refreshBtn.addEventListener('click', onRefreshClick);
  modelSelect.addEventListener('change', onModelChange);
  trackSelect.addEventListener('change', onTrackChange);
  playBtn.addEventListener('click', togglePlay);
  stopBtn.addEventListener('click', stopPlayback);
  prevBtn.addEventListener('click', onPrevClick);
  nextBtn.addEventListener('click', onNextClick);
  loopBtn.addEventListener('click', onLoopClick);
  scaleBtn.addEventListener('click', onScaleClick);
  camBtn.addEventListener('click', onCamClick);
  speedSlider.addEventListener('input', onSpeedInput);
  speedPresets.forEach(btn => {
    btn.addEventListener('click', () => {
      state.speedPct = Number(btn.getAttribute('data-speed')) || 85;
      updateToolbarLabels();
    });
  });
  tiltSlider.addEventListener('input', onTiltInput);
  notesBtn.addEventListener('click', onNotesClick);
  fingersBtn.addEventListener('click', onFingersClick);
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown);

  loadSource(state.sourceId);
  state.rafId = requestAnimationFrame(tick);

  activeInstance = {
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown);
      sourceSelect.removeEventListener('change', onSourceChange);
      refreshBtn.removeEventListener('click', onRefreshClick);
      modelSelect.removeEventListener('change', onModelChange);
      trackSelect.removeEventListener('change', onTrackChange);
      playBtn.removeEventListener('click', togglePlay);
      stopBtn.removeEventListener('click', stopPlayback);
      prevBtn.removeEventListener('click', onPrevClick);
      nextBtn.removeEventListener('click', onNextClick);
      loopBtn.removeEventListener('click', onLoopClick);
      scaleBtn.removeEventListener('click', onScaleClick);
      camBtn.removeEventListener('click', onCamClick);
      speedSlider.removeEventListener('input', onSpeedInput);
      tiltSlider.removeEventListener('input', onTiltInput);
      notesBtn.removeEventListener('click', onNotesClick);
      fingersBtn.removeEventListener('click', onFingersClick);
    }
  };
}
