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
const NECK_WINDOW_SPAN = 6.2;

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
    headStyle: 'ibanez_inline6',
    bodyColorA: '#222225',
    bodyColorB: '#0f0f12',
    bodyEdge: '#3e3e46',
    boardWoodA: '#171513',
    boardWoodB: '#110f0d',
    sideWoodA: '#42362a',
    sideWoodB: '#231b14',
    bindingCol: '#57534e',
    inlayShape: 'sharktooth',
    inlayCol: 'rgba(229, 231, 235, 0.34)',
    joinFret: 17.5
  },
  lespaul: {
    id: 'lespaul',
    label: 'Elektryczna · Les Paul (Goldtop)',
    bodyStyle: 'singlecut',
    headStyle: '3x3',
    bodyColorA: '#c6932b',
    bodyColorB: '#6a470f',
    bodyEdge: '#e6c97a',
    boardWoodA: '#261710',
    boardWoodB: '#160d09',
    sideWoodA: '#543522',
    sideWoodB: '#2a180d',
    bindingCol: '#ebe0c9',
    inlayShape: 'trapezoid',
    inlayCol: 'rgba(245, 240, 230, 0.34)',
    joinFret: 15.8
  },
  acoustic: {
    id: 'acoustic',
    label: 'Akustyczna · Dreadnought',
    bodyStyle: 'acoustic',
    headStyle: '3x3',
    bodyColorA: '#8b5e38',
    bodyColorB: '#382414',
    bodyEdge: '#e4d3ba',
    boardWoodA: '#1b1410',
    boardWoodB: '#110c09',
    sideWoodA: '#4c301e',
    sideWoodB: '#28180e',
    bindingCol: '#d6c6ae',
    inlayShape: 'dot',
    inlayCol: 'rgba(245, 240, 232, 0.24)',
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
    inlayCol: 'rgba(235, 240, 248, 0.20)',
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
    labelMode: 'notes', // 'frets' | 'notes' | 'order'
    showFingers: false,
    cameraTilt: 0.0,
    guitarZoom: 1.0,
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
    targetCenterMm: 185
  };

  stageEl.innerHTML = `
    <div id="labVizRoot" style="display:flex;flex-direction:column;height:calc(100vh - 86px);min-height:460px;max-height:calc(100vh - 72px);background:var(--bg-main, #110e0c);border:1px solid var(--border, #332b24);border-radius:12px;overflow:hidden;color:var(--text, #f5f2eb);user-select:none;">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:9px 13px;background:var(--bg-panel, #181411);border-bottom:1px solid var(--border, #332b24);flex:0 0 auto;">
        <span style="font-size:11px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--accent, #f39237);background:rgba(243,146,55,0.12);border:1px solid rgba(243,146,55,0.38);border-radius:999px;padding:3px 9px;flex:0 0 auto;">Wizualizer 3D · Lab</span>
        <select id="labVizSourceSelect" style="width:auto;flex:0 0 auto;background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 9px;font-size:12px;font-weight:600;max-width:250px;">
          <option value="studio_song">Studio TAB: bieżący utwór</option>
          <option value="composer_prog">Kompozytor: bieżąca progresja</option>
          ${lessons.map(l => `<option value="${l.id}">${l.title}</option>`).join('')}
        </select>
        <select id="labVizTrackSelect" style="display:none;width:auto;flex:0 0 auto;background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:12px;max-width:165px;"></select>
        <button id="labVizRefreshBtn" type="button" title="Pobierz aktualny utwór ze Studio TAB / Kompozytora" style="background:var(--bg-card, #211c18);color:var(--text, #f5f2eb);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 9px;font-size:11.5px;font-weight:700;cursor:pointer;flex:0 0 auto;">↻ Odśwież</button>
        <select id="labVizModelSelect" title="Model gitary 3D" style="width:auto;flex:0 0 auto;background:var(--bg-card, #211c18);color:var(--accent, #f39237);border:1px solid rgba(243,146,55,0.36);border-radius:7px;padding:5px 8px;font-size:12px;font-weight:700;">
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
          <div style="display:inline-flex;gap:2px;background:var(--bg-main, #110e0c);padding:2px;border-radius:7px;border:1px solid var(--border, #332b24);" title="Oznaczenie dźwięków na gryfie">
            <button type="button" class="lab-label-mode" data-label-mode="frets" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:3px 7px;font-size:11px;font-weight:700;cursor:pointer;">Progi</button>
            <button type="button" class="lab-label-mode" data-label-mode="notes" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:3px 7px;font-size:11px;font-weight:700;cursor:pointer;">Nuty</button>
            <button type="button" class="lab-label-mode" data-label-mode="order" style="background:transparent;color:var(--text-muted, #9ca3af);border:none;border-radius:5px;padding:3px 7px;font-size:11px;font-weight:700;cursor:pointer;">Kolejność 1-2-3</button>
          </div>
          <button id="labVizFingersBtn" type="button" style="background:var(--bg-card, #211c18);color:var(--text-muted, #9ca3af);border:1px solid var(--border, #332b24);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;">Palce 1–4</button>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted, #9ca3af);" title="Skalowanie gitary (również kółko myszy na płótnie, dwuklik = reset)">
            Skala
            <input id="labVizZoomSlider" type="range" min="55" max="165" step="5" value="${Math.round(state.guitarZoom * 100)}" style="width:54px;accent-color:var(--accent, #f39237);">
            <span id="labVizZoomLabel" style="font-variant-numeric:tabular-nums;min-width:34px;font-weight:700;color:var(--accent, #f39237);">100%</span>
          </label>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted, #9ca3af);" title="Kąt i perspektywa 3D z widoku grającego (dwuklik = reset)">
            Kąt 3D
            <input id="labVizTiltSlider" type="range" min="0" max="100" step="1" value="${Math.round(state.cameraTilt * 100)}" style="width:52px;accent-color:var(--accent, #f39237);">
          </label>
        </div>
      </div>

      <div id="labVizMetaStrip" style="display:flex;align-items:center;justify-content:space-between;padding:5px 14px;background:var(--bg-panel, #181411);border-bottom:1px solid var(--border, #332b24);font-size:12px;flex:0 0 auto;">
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

      <div id="labVizCanvasWrap" style="position:relative;flex:1 1 0;min-height:0;width:100%;overflow:hidden;background:radial-gradient(ellipse at 52% 48%, #1d1713 0%, #110e0c 62%, #0a0807 100%);">
        <canvas id="labVizCanvas" style="position:absolute;inset:0;display:block;width:100%;height:100%;"></canvas>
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
  const labelModeBtns = stageEl.querySelectorAll('.lab-label-mode');
  const fingersBtn = stageEl.querySelector('#labVizFingersBtn');
  const zoomSlider = stageEl.querySelector('#labVizZoomSlider');
  const zoomLabel = stageEl.querySelector('#labVizZoomLabel');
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
    labelModeBtns.forEach(btn => {
      const mode = btn.getAttribute('data-label-mode');
      const act = (state.labelMode === mode);
      btn.style.background = act ? 'var(--accent, #f39237)' : 'transparent';
      btn.style.color = act ? '#14100d' : 'var(--text-muted, #9ca3af)';
    });
    fingersBtn.style.background = state.showFingers ? 'rgba(34,197,94,0.18)' : 'var(--bg-card, #211c18)';
    fingersBtn.style.color = state.showFingers ? '#4ade80' : 'var(--text-muted, #9ca3af)';
    if (zoomSlider) zoomSlider.value = String(Math.round(state.guitarZoom * 100));
    if (zoomLabel) zoomLabel.textContent = `${Math.round(state.guitarZoom * 100)}%`;
    if (tiltSlider) tiltSlider.value = String(Math.round(state.cameraTilt * 100));
    modelSelect.value = state.modelId;
    if (seq) titleText.textContent = seq.title;
  }

  function fretToPhysicalMm(f, scaleLenMm = 648) {
    const clamped = Math.max(-8, Math.min(36, Number(f) || 0));
    if (clamped >= 0) {
      return scaleLenMm * (1 - Math.pow(2, -clamped / 12));
    }
    return clamped * (scaleLenMm * (Math.LN2 / 12));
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
    const initCenterFret = computeCenterFretForEvents(initSlice.length > 0 ? initSlice : seq.events.slice(0, 6));
    const scaleLenMm = (seq.isBass || (seq.openMidis && seq.openMidis.length === 4)) ? 864 : 648;
    const initCenterMm = fretToPhysicalMm(Math.max(0.5, initCenterFret - 0.5), scaleLenMm);
    state.camCenterMm = initCenterMm;
    state.camVelMm = 0;
    state.targetCenterMm = initCenterMm;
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
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(420, Math.floor(canvasWrap.clientWidth || 960));
    const h = Math.max(320, Math.floor(canvasWrap.clientHeight || 540));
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
    const isBassModel = Boolean(seq.isBass || nStr === 4 || model.id === 'bass');
    const scaleLenMm = isBassModel ? 864 : 648;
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
    const playheadX = Math.min(w * 0.34, 310);
    const pxPerBeat = Math.max(82, Math.min(126, w * 0.11));

    const events = seq.events;
    const activeEv = state.activeEventIdx >= 0 ? events[state.activeEventIdx] : null;
    const prevEv = state.prevEventIdx >= 0 ? events[state.prevEventIdx] : null;
    const nextEv = (state.activeEventIdx >= 0 && state.activeEventIdx + 1 < events.length)
      ? events[state.activeEventIdx + 1]
      : null;
    const activeStringsSet = new Set((activeEv?.notes || []).map(n => n.string));

    function drawTabOverlay() {
      const tabBg = ctx.createLinearGradient(0, 0, 0, tabBottom + 20);
      tabBg.addColorStop(0, 'rgba(17, 14, 12, 0.96)');
      tabBg.addColorStop(0.80, 'rgba(17, 14, 12, 0.82)');
      tabBg.addColorStop(1, 'rgba(17, 14, 12, 0.0)');
      ctx.fillStyle = tabBg;
      ctx.fillRect(0, 0, w, tabBottom + 20);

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
    }

    // ---------------------------------------------------------
    // 2. GEOMETRIA FIZYCZNA W MM + KAMERA 3D Z PERSPEKTYWY GRAJĄCEGO
    // ---------------------------------------------------------
    const fretToMm = (f) => fretToPhysicalMm(f, scaleLenMm);
    const neckHalfW = (xMm) => {
      const t = Math.max(0, Math.min(1, xMm / (scaleLenMm * 0.75)));
      return isBassModel ? (19.5 + t * 11.5) : (21.5 + t * 7.0);
    };
    const stringYMm = (xMm, sFloat) => {
      const hw = neckHalfW(xMm);
      const usable = Math.max(8, hw - 3.6);
      const norm = 1 - 2 * (sFloat / Math.max(1, nStr - 1));
      return norm * usable;
    };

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

    const tilt = Math.max(0, Math.min(1, state.cameraTilt));
    const zoom = Math.max(0.55, Math.min(1.65, state.guitarZoom));
    const stageH = Math.max(200, h - tabBottom);
    const centerX = w * 0.50;
    const centerY = tabBottom + stageH * 0.50;

    // Widok grającego: domyślnie (tilt=0) łagodny, lekki skos (~14°), suwak zwiększa perspektywę do ~29°
    const yawRad = ((10 + tilt * 16) * Math.PI) / 180;
    const pitchRad = ((12 + tilt * 18) * Math.PI) / 180;
    const rollRad = ((16 + tilt * 22) * Math.PI) / 180;
    const camDist = 475 / zoom;
    const minDim = Math.min(w * 0.58, stageH);
    const focalPx = minDim * 2.45;

    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);
    const dirX = sinY * cosP;
    const dirY = sinP;
    const dirZ = cosY * cosP;
    const camX = state.camCenterMm + camDist * dirX;
    const camY = camDist * dirY;
    const camZ = camDist * dirZ;
    const fwdX = -dirX;
    const fwdY = -dirY;
    const fwdZ = -dirZ;
    const r0Len = Math.hypot(-fwdZ, fwdX) || 1;
    const r0x = -fwdZ / r0Len;
    const r0y = 0;
    const r0z = fwdX / r0Len;
    const d0x = r0y * fwdZ - r0z * fwdY;
    const d0y = r0z * fwdX - r0x * fwdZ;
    const d0z = r0x * fwdY - r0y * fwdX;
    const cosR = Math.cos(rollRad);
    const sinR = Math.sin(rollRad);

    function projectWorldMm(xMm, yMm, zMm = 0) {
      const vxW = xMm - camX;
      const vyW = yMm - camY;
      const vzW = zMm - camZ;
      const rawDepth = vxW * fwdX + vyW * fwdY + vzW * fwdZ;
      const behind = rawDepth <= 45;
      const depth = Math.max(45, rawDepth);
      const pxPerMm = focalPx / depth;
      const sx0 = (vxW * r0x + vyW * r0y + vzW * r0z) * pxPerMm;
      const sy0 = (vxW * d0x + vyW * d0y + vzW * d0z) * pxPerMm;
      return {
        x: centerX + sx0 * cosR - sy0 * sinR,
        y: centerY + sx0 * sinR + sy0 * cosR,
        depth,
        pxPerMm,
        behind
      };
    }

    function projectGuitar3D(fretFloat, stringFloat, zMm = 0) {
      const xMm = fretToMm(fretFloat);
      return projectWorldMm(xMm, stringYMm(xMm, stringFloat), zMm);
    }

    function clipSegmentToNear(p1, p2, minDepth = 65) {
      const d1 = (p1[0] - camX) * fwdX + (p1[1] - camY) * fwdY + (p1[2] - camZ) * fwdZ;
      const d2 = (p2[0] - camX) * fwdX + (p2[1] - camY) * fwdY + (p2[2] - camZ) * fwdZ;
      if (d1 <= minDepth && d2 <= minDepth) return null;
      let a = p1;
      let b = p2;
      if (d1 < minDepth) {
        const t = (minDepth - d1) / (d2 - d1);
        a = [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t, p1[2] + (p2[2] - p1[2]) * t];
      } else if (d2 < minDepth) {
        const t = (minDepth - d1) / (d2 - d1);
        b = [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t, p1[2] + (p2[2] - p1[2]) * t];
      }
      return [projectWorldMm(a[0], a[1], a[2]), projectWorldMm(b[0], b[1], b[2])];
    }

    function tracePoly(pts2d) {
      if (!pts2d || pts2d.length < 3) return;
      ctx.beginPath();
      pts2d.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
    }

    function projectPathCmds(cmds, zMm = 0) {
      const projected = [];
      for (const cmd of cmds) {
        const op = cmd[0];
        if (op === 'M' || op === 'L') {
          const p = projectWorldMm(cmd[1], cmd[2], zMm);
          if (p.behind) return null;
          projected.push([op, p]);
        } else if (op === 'Q') {
          const p1 = projectWorldMm(cmd[1], cmd[2], zMm);
          const p2 = projectWorldMm(cmd[3], cmd[4], zMm);
          if (p1.behind || p2.behind) return null;
          projected.push(['Q', p1, p2]);
        } else if (op === 'C') {
          const p1 = projectWorldMm(cmd[1], cmd[2], zMm);
          const p2 = projectWorldMm(cmd[3], cmd[4], zMm);
          const p3 = projectWorldMm(cmd[5], cmd[6], zMm);
          if (p1.behind || p2.behind || p3.behind) return null;
          projected.push(['C', p1, p2, p3]);
        } else if (op === 'Z') {
          projected.push(['Z']);
        }
      }
      return projected;
    }

    function traceProjectedCmds(projected) {
      if (!projected || projected.length === 0) return;
      ctx.beginPath();
      for (const item of projected) {
        const op = item[0];
        if (op === 'M') ctx.moveTo(item[1].x, item[1].y);
        else if (op === 'L') ctx.lineTo(item[1].x, item[1].y);
        else if (op === 'Q') ctx.quadraticCurveTo(item[1].x, item[1].y, item[2].x, item[2].y);
        else if (op === 'C') ctx.bezierCurveTo(item[1].x, item[1].y, item[2].x, item[2].y, item[3].x, item[3].y);
        else if (op === 'Z') ctx.closePath();
      }
    }

    function isProjectedOnScreen(projected, minX = -320, maxX = w + 320) {
      if (!projected) return false;
      for (const item of projected) {
        for (let i = 1; i < item.length; i++) {
          const pt = item[i];
          if (pt && pt.x > minX && pt.x < maxX) return true;
        }
      }
      return false;
    }

    function drawBox3D(x1, y1, x2, y2, zTop, zBot, fillCol, strokeCol, lineW = 1.1) {
      const pts = [
        projectWorldMm(x1, y1, zTop),
        projectWorldMm(x2, y1, zTop),
        projectWorldMm(x2, y2, zTop),
        projectWorldMm(x1, y2, zTop)
      ];
      if (pts.some(p => p.behind)) return;
      if (zBot < zTop) {
        const side = [
          pts[3],
          pts[2],
          projectWorldMm(x2, y2, zBot),
          projectWorldMm(x1, y2, zBot)
        ];
        if (!side.some(p => p.behind)) {
          tracePoly(side);
          ctx.fillStyle = 'rgba(0,0,0,0.45)';
          ctx.fill();
        }
      }
      tracePoly(pts);
      ctx.fillStyle = fillCol;
      ctx.fill();
      if (strokeCol) {
        ctx.lineWidth = lineW;
        ctx.strokeStyle = strokeCol;
        ctx.stroke();
      }
    }

    // ---------------------------------------------------------
    // 3. KORPUS GITARY 3D (MINIMALISTYCZNE KULTOWE SYLWETKI BEZ LOGO)
    // ---------------------------------------------------------
    const joinX = fretToMm(model.joinFret);
    const bridgeX = scaleLenMm;
    let bodyCmds = [];
    if (model.bodyStyle === 'acoustic') {
      // Klasyczny Dreadnought: płaska stopka, miękkie ramiona, bez przesadnej talii
      bodyCmds = [
        ['M', joinX + 4, -46],
        ['C', joinX + 18, -112, joinX + 58, -148, joinX + 112, -146],
        ['C', joinX + 150, -144, joinX + 168, -132, joinX + 196, -134],
        ['C', joinX + 232, -136, joinX + 266, -190, bridgeX + 56, -192],
        ['C', bridgeX + 118, -192, bridgeX + 138, -136, bridgeX + 138, -56],
        ['L', bridgeX + 138, 56],
        ['C', bridgeX + 138, 136, bridgeX + 118, 192, bridgeX + 56, 192],
        ['C', joinX + 266, 190, joinX + 232, 136, joinX + 196, 134],
        ['C', joinX + 168, 132, joinX + 150, 144, joinX + 112, 146],
        ['C', joinX + 58, 148, joinX + 18, 112, joinX + 4, 46],
        ['Z']
      ];
    } else if (model.bodyStyle === 'singlecut') {
      // Styl Les Paul Goldtop: okrągły górny bark + ostry dolny cutaway
      bodyCmds = [
        ['M', joinX + 4, -30],
        ['C', joinX - 8, -76, joinX + 16, -118, joinX + 58, -118],
        ['C', joinX + 94, -118, joinX + 108, -94, joinX + 138, -104],
        ['C', joinX + 178, -118, joinX + 216, -166, bridgeX + 44, -166],
        ['C', bridgeX + 114, -166, bridgeX + 134, -92, bridgeX + 134, 0],
        ['C', bridgeX + 134, 96, bridgeX + 112, 168, bridgeX + 40, 168],
        ['C', joinX + 214, 168, joinX + 172, 114, joinX + 134, 102],
        ['C', joinX + 102, 92, joinX + 78, 118, joinX + 48, 116],
        ['Q', joinX + 26, 114, joinX + 32, 92],
        ['Q', joinX + 38, 62, joinX + 12, 42],
        ['L', joinX + 4, 30],
        ['Z']
      ];
    } else if (model.bodyStyle === 'offsetbass') {
      // Styl Jazz Bass: przesunięta talia i smukłe offsetowe rogi
      bodyCmds = [
        ['M', joinX, -32],
        ['C', joinX - 24, -44, joinX - 56, -78, joinX - 82, -96],
        ['Q', joinX - 96, -106, joinX - 78, -112],
        ['C', joinX - 42, -120, joinX + 16, -72, joinX + 54, -94],
        ['C', joinX + 108, -126, joinX + 172, -158, bridgeX + 50, -158],
        ['C', bridgeX + 116, -158, bridgeX + 132, -74, bridgeX + 124, 14],
        ['C', bridgeX + 116, 104, bridgeX + 92, 166, bridgeX + 22, 162],
        ['C', joinX + 160, 152, joinX + 104, 96, joinX + 56, 102],
        ['C', joinX + 24, 106, joinX - 18, 104, joinX - 38, 86],
        ['Q', joinX - 46, 78, joinX - 28, 66],
        ['Q', joinX + 2, 44, joinX, 32],
        ['Z']
      ];
    } else {
      // Styl Ibanez RG Superstrat: ostre rogi i głębokie wklęsłe wcięcia cutaway
      bodyCmds = [
        ['M', joinX, -29],
        ['C', joinX - 14, -46, joinX - 40, -78, joinX - 72, -100],
        ['Q', joinX - 84, -108, joinX - 70, -114],
        ['C', joinX - 38, -122, joinX + 8, -72, joinX + 52, -94],
        ['C', joinX + 112, -124, joinX + 178, -148, bridgeX + 42, -148],
        ['C', bridgeX + 104, -148, bridgeX + 122, -78, bridgeX + 122, 0],
        ['C', bridgeX + 122, 80, bridgeX + 102, 148, bridgeX + 40, 148],
        ['C', joinX + 176, 148, joinX + 110, 122, joinX + 56, 94],
        ['C', joinX + 16, 74, joinX - 22, 108, joinX - 46, 96],
        ['Q', joinX - 56, 90, joinX - 44, 78],
        ['Q', joinX - 10, 50, joinX, 29],
        ['Z']
      ];
    }

    const bodyTopProj = projectPathCmds(bodyCmds, -3.5);
    const bodySideProj = projectPathCmds(bodyCmds, -20);
    const bodyShadowProj = projectPathCmds(bodyCmds, -30);
    const bodyVisible = isProjectedOnScreen(bodyTopProj, -260, w + 280) && bodySideProj;

    if (bodyVisible) {
      ctx.save();
      traceProjectedCmds(bodyShadowProj);
      ctx.fillStyle = 'rgba(0,0,0,0.44)';
      ctx.fill();

      traceProjectedCmds(bodySideProj);
      ctx.fillStyle = model.bodyColorB;
      ctx.fill();

      const pBodyCenter = projectWorldMm((joinX + bridgeX) * 0.50, -10, -3.5);
      const pBodyRim = projectWorldMm(bridgeX + 80, 150, -3.5);
      const rad = Math.max(70, Math.hypot(pBodyRim.x - pBodyCenter.x, pBodyRim.y - pBodyCenter.y));
      const bodyGrad = ctx.createRadialGradient(pBodyCenter.x, pBodyCenter.y, rad * 0.14, pBodyCenter.x, pBodyCenter.y, rad);
      bodyGrad.addColorStop(0, model.bodyColorA);
      bodyGrad.addColorStop(1, model.bodyColorB);
      traceProjectedCmds(bodyTopProj);
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.lineWidth = (model.id === 'lespaul' || model.id === 'acoustic') ? 2.4 : 1.5;
      ctx.strokeStyle = model.bodyEdge;
      ctx.stroke();

      if (model.bodyStyle === 'acoustic') {
        const holeX = Math.max(fretToMm(24.35) + 48, joinX + 102);
        const holePt = projectWorldMm(holeX, 0, -3.2);
        const holeRx = projectWorldMm(holeX + 46, 0, -3.2);
        const holeRy = projectWorldMm(holeX, 46, -3.2);
        const rx = Math.hypot(holeRx.x - holePt.x, holeRx.y - holePt.y);
        const ry = Math.hypot(holeRy.x - holePt.x, holeRy.y - holePt.y);
        const rot = Math.atan2(holeRx.y - holePt.y, holeRx.x - holePt.x);
        ctx.beginPath();
        ctx.ellipse(holePt.x, holePt.y, Math.max(8, rx), Math.max(8, ry), rot, 0, Math.PI * 2);
        ctx.fillStyle = '#0c0806';
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, 2.0 * holePt.pxPerMm);
        ctx.strokeStyle = '#d6c6ae';
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(holePt.x, holePt.y, Math.max(10, rx * 1.13), Math.max(10, ry * 1.13), rot, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1.0, 1.0 * holePt.pxPerMm);
        ctx.strokeStyle = 'rgba(214, 198, 174, 0.55)';
        ctx.stroke();

        // Łezkowaty pickguard poniżej otworu
        const pgProj = projectPathCmds([
          ['M', holeX - 2, 46],
          ['C', holeX + 46, 46, holeX + 78, 84, holeX + 48, 120],
          ['C', holeX + 24, 130, holeX - 8, 104, holeX - 16, 70],
          ['Q', holeX - 18, 50, holeX - 2, 46],
          ['Z']
        ], -2.8);
        if (pgProj) {
          traceProjectedCmds(pgProj);
          ctx.fillStyle = '#29150d';
          ctx.fill();
          ctx.lineWidth = 1.0;
          ctx.strokeStyle = 'rgba(220, 195, 165, 0.35)';
          ctx.stroke();
        }

        // Palisandrowy mostek akustyka z białym siodełkiem
        drawBox3D(bridgeX - 12, -58, bridgeX + 20, 58, -1.0, -3.2, '#2a1810', '#4a2e1e', 1.1);
        drawBox3D(bridgeX - 2, -38, bridgeX + 2, 38, 0.2, -1.0, '#f5f2eb', null);
      } else if (model.bodyStyle === 'singlecut') {
        // Les Paul Goldtop: kremowy pickguard, przełącznik na górnym barku, 2 chromowane humbuckery, Tune-O-Matic + Stopbar, 4 gałki
        const neckPuX = Math.max(fretToMm(24.35) + 23, joinX + 62);
        const bridgePuX = bridgeX - 50;
        const lpPg = projectPathCmds([
          ['M', neckPuX - 28, 38],
          ['L', bridgeX - 30, 38],
          ['Q', bridgeX - 26, 72, joinX + 102, 102],
          ['C', joinX + 76, 108, joinX + 52, 92, joinX + 42, 66],
          ['Q', joinX + 36, 48, neckPuX - 28, 38],
          ['Z']
        ], -2.0);
        if (lpPg) {
          traceProjectedCmds(lpPg);
          ctx.fillStyle = '#efe5cf';
          ctx.fill();
          ctx.lineWidth = 1.0;
          ctx.strokeStyle = '#c5b89a';
          ctx.stroke();
        }

        // Przełącznik 3-poz. z kremowym krążkiem na górnym ramieniu
        const swPt = projectWorldMm(joinX + 58, -86, -2.0);
        if (!swPt.behind) {
          ctx.beginPath();
          ctx.arc(swPt.x, swPt.y, Math.max(4.5, 9.5 * swPt.pxPerMm), 0, Math.PI * 2);
          ctx.fillStyle = '#efe5cf';
          ctx.fill();
          ctx.lineWidth = 0.9;
          ctx.strokeStyle = '#a89a7e';
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(swPt.x, swPt.y, Math.max(2.2, 3.6 * swPt.pxPerMm), 0, Math.PI * 2);
          ctx.fillStyle = '#d4d4d8';
          ctx.fill();
        }

        // 2 chromowane humbuckery w kremowych ramkach
        [neckPuX, bridgePuX].forEach(px => {
          drawBox3D(px - 20, -41, px + 20, 41, -2.0, -3.2, '#efe5cf', '#bcae92', 1.0);
          drawBox3D(px - 15, -34, px + 15, 34, -0.8, -2.0, '#d4d4d8', '#71717a', 1.0);
          for (let s = 0; s < nStr; s++) {
            const sp = projectWorldMm(px + 6, stringYMm(px, s), -0.6);
            if (!sp.behind) {
              ctx.beginPath();
              ctx.arc(sp.x, sp.y, Math.max(1.1, 1.3 * sp.pxPerMm), 0, Math.PI * 2);
              ctx.fillStyle = '#52525b';
              ctx.fill();
            }
          }
        });

        // Mostek Tune-O-Matic + osobny strunociąg Stopbar
        drawBox3D(bridgeX - 7, -42, bridgeX + 7, 42, -0.6, -2.8, '#d4d4d8', '#52525b', 1.0);
        drawBox3D(bridgeX + 32, -45, bridgeX + 44, 45, -1.0, -2.8, '#d4d4d8', '#52525b', 1.0);

        // 4 złoto-bursztynowe pokrętła
        [[bridgeX - 22, 86], [bridgeX + 20, 78], [bridgeX - 28, 122], [bridgeX + 16, 114]].forEach(([km, ky]) => {
          const kp = projectWorldMm(km, ky, -1.5);
          if (kp.behind) return;
          ctx.beginPath();
          ctx.arc(kp.x, kp.y, Math.max(3.6, 6.2 * kp.pxPerMm), 0, Math.PI * 2);
          ctx.fillStyle = '#d97706';
          ctx.fill();
          ctx.lineWidth = 1.1;
          ctx.strokeStyle = '#fde68a';
          ctx.stroke();
        });
      } else if (model.bodyStyle === 'offsetbass') {
        // Jazz Bass: 2 przetworniki J-style, płytka potencjometrów i 4-siodełkowy mostek
        const neckPuX = Math.max(fretToMm(24.35) + 22, joinX + 80);
        const bridgePuX = bridgeX - 58;
        [neckPuX, bridgePuX].forEach(px => {
          drawBox3D(px - 10, -44, px + 10, 44, -1.2, -3.0, '#17171a', '#3f3f46', 1.0);
        });
        drawBox3D(bridgeX - 10, -38, bridgeX + 16, 38, -0.8, -3.0, '#d4d4d8', '#52525b', 1.0);
        const plateProj = projectPathCmds([
          ['M', bridgeX - 66, 66],
          ['Q', bridgeX - 10, 56, bridgeX + 42, 72],
          ['Q', bridgeX + 46, 98, bridgeX - 62, 98],
          ['Z']
        ], -2.2);
        if (plateProj) {
          traceProjectedCmds(plateProj);
          ctx.fillStyle = '#d4d4d8';
          ctx.fill();
          ctx.lineWidth = 1.0;
          ctx.strokeStyle = '#52525b';
          ctx.stroke();
        }
        [[bridgeX - 44, 80], [bridgeX - 12, 76], [bridgeX + 20, 82]].forEach(([km, ky]) => {
          const kp = projectWorldMm(km, ky, -1.2);
          if (kp.behind) return;
          ctx.beginPath();
          ctx.arc(kp.x, kp.y, Math.max(3.2, 5.2 * kp.pxPerMm), 0, Math.PI * 2);
          ctx.fillStyle = '#18181b';
          ctx.fill();
          ctx.lineWidth = 1.1;
          ctx.strokeStyle = '#a1a1aa';
          ctx.stroke();
        });
      } else {
        // Ibanez RG Stealth: 2 czarne humbuckery, stały czarny mostek hardtail, szczelina przełącznika, 2 gałki
        const neckPuX = Math.max(fretToMm(24.35) + 22, joinX + 56);
        const bridgePuX = bridgeX - 44;
        [neckPuX, bridgePuX].forEach(px => {
          drawBox3D(px - 18, -38, px + 18, 38, -2.0, -3.2, '#18181b', '#3f3f46', 1.0);
          drawBox3D(px - 14, -33, px + 14, 33, -1.0, -2.0, '#111113', '#27272a', 0.9);
        });
        drawBox3D(bridgeX - 12, -39, bridgeX + 18, 39, -0.8, -3.0, '#18181b', '#52525b', 1.1);
        const swA = projectWorldMm(bridgeX - 46, 56, -2.4);
        const swB = projectWorldMm(bridgeX - 24, 62, -2.4);
        if (!swA.behind && !swB.behind) {
          ctx.strokeStyle = '#09090b';
          ctx.lineWidth = Math.max(2.0, 2.2 * swA.pxPerMm);
          ctx.beginPath();
          ctx.moveTo(swA.x, swA.y);
          ctx.lineTo(swB.x, swB.y);
          ctx.stroke();
        }
        [[bridgeX - 48, 84], [bridgeX + 14, 102]].forEach(([km, ky]) => {
          const kp = projectWorldMm(km, ky, -1.4);
          if (kp.behind) return;
          ctx.beginPath();
          ctx.arc(kp.x, kp.y, Math.max(3.6, 6.2 * kp.pxPerMm), 0, Math.PI * 2);
          ctx.fillStyle = '#18181b';
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = '#52525b';
          ctx.stroke();
        });
      }
      ctx.restore();
    }

    // ---------------------------------------------------------
    // 4. GŁÓWKA GITARY 3D (KULTOWE KSZTAŁTY, KLUCZE NA KRAWĘDZI, RÓWNOLEGŁE STRUNY)
    // ---------------------------------------------------------
    let headCmds = [];
    if (model.headStyle === '3x3') {
      // Open-book (Les Paul / Akustyk)
      headCmds = [
        ['M', -2, -21.5],
        ['Q', -20, -24, -34, -33],
        ['L', -150, -39],
        ['Q', -158, -18, -148, 0],
        ['Q', -158, 18, -150, 39],
        ['L', -34, 33],
        ['Q', -20, 24, -2, 21.5],
        ['Z']
      ];
    } else if (model.headStyle === 'inline4') {
      // Jazz Bass 4-inline
      headCmds = [
        ['M', -2, -20],
        ['Q', -22, -26, -40, -32],
        ['L', -138, -36],
        ['C', -170, -36, -182, -10, -162, 14],
        ['Q', -136, 30, -96, 18],
        ['Q', -46, 10, -2, 20],
        ['Z']
      ];
    } else {
      // Ibanez RG 6-inline: prosta górna krawędź + ostry szpic + wyprofilowana dolna krawędź
      headCmds = [
        ['M', -2, -21.5],
        ['L', -14, -23],
        ['L', -184, -52],
        ['L', -154, -18],
        ['Q', -122, 16, -78, 22],
        ['Q', -30, 26, -2, 21.5],
        ['Z']
      ];
    }

    const headTopProj = projectPathCmds(headCmds, -2);
    const headSideProj = projectPathCmds(headCmds, -13);
    const headVisible = isProjectedOnScreen(headTopProj, -260, w + 180) && headSideProj;
    if (headVisible) {
      ctx.save();
      traceProjectedCmds(headSideProj);
      ctx.fillStyle = model.id === 'superstrat' ? '#c8a87e' : model.sideWoodB;
      ctx.fill();
      traceProjectedCmds(headTopProj);
      ctx.fillStyle = model.id === 'superstrat' ? '#141417' : model.boardWoodA;
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = model.bindingCol;
      ctx.stroke();

      // Dzwonek pręta regulacyjnego przy siodełku (czysto geometryczny detal)
      const trProj = projectPathCmds([
        ['M', -4, -7],
        ['Q', -22, -4, -28, 0],
        ['Q', -22, 4, -4, 7],
        ['Z']
      ], -1.2);
      if (trProj) {
        traceProjectedCmds(trProj);
        ctx.fillStyle = '#09090b';
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = '#52525b';
        ctx.stroke();
      }

      const pegButtonCol = (model.id === 'lespaul') ? '#efe5cf' : (model.id === 'superstrat' ? '#1e1e24' : '#d4d4d8');
      const pegStrokeCol = (model.id === 'lespaul') ? '#a89a7e' : (model.id === 'superstrat' ? '#52525b' : '#3f3f46');

      for (let s = 0; s < nStr; s++) {
        let kx = -40;
        let edgeY = -30;
        let postY = -22;
        let shaftX = kx;
        let shaftY = edgeY;
        let btnX = kx;
        let btnY = edgeY;

        if (model.headStyle === '3x3') {
          const isTopSide = s >= Math.ceil(nStr / 2); // s=3,4,5 góra (-Y); s=0,1,2 dół (+Y)
          const idxSide = isTopSide ? (nStr - 1 - s) : s; // 0 = najbliżej siodełka, 2 = najdalej
          kx = -38 - idxSide * 38;
          const tEdge = (Math.abs(kx) - 34) / (150 - 34);
          edgeY = (isTopSide ? -1 : 1) * (33 + tEdge * 6);
          postY = (isTopSide ? -1 : 1) * 21;
          shaftX = kx;
          shaftY = edgeY + (isTopSide ? -7.5 : 7.5);
          btnX = kx;
          btnY = edgeY + (isTopSide ? -11 : 11);
        } else {
          // inline6 / inline4: s = nStr-1 (cienka e, -Y) idzie do najbliższego klucza -> ZERO krzyżowania strun!
          const idx = nStr - 1 - s;
          kx = model.headStyle === 'inline4' ? (-42 - idx * 31) : (-34 - idx * 23);
          const edgeSlope = model.headStyle === 'inline4'
            ? (-32 - ((Math.abs(kx) - 40) / 98) * 4)
            : (-23 - ((Math.abs(kx) - 14) / 170) * 29);
          edgeY = edgeSlope;
          postY = edgeY + 9.0;
          shaftX = kx - 1.2;
          shaftY = edgeY - 6.5;
          btnX = kx - 1.6;
          btnY = edgeY - 9.5;
        }

        const nutStr = projectWorldMm(0, stringYMm(0, s), 2.6);
        const postTop = projectWorldMm(kx, postY, 0.2);
        const edgePt = projectWorldMm(kx, edgeY, -7.0);
        const shaftEnd = projectWorldMm(shaftX, shaftY, -7.0);
        const btnPt = projectWorldMm(btnX, btnY, -7.0);
        if (nutStr.behind || postTop.behind || btnPt.behind) continue;

        // Struna od siodełka do słupka klucza (równoległa, bez krzyżowania!)
        ctx.strokeStyle = 'rgba(186, 178, 168, 0.62)';
        ctx.lineWidth = Math.max(0.9, 0.42 * postTop.pxPerMm);
        ctx.beginPath();
        ctx.moveTo(nutStr.x, nutStr.y);
        ctx.lineTo(postTop.x, postTop.y);
        ctx.stroke();

        // Słupek na główce
        ctx.beginPath();
        ctx.arc(postTop.x, postTop.y, Math.max(1.8, 2.0 * postTop.pxPerMm), 0, Math.PI * 2);
        ctx.fillStyle = model.id === 'superstrat' ? '#3f3f46' : '#d4d4d8';
        ctx.fill();

        // Trzpień wychodzący bezpośrednio z krawędzi główki
        ctx.strokeStyle = '#9ca3af';
        ctx.lineWidth = Math.max(1.5, 1.4 * edgePt.pxPerMm);
        ctx.beginPath();
        ctx.moveTo(edgePt.x, edgePt.y);
        ctx.lineTo(shaftEnd.x, shaftEnd.y);
        ctx.stroke();

        // Przycisk klucza osadzony na trzpieniu
        const rx = Math.max(2.6, 5.2 * btnPt.pxPerMm);
        const ry = Math.max(2.0, 3.6 * btnPt.pxPerMm);
        const rot = Math.atan2(shaftEnd.y - edgePt.y, shaftEnd.x - edgePt.x);
        ctx.beginPath();
        ctx.ellipse(btnPt.x, btnPt.y, rx, ry, rot, 0, Math.PI * 2);
        ctx.fillStyle = pegButtonCol;
        ctx.fill();
        ctx.lineWidth = 1.0;
        ctx.strokeStyle = pegStrokeCol;
        ctx.stroke();
      }
      ctx.restore();
    }

    // ---------------------------------------------------------
    // 5. PEŁNA CIĄGŁA PODSTRUNNICA (PROGI 0..24 + ŚCIANKA BOCZNA Z SIDE DOTS)
    // ---------------------------------------------------------
    const fMinNeck = -0.25;
    const fMaxNeck = 24.35;
    const drawMinF = 0;
    const drawMaxF = 24;
    const NECK_SEGS = 12;

    for (let seg = 0; seg < NECK_SEGS; seg++) {
      const fA = fMinNeck + ((fMaxNeck - fMinNeck) * seg) / NECK_SEGS;
      const fB = fMinNeck + ((fMaxNeck - fMinNeck) * (seg + 1)) / NECK_SEGS;
      const xA = fretToMm(fA);
      const xB = fretToMm(fB);
      const hwA = neckHalfW(xA);
      const hwB = neckHalfW(xB);

      const pTopA = projectWorldMm(xA, -hwA, 0);
      const pTopB = projectWorldMm(xB, -hwB, 0);
      const pBotA = projectWorldMm(xA, hwA, 0);
      const pBotB = projectWorldMm(xB, hwB, 0);
      const pSideA = projectWorldMm(xA, hwA, -15);
      const pSideB = projectWorldMm(xB, hwB, -15);
      if (pTopA.behind || pTopB.behind || pBotA.behind || pBotB.behind || pSideA.behind || pSideB.behind) continue;

      ctx.save();
      const pShTopA = projectWorldMm(xA, -hwA - 4, -20);
      const pShTopB = projectWorldMm(xB, -hwB - 4, -20);
      const pShBotA = projectWorldMm(xA, hwA + 6, -20);
      const pShBotB = projectWorldMm(xB, hwB + 6, -20);
      tracePoly([pShTopA, pShTopB, pShBotB, pShBotA]);
      ctx.fillStyle = 'rgba(0,0,0,0.40)';
      ctx.fill();

      const sideGrad = ctx.createLinearGradient(pBotA.x, pBotA.y, pSideB.x, pSideB.y);
      sideGrad.addColorStop(0, model.sideWoodA);
      sideGrad.addColorStop(1, model.sideWoodB);
      tracePoly([pBotA, pBotB, pSideB, pSideA]);
      ctx.fillStyle = sideGrad;
      ctx.fill();

      const woodGrad = ctx.createLinearGradient(pTopA.x, pTopA.y, pBotB.x, pBotB.y);
      woodGrad.addColorStop(0, model.boardWoodA);
      woodGrad.addColorStop(1, model.boardWoodB);
      tracePoly([pTopA, pTopB, pBotB, pBotA]);
      ctx.fillStyle = woodGrad;
      ctx.fill();

      ctx.strokeStyle = model.bindingCol;
      ctx.lineWidth = (model.id === 'lespaul') ? 2.0 : 1.3;
      ctx.beginPath();
      ctx.moveTo(pTopA.x, pTopA.y);
      ctx.lineTo(pTopB.x, pTopB.y);
      ctx.moveTo(pBotA.x, pBotA.y);
      ctx.lineTo(pBotB.x, pBotB.y);
      ctx.stroke();

      ctx.clip();
      for (let g = 1; g < 8; g++) {
        const frac = -1 + (2 * g) / 8;
        const ga = projectWorldMm(xA, hwA * frac, 0);
        const gb = projectWorldMm(xB, hwB * frac, 0);
        ctx.strokeStyle = g % 2 === 0 ? 'rgba(0, 0, 0, 0.16)' : 'rgba(255, 255, 255, 0.015)';
        ctx.lineWidth = Math.max(1.2, 2.2 * ga.pxPerMm);
        ctx.beginPath();
        ctx.moveTo(ga.x, ga.y);
        ctx.lineTo(gb.x, gb.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Side dots na bocznej ściance gryfu
    for (let f = 1; f <= drawMaxF; f++) {
      if (!INLAY_FRETS.has(f)) continue;
      const mx = fretToMm(f - 0.5);
      const sp = projectWorldMm(mx, neckHalfW(mx), -7.5);
      if (sp.behind || sp.x < -20 || sp.x > w + 20) continue;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(1.6, 1.35 * sp.pxPerMm), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 242, 235, 0.82)';
      ctx.fill();
    }

    // Markery na podstrunnicy, progi (siodełko + 1..24) oraz numery progów
    const activeFretsSet = new Set((activeEv?.notes || []).map(n => n.fret));
    for (let f = drawMinF; f <= drawMaxF; f++) {
      if (f > 0 && INLAY_FRETS.has(f)) {
        const midF = f - 0.5;
        const midX = fretToMm(midF);
        if (model.inlayShape === 'sharktooth') {
          const sharkPts = (f === 12 || f === 24)
            ? [
                projectGuitar3D(f - 0.78, nStr - 1.15, 0.15),
                projectGuitar3D(f - 0.20, nStr - 1.45, 0.15),
                projectGuitar3D(f - 0.22, 0.65, 0.15)
              ]
            : [
                projectGuitar3D(f - 0.82, nStr - 1.08, 0.15),
                projectGuitar3D(f - 0.18, nStr - 1.55, 0.15),
                projectGuitar3D(f - 0.22, 1.35, 0.15)
              ];
          if (!sharkPts.some(p => p.behind)) {
            tracePoly(sharkPts);
            ctx.fillStyle = model.inlayCol;
            ctx.fill();
          }
        } else if (model.inlayShape === 'trapezoid' || model.inlayShape === 'block') {
          const inset = model.inlayShape === 'block' ? 0.55 : 0.72;
          const polyPts = [
            projectGuitar3D(f - 0.72, nStr - 1 - inset, 0.15),
            projectGuitar3D(f - 0.28, nStr - 1 - inset - 0.08, 0.15),
            projectGuitar3D(f - 0.28, inset + 0.08, 0.15),
            projectGuitar3D(f - 0.72, inset, 0.15)
          ];
          if (!polyPts.some(p => p.behind)) {
            tracePoly(polyPts);
            ctx.fillStyle = model.inlayCol;
            ctx.fill();
          }
        } else {
          const targets = (f === 12 || f === 24) ? [1.25, nStr - 2.25] : [(nStr - 1) * 0.5];
          targets.forEach(sm => {
            const mp = projectWorldMm(midX, stringYMm(midX, sm), 0.15);
            if (!mp.behind && mp.x > -20 && mp.x < w + 20) {
              ctx.beginPath();
              ctx.arc(mp.x, mp.y, Math.max(2.4, 2.8 * mp.pxPerMm), 0, Math.PI * 2);
              ctx.fillStyle = model.inlayCol;
              ctx.fill();
            }
          });
        }
      }

      const fxMm = fretToMm(f);
      const hwF = neckHalfW(fxMm);
      const fretShSeg = clipSegmentToNear([fxMm, -hwF, 0], [fxMm, hwF, 0]);
      const fretWireSeg = clipSegmentToNear([fxMm, -hwF, 0.9], [fxMm, hwF, 0.9]);
      if (fretShSeg && fretWireSeg) {
        const [topSh, botSh] = fretShSeg;
        const [topW, botW] = fretWireSeg;
        ctx.save();
        if (f === 0) {
          ctx.strokeStyle = '#d6cfc2';
          ctx.lineWidth = Math.max(2.8, 2.1 * topW.pxPerMm);
        } else {
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
          ctx.lineWidth = Math.max(1.8, 1.3 * topW.pxPerMm);
          ctx.beginPath();
          ctx.moveTo(topSh.x + 1.0, topSh.y + 1.0);
          ctx.lineTo(botSh.x + 1.0, botSh.y + 1.0);
          ctx.stroke();
          ctx.strokeStyle = '#6f6256';
          ctx.lineWidth = Math.max(1.2, 0.85 * topW.pxPerMm);
        }
        ctx.beginPath();
        ctx.moveTo(topW.x, topW.y);
        ctx.lineTo(botW.x, botW.y);
        ctx.stroke();
        ctx.restore();
      }

      if (f > 0 && f <= 24) {
        const midX = fretToMm(f - 0.5);
        const numPt = projectWorldMm(midX, -neckHalfW(midX) - 13.5, 0);
        if (!numPt.behind && numPt.x > 16 && numPt.x < w - 16 && numPt.y > tabBottom + 10 && numPt.y < h - 10) {
          const isLit = activeFretsSet.has(f);
          const fSize = Math.max(11, Math.round((isLit ? 6.0 : 4.4) * numPt.pxPerMm));
          ctx.save();
          ctx.font = `${isLit ? 800 : 700} ${fSize}px Inter, system-ui, sans-serif`;
          ctx.fillStyle = isLit ? '#f39237' : '#b8ad9f';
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
    const measureOrderByKey = new Map();
    measureEvents.forEach((me, mIdx) => {
      const ordNum = mIdx + 1;
      for (const mn of me.notes || []) {
        const key = `${mn.string}:${mn.fret}`;
        if (!phraseCellMap.has(key)) phraseCellMap.set(key, mn);
        if (!measureOrderByKey.has(key)) measureOrderByKey.set(key, []);
        const arr = measureOrderByKey.get(key);
        if (arr[arr.length - 1] !== ordNum) arr.push(ordNum);
      }
    });
    const activeMeasIdx = activeEv ? measureEvents.indexOf(activeEv) : -1;
    const activeOrderNum = activeMeasIdx >= 0 ? (activeMeasIdx + 1) : 1;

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
        const pt = projectGuitar3D(Math.max(0.18, firstN.fret - 0.5), firstN.string, 1.0);
        if (!pt.behind) phrasePts.push(pt);
      }
      if (phrasePts.length > 1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(243, 146, 55, 0.24)';
        ctx.lineWidth = 1.8;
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

    // Rysuj pola bezpośrednio na podstrunnicy (proporcjonalne w mm do rozstawu strun)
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

        const fretPos = Math.max(0.18, f - 0.5);
        const xMm = fretToMm(fretPos);
        const fp = projectWorldMm(xMm, stringYMm(xMm, s), 1.2);
        if (fp.behind || fp.x < -36 || fp.x > w + 36 || fp.y < -36 || fp.y > h + 36) continue;

        const strGapMm = (Math.max(8, neckHalfW(xMm) - 3.6) * 2) / Math.max(1, nStr - 1);
        const maxDotR = strGapMm * 0.45 * fp.pxPerMm;
        const roleSt = resolveFretboardRoleStyle(pc, roles);
        const ordArr = measureOrderByKey.get(key);
        const orderLabel = ordArr && ordArr.length > 0
          ? (ordArr.length === 1 ? String(ordArr[0]) : (ordArr.length === 2 ? ordArr.join('·') : `${ordArr[0]}…${ordArr[ordArr.length - 1]}`))
          : String(f);

        let labelTxt = String(f);
        if (state.showFingers && isActive) {
          labelTxt = String(1 + Math.max(0, Math.min(3, f - (activeEv.anchorFret || 1))));
        } else if (state.labelMode === 'order' && (isActive || isPhrase || isPrevFade)) {
          labelTxt = isActive ? String(activeOrderNum) : orderLabel;
        } else if (state.labelMode === 'notes' && (isActive || isNext || isPhrase || isPrevFade)) {
          labelTxt = midiToNoteNameOnly(midi, accMode);
        }

        if (isActive) {
          const r = Math.min(maxDotR * 1.12, (4.7 + attackBlend * 0.45) * fp.pxPerMm);
          ctx.save();
          if (isNext) {
            ctx.beginPath();
            ctx.arc(fp.x, fp.y, r + Math.max(2.5, r * 0.22), 0, Math.PI * 2);
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.8;
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = roleSt.fill;
          ctx.fill();
          ctx.lineWidth = Math.max(1.5, r * 0.14);
          ctx.strokeStyle = roleSt.stroke;
          ctx.stroke();

          if (state.labelMode === 'order' || state.showFingers) {
            ctx.fillStyle = roleSt.text;
            const activeFontPx = Math.max(9, Math.round(r * (labelTxt.length >= 3 ? 0.78 : 0.96)));
            ctx.font = `900 ${activeFontPx}px Inter, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(labelTxt, fp.x, fp.y + 0.5);
          }
          ctx.restore();
        } else if (isPhrase || isPrevFade) {
          const r = Math.min(maxDotR * 0.96, 4.0 * fp.pxPerMm);
          const alpha = isPrevFade ? (0.48 + prevFade * 0.45) : 0.78;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = roleSt.fill;
          ctx.fill();
          ctx.lineWidth = Math.max(1.3, r * 0.13);
          ctx.strokeStyle = isNext ? '#38bdf8' : roleSt.stroke;
          if (isNext) ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = roleSt.text;
          const phraseFontPx = Math.max(8, Math.round(r * (labelTxt.length >= 3 ? 0.76 : 0.92)));
          ctx.font = `800 ${phraseFontPx}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(labelTxt, fp.x, fp.y + 0.5);
          ctx.restore();
        } else if (isNext) {
          const r = Math.min(maxDotR * 0.96, 4.0 * fp.pxPerMm);
          ctx.save();
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(17, 14, 12, 0.88)';
          ctx.fill();
          ctx.lineWidth = Math.max(1.3, r * 0.13);
          ctx.strokeStyle = '#38bdf8';
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = '#7dd3fc';
          ctx.font = `800 ${Math.max(8, Math.round(r * 0.92))}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(labelTxt, fp.x, fp.y + 0.5);
          ctx.restore();
        } else if (state.showScaleBg && inScale) {
          const r = Math.min(maxDotR * 0.76, 3.1 * fp.pxPerMm);
          let bg = 'rgba(148, 163, 184, 0.14)';
          let br = 'rgba(175, 164, 152, 0.42)';
          if (pc === roles.rootPc) {
            bg = 'rgba(243, 146, 55, 0.26)';
            br = 'rgba(243, 146, 55, 0.72)';
          } else if (roles.triadPcs.has(pc)) {
            bg = 'rgba(34, 197, 94, 0.20)';
            br = 'rgba(74, 222, 128, 0.52)';
          }
          ctx.save();
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = bg;
          ctx.fill();
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = br;
          ctx.stroke();

          ctx.fillStyle = '#d6cfc2';
          ctx.font = `700 ${Math.max(7, Math.round(r * 0.90))}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(midiToNoteNameOnly(midi, accMode), fp.x, fp.y + 0.4);
          ctx.restore();
        }
      }
    }

    // ---------------------------------------------------------
    // 7. STRUNY (OD SIODEŁKA DO MOSTKA, REALISTYCZNA GRUBOŚĆ W MM)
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

    const strEndX = bridgeX;
    for (let s = 0; s < nStr; s++) {
      const yNut = stringYMm(0, s);
      const yBridge = stringYMm(strEndX, s);
      const shSeg = clipSegmentToNear([0, yNut, 0.2], [strEndX, yBridge, 0.2]);
      const strSeg = clipSegmentToNear([0, yNut, 2.6], [strEndX, yBridge, 2.6]);
      if (!shSeg || !strSeg) continue;
      const [shA, shB] = shSeg;
      const [a, b] = strSeg;

      const isStrActive = activeStringsSet.has(s);
      const vibNote = vibByString.get(s) || null;
      const bendNote = bendByString.get(s) || null;
      const bendDelta = bendNote ? Math.min(0.65, bendNote.bend * 0.32) * (s < nStr / 2 ? -1 : 1) : 0;
      const pluckFade = isStrActive ? Math.exp(-timeSinceHit * 2.4) : 0;
      const vibAmp = pluckFade * 2.1;
      const vibOff = vibAmp * Math.sin(nowSec * 36 + s);
      const midPxPerMm = (a.pxPerMm + b.pxPerMm) * 0.5;
      const baseMm = (isBassModel ? 0.85 : 0.62) - (s / Math.max(1, nStr - 1)) * 0.30;
      const baseThick = Math.max(1.0, Math.min(3.6, baseMm * midPxPerMm));
      const perpDx = -(b.y - a.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
      const perpDy = (b.x - a.x) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);

      const modNote = vibNote || bendNote;
      let modFret = 0;
      let modStrDelta = 0;
      let pMid = null;
      let shMid = null;
      let pBridgeCtrl = null;
      let shBridgeCtrl = null;
      if (modNote) {
        modFret = Math.max(0.25, modNote.fret - 0.5);
        modStrDelta = (vibNote ? vibWave * 0.32 : 0) + bendDelta;
        const modX = fretToMm(modFret);
        const modY = stringYMm(modX, s + modStrDelta);
        const ctrlX = (modX + strEndX) * 0.5;
        const ctrlY = stringYMm(ctrlX, s + modStrDelta * 1.12);
        const mPt = projectWorldMm(modX, modY, 2.5);
        const mSh = projectWorldMm(modX, modY, 0.2);
        const cPt = projectWorldMm(ctrlX, ctrlY, 2.5);
        const cSh = projectWorldMm(ctrlX, ctrlY, 0.2);
        if (!mPt.behind && !mSh.behind && !cPt.behind && !cSh.behind) {
          pMid = mPt;
          shMid = mSh;
          pBridgeCtrl = cPt;
          shBridgeCtrl = cSh;
        }
      }

      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
      ctx.lineWidth = baseThick + 0.5;
      ctx.beginPath();
      ctx.moveTo(shA.x, shA.y);
      if (shMid && shBridgeCtrl) {
        ctx.lineTo(shMid.x, shMid.y);
        ctx.quadraticCurveTo(shBridgeCtrl.x, shBridgeCtrl.y, shB.x, shB.y);
      } else {
        ctx.lineTo(shB.x, shB.y);
      }
      ctx.stroke();

      if (isStrActive) {
        const glowAlpha = (0.14 + pluckFade * 0.22).toFixed(3);
        ctx.save();
        ctx.shadowColor = `rgba(243, 146, 55, ${(0.24 + pluckFade * 0.28).toFixed(2)})`;
        ctx.shadowBlur = 4;
        ctx.strokeStyle = `rgba(243, 146, 55, ${glowAlpha})`;
        ctx.lineWidth = baseThick + 1.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        if (pMid && pBridgeCtrl) {
          ctx.lineTo(pMid.x, pMid.y);
          ctx.quadraticCurveTo(pBridgeCtrl.x, pBridgeCtrl.y, b.x, b.y);
        } else {
          ctx.quadraticCurveTo((a.x + b.x) * 0.5 + perpDx * vibOff, (a.y + b.y) * 0.5 + perpDy * vibOff, b.x, b.y);
        }
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = pluckFade > 0.35 ? '#fde68a' : '#e7dfd6';
        ctx.lineWidth = baseThick + 0.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        if (pMid && pBridgeCtrl) {
          ctx.lineTo(pMid.x, pMid.y);
          ctx.quadraticCurveTo(pBridgeCtrl.x, pBridgeCtrl.y, b.x, b.y);
        } else {
          ctx.quadraticCurveTo((a.x + b.x) * 0.5 + perpDx * vibOff, (a.y + b.y) * 0.5 + perpDy * vibOff, b.x, b.y);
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
    // 8. WARSTWA B: OSOBNA KULKA 3D SKACZĄCA NAD POLAMI GRYFU (W MM)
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
        let orbZMm = 2.6;
        let srcFret = destFret;
        let srcStr = destStr;
        const hasJumpTrail = Boolean(prevVoice && prevEv !== activeEv);

        if (hasJumpTrail) {
          srcFret = Math.max(0.18, prevVoice.fret - 0.5);
          srcStr = prevVoice.string;
          orbFret = srcFret + (destFret - srcFret) * smoothT;
          orbStr = srcStr + (destStr - srcStr) * smoothT;
          const jumpDist = Math.hypot(destFret - srcFret, (destStr - srcStr) * 0.7);
          const arcBoostMm = Math.min(14.0, 5.5 + jumpDist * 1.6);
          orbZMm = 2.6 + Math.sin(rawT * Math.PI) * arcBoostMm;
        }
        const noteVibDelta = cn.vibrato ? (vibWave * 0.30) : 0;
        const noteBendDelta = cn.bend > 0 ? Math.min(0.65, cn.bend * 0.32) * (destStr < nStr / 2 ? -1 : 1) : 0;
        orbStr += noteVibDelta + noteBendDelta;

        const orbXMm = fretToMm(orbFret);
        const orbYMm = stringYMm(orbXMm, orbStr);
        const orbShadow = projectWorldMm(orbXMm, orbYMm, 0.4);
        const orbPt = projectWorldMm(orbXMm, orbYMm, orbZMm);
        if (orbPt.behind) return;

        // Smuga łuku 3D między poprzednią pozycją a kulką (opada prosto na strunę z=2.6)
        const trailAlpha = hasJumpTrail ? Math.max(0, 1 - rawT * 0.62) : 0;
        if (hasJumpTrail && trailAlpha > 0.04) {
          const srcXMm = fretToMm(srcFret);
          const srcYMm = stringYMm(srcXMm, srcStr);
          const srcPt = projectWorldMm(srcXMm, srcYMm, 2.6);
          const distTrail = Math.hypot(orbPt.x - srcPt.x, orbPt.y - srcPt.y);
          if (!srcPt.behind && distTrail > 4) {
            const jumpDist = Math.hypot(destFret - srcFret, (destStr - srcStr) * 0.7);
            const arcBoostMm = Math.min(14.0, 5.5 + jumpDist * 1.6);
            const beam = ctx.createLinearGradient(srcPt.x, srcPt.y, orbPt.x, orbPt.y);
            beam.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
            beam.addColorStop(0.55, `rgba(243, 146, 55, ${(0.34 * trailAlpha).toFixed(3)})`);
            beam.addColorStop(1, `rgba(255, 250, 235, ${(0.80 * trailAlpha).toFixed(3)})`);

            ctx.save();
            ctx.strokeStyle = beam;
            ctx.lineWidth = Math.max(2.0, 1.45 * orbPt.pxPerMm);
            ctx.lineCap = 'round';
            ctx.beginPath();
            const STEPS = 8;
            for (let k = 0; k <= STEPS; k++) {
              const tt = rawT * (k / STEPS);
              const sm = smoothstep(tt);
              const pxMm = fretToMm(srcFret + (destFret - srcFret) * sm);
              const pyMm = stringYMm(pxMm, srcStr + (destStr - srcStr) * sm);
              const pzMm = 2.6 + Math.sin(tt * Math.PI) * arcBoostMm;
              const pArc = projectWorldMm(pxMm, pyMm, pzMm);
              if (k === 0) ctx.moveTo(pArc.x, pArc.y);
              else ctx.lineTo(pArc.x, pArc.y);
            }
            ctx.stroke();
            ctx.restore();
          }
        }

        const strGapMm = (Math.max(8, neckHalfW(orbXMm) - 3.6) * 2) / Math.max(1, nStr - 1);
        const maxOrbR = strGapMm * 0.44 * orbPt.pxPerMm;

        if (!orbShadow.behind) {
          const heightFactor = Math.max(0.75, 1.0 - (orbZMm - 2.6) * 0.018);
          const shR = Math.min(maxOrbR * 0.90, 3.2 * orbShadow.pxPerMm * heightFactor);
          ctx.beginPath();
          ctx.arc(orbShadow.x + 1.2, orbShadow.y + 1.6, shR, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(0, 0, 0, ${(0.48 * heightFactor).toFixed(2)})`;
          ctx.fill();
        }

        const orbR = Math.min(maxOrbR, 3.8 * orbPt.pxPerMm);
        const halo = ctx.createRadialGradient(orbPt.x, orbPt.y, orbR * 0.2, orbPt.x, orbPt.y, orbR * 1.9);
        halo.addColorStop(0, 'rgba(255, 252, 240, 0.68)');
        halo.addColorStop(0.45, 'rgba(243, 146, 55, 0.30)');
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
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.88)';
        ctx.stroke();

        // Napis wewnątrz kulki TYLKO dla trybu Kolejność 1-2-3 lub Palce 1-4 (bez dublowania numeru progu)
        if (state.showFingers) {
          const fingerTxt = String(1 + Math.max(0, Math.min(3, cn.fret - (activeEv.anchorFret || 1))));
          ctx.fillStyle = '#14100d';
          ctx.font = `900 ${Math.max(8, Math.round(orbR * 0.96))}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(fingerTxt, orbPt.x, orbPt.y + 0.5);
        } else if (state.labelMode === 'order') {
          ctx.fillStyle = '#14100d';
          ctx.font = `900 ${Math.max(8, Math.round(orbR * 0.96))}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(activeOrderNum), orbPt.x, orbPt.y + 0.5);
        }
      });
    }

    // ---------------------------------------------------------
    // 9. GÓRNY PASEK PRZEWIJANEJ TABULATURY NA WIERZCHU SCENY
    // ---------------------------------------------------------
    drawTabOverlay();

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
  const onZoomInput = () => {
    const parsed = parseInt(zoomSlider.value, 10);
    state.guitarZoom = Number.isFinite(parsed) ? Math.max(0.55, Math.min(1.65, parsed / 100)) : 1.0;
    updateToolbarLabels();
  };
  const onTiltInput = () => {
    const parsed = parseInt(tiltSlider.value, 10);
    state.cameraTilt = Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed / 100)) : 0.0;
  };
  const onCanvasWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.07 : -0.07;
    state.guitarZoom = Math.max(0.55, Math.min(1.65, Math.round((state.guitarZoom + delta) * 100) / 100));
    updateToolbarLabels();
  };
  const onCanvasDblClick = () => {
    state.guitarZoom = 1.0;
    state.cameraTilt = 0.0;
    updateToolbarLabels();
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
  const onLabelModeClick = (e) => {
    const mode = e.currentTarget?.getAttribute('data-label-mode');
    if (!mode) return;
    state.labelMode = mode;
    state.showNoteNames = (mode === 'notes');
    if (state.showFingers) state.showFingers = false;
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
  zoomSlider.addEventListener('input', onZoomInput);
  tiltSlider.addEventListener('input', onTiltInput);
  canvas.addEventListener('wheel', onCanvasWheel, { passive: false });
  canvas.addEventListener('dblclick', onCanvasDblClick);
  labelModeBtns.forEach(btn => btn.addEventListener('click', onLabelModeClick));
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
      zoomSlider.removeEventListener('input', onZoomInput);
      tiltSlider.removeEventListener('input', onTiltInput);
      canvas.removeEventListener('wheel', onCanvasWheel);
      canvas.removeEventListener('dblclick', onCanvasDblClick);
      labelModeBtns.forEach(btn => btn.removeEventListener('click', onLabelModeClick));
      fingersBtn.removeEventListener('click', onFingersClick);
    }
  };
}
