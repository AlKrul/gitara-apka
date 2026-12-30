/**
 * Główny kontroler widoku Studio TAB (Kompozytor + Player + Matryca Ścieżki × Takty).
 * Łączy studioModel.js, studioDrumBlocks.js, studioRenderer.js i studioPlayer.js z hostem aplikacji.
 */
import {
  DEFAULT_STUDIO_PREFS,
  MAX_STUDIO_TRACKS,
  NOTE_NAMES_SHARP,
  SCALE_HINT_OPTIONS,
  STUDIO_TUNING_PRESETS,
  TIME_SIGNATURE_PRESETS,
  TRACK_ROLE_PRESETS,
  addMeasure,
  addTrack,
  analyzePhrasePositions,
  analyzeSelectionPositionsAndOctaves,
  applyMetronomePreset,
  applyPhrasePosition,
  buildBeatsClipboardFromSteps,
  buildMeasuresFromSteps,
  buildPhraseDragTargets,
  buildSongExportPayload,
  clampStudioPrefs,
  clearMeasureAt,
  cloneSong,
  collectSelectedPhraseNotes,
  copyDrumGridToAllMeasures,
  createBeat,
  createDemoSong,
  createEmptyMeasure,
  createEmptySong,
  createStudioHistory,
  createTabNote,
  createTrackPreset,
  deleteNoteAt,
  deleteSelectionNotes,
  deserializeStudioSong,
  detectKeyFromSongJs,
  detectModeToThresholds,
  duplicateTrack,
  expandSongToLinearMeasures,
  findFretCandidatesForMidi,
  getBeatAt,
  getMasterMeasureCount,
  getNoteAt,
  getScaleHintPitchClasses,
  hasProRepeatStructure,
  isBeatInSelection,
  midiToNoteName,
  normalizeBeatSelection,
  normalizeMetronomePattern,
  noteToMidi,
  pickNearestPhraseDragTarget,
  reconcileLinearEditsIntoProSong,
  removeMeasure,
  removeTrack,
  resetMeasureDrumGrid,
  serializeStudioSong,
  sensitivityOffsetToThresholds,
  setCustomDrumCell,
  setCustomDrumResolution,
  setDrumBlockForMeasure,
  setMeasureTimeSignature,
  setNoteAt,
  setTrackTuning,
  thresholdToSensitivityOffset,
  thresholdsToDetectMode,
  validateMeasureMeter
} from './studioModel.js';
import { DRUM_BLOCKS, DRUM_GRID_LANES, drumBlockToGridPattern } from './studioDrumBlocks.js';
import { computeActiveAndNextNotes, createStudioPlayer } from './studioPlayer.js';
import { createStudioInputController, createStudioMicController } from './studioInputs.js';
import { createSoundFontSynth } from './studioSoundFont.js';
import {
  STUDIO_ACTION_SHORTCUTS,
  filterStudioCommands,
  renderCommandPaletteHtml,
  renderInlinePromptBar,
  renderStudioPaletteHtml,
  renderStudioShortcutsModalHtml
} from './studioPalette.js';
import {
  computePlayheadXForMeasure,
  escapeHtml,
  renderArrangerMatrixHtml,
  renderMetronomeBlocksHtml,
  renderStudioFretboardSvg,
  renderStudioTabSvg
} from './studioRenderer.js';
import {
  BUILTIN_DEMO_FOLDER,
  buildBuiltinDemoLibraryItems,
  collectLibraryFolders,
  convertExerciseTabToStudioSong,
  generateNextFolderName,
  normalizeFolderName,
  parseMidiToStudioSong,
  renderStudioLibraryPanelHtml,
  resolveDropCatalogAction
} from './studioLibrary.js';
import { parseGuitarProToStudioSong } from './studioGpImport.js';
import { uiIcon } from '../uiIcons.js';

const SPEED_PRESETS = [25, 50, 75, 90, 100, 125, 150];
const GUITAR_TONE_OPTIONS = [
  { id: 'acoustic', label: 'Akustyczna (Steel)' },
  { id: 'nylon', label: 'Klasyczna (Nylon)' },
  { id: 'clean', label: 'Elektryczna Clean' },
  { id: 'crunch', label: 'Blues Overdrive (Crunch)' },
  { id: 'lead', label: 'Rock / Metal Lead' },
  { id: 'chorus', label: 'Ambient Chorus' }
];
const KEYBOARD_TONE_OPTIONS = [
  { id: 'piano', label: 'Fortepian (Grand)' },
  { id: 'rhodes', label: 'Fender Rhodes' },
  { id: 'hammond', label: 'Organy Hammonda' },
  { id: 'organ', label: 'Organy klasyczne' },
  { id: 'synth', label: 'Syntezator Lead' }
];

const boundContainers = new WeakSet();

const STUDIO_CUSTOM_FOLDERS_KEY = 'apka_gitara_studio_folders_v1';
const STUDIO_DESKTOP_POS_KEY = 'gitara_studio_desktop_pos_v1';

function loadDesktopPositions() {
  if (typeof localStorage === 'undefined') return {};
  try {
    const obj = JSON.parse(localStorage.getItem(STUDIO_DESKTOP_POS_KEY) || '{}');
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  } catch (_) {
    return {};
  }
}

function persistDesktopPositions(posMap) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STUDIO_DESKTOP_POS_KEY, JSON.stringify(posMap || {}));
  } catch (_) {}
}

function loadCustomStudioFolders() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const arr = JSON.parse(localStorage.getItem(STUDIO_CUSTOM_FOLDERS_KEY) || '[]');
    if (!Array.isArray(arr)) return [];
    return collectLibraryFolders([], arr);
  } catch (_) {
    return [];
  }
}

function persistCustomStudioFolders(folders) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STUDIO_CUSTOM_FOLDERS_KEY, JSON.stringify(collectLibraryFolders([], folders)));
  } catch (_) {}
}

function getHost() {
  return (typeof window !== 'undefined' && window.__gitaraStudioHost) ? window.__gitaraStudioHost : null;
}

const studioUi = {
  song: createDemoSong('rock_riff_em'),
  demoId: 'rock_riff_em',
  savedProjectId: null,
  libraryOpen: false,
  libraryFolder: '__all__',
  libraryQuery: '',
  libraryCustomFolders: loadCustomStudioFolders(),
  libraryRenamingFolder: null,
  libraryViewMode: 'desktop',
  desktopPositions: loadDesktopPositions(),
  history: createStudioHistory(50),
  activeTrackIdx: 0,
  cursor: { measureIdx: 0, beatIdx: 0, stringIdx: 0 },
  activeDuration: null,
  viewMode: 'tab',
  barsPerRow: 'auto',
  showScaleHints: true,
  loopEnabled: false,
  loopStart: 0,
  loopEnd: 3,
  speedPercent: 100,
  countInEnabled: false,
  metronomeEnabled: true,
  autoTempoEnabled: false,
  autoTempoStep: 4,
  countInText: '',
  statusMsg: '',
  fretInputMode: 'edit',
  clipboard: null,
  clipboardScope: 'track',
  clipboardPasteMode: 'overwrite',
  selectionStart: null,
  selectionEnd: null,
  beatSelection: null,
  scoreAllTracks: false,
  showScoreNoteNames: true,
  inlinePrompt: null,
  toolbarMenu: null, // null | 'clear' | 'export' | 'view'
  lastClickedTabCellKey: '',
  cmdPalette: { open: false, query: '', selectedIdx: 0 },
  shortcutsModalOpen: false,
  rightPanelTab: 'tools',
  metroPanelOpen: false,
  arrangerOpen: true,
  workMode: 'edit', // 'listen' | 'edit'
  listenShowFretboard: true,
  listenShowArranger: false,
  preListenInspectorHidden: null,
  lastScrolledRowY: null,
  masterVolume: 1.0,
  drumBrushLevel: 2,
  lastMetroBeatCol: -1,
  studioPrefs: { ...DEFAULT_STUDIO_PREFS },
  proBackup: null,
  phrasePositions: [],
  selPosAnalysis: null,
  selPosListExpanded: false,
  micOptionsExpanded: false,
  selectedPhrasePosIdx: -1,
  positionAreaRange: null,
  savedPositionAreaRange: null,
  lastPlacedNote: null,
  lastStageEl: null,
  lastInspEl: null,
  lastPlayPos: { active: false, measureIdx: 0, beatIdx: 0, progress: 0, beatProgress: 0 }
};

let statusTimer = null;
function showToast(msg) {
  studioUi.statusMsg = msg || '';
  const el = document.getElementById('studioToastMsg');
  if (el) {
    el.textContent = studioUi.statusMsg;
    el.style.display = studioUi.statusMsg ? 'inline-flex' : 'none';
  }
  if (statusTimer) clearTimeout(statusTimer);
  if (msg) {
    statusTimer = setTimeout(() => {
      studioUi.statusMsg = '';
      const tEl = document.getElementById('studioToastMsg');
      if (tEl) tEl.style.display = 'none';
    }, 3000);
  }
}

let isRefreshingFromGlobal = false;

function getGlobalFretboardSettings() {
  const host = getHost();
  const st = host?.getState?.();
  const rawMax = st?.maxDisplayedFret;
  const maxFret = Math.max(12, Math.min(24, Math.round(Number(rawMax) || 24)));
  const fretMarkersMode = st?.fretMarkersMode === 'dots' ? 'dots' : 'numbers';
  const numberAllFrets = st ? Boolean(st.numberAllFrets) : true;
  const lockUnmarkedNotes = Boolean(st?.lockUnmarkedNotes);
  const fretboardFitWidth = st ? (st.fretboardFitWidth !== false) : true;
  const effTheme = host?.resolveEffectiveTheme?.();
  const themeMode = (effTheme === 'light' || st?.themeMode === 'light') ? 'light' : 'dark';
  const uiStyle = ['classic', 'modern', 'rack', 'bento'].includes(st?.uiStyle) ? st.uiStyle : 'classic';
  const fretboardZoom = (st && Number.isFinite(Number(st.fretboardZoom)))
    ? Math.max(75, Math.min(150, Math.round(100 + Number(st.fretboardZoom) * 5)))
    : Math.max(75, Math.min(150, Math.round(Number(studioUi.studioPrefs?.fretboardZoom) || 100)));
  return {
    maxFret,
    fretMarkersMode,
    numberAllFrets,
    lockUnmarkedNotes,
    fretboardFitWidth,
    themeMode,
    uiStyle,
    fretboardZoom
  };
}

function getStudioMaxFret() {
  return getGlobalFretboardSettings().maxFret;
}

function syncPrefsFromHost() {
  const host = getHost();
  const st = host?.getState?.();
  if (st && st.studioPrefs) {
    studioUi.studioPrefs = clampStudioPrefs(st.studioPrefs);
  }
  if (st && Number.isFinite(Number(st.fretboardZoom))) {
    studioUi.studioPrefs.fretboardZoom = getGlobalFretboardSettings().fretboardZoom;
  }
}

function persistPrefsToHost() {
  const host = getHost();
  const st = host?.getState?.();
  if (st) {
    st.studioPrefs = clampStudioPrefs(studioUi.studioPrefs);
    host.saveSettings?.();
  }
}

function syncTrackWithGlobalTuning(track) {
  const st = getHost()?.getState?.();
  if (!st || !track || track.instrumentType === 'drums' || track.isPercussion || track.instrumentType === 'keys') {
    return false;
  }
  const rawMidis = Array.isArray(st.customStringMidis) && st.customStringMidis.length >= 4
    ? st.customStringMidis.slice(0, 6)
    : [40, 45, 50, 55, 59, 64];
  if (st.bass4Mode) {
    track.instrumentType = 'bass';
    track.stringCount = 4;
    track.openStringMidis = rawMidis.slice(0, 4).map(m => (m >= 36 ? m - 12 : m));
    track.tuningId = st.tuningId === 'drop_d'
      ? 'bass_drop_d'
      : (st.tuningId === 'eb_standard' ? 'bass_eb' : (st.tuningId === 'custom' ? 'custom' : 'bass_standard'));
  } else {
    track.instrumentType = 'guitar';
    track.stringCount = rawMidis.length;
    track.openStringMidis = rawMidis.slice();
    const knownIds = new Set((STUDIO_TUNING_PRESETS.guitar || []).map(p => p.id));
    track.tuningId = (st.tuningId && knownIds.has(st.tuningId)) ? st.tuningId : 'custom';
  }
  return true;
}

function formatDetectModeLabel(mode) {
  return detectModeToThresholds(mode).shortLabel;
}

function enterSimpleModeProjection() {
  if (!studioUi.song) return false;
  if (!studioUi.proBackup) {
    studioUi.proBackup = {
      song: cloneSong(studioUi.song),
      loopEnabled: Boolean(studioUi.loopEnabled),
      loopStart: Number(studioUi.loopStart) || 0,
      loopEnd: Number(studioUi.loopEnd) || 0,
      autoTempoEnabled: Boolean(studioUi.autoTempoEnabled),
      sourceMap: null,
      baselineLinearSong: null
    };
  }
  if (hasProRepeatStructure(studioUi.song)) {
    const { linearSong, sourceMap } = expandSongToLinearMeasures(studioUi.song);
    studioUi.proBackup.sourceMap = sourceMap;
    studioUi.proBackup.baselineLinearSong = cloneSong(linearSong);
    studioUi.song = linearSong;
  }
  clampCursor();
  return true;
}

function setStudioWorkMode(mode) {
  const next = (mode === 'listen') ? 'listen' : 'edit';
  if (studioUi.workMode === next) return;
  const host = getHost();
  if (next === 'listen') {
    studioUi.preListenInspectorHidden = Boolean(host?.getState?.()?.rightInspectorHidden);
    studioUi.workMode = 'listen';
    studioUi.beatSelection = null;
    studioUi.selectionStart = null;
    studioUi.selectionEnd = null;
    if (host && typeof host.setRightInspectorHidden === 'function') {
      host.setRightInspectorHidden(true);
    }
    showToast('Tryb Odsłuch — czysty podgląd do słuchania i ćwiczenia z pętlą A–B');
  } else {
    studioUi.workMode = 'edit';
    if (studioUi.preListenInspectorHidden !== null && host && typeof host.setRightInspectorHidden === 'function') {
      host.setRightInspectorHidden(Boolean(studioUi.preListenInspectorHidden));
    }
    studioUi.preListenInspectorHidden = null;
    showToast('Tryb Edycja — pełna paleta zapisu TAB i nut');
  }
  renderAllStudio();
}

function exitSimpleModeToPro() {
  if (!studioUi.proBackup) return false;
  const bk = studioUi.proBackup;
  if (Array.isArray(bk.sourceMap) && bk.sourceMap.length > 0) {
    const res = reconcileLinearEditsIntoProSong(bk.song, studioUi.song, bk.sourceMap, bk.baselineLinearSong);
    studioUi.song = res.song;
  }
  const maxBar = Math.max(0, getMasterMeasureCount(studioUi.song) - 1);
  studioUi.loopEnabled = Boolean(bk.loopEnabled);
  studioUi.loopStart = Math.max(0, Math.min(maxBar, Number(bk.loopStart) || 0));
  studioUi.loopEnd = Math.max(studioUi.loopStart, Math.min(maxBar, Number(bk.loopEnd) || 0));
  studioUi.autoTempoEnabled = Boolean(bk.autoTempoEnabled);
  studioUi.proBackup = null;
  clampCursor();
  return true;
}

const STUDIO_IV_LABELS = ['1', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♯5', '6', '♭7', '7'];

function resolveStudioOctaveAnchorPc(keyRootPc, keyScalePcs) {
  const scaleArr = Array.isArray(keyScalePcs) && keyScalePcs.length > 0 ? keyScalePcs : [keyRootPc];
  const raw = studioUi.studioPrefs?.octaveAnchorPc;
  return (raw !== null && raw !== undefined && Number.isInteger(Number(raw)) && scaleArr.includes(Number(raw)))
    ? Number(raw)
    : keyRootPc;
}

function getAccMode() {
  const host = getHost();
  return host?.getState?.()?.accMode === 1 ? 1 : 2;
}

function clampCursor() {
  const tracks = studioUi.song.tracks || [];
  if (tracks.length === 0) return;
  studioUi.activeTrackIdx = Math.max(0, Math.min(tracks.length - 1, studioUi.activeTrackIdx));
  const tr = tracks[studioUi.activeTrackIdx];
  const maxM = Math.max(0, (tr.measures?.length || 1) - 1);
  studioUi.cursor.measureIdx = Math.max(0, Math.min(maxM, studioUi.cursor.measureIdx));
  const m = tr.measures?.[studioUi.cursor.measureIdx];
  const maxB = Math.max(0, (m?.beats?.length || 1) - 1);
  studioUi.cursor.beatIdx = Math.max(0, Math.min(maxB, studioUi.cursor.beatIdx));
  const maxS = Math.max(0, (tr.openStringMidis?.length || 6) - 1);
  studioUi.cursor.stringIdx = Math.max(0, Math.min(maxS, studioUi.cursor.stringIdx));
  studioUi.loopStart = Math.max(0, Math.min(maxM, studioUi.loopStart));
  studioUi.loopEnd = Math.max(0, Math.min(maxM, studioUi.loopEnd));
}

function resolveSelectedNoteContext() {
  const track = studioUi.song.tracks[studioUi.activeTrackIdx];
  if (!track || track.instrumentType === 'drums' || track.isPercussion) return null;
  const curNote = getNoteAt(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx, studioUi.cursor.beatIdx, studioUi.cursor.stringIdx);
  if (curNote) {
    const midi = noteToMidi(track, curNote);
    if (midi !== null) {
      return {
        measureIdx: studioUi.cursor.measureIdx,
        beatIdx: studioUi.cursor.beatIdx,
        string: curNote.string,
        fret: curNote.fret,
        midi
      };
    }
  }
  const lp = studioUi.lastPlacedNote;
  if (lp) {
    const lpNote = getNoteAt(studioUi.song, studioUi.activeTrackIdx, lp.measureIdx, lp.beatIdx, lp.string);
    if (lpNote) {
      const midi = noteToMidi(track, lpNote);
      if (midi !== null) {
        return {
          measureIdx: lp.measureIdx,
          beatIdx: lp.beatIdx,
          string: lpNote.string,
          fret: lpNote.fret,
          midi
        };
      }
    }
  }
  return null;
}

function buildFretboardRenderOpts(track, {
  measure,
  measureIdx,
  playingStepIdx = -1,
  activeNotes,
  nextNotes,
  activeHits,
  nextHits,
  candidatePositions,
  selectedPhraseNotes = [],
  hasDraggablePhrase = false,
  phraseDrag = null,
  positionAreaRangeOverride = undefined
}) {
  const gf = getGlobalFretboardSettings();
  const keyRootPc = studioUi.song.keyRootPc ?? 4;
  const keyScalePcs = getScaleHintPitchClasses(keyRootPc, studioUi.song.keyScaleId || 'natural_minor');
  const drumPrev = player.getDrumPreviewState();
  return {
    measure,
    measureIdx,
    drumBrushLevel: studioUi.drumBrushLevel,
    fretInputMode: studioUi.fretInputMode,
    auditioningBlockId: (drumPrev.active && drumPrev.mode === 'block') ? drumPrev.blockId : null,
    drumPreviewActive: drumPrev.active,
    playingStepIdx,
    activeNotes,
    nextNotes,
    activeHits,
    nextHits,
    candidatePositions,
    selectedPhraseNotes,
    hasDraggablePhrase,
    phraseDrag,
    liveDetectedMidis: micCtrl.getLiveDetectedMidis(),
    positionAreaRange: positionAreaRangeOverride !== undefined ? positionAreaRangeOverride : studioUi.positionAreaRange,
    keyRootPc,
    keyScalePcs,
    showScaleHints: studioUi.showScaleHints,
    showOctaveBands: Boolean(studioUi.studioPrefs?.showOctaveBands),
    octaveAnchorPc: resolveStudioOctaveAnchorPc(keyRootPc, keyScalePcs),
    accMode: getAccMode(),
    fretCount: gf.maxFret,
    fretboardZoom: gf.fretboardZoom,
    fretboardFitWidth: gf.fretboardFitWidth,
    fretMarkersMode: gf.fretMarkersMode,
    numberAllFrets: gf.numberAllFrets,
    lockUnmarkedNotes: gf.lockUnmarkedNotes,
    themeMode: gf.themeMode,
    uiStyle: gf.uiStyle
  };
}

function resolvePhraseBoardContext(track, gf) {
  const isFretTrack = Boolean(track && track.instrumentType !== 'drums' && !track.isPercussion && track.instrumentType !== 'keys');
  const isListen = studioUi.workMode === 'listen';
  const activeSel = normalizeBeatSelection(studioUi.song, studioUi);
  if (!isFretTrack || !activeSel) {
    return {
      activeSel,
      selectedPhrase: { notes: [], minFret: 0, maxFret: 0, avgFret: 0, avgString: 0, beatCount: 0 },
      selAnalysis: null,
      targets: [],
      hasDraggablePhrase: false,
      effectivePosArea: studioUi.positionAreaRange
    };
  }
  const selectedPhrase = collectSelectedPhraseNotes(studioUi.song, studioUi.activeTrackIdx, activeSel);
  const selAnalysis = analyzeSelectionPositionsAndOctaves(studioUi.song, studioUi.activeTrackIdx, activeSel, { maxFret: gf.maxFret });
  const targets = buildPhraseDragTargets(selAnalysis);
  const hasDraggablePhrase = !isListen && selectedPhrase.notes.length > 0 && targets.length > 0;
  const effectivePosArea = studioUi.positionAreaRange || (
    selectedPhrase.notes.length > 0
      ? { minFret: selectedPhrase.minFret, maxFret: selectedPhrase.maxFret }
      : null
  );
  return { activeSel, selectedPhrase, selAnalysis, targets, hasDraggablePhrase, effectivePosArea };
}

function updateLiveFretboard() {
  const hostState = getHost()?.getState?.();
  if (hostState && hostState.mainView !== 'studio') return;
  const mount = document.getElementById('studioFretboardMount');
  if (!mount) return;
  const track = studioUi.song.tracks[studioUi.activeTrackIdx];
  if (!track) return;
  const gf = getGlobalFretboardSettings();
  const mIdx = studioUi.lastPlayPos.active ? studioUi.lastPlayPos.measureIdx : studioUi.cursor.measureIdx;
  const bIdx = studioUi.lastPlayPos.active ? studioUi.lastPlayPos.beatIdx : studioUi.cursor.beatIdx;
  const { activeNotes, nextNotes, activeHits, nextHits } = computeActiveAndNextNotes(
    studioUi.song,
    studioUi.activeTrackIdx,
    mIdx,
    bIdx
  );
  const selCtx = resolveSelectedNoteContext();
  const cands = selCtx ? findFretCandidatesForMidi(track, selCtx.midi, 0, gf.maxFret) : [];
  const phraseCtx = resolvePhraseBoardContext(track, gf);
  studioUi.selPosAnalysis = phraseCtx.selAnalysis;
  const activeDrag = (fbPhraseDrag && fbPhraseDrag.moved)
    ? { active: true, targets: fbPhraseDrag.targets, snappedTarget: fbPhraseDrag.snappedTarget }
    : null;
  mount.classList.toggle('zoomed', gf.fretboardZoom > 100);
  mount.innerHTML = renderStudioFretboardSvg(track, buildFretboardRenderOpts(track, {
    measure: track.measures?.[mIdx],
    measureIdx: mIdx,
    playingStepIdx: -1,
    activeNotes,
    nextNotes,
    activeHits,
    nextHits,
    candidatePositions: cands,
    selectedPhraseNotes: phraseCtx.selectedPhrase.notes,
    hasDraggablePhrase: phraseCtx.hasDraggablePhrase,
    phraseDrag: activeDrag,
    positionAreaRangeOverride: phraseCtx.effectivePosArea
  }));
}

function syncDrumPreviewUiState(snap) {
  const btn = document.getElementById('studioDrumPreviewBtn');
  const mIdx = studioUi.cursor.measureIdx;
  const isMeasPrev = Boolean(snap?.drumPreviewActive && snap.drumPreviewMode === 'measure');
  if (btn) {
    btn.classList.toggle('primary', isMeasPrev);
    btn.innerHTML = isMeasPrev ? `${uiIcon('stop')} Stop odsłuchu` : `${uiIcon('play')} Odsłuchaj perkusję (T.${mIdx + 1})`;
  }
  document.querySelectorAll('.studio-pal-btn[data-action="drum-preview-toggle"]').forEach(palBtn => {
    palBtn.classList.toggle('active', isMeasPrev);
    palBtn.innerHTML = isMeasPrev ? `${uiIcon('stop')} Stop` : `${uiIcon('play')} Takt`;
  });
  const activeBlockId = (snap?.drumPreviewActive && snap.drumPreviewMode === 'block') ? snap.drumPreviewBlockId : '';
  document.querySelectorAll('.studio-drum-block-chip').forEach(chip => {
    const id = chip.getAttribute('data-block-id') || '';
    const isAud = Boolean(activeBlockId && id === activeBlockId);
    chip.classList.toggle('auditioning', isAud);
    const baseName = chip.getAttribute('data-tip-name')?.replace(/^Klocek:\s*/, '') || chip.textContent.trim();
    chip.innerHTML = isAud ? `${uiIcon('volume')} ${escapeHtml(baseName)}` : escapeHtml(baseName);
  });
}

function retargetOrStopDrumPreviewForCursor(prevTrackIdx) {
  const dp = player.getDrumPreviewState();
  if (!dp.active) return;
  if (studioUi.activeTrackIdx !== prevTrackIdx) {
    player.stopDrumPreview();
    return;
  }
  if (dp.mode === 'measure' && dp.measureIdx !== studioUi.cursor.measureIdx) {
    player.startDrumMeasurePreview(studioUi.activeTrackIdx, studioUi.cursor.measureIdx);
  }
}

function updatePlayheadOnly(posInfo) {
  if (posInfo.phase === 'drum-preview' || posInfo.phase === 'drum-preview-stopped') {
    const isDrumActive = posInfo.phase === 'drum-preview';
    const seqRoot = document.querySelector('.studio-drum-seq');
    if (seqRoot) {
      const stepCount = seqRoot.querySelectorAll('.studio-drum-seq-colnum').length || 8;
      const liveStep = isDrumActive ? Math.max(0, Math.min(stepCount - 1, Math.floor((posInfo.progress || 0) * stepCount))) : -1;
      seqRoot.querySelectorAll('.studio-drum-seq-colnum').forEach((el, idx) => {
        el.classList.toggle('playing-step', idx === liveStep);
      });
      seqRoot.querySelectorAll('.studio-drum-seq-row').forEach(rowEl => {
        rowEl.querySelectorAll('.studio-drum-cell').forEach((cEl, idx) => {
          cEl.classList.toggle('playing-step', idx === liveStep);
        });
      });
    }
    return;
  }

  const svg = document.getElementById('studioTabSvg');
  const phLine = document.getElementById('studioPlayheadLine');
  const active = posInfo.phase === 'playing';
  studioUi.lastPlayPos = {
    active,
    measureIdx: posInfo.measureIdx ?? 0,
    beatIdx: posInfo.beatIdx ?? 0,
    progress: posInfo.progress ?? 0,
    beatProgress: posInfo.beatProgress ?? 0,
    metroBeatCol: active ? (posInfo.metroBeatCol ?? -1) : -1
  };

  if (studioUi.metroPanelOpen) {
    const bCol = active ? (posInfo.metroBeatCol ?? -1) : -1;
    if (bCol !== studioUi.lastMetroBeatCol) {
      studioUi.lastMetroBeatCol = bCol;
      document.querySelectorAll('.studio-metro-col').forEach((el, idx) => {
        el.classList.toggle('playing-col', active && idx === bCol);
      });
    }
  }

  const seqRoot = document.querySelector('.studio-drum-seq');
  if (seqRoot) {
    const stepCount = seqRoot.querySelectorAll('.studio-drum-seq-colnum').length || 8;
    const liveStep = active ? Math.max(0, Math.min(stepCount - 1, Math.floor((posInfo.progress || 0) * stepCount))) : -1;
    seqRoot.querySelectorAll('.studio-drum-seq-colnum').forEach((el, idx) => {
      el.classList.toggle('playing-step', idx === liveStep);
    });
    seqRoot.querySelectorAll('.studio-drum-seq-row').forEach(rowEl => {
      rowEl.querySelectorAll('.studio-drum-cell').forEach((cEl, idx) => {
        cEl.classList.toggle('playing-step', idx === liveStep);
      });
    });
  }

  const countInBadge = document.getElementById('studioCountInBadge');
  if (countInBadge) {
    if (posInfo.phase === 'countin') {
      countInBadge.textContent = `Odliczanie: ${posInfo.countInBeat} / ${posInfo.countInTotal}`;
      countInBadge.style.display = 'inline-flex';
    } else {
      countInBadge.style.display = 'none';
    }
  }

  if (svg && phLine) {
    if (!active) {
      phLine.setAttribute('opacity', '0');
    } else {
      const barGroup = svg.querySelector(`.studio-playhead-bounds[data-measure="${posInfo.measureIdx}"]`)
        || svg.querySelector(`.studio-bar[data-measure="${posInfo.measureIdx}"]`);
      if (barGroup) {
        const bx = Number(barGroup.getAttribute('data-x')) || 0;
        const bw = Number(barGroup.getAttribute('data-w')) || 80;
        const y1 = Number(barGroup.getAttribute('data-y1')) || 20;
        const y2 = Number(barGroup.getAttribute('data-y2')) || 120;
        const rawBeatsCx = barGroup.getAttribute('data-beats-cx') || '';
        const beatsCx = rawBeatsCx ? rawBeatsCx.split(',').map(Number).filter(Number.isFinite) : [];
        const innerRightAttr = barGroup.getAttribute('data-inner-right');
        const innerRight = innerRightAttr !== null ? Number(innerRightAttr) : (bx + bw - 8);
        const px = computePlayheadXForMeasure({
          beatsCx,
          innerRight,
          barX: bx,
          barW: bw,
          beatIdx: posInfo.beatIdx ?? 0,
          beatProgress: posInfo.beatProgress ?? 0,
          barProgress: posInfo.progress ?? 0
        });
        phLine.setAttribute('x1', px.toFixed(1));
        phLine.setAttribute('x2', px.toFixed(1));
        phLine.setAttribute('y1', y1.toFixed(1));
        phLine.setAttribute('y2', y2.toFixed(1));
        phLine.setAttribute('opacity', '0.95');

        const scrollWrap = document.getElementById('studioTabScrollWrap');
        if (scrollWrap && scrollWrap.scrollHeight > scrollWrap.clientHeight + 8) {
          const vbH = svg.viewBox?.baseVal?.height || 0;
          const scaleY = (vbH > 0 && svg.clientHeight > 0) ? (svg.clientHeight / vbH) : 1;
          const topPx = y1 * scaleY;
          const botPx = y2 * scaleY;
          const rowKey = Math.round(topPx);
          if (rowKey !== studioUi.lastScrolledRowY) {
            if (topPx < scrollWrap.scrollTop + 10 || botPx > scrollWrap.scrollTop + scrollWrap.clientHeight - 12) {
              studioUi.lastScrolledRowY = rowKey;
              scrollWrap.scrollTo({ top: Math.max(0, Math.round(topPx - 28)), behavior: 'smooth' });
            }
          }
        }
      }
    }
  }

  if (posInfo.noteChanged) {
    updateLiveFretboard();
    // Delikatne podświetlenie aktywnej kolumny w matrycy bez pełnego przerysowywania DOM
    const matHeads = document.querySelectorAll('.studio-bar-col-head');
    matHeads.forEach(th => {
      const m = Number(th.getAttribute('data-measure'));
      th.classList.toggle('playing', active && m === posInfo.measureIdx);
    });
    const matBlocks = document.querySelectorAll('.studio-matrix-cell');
    matBlocks.forEach(td => {
      const m = Number(td.getAttribute('data-measure'));
      const blk = td.querySelector('.studio-cell-block');
      if (blk) blk.classList.toggle('playing-cell', active && m === posInfo.measureIdx);
    });
  }
}

const soundFontSynth = createSoundFontSynth({
  host: {
    ensureAudioCtx: () => getHost()?.ensureAudioCtx?.()
  }
});

const player = createStudioPlayer({
  host: {
    getState: () => getHost()?.getState?.(),
    ensureAudioCtx: () => getHost()?.ensureAudioCtx?.(),
    getMasterAudioOut: () => getHost()?.getMasterAudioOut?.(),
    pluckGuitarFrequency: (...args) => getHost()?.pluckGuitarFrequency?.(...args),
    playHarmonicBellFrequency: (...args) => getHost()?.playHarmonicBellFrequency?.(...args),
    playKeyboardPresetNote: (...args) => getHost()?.playKeyboardPresetNote?.(...args),
    playDrumHit: (...args) => getHost()?.playDrumHit?.(...args),
    playMetronomeTickAudio: (...args) => getHost()?.playMetronomeTickAudio?.(...args),
    stopAllPreviewVoices: () => getHost()?.stopAllPreviewVoices?.()
  },
  soundFontSynth,
  soundFontEnabled: false,
  onPositionChange: (info) => {
    updatePlayheadOnly(info);
    micCtrl.onPlaybackPhaseChange(info);
  },
  onStateChange: (snap) => {
    studioUi.speedPercent = snap.speedPercent;
    const playBtn = document.getElementById('studioPlayToggleBtn');
    if (playBtn) {
      playBtn.innerHTML = (snap.isPlaying && !snap.isPaused) ? `${uiIcon('pause')} Pauza` : `${uiIcon('play')} Start`;
    }
    const bpmBadge = document.getElementById('studioEffectiveBpmLabel');
    if (bpmBadge) {
      bpmBadge.textContent = snap.speedPercent === 100
        ? `${snap.effectiveBpm} BPM`
        : `${snap.effectiveBpm} BPM (${snap.speedPercent}%)`;
    }
    const popEff = document.getElementById('studioPopoverEffBpm');
    if (popEff) {
      popEff.textContent = `Efektywnie: ${snap.effectiveBpm} BPM (${snap.speedPercent}%)`;
    }
    if (!snap.isPlaying) {
      studioUi.lastPlayPos.active = false;
      updateLiveFretboard();
    }
    syncDrumPreviewUiState(snap);
  },
  onAutoTempoBump: (ev) => {
    showToast(`Auto-Tempo: ${ev.newBpm} BPM (${ev.newSpeedPercent}%)`);
    const slider = document.getElementById('studioSpeedSlider');
    if (slider) slider.value = String(ev.newSpeedPercent);
    document.querySelectorAll('.studio-speed-pill').forEach(btn => {
      btn.classList.toggle('active', Number(btn.getAttribute('data-speed')) === ev.newSpeedPercent);
    });
  }
});

function renderInspectorHtml(ctx = {}) {
  const track = ctx.track || studioUi.song.tracks[studioUi.activeTrackIdx] || studioUi.song.tracks[0];
  if (!track) return '';
  const isDrum = track.instrumentType === 'drums' || Boolean(track.isPercussion);
  const isKeys = track.instrumentType === 'keys';
  const curM = ctx.curMeasure || track.measures?.[studioUi.cursor.measureIdx] || track.measures?.[0];
  const curBeat = ctx.curBeat ?? (curM?.beats?.[studioUi.cursor.beatIdx] || null);
  const curNote = ctx.curNote ?? getNoteAt(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx, studioUi.cursor.beatIdx, studioUi.cursor.stringIdx);
  const isProUi = studioUi.studioPrefs?.uiMode === 'pro';
  const accMode = getAccMode();
  const rootOptions = NOTE_NAMES_SHARP.map((nm, pc) =>
    `<option value="${pc}" ${pc === studioUi.song.keyRootPc ? 'selected' : ''}>${escapeHtml(midiToNoteName(pc, accMode))}</option>`
  ).join('');
  const scaleOptions = SCALE_HINT_OPTIONS.map(sc =>
    `<option value="${escapeHtml(sc.id)}" ${sc.id === studioUi.song.keyScaleId ? 'selected' : ''}>${escapeHtml(sc.name)}</option>`
  ).join('');

  const topTabs = `<div class="studio-insp-tabs">
    <button type="button" class="studio-insp-tab-btn ${studioUi.rightPanelTab !== 'settings' ? 'active' : ''}" data-action="set-right-tab" data-tab="tools" data-tip-name="Panel narzędzi" data-tip-desc="Kafelki rytmu, artykulacji, technik, struktury i schowka.">${uiIcon('sliders')} Narzędzia</button>
    <button type="button" class="studio-insp-tab-btn ${studioUi.rightPanelTab === 'settings' ? 'active' : ''}" data-action="set-right-tab" data-tab="settings" data-tip-name="Ustawienia utworu i ścieżki" data-tip-desc="Brzmienie, strój, kapodaster, tonacja, SoundFont2 oraz zapis projektu.">${uiIcon('settings')} Ustawienia</button>
    <button type="button" class="studio-btn sm" data-action="open-cmdk" data-tip-name="Szybka wyszukiwarka komend" data-tip-desc="Znajdź i uruchom dowolną akcję lub skrót Studia TAB." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['open-cmdk']}" title="Szybka wyszukiwarka (${STUDIO_ACTION_SHORTCUTS['open-cmdk']})">${uiIcon('search')}</button>
    <button type="button" class="studio-btn sm ${studioUi.shortcutsModalOpen ? 'active' : ''}" data-action="open-shortcuts" data-tip-name="Lista skrótów (styl Guitar Pro 8)" data-tip-desc="Otwiera pełną tabelę skrótów zsynchronizowaną z przyciskami edytora." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['open-shortcuts']}" title="Skróty klawiszowe (${STUDIO_ACTION_SHORTCUTS['open-shortcuts']})">?</button>
  </div>`;

  if (studioUi.rightPanelTab !== 'settings') {
    const railPalette = renderStudioPaletteHtml({
      uiMode: isProUi ? 'pro' : 'simple',
      track,
      beat: curBeat,
      note: curNote,
      measure: curM,
      cursor: studioUi.cursor,
      activeDuration: studioUi.activeDuration,
      drumBrushLevel: studioUi.drumBrushLevel,
      fretInputMode: studioUi.fretInputMode,
      drumPreviewActive: player.isDrumPreviewActive(),
      clipboard: studioUi.clipboard,
      clipboardScope: studioUi.clipboardScope,
      clipboardPasteMode: studioUi.clipboardPasteMode,
      selectionStart: studioUi.selectionStart,
      selectionEnd: studioUi.selectionEnd,
      beatSelection: ctx.beatSelection || null,
      includeInlinePrompt: false
    });
    return `<div class="studio-insp-wrap">${topTabs}${railPalette}</div>`;
  }

  let instrumentCard = '';
  if (isDrum) {
    const curBlock = curM?.drumBlockId || 'rock_8th';
    instrumentCard = `<div class="studio-insp-card">
      <div class="section-label" style="margin:0;">ŚCIEŻKA PERKUSJI</div>
      <div class="studio-insp-row">
        <span>Klocek (takt ${studioUi.cursor.measureIdx + 1})</span>
        <select class="studio-insp-input" style="width:auto;" data-action="insp-drum-block">
          ${DRUM_BLOCKS.map(b => `<option value="${escapeHtml(b.id)}" ${b.id === curBlock ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
        </select>
      </div>
      <div class="studio-insp-row">
        <span>Auto-Fill</span>
        <select class="studio-insp-input" style="width:auto;" data-action="insp-drum-autofill">
          <option value="0" ${!track.drumAutoFill ? 'selected' : ''}>Wyłączony</option>
          <option value="4" ${track.drumAutoFill === 4 ? 'selected' : ''}>Co 4 takty</option>
          <option value="8" ${track.drumAutoFill === 8 ? 'selected' : ''}>Co 8 taktów</option>
        </select>
      </div>
      <label class="studio-insp-row" style="cursor:pointer;">
        <span>Crash na „1” w 1. takcie</span>
        <input type="checkbox" data-action="insp-drum-crash1" ${track.drumCrashOnOne ? 'checked' : ''}>
      </label>
    </div>`;
  } else {
    const toneList = isKeys ? KEYBOARD_TONE_OPTIONS : GUITAR_TONE_OPTIONS;
    const tuningList = track.instrumentType === 'bass' ? STUDIO_TUNING_PRESETS.bass : STUDIO_TUNING_PRESETS.guitar;
    instrumentCard = `<div class="studio-insp-card">
      <div class="section-label" style="margin:0;">AKTYWNA ŚCIEŻKA</div>
      <input type="text" class="studio-insp-input" data-action="insp-track-name" value="${escapeHtml(track.name)}" placeholder="Nazwa ścieżki">
      <div class="studio-insp-row">
        <span>Brzmienie</span>
        <select class="studio-insp-input" style="width:auto;" data-action="insp-track-tone">
          ${toneList.map(o => `<option value="${escapeHtml(o.id)}" ${o.id === track.tonePreset ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
        </select>
      </div>
      ${!isKeys ? `<div class="studio-insp-row">
        <span>Strój</span>
        <select class="studio-insp-input" style="width:auto;max-width:165px;" data-action="insp-track-tuning">
          ${tuningList.map(t => `<option value="${escapeHtml(t.id)}" ${t.id === track.tuningId ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
        </select>
      </div>
      <div class="studio-insp-row">
        <span>Kapodaster (próg)</span>
        <input type="number" class="studio-insp-input" style="width:62px;" min="0" max="12" value="${track.capo || 0}" data-action="insp-track-capo">
      </div>` : ''}
    </div>`;
  }

  const sfSt = soundFontSynth.getStatus();
  const sfOn = studioUi.studioPrefs.soundMode === 'sf2' && sfSt.loaded;
  return `<div class="studio-insp-wrap">
    ${topTabs}
    ${instrumentCard}
    <div class="studio-insp-card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
        <div class="section-label" style="margin:0;">KOMPOZYCJA I SKALA GRYFU</div>
        <button type="button" class="studio-btn sm" data-action="detect-key" data-tip-name="Auto-wykryj tonację" data-tip-desc="Analizuje zapisane nuty i dobiera pasującą tonację oraz skalę.">${uiIcon('search')} Wykryj</button>
      </div>
      <input type="text" class="studio-insp-input" data-action="insp-song-title" value="${escapeHtml(studioUi.song.title)}" placeholder="Tytuł utworu">
      <input type="text" class="studio-insp-input" data-action="insp-song-artist" value="${escapeHtml(studioUi.song.artist)}" placeholder="Artysta">
      <div class="studio-insp-row">
        <span>Tempo bazowe</span>
        <input type="number" class="studio-insp-input" style="width:72px;" min="30" max="280" value="${studioUi.song.tempoBpm}" data-action="insp-song-bpm">
      </div>
      <div>
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px;font-weight:700;">Tonacja skali</div>
        <div class="studio-tonic-grid">
          ${NOTE_NAMES_SHARP.map((_, pc) => `<button type="button" class="studio-tonic-btn ${pc === studioUi.song.keyRootPc ? 'active' : ''}" data-action="set-key-root-pc" data-pc="${pc}">${escapeHtml(midiToNoteName(pc, accMode))}</button>`).join('')}
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:4px;">
        <span style="font-size:11px;color:var(--text-muted);font-weight:700;">Skala podpowiedzi</span>
        <select class="studio-insp-input" style="width:100%;" data-action="insp-key-scale">${scaleOptions}</select>
      </div>
      <div class="studio-insp-row">
        <span>Silnik audio</span>
        <div style="display:flex;align-items:center;gap:4px;">
          <button type="button" class="studio-btn sm" data-action="import-sf2-trigger" title="Wczytaj bank .sf2">${uiIcon('keys')} ${sfSt.loaded ? escapeHtml(sfSt.name.slice(0, 10)) : '.SF2'}</button>
          <div class="studio-engine-toggle">
            <button type="button" class="${!sfOn ? 'active' : ''}" data-action="set-sound-mode" data-mode="webaudio">WebAudio</button>
            <button type="button" class="${sfOn ? 'active' : ''}" data-action="set-sound-mode" data-mode="sf2" ${sfSt.loaded ? '' : 'disabled'}>SF2</button>
          </div>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:4px;padding-top:6px;border-top:1px dashed var(--border);">
        <button type="button" class="studio-btn sm primary" data-action="save-project-local">${uiIcon('save')} Zapisz</button>
        <button type="button" class="studio-btn sm" data-action="save-project-as-new">${uiIcon('copy')} Jako nowy</button>
        ${studioUi.savedProjectId ? `<button type="button" class="studio-btn sm danger" data-action="delete-project-local">${uiIcon('trash')} Usuń</button>` : ''}
      </div>
    </div>
  </div>`;
}

function renderAllStudio() {
  const hostState = getHost()?.getState?.();
  if (hostState && hostState.mainView !== 'studio') return;
  const stageEl = studioUi.lastStageEl;
  const inspEl = studioUi.lastInspEl;
  if (!stageEl) return;

  hideHoverTip();
  clampCursor();
  const track = studioUi.song.tracks[studioUi.activeTrackIdx] || studioUi.song.tracks[0];
  const curMeasure = track?.measures?.[studioUi.cursor.measureIdx];
  const meterInfo = (track && track.instrumentType !== 'drums' && curMeasure)
    ? validateMeasureMeter(curMeasure)
    : null;
  const snap = player.getSnapshot();
  const playingNow = snap.isPlaying && !snap.isPaused;
  const containerW = Math.max(580, stageEl.clientWidth ? stageEl.clientWidth - 46 : 960);

  const curTimeSig = curMeasure ? `${curMeasure.numerator}/${curMeasure.denominator}` : '4/4';
  const timeSigOptions = TIME_SIGNATURE_PRESETS.map(ts =>
    `<option value="${ts.label}" ${ts.label === curTimeSig ? 'selected' : ''}>${ts.label}</option>`
  ).join('');

  const { activeNotes, nextNotes, activeHits, nextHits } = computeActiveAndNextNotes(
    studioUi.song,
    studioUi.activeTrackIdx,
    studioUi.lastPlayPos.active ? studioUi.lastPlayPos.measureIdx : studioUi.cursor.measureIdx,
    studioUi.lastPlayPos.active ? studioUi.lastPlayPos.beatIdx : studioUi.cursor.beatIdx
  );
  const keyRootPc = studioUi.song.keyRootPc ?? 4;
  const keyScalePcs = getScaleHintPitchClasses(keyRootPc, studioUi.song.keyScaleId || 'natural_minor');

  const activeSel = normalizeBeatSelection(studioUi.song, studioUi);
  const showAutoChords = studioUi.studioPrefs?.showAutoChords !== false;
  const isProUi = studioUi.studioPrefs?.uiMode === 'pro';
  const gf = getGlobalFretboardSettings();
  const curMaxFret = gf.maxFret;
  const tabZoom = Math.max(70, Math.min(160, Math.round(Number(studioUi.studioPrefs?.tabZoom) || 100)));
  const fbZoom = gf.fretboardZoom;
  const accMode = getAccMode();
  const keyRootOptionsHtml = NOTE_NAMES_SHARP.map((_, pc) =>
    `<option value="${pc}" ${pc === keyRootPc ? 'selected' : ''}>${escapeHtml(midiToNoteName(pc, accMode))}</option>`
  ).join('');
  const keyScaleOptionsHtml = SCALE_HINT_OPTIONS.map(sc =>
    `<option value="${escapeHtml(sc.id)}" ${sc.id === (studioUi.song.keyScaleId || 'natural_minor') ? 'selected' : ''}>${escapeHtml(sc.name)}</option>`
  ).join('');

  const tabSvg = renderStudioTabSvg(studioUi.song, {
    activeTrackIdx: studioUi.activeTrackIdx,
    cursor: studioUi.cursor,
    playhead: studioUi.lastPlayPos,
    viewMode: studioUi.viewMode,
    uiMode: isProUi ? 'pro' : 'simple',
    allTracks: studioUi.scoreAllTracks,
    showNoteNames: studioUi.showScoreNoteNames,
    showAutoChords,
    showGhostAddBar: studioUi.workMode !== 'listen',
    barsPerRow: studioUi.barsPerRow,
    containerWidth: containerW,
    tabZoom,
    loopEnabled: studioUi.loopEnabled,
    loopStart: studioUi.loopStart,
    loopEnd: studioUi.loopEnd,
    selectionStart: studioUi.selectionStart,
    selectionEnd: studioUi.selectionEnd,
    beatSelection: studioUi.beatSelection,
    accMode
  });

  const curBeat = curMeasure?.beats?.[studioUi.cursor.beatIdx] || null;
  const curNote = getNoteAt(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx, studioUi.cursor.beatIdx, studioUi.cursor.stringIdx);
  const inlinePromptHtml = renderInlinePromptBar(studioUi.inlinePrompt);

  const cmdkHtml = renderCommandPaletteHtml({
    ...studioUi.cmdPalette,
    results: studioUi.cmdPalette.open ? filterStudioCommands(studioUi.cmdPalette.query) : []
  });
  const shortcutsModalHtml = studioUi.shortcutsModalOpen ? renderStudioShortcutsModalHtml() : '';

  const selCtx = resolveSelectedNoteContext();
  const cands = selCtx ? findFretCandidatesForMidi(track, selCtx.midi, 0, curMaxFret) : [];
  const phraseCtx = resolvePhraseBoardContext(track, gf);
  studioUi.selPosAnalysis = phraseCtx.selAnalysis;
  const activeDrag = (fbPhraseDrag && fbPhraseDrag.moved)
    ? { active: true, targets: fbPhraseDrag.targets, snappedTarget: fbPhraseDrag.snappedTarget }
    : null;
  const fbContent = renderStudioFretboardSvg(track, buildFretboardRenderOpts(track, {
    measure: curMeasure,
    measureIdx: studioUi.cursor.measureIdx,
    playingStepIdx: -1,
    activeNotes,
    nextNotes,
    activeHits,
    nextHits,
    candidatePositions: cands,
    selectedPhraseNotes: phraseCtx.selectedPhrase.notes,
    hasDraggablePhrase: phraseCtx.hasDraggablePhrase,
    phraseDrag: activeDrag,
    positionAreaRangeOverride: phraseCtx.effectivePosArea
  }));
  const metroPanelHtml = studioUi.metroPanelOpen
    ? renderMetronomeBlocksHtml(studioUi.song.metronomePattern, curMeasure?.numerator || 4, {
        playingBeatCol: studioUi.lastPlayPos.active ? (studioUi.lastPlayPos.metroBeatCol ?? -1) : -1
      })
    : '';

  const micMode = micCtrl.getMode();
  const detectMode = (studioUi.studioPrefs.detectMode !== undefined && studioUi.studioPrefs.detectMode !== null)
    ? Math.max(1, Math.min(3, Math.round(Number(studioUi.studioPrefs.detectMode) || 2)))
    : thresholdsToDetectMode(studioUi.studioPrefs.detectSensitivity, studioUi.studioPrefs.detectSensitivityOffset);
  const detectModeInfo = detectModeToThresholds(detectMode);
  const sensLabel = detectModeInfo.shortLabel;
  const minDurMs = studioUi.studioPrefs.minNoteDurationMs || 80;
  const recMode = studioUi.studioPrefs.liveRecMode || 'offline';
  const gridVal = studioUi.studioPrefs.quantizeGrid ?? 1;
  const sfStatus = soundFontSynth.getStatus();
  const sfEnabled = studioUi.studioPrefs.soundMode === 'sf2' && sfStatus.loaded;
  const paStats = micCtrl.getPlayAlongStats();

  let selPosPanelHtml = '';
  const selAnalysis = phraseCtx.selAnalysis;
  if (selAnalysis && selAnalysis.noteCount > 0 && track && track.instrumentType !== 'drums' && !track.isPercussion) {
    const isKeys = track.instrumentType === 'keys';
    const sameList = isKeys ? [] : (selAnalysis.sameOctave || []);
    const octList = selAnalysis.allOctavePositions || [];
    const totalOpts = sameList.length + octList.length;
    const minF = phraseCtx.selectedPhrase.minFret;
    const maxF = phraseCtx.selectedPhrase.maxFret;
    const rangeTxt = minF === maxF ? `pr. ${minF}` : `pr. ${minF}–${maxF}`;

    const downOct = (selAnalysis.octaveOptions || []).find(o => o.octaveShift === -1)?.positions?.[0] || null;
    const upOct = (selAnalysis.octaveOptions || []).find(o => o.octaveShift === 1)?.positions?.[0] || null;
    const quickOctBtns = [
      downOct ? `<button type="button" class="studio-cand-pill octave" data-action="quick-sel-octave" data-oct="-1" data-pos-min="${downOct.minFret}" data-pos-max="${downOct.maxFret}" data-tip-name="Oktawa niżej (-1 okt.)" data-tip-desc="Szybko przenosi zaznaczoną frazę o 1 oktawę niżej (${escapeHtml(downOct.shortRange)}).">−1 okt.</button>` : '',
      upOct ? `<button type="button" class="studio-cand-pill octave" data-action="quick-sel-octave" data-oct="1" data-pos-min="${upOct.minFret}" data-pos-max="${upOct.maxFret}" data-tip-name="Oktawa wyżej (+1 okt.)" data-tip-desc="Szybko przenosi zaznaczoną frazę o 1 oktawę wyżej (${escapeHtml(upOct.shortRange)}).">+1 okt.</button>` : ''
    ].filter(Boolean).join('');

    const sameHtml = isKeys
      ? `<span class="studio-mic-hint">(klawisze — bez podziału na progi)</span>`
      : (sameList.length > 0
          ? sameList.map((pos, idx) =>
              `<button type="button" class="studio-cand-pill ${pos.isCurrent ? 'active' : ''}" data-action="apply-sel-pos" data-pos-kind="same" data-pos-idx="${idx}" data-pos-min="${pos.minFret}" data-pos-max="${pos.maxFret}" data-tip-name="${escapeHtml(pos.label)}" data-tip-desc="Przenosi zaznaczony fragment w tej samej oktawie w bezkolizyjny układ ${escapeHtml(pos.shortRange)}.">${escapeHtml(pos.shortRange)}${pos.isCurrent ? ' ✓' : ''}</button>`
            ).join('')
          : `<span class="studio-mic-hint">Brak innych wariantów w tej oktawie na gryfie 0–${curMaxFret}.</span>`);

    const octCount = selAnalysis.octaveOptions.length;
    const octHtml = octList.length > 0
      ? octList.map((pos, idx) =>
          `<button type="button" class="studio-cand-pill octave" data-action="apply-sel-pos" data-pos-kind="octave" data-pos-idx="${idx}" data-pos-min="${pos.minFret}" data-pos-max="${pos.maxFret}" data-tip-name="${escapeHtml(pos.label)}" data-tip-desc="Przenosi całe zaznaczenie o ${pos.octaveShift > 0 ? `+${pos.octaveShift}` : pos.octaveShift} okt. (${pos.semitones > 0 ? `+${pos.semitones}` : pos.semitones} półt.) w układ ${escapeHtml(pos.shortRange)} bez nakładania nut na struny.">${escapeHtml(pos.octaveShift > 0 ? `+${pos.octaveShift}` : pos.octaveShift)} okt.${pos.maxFret > 0 || pos.minFret > 0 ? ` · ${escapeHtml(pos.shortRange)}` : ''}</button>`
        ).join('')
      : `<span class="studio-mic-hint">Brak innych oktaw mieszczących się w pełni na gryfie 0–${curMaxFret} przy tym stroju.</span>`;

    const expandedHtml = studioUi.selPosListExpanded
      ? `<div class="studio-sel-pos-expanded">
           <div class="studio-sel-pos-row">
             <span class="studio-sel-pos-title">${uiIcon('pin')} Ta sama oktawa (0–${curMaxFret}):</span>
             ${sameHtml}
           </div>
           <div class="studio-sel-pos-row">
             <span class="studio-sel-pos-title">${uiIcon('arrows-v')} Inne oktawy (${octCount}):</span>
             ${octHtml}
           </div>
         </div>`
      : '';

    selPosPanelHtml = `<div class="studio-sel-pos-panel">
      <div class="studio-sel-drag-bar">
        <span class="studio-sel-drag-hint">${isKeys
          ? `${uiIcon('arrows-v')} Zaznaczono frazę klawiszy (${selAnalysis.noteCount} nut)`
          : `<strong style="color:#fbbf24;">✥ Chwyć i przeciągnij frazę na gryfie</strong> · ${selAnalysis.noteCount} nut (${rangeTxt})`}</span>
        <div class="studio-sel-drag-actions">
          ${quickOctBtns}
          ${totalOpts > 0 ? `<button type="button" class="studio-btn sm ${studioUi.selPosListExpanded ? 'active' : ''}" data-action="toggle-sel-pos-list" data-tip-name="Lista wszystkich pozycji i oktaw" data-tip-desc="Rozwija lub zwija pełną listę wariantów pozycji (${totalOpts}).">Lista (${totalOpts}) ${studioUi.selPosListExpanded ? '▴' : '▾'}</button>` : ''}
        </div>
      </div>
      ${expandedHtml}
    </div>`;
  }

  const phrasePositions = (!activeSel && track && track.instrumentType !== 'drums')
    ? (studioUi.phrasePositions.length > 0 ? studioUi.phrasePositions : analyzePhrasePositions(track, null, { boxSpan: 4, maxOptions: 5, maxFret: curMaxFret }))
    : [];
  studioUi.phrasePositions = phrasePositions;

  const candPopoverHtml = (!activeSel && selCtx && cands.length > 0)
    ? `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
         <span class="studio-mic-hint" style="font-style:normal;font-weight:800;color:#fbbf24;">Pozycja (${escapeHtml(midiToNoteName(selCtx.midi, getAccMode()))}):</span>
         ${cands.map(c => {
           const active = c.string === selCtx.string && c.fret === selCtx.fret;
           const nStr = (track.openStringMidis?.length || 6) - c.string;
           return `<button type="button" class="studio-cand-pill ${active ? 'active' : ''}" data-action="pick-note-cand" data-cand-string="${c.string}" data-cand-fret="${c.fret}" data-tip-name="Pozycja S${nStr}:P${c.fret}" data-tip-desc="Przenosi wybraną nutę na strunę ${nStr}, próg ${c.fret} bez zmiany wysokości dźwięku.">S${nStr}:P${c.fret}</button>`;
         }).join('')}
       </div>`
    : '';

  const phrasePosHtml = (!activeSel && phrasePositions.length > 0)
    ? `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-left:auto;">
         <span class="studio-mic-hint" style="font-style:normal;font-weight:700;">Układ fraz:</span>
         ${phrasePositions.map((pos, idx) =>
           `<button type="button" class="studio-cand-pill ${studioUi.selectedPhrasePosIdx === idx ? 'active' : ''}" data-action="pick-phrase-pos" data-pos-idx="${idx}" data-pos-min="${pos.minFret}" data-pos-max="${pos.maxFret}" data-tip-name="${escapeHtml(pos.label)}" data-tip-desc="Przepisuje nagraną lub edytowaną frazę w zakres progów ${pos.minFret}–${pos.maxFret} z zachowaniem wysokości MIDI.">${escapeHtml(pos.label)}</button>`
         ).join('')}
       </div>`
    : '';

  const showMicTuning = (micMode !== 'off') || Boolean(studioUi.micOptionsExpanded);
  const micTuningHtml = showMicTuning
    ? `<div class="studio-mic-tuning-row">
         <div class="studio-mic-slider-wrap" data-tip-name="Tryb czułości wykrywania (1–3)" data-tip-desc="Tryb 1: Najczulszy (łapie najcichsze nuty, jak w Skalach). Tryb 2: Domyślny dla TAB (odcina pogłos poprzednich strun i skupia się na atakach). Tryb 3: Ścisły (wyłącznie wyraźne ataki).">
           <span>Czułość</span>
           <input id="studioDetectModeSlider" type="range" min="1" max="3" step="1" value="${detectMode}" data-action="studio-detect-mode" style="width:60px;">
           <strong id="studioDetectModeVal" style="min-width:92px;text-align:center;">${escapeHtml(sensLabel)}</strong>
         </div>
         <label class="studio-mic-slider-wrap" data-tip-name="Minimalny czas nuty" data-tip-desc="Bramka czasu trwania odfiltrowująca krótkie trzaski i uderzenia krótsze niż próg.">
           <span>Min.</span>
           <input id="studioMinDurSlider" type="range" min="20" max="240" step="10" value="${minDurMs}" data-action="studio-mindur" style="width:62px;">
           <strong id="studioMinDurVal">${minDurMs} ms</strong>
         </label>
         <div class="studio-engine-toggle" data-tip-name="Tryb rozpoznawania nagrania" data-tip-desc="Offline analizuje pełne audio po Stop (najdokładniej); Live wpisuje nuty na bieżąco.">
           <button type="button" class="${recMode === 'offline' ? 'active' : ''}" data-action="set-rec-engine" data-engine="offline">Offline</button>
           <button type="button" class="${recMode === 'live' ? 'active' : ''}" data-action="set-rec-engine" data-engine="live">Live</button>
         </div>
         <select data-action="studio-grid" class="studio-pal-select" data-tip-name="Siatka kwantyzacji" data-tip-desc="Najmniejsza jednostka rytmiczna przy kwantyzacji nagrania mikrofonowego.">
           <option value="0" ${gridVal === 0 ? 'selected' : ''}>Siatka 1/4</option>
           <option value="1" ${gridVal === 1 ? 'selected' : ''}>Siatka 1/8</option>
           <option value="2" ${gridVal === 2 ? 'selected' : ''}>Siatka 1/16</option>
           <option value="3" ${gridVal === 3 ? 'selected' : ''}>Siatka 1/32</option>
         </select>
         <button type="button" class="studio-btn sm ${studioUi.countInEnabled ? 'active' : ''}" data-action="toggle-countin" data-tip-name="Odliczanie przed nagraniem (Count-In 1-2-3-4)" data-tip-desc="Odlicza jeden pełny takt metronomem przed rozpoczęciem nagrywania lub odtwarzania." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['toggle-countin']}">${uiIcon('clock')} Count-In (1-2-3-4)</button>
         <button type="button" class="studio-btn sm" data-action="mic-recompute" ${micCtrl.hasLastRecording() ? '' : 'disabled'} data-tip-name="Przelicz nagranie" data-tip-desc="Ponownie przelicza ostatnie nagranie Offline z aktualną czułością, bramką ms i siatką bez ponownego grania.">↻ Przelicz</button>
       </div>`
    : '';

  const micPanelHtml = (track && track.instrumentType !== 'drums')
    ? `<div class="studio-mic-bar">
         <div class="studio-mic-row">
           <button type="button" class="studio-btn sm ${micMode === 'step' ? 'active' : ''}" data-action="mic-mode" data-mic-mode="step" data-tip-name="Wprowadzanie krokowe (Step-Input)" data-tip-desc="Każda wykryta z mikrofonu nuta lub akord trafia automatycznie pod kursor i przesuwa go dalej.">${uiIcon('mic')} Step-Input</button>
           <button type="button" class="studio-btn sm ${micMode === 'rec' ? 'rec-active' : ''}" data-action="mic-mode" data-mic-mode="rec" data-tip-name="Nagraj do metronomu" data-tip-desc="Odtwarza metronom/podkład i zapisuje zagraną partię do TAB (tryb Offline lub Live).">${micMode === 'rec' ? `${uiIcon('stop')} Stop + Rozpoznaj TAB` : `${uiIcon('circle-dot')} Nagraj do metronomu`}</button>
           <button type="button" class="studio-btn sm ${micMode === 'playalong' ? 'active' : ''}" data-action="mic-mode" data-mic-mode="playalong" data-tip-name="Graj razem (Play-Along)" data-tip-desc="Wycisza aktywną ścieżkę i zlicza trafienia granych nut względem partytury.">${uiIcon('headphones')} Graj razem</button>
           <button type="button" class="studio-btn sm" data-action="insert-live-chord" data-tip-name="Wstaw akord z gryfu" data-tip-desc="Wpisuje aktualnie słyszane przez mikrofon lub podświetlone dźwięki jako akord w bieżącym slocie.">${uiIcon('plus')} Wstaw akord</button>
           ${micMode === 'playalong' ? `<span id="studioPlayAlongStats" class="studio-playalong-badge">Trafienia: <strong>${paStats.hits}/${paStats.total} (${paStats.percent}%)</strong> · ${escapeHtml(paStats.lastFeedback)}</span>` : ''}
           <div style="margin-left:auto;display:flex;align-items:center;gap:6px;">
             ${micCtrl.hasLastRecording() && !showMicTuning ? `<button type="button" class="studio-btn sm" data-action="mic-recompute" data-tip-name="Przelicz nagranie" data-tip-desc="Ponownie przelicza ostatnie nagranie Offline z aktualną czułością, bramką ms i siatką.">↻ Przelicz</button>` : ''}
             <button type="button" class="studio-btn sm ${showMicTuning ? 'active' : ''}" data-action="toggle-mic-options" data-tip-name="Opcje czułości i kwantyzacji mikrofonu" data-tip-desc="Pokazuje lub ukrywa suwaki czułości, minimalnej długości nuty i siatki kwantyzacji nagrania.">${uiIcon('settings')} Opcje nagrania ${showMicTuning ? '▴' : '▾'}</button>
           </div>
         </div>
         ${micTuningHtml}
       </div>
       ${(candPopoverHtml || phrasePosHtml) ? `<div class="studio-pos-bar">${candPopoverHtml}${phrasePosHtml}</div>` : ''}`
    : '';

  const tracks = studioUi.song.tracks || [];
  const numMeasures = Math.max(1, getMasterMeasureCount(studioUi.song));
  const trackPillsHtml = `<div class="studio-track-switcher">
    ${tracks.map((tr, tIdx) => {
      const isAct = tIdx === studioUi.activeTrackIdx;
      return `<button type="button" class="studio-track-pill ${isAct ? 'active' : ''}" data-action="select-track" data-track="${tIdx}" title="Przełącz aktywną ścieżkę na ${escapeHtml(tr.name)}">
        <span class="studio-track-dot" style="background:${escapeHtml(tr.color || '#f39237')};"></span>
        <span>${escapeHtml(tr.name)}</span>
        ${tr.solo ? '<span class="studio-track-flag s">S</span>' : ''}
        ${tr.muted ? '<span class="studio-track-flag m">M</span>' : ''}
      </button>`;
    }).join('')}
    <button type="button" class="studio-btn sm ${studioUi.scoreAllTracks ? 'active' : ''}" data-action="toggle-all-tracks-score" data-tip-name="Wszystkie ścieżki naraz" data-tip-desc="Wyświetla zsynchronizowane takty wszystkich ścieżek zespołu jedna pod drugą.">${uiIcon('users')} Wszystkie</button>
    <button type="button" class="studio-btn sm" style="margin-left:auto;" data-action="set-right-tab" data-tab="settings" data-tip-name="Ustawienia ścieżki i projektu" data-tip-desc="Otwiera ustawienia brzmienia, stroju, kapodastra, tonacji oraz zapisu projektu po prawej stronie.">${uiIcon('settings')} Ustawienia</button>
  </div>`;

  const matrixHtml = studioUi.arrangerOpen
    ? renderArrangerMatrixHtml(studioUi.song, {
        activeTrackIdx: studioUi.activeTrackIdx,
        cursor: studioUi.cursor,
        playhead: studioUi.lastPlayPos,
        loopEnabled: studioUi.loopEnabled,
        loopStart: studioUi.loopStart,
        loopEnd: studioUi.loopEnd,
        selectionStart: studioUi.selectionStart,
        selectionEnd: studioUi.selectionEnd,
        masterVolume: studioUi.masterVolume,
        scoreAllTracks: studioUi.scoreAllTracks
      })
    : '';

  const meterStatusHtml = meterInfo
    ? `<span class="studio-pill-badge" data-tip-name="Kontrola metrum taktu" data-tip-desc="Suma wartości rytmicznych w bieżącym takcie względem jego metrum." style="border-color:${meterInfo.status === 'ok' ? '#22c55e' : (meterInfo.status === 'under' ? '#eab308' : '#ef4444')};">
         Metrum T.${studioUi.cursor.measureIdx + 1}: <strong>${meterInfo.filled.toFixed(2).replace(/\.00$/, '')}/${meterInfo.capacity}</strong> ${meterInfo.status === 'ok' ? '✓' : (meterInfo.status === 'under' ? '(niepełny)' : '(nadmiar)')}
       </span>`
    : '';

  const isDrumTrack = Boolean(track && (track.instrumentType === 'drums' || track.isPercussion));
  const isKeysTrack = Boolean(track && track.instrumentType === 'keys');
  const isFretboardTrack = Boolean(track && !isDrumTrack && !isKeysTrack);
  const drumPrev = player.getDrumPreviewState();
  const isDrumMeasurePreview = Boolean(drumPrev.active && drumPrev.mode === 'measure');
  const showOctBands = Boolean(studioUi.studioPrefs?.showOctaveBands);
  const octAnchorPc = resolveStudioOctaveAnchorPc(keyRootPc, keyScalePcs);
  const octAnchorOptionsHtml = (isFretboardTrack && showOctBands)
    ? keyScalePcs.map(pc => {
        const semi = (((pc - keyRootPc) % 12) + 12) % 12;
        const nLbl = midiToNoteName(pc, getAccMode());
        return `<option value="${pc}" ${pc === octAnchorPc ? 'selected' : ''}>Od: ${escapeHtml(nLbl)} (${STUDIO_IV_LABELS[semi] || '1'})</option>`;
      }).join('')
    : '';
  const octaveControlsHtml = isFretboardTrack
    ? `<button type="button" class="studio-btn sm ${showOctBands ? 'active' : ''}" data-action="toggle-octave-bands" data-tip-name="Oznacz oktawy na gryfie" data-tip-desc="Dzieli gryf (gitara 6-str. i bas 4-str.) ukośnymi pasami oktaw i łączy dźwięk bazowy liniami unisono.">◈ Oznacz oktawy</button>${showOctBands ? `<select class="studio-pal-select" style="height:26px;font-size:11px;padding:2px 6px;" data-action="set-octave-anchor" data-tip-name="Dźwięk podziału oktaw" data-tip-desc="Wybierz dźwięk z aktywnej skali, względem którego dzielone są oktawy.">${octAnchorOptionsHtml}</select>` : ''}`
    : '';

  const savedProjects = getHost()?.getLibraryItems?.('studio') || [];
  const selectedProjVal = studioUi.savedProjectId
    ? `saved:${studioUi.savedProjectId}`
    : `demo:${studioUi.demoId || 'rock_riff_em'}`;
  const libFolders = collectLibraryFolders(savedProjects, studioUi.libraryCustomFolders);
  const uncatProjects = savedProjects.filter(pr => !normalizeFolderName(pr?.folder));
  const folderGroupsHtml = libFolders.map(fName => {
    const itemsInFolder = savedProjects.filter(pr => normalizeFolderName(pr?.folder).toLowerCase() === fName.toLowerCase());
    if (itemsInFolder.length === 0) return '';
    return `<optgroup label="Katalog: ${escapeHtml(fName)} (${itemsInFolder.length})">
      ${itemsInFolder.map(pr => `<option value="saved:${escapeHtml(pr.id)}" ${selectedProjVal === `saved:${pr.id}` ? 'selected' : ''}>${escapeHtml(pr.name || pr.song?.title || 'Projekt')}</option>`).join('')}
    </optgroup>`;
  }).join('');
  const demoOptionsHtml = buildBuiltinDemoLibraryItems()
    .map(d => `<option value="demo:${escapeHtml(d.demoKey)}" ${selectedProjVal === `demo:${d.demoKey}` ? 'selected' : ''}>Demo: ${escapeHtml(d.name)}</option>`)
    .join('');
  const projectSelectHtml = `<select data-action="load-project" style="max-width:190px;" data-tip-name="Biblioteka projektów Studia TAB" data-tip-desc="Wybierz przykład demo lub jeden z zapisanych/wczytanych utworów lokalnych.">
    <optgroup label="Przykłady (Demo)">
      ${demoOptionsHtml}
    </optgroup>
    ${folderGroupsHtml}
    ${uncatProjects.length > 0 ? `<optgroup label="Moje i wczytane (${uncatProjects.length})">
      ${uncatProjects.map(pr => `<option value="saved:${escapeHtml(pr.id)}" ${selectedProjVal === `saved:${pr.id}` ? 'selected' : ''}>${pr.source === 'imported' ? '[Plik] ' : '[Zapis] '}${escapeHtml(pr.name || pr.song?.title || 'Projekt')}</option>`).join('')}
    </optgroup>` : ''}
  </select>`;
  const isLibraryTab = (getHost()?.getState?.()?.studioSubtab === 'library') ||
    (!getHost()?.setStudioSubtab && studioUi.libraryOpen);
  if (isLibraryTab) {
    const libraryFullHtml = renderStudioLibraryPanelHtml({
      projects: savedProjects,
      customFolders: studioUi.libraryCustomFolders,
      activeFolder: studioUi.libraryFolder,
      query: studioUi.libraryQuery,
      activeProjectId: studioUi.savedProjectId,
      activeDemoId: studioUi.demoId,
      renamingFolder: studioUi.libraryRenamingFolder,
      fullPage: true,
      viewMode: studioUi.libraryViewMode || 'desktop',
      desktopPositions: studioUi.desktopPositions || {},
      activeSongTitle: studioUi.song?.title || '',
      hasOpenSong: Boolean(studioUi.song),
      includeBuiltinDemos: true
    });
    stageEl.innerHTML = `<div class="studio-lib-shell">
      <div style="display:flex;align-items:center;justify-content:flex-end;margin-bottom:8px;min-height:24px;">
        <span id="studioToastMsg" class="studio-toast" style="display:${studioUi.statusMsg ? 'inline-flex' : 'none'};">${escapeHtml(studioUi.statusMsg)}</span>
      </div>
      <input id="studioJsonFileInput" type="file" multiple accept=".gp3,.gp4,.gp5,.json,.gitara.json,.gitara-studio.json,.gitara-tab.json,.gitara-pack.json,.mid,.midi,application/json,audio/midi" style="display:none;" data-action="import-json-file">
      ${libraryFullHtml}
    </div>`;
    if (inspEl) inspEl.innerHTML = '';
    return;
  }

  const isListen = (studioUi.workMode === 'listen');
  const hasLabViz = (typeof window !== 'undefined' && Boolean(window.LocalNeckVisualizer3D || window.__gitaraStudioHost?.openLabVisualizer));
  const openMenu = studioUi.toolbarMenu;
  const dualSwitchHtml = `<div class="studio-dual-mode-switch" data-tip-name="Tryb pracy Studia TAB" data-tip-desc="▶ Odsłuch: czysty odtwarzacz z dużym TAB-em, pętlą A–B i blokadą przypadkowej edycji. ✎ Edycja: pełne narzędzia zapisu.">
    <button type="button" class="is-listen ${isListen ? 'active' : ''}" data-action="set-work-mode" data-mode="listen">${uiIcon('play')} Odsłuch</button>
    <button type="button" class="is-edit ${!isListen ? 'active' : ''}" data-action="set-work-mode" data-mode="edit">${uiIcon('edit')} Edycja</button>
  </div>`;
  const loopControlsHtml = `<div class="studio-tb-cluster">
    <button type="button" class="studio-btn sm ${studioUi.loopEnabled ? 'active' : ''}" data-action="toggle-loop" data-tip-name="Zapętl odtwarzanie (Pętla A–B)" data-tip-desc="Powtarza w kółko fragment między flagą startu i końca." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['toggle-loop']}" title="Pętla A–B (${STUDIO_ACTION_SHORTCUTS['toggle-loop']})">${uiIcon('repeat')} Pętla</button>
    <button type="button" class="studio-btn sm" data-action="set-loop-a" data-tip-name="Początek pętli" data-tip-desc="Ustawia start pętli na bieżącym takcie." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['set-loop-a']}" title="Początek pętli (${STUDIO_ACTION_SHORTCUTS['set-loop-a']})">${uiIcon('flag-start')} T.${studioUi.loopStart + 1}</button>
    <button type="button" class="studio-btn sm" data-action="set-loop-b" data-tip-name="Koniec pętli" data-tip-desc="Ustawia koniec pętli na bieżącym takcie." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['set-loop-b']}" title="Koniec pętli (${STUDIO_ACTION_SHORTCUTS['set-loop-b']})">${uiIcon('flag-end')} T.${studioUi.loopEnd + 1}</button>
  </div>`;
  const songBpmVal = Math.max(30, Math.min(280, Math.round(Number(studioUi.song.tempoBpm) || 120)));
  const bpmBadgeText = studioUi.speedPercent === 100
    ? `${snap.effectiveBpm} BPM`
    : `${snap.effectiveBpm} BPM (${studioUi.speedPercent}%)`;
  const speedQuickPcts = [50, 75, 100, 125];
  const bpmPresets = [60, 80, 100, 120, 140];
  const tempoMenuPopover = openMenu === 'tempo'
    ? `<div class="studio-tb-popover is-tempo">
         <div class="studio-tempo-section-head">
           <span>Tempo utworu (sztywne BPM)</span>
           <span style="color:var(--accent);">${songBpmVal} BPM</span>
         </div>
         <div class="studio-bpm-stepper">
           <button type="button" data-action="bpm-step" data-delta="-5" title="Zmniejsz o 5 BPM">−5</button>
           <button type="button" data-action="bpm-step" data-delta="-1" title="Zmniejsz o 1 BPM">−1</button>
           <input id="studioToolbarBpmInput" type="number" min="30" max="280" step="1" value="${songBpmVal}" data-action="toolbar-song-bpm" aria-label="Tempo utworu w BPM">
           <button type="button" data-action="bpm-step" data-delta="1" title="Zwiększ o 1 BPM">+1</button>
           <button type="button" data-action="bpm-step" data-delta="5" title="Zwiększ o 5 BPM">+5</button>
         </div>
         <div class="studio-bpm-presets">
           ${bpmPresets.map(bpm =>
             `<button type="button" class="studio-btn sm ${songBpmVal === bpm ? 'active' : ''}" data-action="set-bpm-preset" data-bpm="${bpm}">${bpm}</button>`
           ).join('')}
         </div>
         <div class="studio-tb-menu-sep"></div>
         <div class="studio-tempo-section-head">
           <span>Prędkość ćwiczenia (%)</span>
           <span id="studioPopoverEffBpm" style="color:var(--accent);text-transform:none;letter-spacing:0;">Efektywnie: ${snap.effectiveBpm} BPM (${studioUi.speedPercent}%)</span>
         </div>
         <div class="studio-tempo-speed-row">
           ${speedQuickPcts.map(pct =>
             `<button type="button" class="studio-btn sm studio-speed-pill ${studioUi.speedPercent === pct ? 'active' : ''}" data-action="set-speed" data-speed="${pct}">${pct}%</button>`
           ).join('')}
         </div>
         <input id="studioSpeedSlider" type="range" min="25" max="150" step="5" value="${studioUi.speedPercent}" data-action="speed-slider" style="width:100%;">
         <div class="studio-tb-menu-sep"></div>
         <button type="button" class="studio-tb-menu-item ${studioUi.autoTempoEnabled ? 'active' : ''}" data-action="toggle-autotempo">
           <span>${uiIcon('bolt')} Auto-Tempo w pętli (+${studioUi.autoTempoStep} BPM)</span>
           <span>${studioUi.autoTempoEnabled ? 'Wł.' : 'Wył.'}</span>
         </button>
       </div>`
    : '';
  const tempoControlsHtml = `<div class="studio-tb-dropdown">
    <button type="button" class="studio-btn sm studio-bpm-trigger ${openMenu === 'tempo' ? 'active' : ''}" data-action="toggle-tb-menu" data-menu="tempo" data-tip-name="Tempo utworu (BPM) i prędkość (%)" data-tip-desc="Kliknij, aby wpisać sztywne BPM utworu, wybrać skalowanie % (25–150%) lub włączyć Auto-Tempo.">
      ${uiIcon('clock')} <strong id="studioEffectiveBpmLabel">${bpmBadgeText}</strong>${studioUi.autoTempoEnabled ? ' <span style="color:var(--accent);">⚡</span>' : ''} ▾
    </button>
    ${tempoMenuPopover}
  </div>`;

  const metroMenuPopover = openMenu === 'metro'
    ? `<div class="studio-tb-popover">
         <button type="button" class="studio-tb-menu-item ${studioUi.metroPanelOpen ? 'active' : ''}" data-action="toggle-metro-panel">
           <span>${uiIcon('grid')} Klockowy metronom (A / B / C)</span>
           <span>${studioUi.metroPanelOpen ? 'Otwarty' : 'Otwórz'}</span>
         </button>
         <button type="button" class="studio-tb-menu-item ${studioUi.countInEnabled ? 'active' : ''}" data-action="toggle-countin">
           <span>${uiIcon('clock')} Odliczanie Count-In (1-2-3-4)</span>
           <span>${studioUi.countInEnabled ? 'Wł.' : 'Wył.'}</span>
         </button>
       </div>`
    : '';
  const metroSplitHtml = `<div class="studio-tb-dropdown">
    <button type="button" class="studio-btn sm studio-tb-split-main ${studioUi.metronomeEnabled ? 'active' : ''}" data-action="toggle-metronome" data-tip-name="Metronom" data-tip-desc="Włącza lub wyłącza klik metronomu podczas odtwarzania." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['toggle-metronome']}" title="Metronom (${STUDIO_ACTION_SHORTCUTS['toggle-metronome']})">${uiIcon('metronome')} Metr.</button>
    <button type="button" class="studio-btn sm studio-tb-split-caret ${(openMenu === 'metro' || studioUi.metroPanelOpen) ? 'active' : ''}" data-action="toggle-tb-menu" data-menu="metro" data-tip-name="Klockowy metronom i Count-In" data-tip-desc="Rozwija siatkę akcentów klockowego metronomu (A / B / C) oraz opcję odliczania 1-2-3-4.">▾</button>
    ${metroMenuPopover}
  </div>`;

  const fileMenuPopover = openMenu === 'file'
    ? `<div class="studio-tb-popover">
         <button type="button" class="studio-tb-menu-item" data-action="new-song"><span>${uiIcon('file-plus')} Nowy projekt (1 takt)</span></button>
         <button type="button" class="studio-tb-menu-item" data-action="import-json-trigger"><span>${uiIcon('folder')} Wczytaj z pliku (.JSON / .MID)</span><span style="font-size:10px;color:var(--text-muted);">${STUDIO_ACTION_SHORTCUTS['import-json-trigger']}</span></button>
         <button type="button" class="studio-tb-menu-item" data-action="save-project-as-new"><span>${uiIcon('copy')} Zapisz jako nowy projekt</span></button>
         <div class="studio-tb-menu-sep"></div>
         <button type="button" class="studio-tb-menu-item" data-action="export-gp5"><span>${uiIcon('download')} Eksport Guitar Pro 5 (.GP5)</span></button>
         <button type="button" class="studio-tb-menu-item" data-action="export-mid"><span>${uiIcon('download')} Eksport Standard MIDI (.MID)</span></button>
         <button type="button" class="studio-tb-menu-item" data-action="export-json"><span>${uiIcon('upload')} Eksport Projekt (.JSON)</span></button>
       </div>`
    : '';
  const hasBeatSelNow = Boolean(activeSel && activeSel.beatCount > 1);
  const clearBtnLabel = hasBeatSelNow ? 'Wyczyść zazn.' : `Wyczyść T.${studioUi.cursor.measureIdx + 1}`;
  const clearMenuPopover = openMenu === 'clear'
    ? `<div class="studio-tb-popover">
         <button type="button" class="studio-tb-menu-item" data-action="clear-current-scope">
           <span>${uiIcon('trash')} ${hasBeatSelNow ? 'Wyczyść zaznaczenie' : `Wyczyść bieżący takt (T.${studioUi.cursor.measureIdx + 1})`}</span>
           <span style="font-size:10px;color:var(--text-muted);">Shift+Del</span>
         </button>
         <button type="button" class="studio-tb-menu-item" data-action="clear-active-track">
           <span>${uiIcon('layers')} Wyczyść aktywną ścieżkę</span>
         </button>
         <div class="studio-tb-menu-sep"></div>
         <button type="button" class="studio-tb-menu-item danger" data-action="clear-whole-song">
           <span>${uiIcon('trash')} Wyczyść cały utwór (1 pusty takt)</span>
         </button>
       </div>`
    : '';
  const viewMenuPopover = openMenu === 'view'
    ? `<div class="studio-tb-popover align-right">
         <button type="button" class="studio-tb-menu-item ${studioUi.showScoreNoteNames ? 'active' : ''}" data-action="toggle-score-note-names">
           <span>Nazwy nut (ABC)</span>
           <span>${studioUi.showScoreNoteNames ? 'Wł.' : 'Wył.'}</span>
         </button>
         <button type="button" class="studio-tb-menu-item ${showAutoChords ? 'active' : ''}" data-action="toggle-auto-chords">
           <span>Auto-akordy nad TAB</span>
           <span>${showAutoChords ? 'Wł.' : 'Wył.'}</span>
         </button>
         <div class="studio-tb-menu-row">
           <span>Takty w wierszu</span>
           <select data-action="set-bars-per-row">
             <option value="auto" ${studioUi.barsPerRow === 'auto' ? 'selected' : ''}>Auto</option>
             <option value="2" ${String(studioUi.barsPerRow) === '2' ? 'selected' : ''}>2</option>
             <option value="4" ${String(studioUi.barsPerRow) === '4' ? 'selected' : ''}>4</option>
             <option value="6" ${String(studioUi.barsPerRow) === '6' ? 'selected' : ''}>6</option>
           </select>
         </div>
         <div class="studio-tb-menu-sep"></div>
         <button type="button" class="studio-tb-menu-item" data-action="import-sf2-trigger">
           <span>${uiIcon('keys')} Wczytaj bank .SF2</span>
           <span style="font-size:10px;color:var(--text-muted);">${sfStatus.loaded ? escapeHtml(sfStatus.name.slice(0, 12)) : 'Brak'}</span>
         </button>
         <div class="studio-tb-menu-row">
           <span>Silnik dźwięku</span>
           <div class="studio-engine-toggle">
             <button type="button" class="${!sfEnabled ? 'active' : ''}" data-action="set-sound-mode" data-mode="webaudio">WebAudio</button>
             <button type="button" class="${sfEnabled ? 'active' : ''}" data-action="set-sound-mode" data-mode="sf2" ${sfStatus.loaded ? '' : 'disabled'}>.SF2</button>
           </div>
         </div>
       </div>`
    : '';

  const zoneAHtml = isListen ? `
    <div class="studio-zone-a">
      <div class="studio-zone-a-row">
        <div class="studio-tb-cluster is-primary">
          ${dualSwitchHtml}
          <button id="studioPlayToggleBtn" type="button" class="studio-btn sm primary" data-action="play-toggle" title="Odtwarzanie / Pauza (${STUDIO_ACTION_SHORTCUTS['play-toggle']})">${playingNow ? `${uiIcon('pause')} Pauza` : `${uiIcon('play')} Start`}</button>
          <button type="button" class="studio-btn sm" data-action="stop" title="Stop / Początek (${STUDIO_ACTION_SHORTCUTS.stop})">${uiIcon('stop')} Stop</button>
          ${tempoControlsHtml}
          ${metroSplitHtml}
          <span id="studioCountInBadge" class="studio-countin-badge" style="display:none;"></span>
        </div>
        ${loopControlsHtml}
        <div class="studio-tb-cluster" style="margin-left:auto;">
          <button type="button" class="studio-btn sm ${studioUi.viewMode === 'tab' ? 'active' : ''}" data-action="set-view-mode" data-mode="tab">TAB</button>
          <button type="button" class="studio-btn sm ${studioUi.viewMode === 'staff' ? 'active' : ''}" data-action="set-view-mode" data-mode="staff">Nuty</button>
          <button type="button" class="studio-btn sm ${studioUi.viewMode === 'staff_tab' ? 'active' : ''}" data-action="set-view-mode" data-mode="staff_tab">Nuty+TAB</button>
          <button type="button" class="studio-btn sm ${studioUi.listenShowFretboard !== false ? 'active' : ''}" data-action="toggle-listen-fretboard">${uiIcon('guitar')} Gryf</button>
          <button type="button" class="studio-btn sm ${studioUi.listenShowArranger ? 'active' : ''}" data-action="toggle-listen-arranger">${uiIcon('layers')} Mikser</button>
          ${projectSelectHtml}
          ${hasLabViz ? `<button type="button" class="studio-btn sm" data-action="open-lab-visualizer" style="border-color:rgba(243,146,55,0.48);color:var(--accent);">Wizualizer 3D</button>` : ''}
        </div>
        <span id="studioToastMsg" class="studio-toast" style="display:${studioUi.statusMsg ? 'inline-flex' : 'none'};">${escapeHtml(studioUi.statusMsg)}</span>
      </div>
    </div>
  ` : `
    <div class="studio-zone-a">
      <div class="studio-zone-a-row">
        <div class="studio-tb-cluster is-primary">
          ${dualSwitchHtml}
          <button id="studioPlayToggleBtn" type="button" class="studio-btn sm primary" data-action="play-toggle" data-tip-name="Odtwarzanie" data-tip-desc="Uruchamia lub zatrzymuje (pauza) odtwarzanie wszystkich słyszalnych ścieżek." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['play-toggle']}" title="Odtwarzanie / Pauza (${STUDIO_ACTION_SHORTCUTS['play-toggle']})">${playingNow ? `${uiIcon('pause')} Pauza` : `${uiIcon('play')} Start`}</button>
          <button type="button" class="studio-btn sm" data-action="stop" data-tip-name="Stop" data-tip-desc="Zatrzymuje odtwarzanie i cofa kursor na początek pętli lub utworu." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS.stop}" title="Stop / Początek (${STUDIO_ACTION_SHORTCUTS.stop})">${uiIcon('stop')} Stop</button>
          ${tempoControlsHtml}
          ${metroSplitHtml}
          <span id="studioCountInBadge" class="studio-countin-badge" style="display:none;"></span>
        </div>

        ${loopControlsHtml}

        <div class="studio-tb-cluster">
          <button type="button" class="studio-btn sm" data-action="undo" ${studioUi.history.canUndo() ? '' : 'disabled'} data-tip-name="Cofnij" data-tip-desc="Cofa ostatnią operację edycji (historia 50 kroków)." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS.undo}" title="Cofnij (${STUDIO_ACTION_SHORTCUTS.undo})">↩</button>
          <button type="button" class="studio-btn sm" data-action="redo" ${studioUi.history.canRedo() ? '' : 'disabled'} data-tip-name="Ponów" data-tip-desc="Przywraca cofniętą zmianę." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS.redo}" title="Ponów (${STUDIO_ACTION_SHORTCUTS.redo})">↪</button>
          <div class="studio-tb-dropdown">
            <button type="button" class="studio-btn sm danger studio-tb-split-main" data-action="clear-current-scope" data-tip-name="${escapeHtml(clearBtnLabel)}" data-tip-desc="Czyści zaznaczenie lub zawartość bieżącego taktu (zostawia czystą pauzę; możesz cofnąć Ctrl+Z).">${uiIcon('trash')} Wyczyść</button>
            <button type="button" class="studio-btn sm danger studio-tb-split-caret ${openMenu === 'clear' ? 'active' : ''}" data-action="toggle-tb-menu" data-menu="clear" data-tip-name="Opcje czyszczenia" data-tip-desc="Wyczyść bieżący takt, całą ścieżkę lub cały projekt (zresetuj do 1 pustego taktu).">▾</button>
            ${clearMenuPopover}
          </div>
        </div>

        <div class="studio-uimode-switch" style="margin-left:auto;" data-tip-name="Tryb interfejsu Studia TAB" data-tip-desc="Uproszczony: prosty liniowy układ taktów z pętlą A–B bez zbędnych oznaczeń. Pro: pełne repetycje i narzędzia notacyjne.">
          <button type="button" class="${!isProUi ? 'active' : ''}" data-action="set-studio-ui-mode" data-mode="simple">Uproszczony</button>
          <button type="button" class="${isProUi ? 'active' : ''}" data-action="set-studio-ui-mode" data-mode="pro">Pro</button>
        </div>
        <span id="studioToastMsg" class="studio-toast" style="display:${studioUi.statusMsg ? 'inline-flex' : 'none'};">${escapeHtml(studioUi.statusMsg)}</span>
      </div>

      <div class="studio-zone-a-row">
        <div class="studio-tb-cluster">
          <div class="studio-tb-dropdown">
            <button type="button" class="studio-btn sm ${openMenu === 'file' ? 'active' : ''}" data-action="toggle-tb-menu" data-menu="file" data-tip-name="Plik i Eksport" data-tip-desc="Nowy projekt, Wczytaj (.JSON / .MID), Zapisz jako nowy oraz Eksport (.GP5, .MID, .JSON).">${uiIcon('folder')} Plik ▾</button>
            ${fileMenuPopover}
          </div>
          <button type="button" class="studio-btn sm primary" data-action="save-project-local" data-tip-name="Zapisz w bibliotece lokalnej" data-tip-desc="Zapisuje ten utwór trwale w lokalnym folderze user_library/studio/." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['save-project-local']}" title="Zapisz projekt (${STUDIO_ACTION_SHORTCUTS['save-project-local']})">${uiIcon('save')} Zapisz</button>
          ${projectSelectHtml}
        </div>

        <div class="studio-tb-cluster">
          <select data-action="set-timesig" data-tip-name="Metrum taktu" data-tip-desc="Ustawia metrum (np. 4/4, 3/4, 6/8) od bieżącego taktu.">${timeSigOptions}</select>
          ${isProUi ? `
            <button type="button" class="studio-btn sm ${studioUi.viewMode === 'tab' ? 'active' : ''}" data-action="set-view-mode" data-mode="tab" data-tip-name="Widok TAB" data-tip-desc="Wyświetla samą tabulaturę gitarową/basową.">${uiIcon('guitar')} TAB</button>
            <button type="button" class="studio-btn sm ${studioUi.viewMode === 'staff' ? 'active' : ''}" data-action="set-view-mode" data-mode="staff" data-tip-name="Widok Nuty (pięciolinia)" data-tip-desc="Przejrzysta pięciolinia bez TAB.">${uiIcon('score')} Nuty</button>
            <button type="button" class="studio-btn sm ${studioUi.viewMode === 'staff_tab' ? 'active' : ''}" data-action="set-view-mode" data-mode="staff_tab" data-tip-name="Widok Nuty + TAB" data-tip-desc="Pięciolinia nad tabulaturą.">${uiIcon('score')} Nuty+TAB</button>
          ` : `
            <button type="button" class="studio-btn sm ${studioUi.viewMode === 'staff_tab' ? 'active' : ''}" data-action="toggle-simple-staff" data-tip-name="Przełącz TAB / Nuty+TAB" data-tip-desc="Szybkie przełączenie między samym TAB-em a widokiem Nuty+TAB.">${studioUi.viewMode === 'staff_tab' ? `${uiIcon('score')} Nuty+TAB` : `${uiIcon('guitar')} TAB`}</button>
          `}
          <div class="studio-tb-dropdown">
            <button type="button" class="studio-btn sm ${openMenu === 'view' ? 'active' : ''}" data-action="toggle-tb-menu" data-menu="view" data-tip-name="Opcje widoku i dźwięku" data-tip-desc="Nazwy nut (ABC), Auto-akordy, liczba taktów w wierszu, bank .SF2 oraz WebAudio/SF2.">${uiIcon('sliders')} Widok i Audio ▾</button>
            ${viewMenuPopover}
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:5px;margin-left:auto;">
          <button type="button" class="studio-btn sm" data-action="open-sweep-from-studio" data-tip-name="Ułóż Sweep do utworu" data-tip-desc="Otwiera Sweep Picking w tonacji i tempie tego utworu, aby ułożyć sweep i wstawić go wprost na ścieżkę.">${uiIcon('bolt')} Sweep</button>
          <button type="button" class="studio-btn sm" data-action="send-studio-to-composer" data-tip-name="Prześlij do Kompozytora" data-tip-desc="Rozpoznaje lub pobiera akordy z tego utworu i otwiera je w Kompozytorze Progresji.">→ Kompozytor</button>
          ${hasLabViz ? `<button type="button" class="studio-btn sm" data-action="open-lab-visualizer" style="border-color:rgba(243,146,55,0.48);color:var(--accent);">Wizualizer 3D</button>` : ''}
          <button type="button" class="studio-btn sm ${studioUi.shortcutsModalOpen ? 'active' : ''}" data-action="open-shortcuts" data-tip-name="Skróty klawiszowe (styl Guitar Pro 8)" data-tip-desc="Pokazuje zsynchronizowaną listę skrótów dla każdego przycisku Studia TAB." data-tip-kbd="${STUDIO_ACTION_SHORTCUTS['open-shortcuts']}" title="Skróty (${STUDIO_ACTION_SHORTCUTS['open-shortcuts']})">?</button>
        </div>
        <input id="studioJsonFileInput" type="file" multiple accept=".gp3,.gp4,.gp5,.json,.gitara.json,.gitara-studio.json,.gitara-tab.json,.gitara-pack.json,.mid,.midi,application/json,audio/midi" style="display:none;" data-action="import-json-file">
        <input id="studioSf2FileInput" type="file" accept=".sf2" style="display:none;" data-action="import-sf2-file">
      </div>
    </div>
  `;

  stageEl.innerHTML = `<div class="studio-shell">
    <!-- Strefa A: Pasek transportu (Odsłuch) lub pełny pasek Edycji -->
    ${zoneAHtml}

    ${metroPanelHtml}
    ${isListen ? '' : inlinePromptHtml}

    <!-- Strefa C: Wielotaktowa partytura TAB -->
    <div class="studio-card">
      <div class="studio-zone-c-header">
        <div class="studio-track-badge">
          <span class="studio-track-dot" style="background:${escapeHtml(track?.color || '#f39237')};"></span>
          <span>${escapeHtml(studioUi.song.title)}</span>
          <span style="color:var(--text-muted);font-weight:500;">· ${escapeHtml(track?.name || '')}</span>
          ${isListen ? `<span class="studio-pill-badge" style="border-color:rgba(74,222,128,0.45);color:#4ade80;">Tryb Odsłuch (tylko odczyt)</span>` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="studio-zoom-pill" data-tip-name="Skalowanie tabulatury (Zoom)" data-tip-desc="Powiększa lub zmniejsza widok partytury i TAB-u (70%–160%).">
            <span>${uiIcon('search')} TAB</span>
            <button type="button" class="studio-zoom-btn" data-action="tab-zoom-step" data-delta="-10" ${tabZoom <= 70 ? 'disabled' : ''}>−</button>
            <button type="button" class="studio-zoom-val" data-action="tab-zoom-reset" title="Przywróć zoom TAB 100%">${tabZoom}%</button>
            <button type="button" class="studio-zoom-btn" data-action="tab-zoom-step" data-delta="10" ${tabZoom >= 160 ? 'disabled' : ''}>+</button>
          </div>
          ${!isListen && activeSel ? `<span class="studio-sel-pill">Zaznaczenie: <strong>T.${activeSel.startMeasure + 1}·B.${activeSel.start.beatIdx + 1} – T.${activeSel.endMeasure + 1}·B.${activeSel.end.beatIdx + 1}</strong> (${activeSel.beatCount} ud.)<button type="button" class="studio-sel-clear" data-action="clear-selection" title="Wyczyść zaznaczenie (Esc)">✕</button></span>` : ''}
          ${!isListen ? meterStatusHtml : ''}
          <span class="studio-pill-badge">Kursor: <strong>T.${studioUi.cursor.measureIdx + 1} · B.${studioUi.cursor.beatIdx + 1}</strong></span>
        </div>
      </div>
      ${trackPillsHtml}
      <div class="studio-tab-scroll ${isListen ? 'listen-mode' : ''} ${studioUi.scoreAllTracks ? 'multitrack' : ''} ${tabZoom > 100 ? 'zoomed' : ''}" id="studioTabScrollWrap">${tabSvg}</div>
    </div>

    ${(!isListen || studioUi.listenShowFretboard !== false) ? `
      <!-- Strefa E: Sekwencer perkusji / Klawisze / Gryf -->
      <div class="studio-card">
        <div class="studio-zone-e-head">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="section-label" style="margin:0;">${isDrumTrack ? 'SEKWENCER PERKUSJI (STREFA E)' : (isKeysTrack ? 'KLAWISZE / SYNTH (STREFA E)' : 'GRYF (STREFA E)')}</span>
            ${!isListen ? `
              <button type="button" class="studio-btn sm ${studioUi.fretInputMode === 'edit' ? 'active' : ''}" data-action="set-fret-mode" data-mode="edit"
                      data-tip-name="${isDrumTrack ? 'Tryb perkusji: Wpisuj' : (isKeysTrack ? 'Tryb klawiatury: Wpisuj' : 'Tryb gryfu: Wpisuj')}"
                      data-tip-desc="${isDrumTrack ? 'Kliknięcie kratki lub klocka perkusyjnego wpisuje go do aktywnego taktu i odtwarza brzmienie.' : (isKeysTrack ? 'Kliknięcie klawisza wpisuje nutę i ją odsłuchuje.' : 'Kliknięcie progu na gryfie wpisuje nutę w aktualnym slocie i ją odsłuchuje.')}">${uiIcon('edit')} Wpisuj</button>
              <button type="button" class="studio-btn sm ${studioUi.fretInputMode === 'audition' ? 'active' : ''}" data-action="set-fret-mode" data-mode="audition"
                      data-tip-name="${isDrumTrack ? 'Tryb perkusji: Tylko odsłuch' : (isKeysTrack ? 'Tryb klawiatury: Tylko odsłuch' : 'Tryb gryfu: Tylko odsłuch')}"
                      data-tip-desc="${isDrumTrack ? 'Kliknięcie komórki lub klocka jedynie odsłuchuje dźwięk / próbkę bez modyfikacji taktu.' : (isKeysTrack ? 'Kliknięcie jedynie odsłuchuje dźwięk bez modyfikacji partytury.' : 'Kliknięcie progu jedynie odsłuchuje dźwięk bez modyfikacji partytury.')}">${uiIcon('volume')} Odsłuch</button>
              ${isDrumTrack ? `<button id="studioDrumPreviewBtn" type="button" class="studio-btn sm ${isDrumMeasurePreview ? 'primary' : ''}" data-action="drum-preview-toggle" data-tip-name="Odsłuch samej perkusji" data-tip-desc="Odtwarza w pętli wyłącznie układany takt perkusji (${studioUi.cursor.measureIdx + 1}) bez gitar i basu oraz bez zmiany przycisków Solo/Mute.">${isDrumMeasurePreview ? `${uiIcon('stop')} Stop odsłuchu` : `${uiIcon('play')} Odsłuchaj perkusję (T.${studioUi.cursor.measureIdx + 1})`}</button>` : ''}
            ` : `<span class="studio-mic-hint" style="font-style:normal;">Podgląd na żywo podczas odtwarzania</span>`}
            ${!isDrumTrack ? `<div class="studio-scale-pill">
              <button type="button" class="studio-btn sm ${studioUi.showScaleHints ? 'active' : ''}" data-action="toggle-scale-hints" data-tip-name="Podpowiedzi skali na gryfie" data-tip-desc="Włącza lub wyłącza podświetlanie skali na gryfie.">Skala</button>
              <select class="studio-scale-select" data-action="insp-key-root" data-tip-name="Tonacja skali gryfu" data-tip-desc="Wybierz dźwięk bazowy skali wyświetlanej na gryfie.">${keyRootOptionsHtml}</select>
              <select class="studio-scale-select wide" data-action="insp-key-scale" data-tip-name="Rodzaj skali gryfu" data-tip-desc="Wybierz skalę lub tryb kościelny do podpowiedzi na gryfie.">${keyScaleOptionsHtml}</select>
              ${!isListen ? `<button type="button" class="studio-btn sm" data-action="detect-key" data-tip-name="Auto-wykryj skalę" data-tip-desc="Dopasowuje tonację i skalę automatycznie do nut w tabulaturze.">${uiIcon('search')} Auto</button>` : ''}
            </div>` : ''}
            ${octaveControlsHtml}
            ${isFretboardTrack ? `<div class="studio-zoom-pill" data-tip-name="Skalowanie gryfu (Zoom)" data-tip-desc="Zsynchronizowane z globalnym ustawieniem rozmiaru gryfu (75%–150%).">
              <span>${uiIcon('search')} Gryf</span>
              <button type="button" class="studio-zoom-btn" data-action="fb-zoom-step" data-delta="-5" ${fbZoom <= 75 ? 'disabled' : ''}>−</button>
              <button type="button" class="studio-zoom-val" data-action="fb-zoom-reset" title="Przywróć zoom gryfu 100%">${fbZoom}%</button>
              <button type="button" class="studio-zoom-btn" data-action="fb-zoom-step" data-delta="5" ${fbZoom >= 150 ? 'disabled' : ''}>+</button>
            </div>` : ''}
          </div>
          ${isDrumTrack ? `<div class="studio-legend">
            <span class="studio-legend-item"><strong>·</strong> Ghost</span>
            <span class="studio-legend-item"><strong>■</strong> Normalny</span>
            <span class="studio-legend-item"><strong>&gt;</strong> Akcent</span>
          </div>` : (isFretboardTrack ? `<div class="studio-legend">
            <span class="studio-legend-item"><span style="width:9px;height:9px;border-radius:99px;background:#f39237;display:inline-block;"></span>Tonika</span>
            <span class="studio-legend-item"><span style="width:9px;height:9px;border-radius:99px;background:#22c55e;display:inline-block;"></span>Tercja/Mic</span>
            ${!isListen ? `<span class="studio-legend-item"><span style="width:9px;height:9px;border-radius:99px;border:2px solid #f59e0b;display:inline-block;"></span>Kandydaci</span>` : ''}
            <span class="studio-legend-item"><span style="width:9px;height:9px;border-radius:99px;border:2px dashed #38bdf8;display:inline-block;"></span>Następne</span>
          </div>` : '')}
        </div>
        ${isListen ? '' : selPosPanelHtml}
        <div id="studioFretboardMount" class="studio-fretboard-wrap ${isFretboardTrack && fbZoom > 100 ? 'zoomed' : ''}">${fbContent}</div>
        ${isListen ? '' : micPanelHtml}
      </div>
    ` : ''}

    ${(!isListen || studioUi.listenShowArranger) ? `
      <!-- Strefa D: Dolny podgląd taktów i mikser ścieżek (Global View) -->
      <div class="studio-card">
        <button type="button" class="studio-arranger-toggle" data-action="toggle-arranger">
          <span style="display:inline-flex;align-items:center;gap:6px;">${uiIcon('layers')} Podgląd taktów i ścieżki (${tracks.length}/${MAX_STUDIO_TRACKS} ścieżek × ${numMeasures} taktów)</span>
          <span>${studioUi.arrangerOpen ? 'Zwiń ▴' : 'Rozwiń ▾'}</span>
        </button>
        ${isListen ? renderArrangerMatrixHtml(studioUi.song, {
          activeTrackIdx: studioUi.activeTrackIdx,
          cursor: studioUi.cursor,
          playhead: studioUi.lastPlayPos,
          loopEnabled: studioUi.loopEnabled,
          loopStart: studioUi.loopStart,
          loopEnd: studioUi.loopEnd,
          selectionStart: null,
          selectionEnd: null,
          masterVolume: studioUi.masterVolume,
          scoreAllTracks: studioUi.scoreAllTracks
        }) : matrixHtml}
      </div>
    ` : ''}
    ${cmdkHtml}
    ${shortcutsModalHtml}
  </div>`;

  if (inspEl && !isListen) {
    inspEl.innerHTML = renderInspectorHtml({ track, curMeasure, curBeat, curNote, beatSelection: activeSel });
  }
  if (studioUi.cmdPalette?.open) {
    const inp = document.getElementById('studioCmdkInput');
    if (inp) {
      inp.focus();
      const len = inp.value.length;
      inp.setSelectionRange?.(len, len);
    }
  } else if (studioUi.inlinePrompt) {
    const inp = document.getElementById('studioInlineInput');
    if (inp) {
      inp.focus();
      inp.select?.();
    }
  }
}

function pushUndoSnapshot() {
  studioUi.history.push(studioUi.song);
}

function reloadPlayerFromSong(preservePlayback = false) {
  player.loadSong(studioUi.song, studioUi.activeTrackIdx, { preservePlayback });
  player.setMasterVolume?.(studioUi.masterVolume);
  if (!preservePlayback) {
    player.setSpeedPercent(studioUi.speedPercent);
    player.setCountIn(studioUi.countInEnabled);
    player.setMetronome(studioUi.metronomeEnabled);
    player.setLoop({ enabled: studioUi.loopEnabled, start: studioUi.loopStart, end: studioUi.loopEnd });
    player.setAutoTempo(studioUi.autoTempoEnabled, studioUi.autoTempoStep);
  }
}

function applyLoadedStudioItem(rawItem, { savedId = null, demoId = null } = {}) {
  const { song, studioPrefs, proBackup: loadedBackup } = deserializeStudioSong(rawItem);
  player.stopDrumPreview();
  player.stop();
  pushUndoSnapshot();
  studioUi.proBackup = null;
  studioUi.selPosAnalysis = null;
  studioUi.savedPositionAreaRange = null;
  studioUi.activeDuration = null;
  studioUi.song = song;
  const keepUiMode = studioUi.studioPrefs?.uiMode || 'simple';
  studioUi.studioPrefs = clampStudioPrefs({ ...studioPrefs, uiMode: studioPrefs.uiMode || keepUiMode });
  studioUi.savedProjectId = savedId;
  if (demoId !== undefined && demoId !== null) studioUi.demoId = demoId;
  if (loadedBackup && loadedBackup.song) {
    if (studioUi.studioPrefs.uiMode === 'pro' && Array.isArray(loadedBackup.sourceMap) && loadedBackup.sourceMap.length > 0) {
      const rec = reconcileLinearEditsIntoProSong(loadedBackup.song, studioUi.song, loadedBackup.sourceMap, loadedBackup.baselineLinearSong);
      studioUi.song = rec.song;
    } else if (studioUi.studioPrefs.uiMode !== 'pro') {
      studioUi.proBackup = loadedBackup;
    }
  }
  if (studioUi.studioPrefs.uiMode !== 'pro') {
    enterSimpleModeProjection();
  }
  player.setSoundFontEnabled(studioUi.studioPrefs.soundMode === 'sf2' && soundFontSynth.isLoaded());
  persistPrefsToHost();
  studioUi.activeTrackIdx = 0;
  studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
  studioUi.beatSelection = null;
  studioUi.selectionStart = null;
  studioUi.selectionEnd = null;
  studioUi.lastPlacedNote = null;
  studioUi.positionAreaRange = null;
  studioUi.phrasePositions = [];
  studioUi.selectedPhrasePosIdx = -1;
  studioUi.lastClickedTabCellKey = '';
  studioUi.toolbarMenu = null;
  studioUi.loopStart = 0;
  studioUi.loopEnd = Math.min(3, Math.max(0, getMasterMeasureCount(studioUi.song) - 1));
  reloadPlayerFromSong();
}

function saveCurrentStudioProject({ asNew = false } = {}) {
  const host = getHost();
  if (!host || typeof host.saveLibraryItem !== 'function') {
    triggerJsonDownload();
    return;
  }
  const title = (studioUi.song.title || 'Projekt Studio TAB').trim() || 'Projekt Studio TAB';
  const existingItem = (!asNew && studioUi.savedProjectId)
    ? (host.getLibraryItems?.('studio') || []).find(it => it.id === studioUi.savedProjectId)
    : null;
  const activeLibFolder = (studioUi.libraryFolder && studioUi.libraryFolder !== '__all__' && studioUi.libraryFolder !== '__uncat__')
    ? normalizeFolderName(studioUi.libraryFolder)
    : '';
  const folder = existingItem
    ? normalizeFolderName(existingItem.folder)
    : activeLibFolder;
  const payload = {
    id: (!asNew && studioUi.savedProjectId) ? studioUi.savedProjectId : undefined,
    name: title,
    title,
    folder,
    song: JSON.parse(JSON.stringify(studioUi.song)),
    studioPrefs: studioUi.studioPrefs,
    ...(studioUi.proBackup ? { proBackup: cloneSong(studioUi.proBackup) } : {})
  };
  Promise.resolve(host.saveLibraryItem('studio', payload)).then(saved => {
    if (saved && saved.id) {
      studioUi.savedProjectId = saved.id;
      showToast(`Zapisano lokalnie „${saved.name || title}”`);
      renderAllStudio();
    }
  }).catch(err => {
    showToast(err?.message || 'Nie udało się zapisać projektu lokalnie');
  });
}

async function importStudioFiles(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (files.length === 0) return;

  const host = getHost();
  const activeLibFolder = (studioUi.libraryFolder && studioUi.libraryFolder !== '__all__' && studioUi.libraryFolder !== '__uncat__')
    ? normalizeFolderName(studioUi.libraryFolder)
    : '';

  let importedCount = 0;
  let lastOpenedEntry = null;
  let lastFallbackSong = null;

  for (const file of files) {
    const fileName = String(file.name || 'utwor');
    const lowerName = fileName.toLowerCase();
    const baseTitle = fileName.replace(/\.(gitara-studio|gitara-tab|gitara-pack|gitara)?\.(json|mid|midi|gp3|gp4|gp5)$/i, '')
      .replace(/\.(json|mid|midi|gp3|gp4|gp5)$/i, '').trim() || 'Import';

    if (lowerName.endsWith('.gp3') || lowerName.endsWith('.gp4') || lowerName.endsWith('.gp5') || lowerName.endsWith('.gpx') || lowerName.endsWith('.gp')) {
      const buf = await file.arrayBuffer();
      const song = parseGuitarProToStudioSong(buf, baseTitle);
      const trackCnt = Array.isArray(song.tracks) ? song.tracks.length : 1;
      const barCnt = getMasterMeasureCount(song);
      if (host && typeof host.saveLibraryItem === 'function') {
        const saved = await host.saveLibraryItem('studio', {
          name: song.title || baseTitle,
          title: song.title || baseTitle,
          folder: activeLibFolder,
          source: 'imported',
          song,
          studioPrefs: studioUi.studioPrefs
        });
        if (saved) {
          lastOpenedEntry = saved;
          importedCount++;
        }
      } else {
        lastFallbackSong = { song, studioPrefs: studioUi.studioPrefs };
        importedCount++;
      }
      showToast(`Zaimportowano „${song.title || baseTitle}” (${trackCnt} ścieżek, ${barCnt} taktów)`);
      continue;
    }

    if (lowerName.endsWith('.mid') || lowerName.endsWith('.midi')) {
      const buf = await file.arrayBuffer();
      const song = parseMidiToStudioSong(buf, baseTitle);
      if (host && typeof host.saveLibraryItem === 'function') {
        const saved = await host.saveLibraryItem('studio', {
          name: song.title || baseTitle,
          title: song.title || baseTitle,
          folder: activeLibFolder,
          source: 'imported',
          song,
          studioPrefs: studioUi.studioPrefs
        });
        if (saved) {
          lastOpenedEntry = saved;
          importedCount++;
        }
      } else {
        lastFallbackSong = { song, studioPrefs: studioUi.studioPrefs };
        importedCount++;
      }
      continue;
    }

    const text = await file.text();
    let parsedJson = null;
    try {
      parsedJson = JSON.parse(text);
    } catch (_) {
      throw new Error(`Niepoprawny plik JSON: ${fileName}`);
    }

    const looksLikeExerciseTab = Boolean(
      (parsedJson && Array.isArray(parsedJson.recordedEvents) && parsedJson.recordedEvents.length > 0) ||
      (parsedJson && parsedJson.category === 'tabs' && parsedJson.item && Array.isArray(parsedJson.item.recordedEvents))
    );

    if (looksLikeExerciseTab) {
      const song = convertExerciseTabToStudioSong(parsedJson, baseTitle);
      if (host && typeof host.saveLibraryItem === 'function') {
        const saved = await host.saveLibraryItem('studio', {
          name: song.title || baseTitle,
          title: song.title || baseTitle,
          folder: activeLibFolder,
          source: 'imported',
          song,
          studioPrefs: studioUi.studioPrefs
        });
        if (saved) {
          lastOpenedEntry = saved;
          importedCount++;
        }
      } else {
        lastFallbackSong = { song, studioPrefs: studioUi.studioPrefs };
        importedCount++;
      }
      continue;
    }

    if (host && typeof host.importLibraryText === 'function') {
      const res = await host.importLibraryText(text, 'studio');
      for (const entry of (res?.entries || [])) {
        if (entry.category === 'studio' && entry.item) {
          let finalItem = entry.item;
          if (activeLibFolder && !normalizeFolderName(finalItem.folder) && typeof host.saveLibraryItem === 'function') {
            finalItem = await host.saveLibraryItem('studio', { ...finalItem, folder: activeLibFolder });
          } else if (finalItem.folder) {
            studioUi.libraryCustomFolders = collectLibraryFolders([], [...studioUi.libraryCustomFolders, finalItem.folder]);
            persistCustomStudioFolders(studioUi.libraryCustomFolders);
          }
          lastOpenedEntry = finalItem;
        }
      }
      importedCount += (res?.count || 0);
      host.refreshAfterLibraryImport?.(res);
    } else {
      lastFallbackSong = parsedJson;
      importedCount++;
    }
  }

  const stayInLibrary = (getHost()?.getState?.()?.studioSubtab === 'library') || studioUi.libraryOpen;
  if (lastOpenedEntry) {
    if (stayInLibrary) {
      showToast(importedCount > 1
        ? `Zaimportowano ${importedCount} plików do biblioteki`
        : `Dodano do biblioteki „${lastOpenedEntry.name || lastOpenedEntry.song?.title || 'Utwór'}”`);
    } else {
      applyLoadedStudioItem(lastOpenedEntry, { savedId: lastOpenedEntry.id });
      showToast(importedCount > 1
        ? `Zaimportowano ${importedCount} plików do biblioteki (otwarto „${studioUi.song.title}”)`
        : `Wczytano i zapisano w bibliotece „${studioUi.song.title}”`);
    }
  } else if (lastFallbackSong) {
    applyLoadedStudioItem(lastFallbackSong, { savedId: null });
    getHost()?.setStudioSubtab?.('editor');
    showToast(`Wczytano „${studioUi.song.title}”`);
  } else if (importedCount > 0) {
    showToast(`Zapisano w bibliotece (${importedCount} elem.)`);
  }
  renderAllStudio();
}

async function applyLibraryDropCatalog({ draggedId, targetKind, targetFolder = '', targetProjectId = '' }) {
  if (targetKind === 'folder' && normalizeFolderName(targetFolder).toLowerCase() === BUILTIN_DEMO_FOLDER.toLowerCase()) {
    showToast('Folder „Demo” zawiera wyłącznie wbudowane przykłady');
    return;
  }
  const host = getHost();
  const projects = host?.getLibraryItems?.('studio') || [];
  const res = resolveDropCatalogAction(projects, studioUi.libraryCustomFolders, {
    draggedId,
    targetKind,
    targetFolder,
    targetProjectId
  });
  if (res.action === 'noop' || res.updates.length === 0) return;

  if (res.createdFolder) {
    studioUi.libraryCustomFolders = collectLibraryFolders(projects, [...studioUi.libraryCustomFolders, res.createdFolder]);
    persistCustomStudioFolders(studioUi.libraryCustomFolders);
  }
  if (host && typeof host.saveLibraryItem === 'function') {
    for (const upd of res.updates) {
      const proj = projects.find(p => p.id === upd.id);
      if (proj) {
        await host.saveLibraryItem('studio', { ...proj, folder: upd.folder });
      }
    }
  }
  if (res.activeFolder) {
    studioUi.libraryFolder = res.activeFolder;
  }
  if (res.createdFolder) {
    studioUi.libraryRenamingFolder = res.createdFolder;
    showToast(`Utworzono katalog „${res.createdFolder}” (możesz zmienić nazwę)`);
  } else if (targetKind === 'uncat') {
    showToast('Przeniesiono utwór do „Bez katalogu”');
  } else {
    showToast(`Przeniesiono utwór do katalogu „${res.activeFolder}”`);
  }
  renderAllStudio();
  if (res.createdFolder) {
    const inp = document.getElementById('studioLibRenameInput');
    if (inp) { inp.focus(); inp.select(); }
  }
}

async function commitLibraryFolderRename(oldName, rawNewName) {
  const oldNorm = normalizeFolderName(oldName);
  const newNorm = normalizeFolderName(rawNewName);
  studioUi.libraryRenamingFolder = null;
  if (!oldNorm || !newNorm || oldNorm.toLowerCase() === newNorm.toLowerCase()) {
    renderAllStudio();
    return;
  }
  const host = getHost();
  const projects = host?.getLibraryItems?.('studio') || [];
  const nextFolders = studioUi.libraryCustomFolders.filter(f => normalizeFolderName(f).toLowerCase() !== oldNorm.toLowerCase());
  nextFolders.push(newNorm);
  studioUi.libraryCustomFolders = collectLibraryFolders(projects, nextFolders);
  persistCustomStudioFolders(studioUi.libraryCustomFolders);

  if (host && typeof host.saveLibraryItem === 'function') {
    for (const pr of projects) {
      if (normalizeFolderName(pr.folder).toLowerCase() === oldNorm.toLowerCase()) {
        await host.saveLibraryItem('studio', { ...pr, folder: newNorm });
      }
    }
  }
  if (normalizeFolderName(studioUi.libraryFolder).toLowerCase() === oldNorm.toLowerCase()) {
    studioUi.libraryFolder = newNorm;
  }
  showToast(`Zmieniono nazwę katalogu na „${newNorm}”`);
  renderAllStudio();
}

function triggerJsonDownload() {
  const host = getHost();
  const safeTitle = (studioUi.song.title || 'projekt').toLowerCase().replace(/[^a-z0-9_-]+/gi, '_');
  if (host && typeof host.exportLibraryItem === 'function') {
    host.exportLibraryItem('studio', {
      id: studioUi.savedProjectId || undefined,
      name: studioUi.song.title || 'Projekt Studio TAB',
      song: studioUi.song,
      studioPrefs: studioUi.studioPrefs,
      ...(studioUi.proBackup ? { proBackup: cloneSong(studioUi.proBackup) } : {})
    }, `${safeTitle}.gitara-studio.json`);
    showToast('Wyeksportowano .gitara-studio.json');
    return;
  }
  const json = serializeStudioSong(studioUi.song, studioUi.studioPrefs, studioUi.proBackup ? { proBackup: studioUi.proBackup } : null);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeTitle}.gitara.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Zapisano projekt .gitara.json');
}

async function triggerBinaryExport(endpoint, ext) {
  try {
    const payload = buildSongExportPayload(studioUi.song);
    if (!payload) return;
    showToast(`Generowanie pliku .${ext.toUpperCase()}...`);
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!resp.ok) {
      const msg = await resp.text().catch(() => '');
      throw new Error(msg || `Błąd serwera (${resp.status})`);
    }
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeTitle = (studioUi.song.title || 'projekt').toLowerCase().replace(/[^a-z0-9_-]+/gi, '_');
    a.href = url;
    a.download = `${safeTitle}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Wyeksportowano ${safeTitle}.${ext}`);
  } catch (err) {
    showToast(err?.message || `Błąd eksportu .${ext}`);
  }
}

const micCtrl = createStudioMicController({
  getState: () => studioUi,
  pushUndo: () => pushUndoSnapshot(),
  getDetector: () => getHost()?.getMicDetector?.(),
  getMicStream: () => getHost()?.getMicStream?.(),
  getAudioCtx: () => getHost()?.ensureAudioCtx?.(),
  ensureMicActive: async () => {
    const h = getHost();
    if (h && typeof h.ensureMicActive === 'function') {
      return await h.ensureMicActive();
    }
    return Boolean(h?.getMicDetector?.());
  },
  onStartMetronomeRec: () => {
    studioUi.metronomeEnabled = true;
    player.setMetronome(true);
    player.setCountIn(studioUi.countInEnabled);
    player.play(studioUi.cursor.measureIdx);
  },
  onStopMetronome: () => {
    player.stop();
  },
  onStartPlayAlong: () => {
    player.play(studioUi.cursor.measureIdx);
  },
  onSongChanged: (preservePlayback) => reloadPlayerFromSong(preservePlayback),
  onLiveFretboardRefresh: () => updateLiveFretboard(),
  onLivePlayAlongRefresh: () => {
    const el = document.getElementById('studioPlayAlongStats');
    if (el) {
      const s = micCtrl.getPlayAlongStats();
      el.innerHTML = `Trafienia: <strong>${s.hits}/${s.total} (${s.percent}%)</strong> · ${escapeHtml(s.lastFeedback)}`;
    }
  },
  onToast: (msg) => showToast(msg),
  onRender: () => renderAllStudio()
});

function insertLiveChordFromMic() {
  const tr = studioUi.song.tracks[studioUi.activeTrackIdx];
  if (!tr || tr.instrumentType === 'drums') return false;
  const hostSt = getHost()?.getState?.();
  const midisSet = new Set(micCtrl.getLiveDetectedMidis());
  if (Array.isArray(hostSt?.detectedMidis)) {
    for (const m of hostSt.detectedMidis) {
      if (Number.isFinite(m)) midisSet.add(Math.round(m));
    }
  }
  const midis = Array.from(midisSet).sort((a, b) => a - b);
  if (midis.length === 0) {
    showToast('Brak wykrytych dźwięków z mikrofonu lub gryfu.');
    return false;
  }
  const mIdx = studioUi.cursor.measureIdx;
  const bIdx = studioUi.cursor.beatIdx;
  const beat = tr.measures?.[mIdx]?.beats?.[bIdx];
  if (!beat) return false;
  pushUndoSnapshot();
  const used = new Set();
  const notes = [];
  for (const midi of midis) {
    const cands = findFretCandidatesForMidi(tr, midi, 0, 24);
    const pick = cands.find(c => !used.has(c.string)) || cands[0];
    if (pick && !used.has(pick.string)) {
      used.add(pick.string);
      notes.push(createTabNote({ string: pick.string, fret: pick.fret, velocity: 98 }));
    }
  }
  if (notes.length === 0) return false;
  notes.sort((a, b) => a.string - b.string);
  beat.isRest = false;
  beat.notes = notes;
  studioUi.lastPlacedNote = { measureIdx: mIdx, beatIdx: bIdx, string: notes[0].string, fret: notes[0].fret, midi: midis[0] };
  reloadPlayerFromSong(true);
  renderAllStudio();
  showToast(`Wstawiono akord (${notes.length} str.)`);
  return true;
}

function flashStudioShortcutButton(cmdId) {
  if (!cmdId || typeof document === 'undefined') return;
  const targets = document.querySelectorAll(`[data-cmd="${cmdId}"]`);
  targets.forEach(btn => {
    btn.classList.remove('studio-kbd-flash');
    void btn.offsetWidth;
    btn.classList.add('studio-kbd-flash');
    clearTimeout(btn._kbdFlashTimer);
    btn._kbdFlashTimer = setTimeout(() => {
      if (btn.isConnected) btn.classList.remove('studio-kbd-flash');
    }, 380);
  });
}

const inputCtrl = createStudioInputController({
  getState: () => studioUi,
  getMaxFret: getStudioMaxFret,
  getLockUnmarkedNotes: () => getGlobalFretboardSettings().lockUnmarkedNotes,
  isListenMode: (ui) => (ui || studioUi).workMode === 'listen',
  pushUndo: () => pushUndoSnapshot(),
  onSongChanged: (preservePlayback) => reloadPlayerFromSong(preservePlayback),
  onCursorMoved: () => {
    studioUi.lastClickedTabCellKey = '';
    player.setActiveTrack(studioUi.activeTrackIdx);
    clampCursor();
  },
  onPlayToggle: () => player.togglePlay(),
  onStop: () => { player.stop(); renderAllStudio(); },
  onSave: () => saveCurrentStudioProject(false),
  onImport: () => {
    const fileInp = document.getElementById('studioJsonFileInput');
    if (fileInp) fileInp.click();
  },
  onToggleMetronome: () => {
    studioUi.metronomeEnabled = !studioUi.metronomeEnabled;
    player.setMetronome(studioUi.metronomeEnabled);
    renderAllStudio();
  },
  onToggleCountIn: () => {
    studioUi.countInEnabled = !studioUi.countInEnabled;
    player.setCountIn(studioUi.countInEnabled);
    renderAllStudio();
  },
  onToggleShortcuts: () => {
    studioUi.shortcutsModalOpen = !studioUi.shortcutsModalOpen;
    renderAllStudio();
  },
  onShortcutFlash: (cmdId) => flashStudioShortcutButton(cmdId),
  onSeek: (mIdx, bIdx) => { studioUi.lastClickedTabCellKey = ''; clampCursor(); player.seekTo(mIdx, bIdx); },
  onSetLoop: ({ enabled, start, end }) => {
    studioUi.loopEnabled = enabled;
    studioUi.loopStart = start;
    studioUi.loopEnd = end;
    player.setLoop({ enabled, start, end });
    renderAllStudio();
  },
  onAuditionFret: (tr, s, f) => player.auditionFret(tr, s, f),
  onAuditionBeat: (tr, beat) => player.auditionBeat(tr, beat),
  onToast: (msg) => showToast(msg),
  onRender: () => renderAllStudio()
});

function resolveClickedStringFromEvent(beatHit, origEvent) {
  const bar = beatHit.closest('.studio-bar');
  const svg = beatHit.closest('svg');
  if (!bar || !svg || !origEvent || typeof svg.getScreenCTM !== 'function') return null;
  const nStrings = Number(bar.getAttribute('data-nstrings')) || 0;
  const tabTop = Number(bar.getAttribute('data-tab-top'));
  const tabGap = Number(bar.getAttribute('data-tab-gap')) || 16;
  if (nStrings <= 0 || !Number.isFinite(tabTop)) return null;
  const ctm = svg.getScreenCTM();
  if (!ctm || ctm.d === 0) return null;
  const svgY = (origEvent.clientY - ctm.f) / ctm.d;
  const row = Math.round((svgY - tabTop) / tabGap);
  if (row < 0 || row >= nStrings) return null;
  return nStrings - 1 - row;
}

function handleStageAction(target, eventType, origEvent = null) {
  // Obsługa kliknięcia bezpośrednio w uderzenie/takt na SVG TAB (z wyborem ścieżki, uderzenia i struny z Y)
  const beatHit = target.closest('.studio-beat-hit');
  if (beatHit && eventType === 'click') {
    studioUi.toolbarMenu = null;
    if (suppressNextBeatClick) {
      suppressNextBeatClick = false;
      return;
    }
    const hitTrackAttr = beatHit.getAttribute('data-track');
    const tIdx = hitTrackAttr !== null ? (Number(hitTrackAttr) || 0) : studioUi.activeTrackIdx;
    const mIdx = Number(beatHit.getAttribute('data-measure')) || 0;
    const bIdx = Number(beatHit.getAttribute('data-beat')) || 0;
    const clickedStr = resolveClickedStringFromEvent(beatHit, origEvent);
    const effStr = clickedStr !== null ? clickedStr : studioUi.cursor.stringIdx;
    const cellKey = `${tIdx}:${mIdx}:${bIdx}:${effStr}`;
    const trHit = studioUi.song.tracks?.[tIdx];
    const isDrumHit = Boolean(trHit && (trHit.instrumentType === 'drums' || trHit.isPercussion));
    if (
      studioUi.workMode !== 'listen' &&
      !isDrumHit &&
      clickedStr !== null &&
      studioUi.lastClickedTabCellKey === cellKey &&
      studioUi.activeTrackIdx === tIdx &&
      studioUi.cursor.measureIdx === mIdx &&
      studioUi.cursor.beatIdx === bIdx &&
      studioUi.cursor.stringIdx === clickedStr
    ) {
      const existingNote = getNoteAt(studioUi.song, tIdx, mIdx, bIdx, clickedStr);
      if (existingNote) {
        pushUndoSnapshot();
        deleteNoteAt(studioUi.song, tIdx, mIdx, bIdx, clickedStr);
        studioUi.lastClickedTabCellKey = '';
        reloadPlayerFromSong(true);
        showToast('Odznaczono nutę (Ctrl+Z aby cofnąć)');
        renderAllStudio();
        return;
      }
    }
    studioUi.lastClickedTabCellKey = cellKey;
    studioUi.beatSelection = null;
    studioUi.selectionStart = null;
    studioUi.selectionEnd = null;
    const prevTrackIdx = studioUi.activeTrackIdx;
    if (studioUi.activeTrackIdx !== tIdx) {
      studioUi.activeTrackIdx = tIdx;
      studioUi.lastPlacedNote = null;
      studioUi.positionAreaRange = null;
      studioUi.phrasePositions = [];
      studioUi.selectedPhrasePosIdx = -1;
      player.setActiveTrack(tIdx);
    }
    studioUi.cursor.measureIdx = mIdx;
    studioUi.cursor.beatIdx = bIdx;
    if (clickedStr !== null) studioUi.cursor.stringIdx = clickedStr;
    inputCtrl.resetBuffer();
    clampCursor();
    retargetOrStopDrumPreviewForCursor(prevTrackIdx);
    player.seekTo(mIdx, bIdx);
    const tr = studioUi.song.tracks[studioUi.activeTrackIdx];
    const beat = tr?.measures?.[mIdx]?.beats?.[bIdx];
    if (beat) player.auditionBeat(tr, beat);
    renderAllStudio();
    return;
  }

  const actionEl = target.closest('[data-action]');
  if (!actionEl) {
    if (eventType === 'click' && studioUi.toolbarMenu && !target.closest('.studio-tb-dropdown')) {
      studioUi.toolbarMenu = null;
      renderAllStudio();
    }
    return;
  }
  const action = actionEl.getAttribute('data-action');
  const KEEP_MENU_OPEN_ACTIONS = new Set([
    'toggle-tb-menu', 'toolbar-song-bpm', 'bpm-step', 'set-bpm-preset',
    'set-speed', 'speed-slider', 'toggle-autotempo', 'toggle-countin',
    'set-bars-per-row', 'set-sound-mode', 'toggle-score-note-names', 'toggle-auto-chords'
  ]);
  if (eventType === 'click' && !KEEP_MENU_OPEN_ACTIONS.has(action) && studioUi.toolbarMenu) {
    studioUi.toolbarMenu = null;
  }

  if (eventType === 'click') {
    switch (action) {
      case 'play-toggle':
        player.togglePlay();
        return;
      case 'stop':
        player.stop();
        renderAllStudio();
        return;
      case 'toggle-countin':
        studioUi.countInEnabled = !studioUi.countInEnabled;
        player.setCountIn(studioUi.countInEnabled);
        renderAllStudio();
        return;
      case 'toggle-metronome':
        studioUi.metronomeEnabled = !studioUi.metronomeEnabled;
        player.setMetronome(studioUi.metronomeEnabled);
        renderAllStudio();
        return;
      case 'toggle-metro-panel':
        studioUi.metroPanelOpen = !studioUi.metroPanelOpen;
        renderAllStudio();
        return;
      case 'metro-cell': {
        const col = Number(actionEl.getAttribute('data-beat-col'));
        const lvl = Number(actionEl.getAttribute('data-level'));
        const curNum = studioUi.song.tracks?.[0]?.measures?.[studioUi.cursor.measureIdx]?.numerator || 4;
        const pat = normalizeMetronomePattern(studioUi.song.metronomePattern, curNum);
        if (Number.isFinite(col) && col >= 0 && col < pat.levels.length) {
          const nextLvl = (pat.levels[col] === lvl) ? 0 : lvl;
          pat.levels[col] = nextLvl;
          studioUi.song.metronomePattern = pat;
          player.setMetronomePattern(pat);
          if (nextLvl > 0) player.auditionMetronomeLevel(nextLvl);
          renderAllStudio();
        }
        return;
      }
      case 'metro-subdiv': {
        const sub = Number(actionEl.getAttribute('data-sub')) || 1;
        const curNum = studioUi.song.tracks?.[0]?.measures?.[studioUi.cursor.measureIdx]?.numerator || 4;
        const pat = normalizeMetronomePattern(studioUi.song.metronomePattern, curNum);
        pat.subdivisions = sub;
        studioUi.song.metronomePattern = pat;
        player.setMetronomePattern(pat);
        renderAllStudio();
        return;
      }
      case 'metro-preset': {
        const pId = actionEl.getAttribute('data-preset') || 'standard';
        const curNum = studioUi.song.tracks?.[0]?.measures?.[studioUi.cursor.measureIdx]?.numerator || 4;
        const curPat = normalizeMetronomePattern(studioUi.song.metronomePattern, curNum);
        const nextPat = applyMetronomePreset(pId, curNum, curPat.subdivisions);
        studioUi.song.metronomePattern = nextPat;
        player.setMetronomePattern(nextPat);
        showToast('Zmieniono akcenty metronomu');
        renderAllStudio();
        return;
      }
      case 'drum-seq-brush': {
        const b = Number(actionEl.getAttribute('data-brush')) || 2;
        studioUi.drumBrushLevel = Math.max(1, Math.min(3, b));
        renderAllStudio();
        return;
      }
      case 'drum-cell': {
        const laneId = actionEl.getAttribute('data-lane');
        const stepIdx = Number(actionEl.getAttribute('data-step'));
        const lane = DRUM_GRID_LANES.find(l => l.id === laneId);
        if (!lane || !Number.isFinite(stepIdx)) return;
        const tr = studioUi.song.tracks[studioUi.activeTrackIdx];
        const m = tr?.measures?.[studioUi.cursor.measureIdx];
        if (!tr || !m) return;

        if (studioUi.fretInputMode === 'audition') {
          const autoFillN = Number(tr.drumAutoFill) || 0;
          const isFillBar = autoFillN > 0 && ((studioUi.cursor.measureIdx + 1) % autoFillN === 0);
          const grid = (m.customDrumGrid && m.customDrumGrid.lanes)
            ? m.customDrumGrid
            : drumBlockToGridPattern(m.drumBlockId || 'rock_8th', {
                numerator: m.numerator || 4,
                denominator: m.denominator || 4,
                isBarOne: studioUi.cursor.measureIdx === 0,
                isFillBar,
                crashOnOne: Boolean(tr.drumCrashOnOne)
              });
          const curLvl = grid.lanes?.[laneId]?.[stepIdx] || 0;
          const playLvl = curLvl > 0 ? curLvl : studioUi.drumBrushLevel;
          const hitKind = playLvl === 3 ? lane.accent : lane.normal;
          const vel = playLvl === 3 ? 1.0 : (playLvl === 1 ? 0.45 : 0.85);
          player.auditionDrumHit(hitKind, vel, tr.volume ?? 0.9);
          return;
        }

        pushUndoSnapshot();
        const nextLvl = setCustomDrumCell(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx, laneId, stepIdx, studioUi.drumBrushLevel);
        if (nextLvl > 0) {
          const hitKind = nextLvl === 3 ? lane.accent : lane.normal;
          const vel = nextLvl === 3 ? 1.0 : (nextLvl === 1 ? 0.45 : 0.85);
          player.auditionDrumHit(hitKind, vel, tr.volume ?? 0.9);
        }
        reloadPlayerFromSong(true);
        player.refreshDrumPreview();
        renderAllStudio();
        return;
      }
      case 'drum-preset-chip': {
        const blockId = actionEl.getAttribute('data-block-id');
        const tr = studioUi.song.tracks[studioUi.activeTrackIdx];
        const m = tr?.measures?.[studioUi.cursor.measureIdx];
        if (!blockId || !tr || !m) return;
        if (studioUi.fretInputMode === 'audition') {
          const prevSt = player.getDrumPreviewState();
          if (prevSt.active && prevSt.mode === 'block' && prevSt.blockId === blockId) {
            player.stopDrumPreview();
          } else {
            player.previewDrumBlock({
              blockId,
              numerator: m.numerator || 4,
              denominator: m.denominator || 4,
              track: tr,
              measureIdx: studioUi.cursor.measureIdx,
              loop: false
            });
          }
          renderAllStudio();
          return;
        }
        pushUndoSnapshot();
        m.drumBlockId = blockId;
        m.customDrumGrid = null;
        reloadPlayerFromSong(true);
        if (player.isDrumPreviewActive() && player.getDrumPreviewState().mode === 'measure') {
          player.refreshDrumPreview();
        } else {
          player.previewDrumBlock({
            blockId,
            numerator: m.numerator || 4,
            denominator: m.denominator || 4,
            track: tr,
            measureIdx: studioUi.cursor.measureIdx,
            loop: false
          });
        }
        renderAllStudio();
        return;
      }
      case 'drum-preview-toggle': {
        player.toggleDrumMeasurePreview(studioUi.activeTrackIdx, studioUi.cursor.measureIdx);
        renderAllStudio();
        return;
      }
      case 'drum-seq-res': {
        const spb = Number(actionEl.getAttribute('data-spb')) === 4 ? 4 : 2;
        pushUndoSnapshot();
        setCustomDrumResolution(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx, spb);
        reloadPlayerFromSong(true);
        player.refreshDrumPreview();
        renderAllStudio();
        return;
      }
      case 'drum-seq-copy-all': {
        pushUndoSnapshot();
        copyDrumGridToAllMeasures(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx);
        reloadPlayerFromSong(true);
        player.refreshDrumPreview();
        showToast('Skopiowano rytm perkusji na pasujące takty');
        renderAllStudio();
        return;
      }
      case 'drum-seq-reset': {
        pushUndoSnapshot();
        resetMeasureDrumGrid(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx);
        reloadPlayerFromSong(true);
        player.refreshDrumPreview();
        showToast('Przywrócono bazowy klocek perkusyjny');
        renderAllStudio();
        return;
      }
      case 'toggle-loop':
        studioUi.loopEnabled = !studioUi.loopEnabled;
        player.setLoop({ enabled: studioUi.loopEnabled, start: studioUi.loopStart, end: studioUi.loopEnd });
        renderAllStudio();
        return;
      case 'set-loop-a':
        studioUi.loopStart = studioUi.cursor.measureIdx;
        if (studioUi.loopEnd < studioUi.loopStart) studioUi.loopEnd = studioUi.loopStart;
        studioUi.loopEnabled = true;
        player.setLoop({ enabled: true, start: studioUi.loopStart, end: studioUi.loopEnd });
        showToast(`Pętla A = takt ${studioUi.loopStart + 1}`);
        renderAllStudio();
        return;
      case 'set-loop-b':
        studioUi.loopEnd = studioUi.cursor.measureIdx;
        if (studioUi.loopEnd < studioUi.loopStart) studioUi.loopStart = studioUi.loopEnd;
        studioUi.loopEnabled = true;
        player.setLoop({ enabled: true, start: studioUi.loopStart, end: studioUi.loopEnd });
        showToast(`Pętla B = takt ${studioUi.loopEnd + 1}`);
        renderAllStudio();
        return;
      case 'bpm-step': {
        const delta = Number(actionEl.getAttribute('data-delta')) || 0;
        const curBpm = Number(studioUi.song.tempoBpm) || 120;
        studioUi.song.tempoBpm = Math.max(30, Math.min(280, Math.round(curBpm + delta)));
        reloadPlayerFromSong();
        renderAllStudio();
        return;
      }
      case 'set-bpm-preset': {
        const bpm = Number(actionEl.getAttribute('data-bpm')) || 120;
        studioUi.song.tempoBpm = Math.max(30, Math.min(280, Math.round(bpm)));
        reloadPlayerFromSong();
        renderAllStudio();
        return;
      }
      case 'toolbar-song-bpm':
        return;
      case 'set-speed': {
        const pct = Number(actionEl.getAttribute('data-speed')) || 100;
        studioUi.speedPercent = pct;
        player.setSpeedPercent(pct);
        renderAllStudio();
        return;
      }
      case 'toggle-autotempo':
        studioUi.autoTempoEnabled = !studioUi.autoTempoEnabled;
        player.setAutoTempo(studioUi.autoTempoEnabled, studioUi.autoTempoStep);
        renderAllStudio();
        return;
      case 'set-studio-ui-mode': {
        const nextUiMode = actionEl.getAttribute('data-mode') === 'pro' ? 'pro' : 'simple';
        const prevUiMode = studioUi.studioPrefs.uiMode === 'pro' ? 'pro' : 'simple';
        if (nextUiMode !== prevUiMode) {
          player.stop();
          studioUi.studioPrefs.uiMode = nextUiMode;
          if (nextUiMode === 'simple') {
            enterSimpleModeProjection();
            if (studioUi.viewMode === 'staff') {
              studioUi.viewMode = 'tab';
              studioUi.scoreAllTracks = false;
            }
          } else {
            exitSimpleModeToPro();
          }
          studioUi.beatSelection = null;
          studioUi.selectionStart = null;
          studioUi.selectionEnd = null;
          studioUi.positionAreaRange = null;
          studioUi.savedPositionAreaRange = null;
          studioUi.selPosAnalysis = null;
          reloadPlayerFromSong();
          showToast(nextUiMode === 'simple'
            ? 'Tryb Uproszczony (liniowe takty; ustawienia Pro zapamiętane w tle)'
            : 'Tryb Pro (przywrócono repetycje, pętlę i pełne narzędzia)');
        }
        persistPrefsToHost();
        renderAllStudio();
        return;
      }
      case 'set-work-mode': {
        const nextMode = actionEl.getAttribute('data-mode') === 'listen' ? 'listen' : 'edit';
        setStudioWorkMode(nextMode);
        return;
      }
      case 'toggle-listen-fretboard': {
        studioUi.listenShowFretboard = studioUi.listenShowFretboard === false;
        renderAllStudio();
        return;
      }
      case 'toggle-listen-arranger': {
        studioUi.listenShowArranger = !studioUi.listenShowArranger;
        renderAllStudio();
        return;
      }
      case 'open-lab-visualizer': {
        getHost()?.openLabVisualizer?.({ source: 'studio_song' });
        return;
      }
      case 'open-sweep-from-studio': {
        getHost()?.openSweepFromStudioTab?.();
        return;
      }
      case 'send-studio-to-composer': {
        getHost()?.sendStudioTabToComposer?.();
        return;
      }
      case 'toggle-simple-staff': {
        studioUi.viewMode = (studioUi.viewMode === 'staff_tab') ? 'tab' : 'staff_tab';
        studioUi.scoreAllTracks = false;
        renderAllStudio();
        return;
      }
      case 'save-project-local':
        saveCurrentStudioProject({ asNew: false });
        return;
      case 'save-project-as-new':
        saveCurrentStudioProject({ asNew: true });
        return;
      case 'delete-project-local': {
        const host = getHost();
        if (studioUi.savedProjectId && host && typeof host.deleteLibraryItem === 'function') {
          const delId = studioUi.savedProjectId;
          Promise.resolve(host.deleteLibraryItem('studio', delId)).then(() => {
            studioUi.savedProjectId = null;
            showToast('Usunięto projekt z biblioteki lokalnej');
            renderAllStudio();
          });
        }
        return;
      }
      case 'set-view-mode': {
        const mode = actionEl.getAttribute('data-mode');
        if (mode === 'staff') {
          studioUi.viewMode = 'staff';
          if ((studioUi.song.tracks?.length || 0) > 1) {
            studioUi.scoreAllTracks = true;
          }
        } else if (mode === 'staff_tab') {
          studioUi.viewMode = 'staff_tab';
          studioUi.scoreAllTracks = false;
        } else {
          studioUi.viewMode = 'tab';
          studioUi.scoreAllTracks = false;
        }
        renderAllStudio();
        return;
      }
      case 'toggle-all-tracks-score':
        studioUi.scoreAllTracks = !studioUi.scoreAllTracks;
        renderAllStudio();
        return;
      case 'toggle-score-note-names':
        studioUi.showScoreNoteNames = !studioUi.showScoreNoteNames;
        renderAllStudio();
        return;
      case 'toggle-auto-chords':
        studioUi.studioPrefs.showAutoChords = !(studioUi.studioPrefs.showAutoChords !== false);
        persistPrefsToHost();
        renderAllStudio();
        return;
      case 'toggle-arranger':
        studioUi.arrangerOpen = !studioUi.arrangerOpen;
        renderAllStudio();
        return;
      case 'clear-selection':
        studioUi.beatSelection = null;
        studioUi.selectionStart = null;
        studioUi.selectionEnd = null;
        studioUi.positionAreaRange = null;
        studioUi.savedPositionAreaRange = null;
        studioUi.selPosAnalysis = null;
        renderAllStudio();
        return;
      case 'toggle-scale-hints':
        studioUi.showScaleHints = !studioUi.showScaleHints;
        updateLiveFretboard();
        renderAllStudio();
        return;
      case 'toggle-octave-bands':
        studioUi.studioPrefs.showOctaveBands = !studioUi.studioPrefs.showOctaveBands;
        persistPrefsToHost();
        updateLiveFretboard();
        renderAllStudio();
        return;
      case 'tab-zoom-step': {
        const delta = Number(actionEl.getAttribute('data-delta')) || 0;
        const cur = Number(studioUi.studioPrefs.tabZoom) || 100;
        studioUi.studioPrefs.tabZoom = Math.max(70, Math.min(160, Math.round(cur + delta)));
        persistPrefsToHost();
        renderAllStudio();
        return;
      }
      case 'tab-zoom-reset':
        studioUi.studioPrefs.tabZoom = 100;
        persistPrefsToHost();
        renderAllStudio();
        return;
      case 'fb-zoom-step': {
        const delta = Number(actionEl.getAttribute('data-delta')) || 0;
        const cur = getGlobalFretboardSettings().fretboardZoom;
        const nextZoom = Math.max(75, Math.min(150, Math.round(cur + delta)));
        studioUi.studioPrefs.fretboardZoom = nextZoom;
        const host = getHost();
        if (host && typeof host.setFretboardZoom === 'function') {
          const globalZ = Math.max(-5, Math.min(10, Math.round((nextZoom - 100) / 5)));
          isRefreshingFromGlobal = true;
          try { host.setFretboardZoom(globalZ); } finally { isRefreshingFromGlobal = false; }
        }
        persistPrefsToHost();
        updateLiveFretboard();
        renderAllStudio();
        return;
      }
      case 'fb-zoom-reset': {
        studioUi.studioPrefs.fretboardZoom = 100;
        const host = getHost();
        if (host && typeof host.setFretboardZoom === 'function') {
          isRefreshingFromGlobal = true;
          try { host.setFretboardZoom(0); } finally { isRefreshingFromGlobal = false; }
        }
        persistPrefsToHost();
        updateLiveFretboard();
        renderAllStudio();
        return;
      }
      case 'studio-sens-step': {
        const delta = Number(actionEl.getAttribute('data-delta')) || 0;
        const curMode = (studioUi.studioPrefs.detectMode !== undefined && studioUi.studioPrefs.detectMode !== null)
          ? Number(studioUi.studioPrefs.detectMode)
          : thresholdsToDetectMode(studioUi.studioPrefs.detectSensitivity, studioUi.studioPrefs.detectSensitivityOffset);
        const mapped = detectModeToThresholds(curMode + delta);
        studioUi.studioPrefs.detectMode = mapped.mode;
        studioUi.studioPrefs.detectSensitivityOffset = mapped.offset;
        studioUi.studioPrefs.detectSensitivity = mapped.thresholdOn;
        studioUi.studioPrefs.detectHighThresholdOn = mapped.highThresholdOn;
        micCtrl.syncThresholdToDetector();
        persistPrefsToHost();
        renderAllStudio();
        return;
      }
      case 'studio-sens-reset': {
        const mapped = detectModeToThresholds(2);
        studioUi.studioPrefs.detectMode = mapped.mode;
        studioUi.studioPrefs.detectSensitivityOffset = mapped.offset;
        studioUi.studioPrefs.detectSensitivity = mapped.thresholdOn;
        studioUi.studioPrefs.detectHighThresholdOn = mapped.highThresholdOn;
        micCtrl.syncThresholdToDetector();
        persistPrefsToHost();
        renderAllStudio();
        return;
      }
      case 'new-song':
        player.stopDrumPreview();
        player.stop();
        pushUndoSnapshot();
        studioUi.savedProjectId = null;
        studioUi.proBackup = null;
        studioUi.selPosAnalysis = null;
        studioUi.activeDuration = null;
        studioUi.song = createEmptySong({ title: 'Nowy projekt', bpm: 120, measureCount: 1 });
        syncTrackWithGlobalTuning(studioUi.song.tracks?.[0]);
        studioUi.activeTrackIdx = 0;
        studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
        studioUi.loopStart = 0;
        studioUi.loopEnd = 0;
        studioUi.beatSelection = null;
        studioUi.selectionStart = null;
        studioUi.selectionEnd = null;
        studioUi.lastPlacedNote = null;
        studioUi.lastClickedTabCellKey = '';
        studioUi.toolbarMenu = null;
        studioUi.positionAreaRange = null;
        studioUi.savedPositionAreaRange = null;
        studioUi.phrasePositions = [];
        studioUi.selectedPhrasePosIdx = -1;
        if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
        reloadPlayerFromSong();
        showToast('Utworzono nowy projekt (1 takt — kliknij „+ Takt” lub → aby dopisywać)');
        renderAllStudio();
        return;
      case 'export-json':
        triggerJsonDownload();
        return;
      case 'export-gp5':
        triggerBinaryExport('/api/studio/export_gp5', 'gp5');
        return;
      case 'export-mid':
        triggerBinaryExport('/api/studio/export_mid', 'mid');
        return;
      case 'import-sf2-trigger': {
        const sfInp = document.getElementById('studioSf2FileInput');
        if (sfInp) sfInp.click();
        return;
      }
      case 'set-sound-mode': {
        const nextEngine = actionEl.getAttribute('data-mode') === 'sf2' ? 'sf2' : 'webaudio';
        if (nextEngine === 'sf2' && !soundFontSynth.isLoaded()) {
          showToast('Wczytaj najpierw plik SoundFont2 (.sf2).');
          return;
        }
        studioUi.studioPrefs.soundMode = nextEngine;
        player.setSoundFontEnabled(nextEngine === 'sf2');
        persistPrefsToHost();
        renderAllStudio();
        return;
      }
      case 'mic-mode': {
        const nextMicMode = actionEl.getAttribute('data-mic-mode') || 'off';
        micCtrl.setMode(nextMicMode);
        return;
      }
      case 'set-rec-engine': {
        const eng = actionEl.getAttribute('data-engine') === 'live' ? 'live' : 'offline';
        studioUi.studioPrefs.liveRecMode = eng;
        persistPrefsToHost();
        renderAllStudio();
        return;
      }
      case 'mic-recompute':
        micCtrl.recomputeLastRecording();
        return;
      case 'insert-live-chord':
        insertLiveChordFromMic();
        return;
      case 'pick-note-cand': {
        const sTo = Number(actionEl.getAttribute('data-cand-string'));
        const fTo = Number(actionEl.getAttribute('data-cand-fret'));
        if (Number.isFinite(sTo) && Number.isFinite(fTo)) {
          micCtrl.selectCandidateForNote(sTo, fTo);
        }
        return;
      }
      case 'pick-phrase-pos': {
        const posIdx = Number(actionEl.getAttribute('data-pos-idx'));
        if (Number.isFinite(posIdx)) {
          micCtrl.applyPositionIndex(posIdx);
          studioUi.savedPositionAreaRange = studioUi.positionAreaRange ? { ...studioUi.positionAreaRange } : null;
        }
        return;
      }
      case 'toggle-sel-pos-list':
        studioUi.selPosListExpanded = !studioUi.selPosListExpanded;
        renderAllStudio();
        return;
      case 'toggle-mic-options':
        studioUi.micOptionsExpanded = !studioUi.micOptionsExpanded;
        renderAllStudio();
        return;
      case 'quick-sel-octave': {
        const octVal = Number(actionEl.getAttribute('data-oct')) || 0;
        const pos = (studioUi.selPosAnalysis?.octaveOptions || []).find(o => o.octaveShift === octVal)?.positions?.[0] || null;
        if (pos) applySelectedPhraseTarget(pos, 'octave');
        return;
      }
      case 'apply-sel-pos': {
        const kind = actionEl.getAttribute('data-pos-kind') === 'octave' ? 'octave' : 'same';
        const posIdx = Number(actionEl.getAttribute('data-pos-idx'));
        const list = kind === 'octave'
          ? (studioUi.selPosAnalysis?.allOctavePositions || [])
          : (studioUi.selPosAnalysis?.sameOctave || []);
        const pos = list[posIdx];
        if (!pos) return;
        applySelectedPhraseTarget(pos, kind);
        return;
      }
      case 'toggle-library': {
        const host = getHost();
        studioUi.libraryRenamingFolder = null;
        if (typeof host?.setStudioSubtab === 'function') {
          const isLib = (host.getState?.()?.studioSubtab === 'library');
          host.setStudioSubtab(isLib ? 'editor' : 'library');
        } else {
          studioUi.libraryOpen = !studioUi.libraryOpen;
          renderAllStudio();
        }
        return;
      }
      case 'lib-select-folder':
        studioUi.libraryFolder = actionEl.getAttribute('data-folder') || '__all__';
        studioUi.libraryRenamingFolder = null;
        renderAllStudio();
        return;
      case 'lib-new-folder': {
        const projects = getHost()?.getLibraryItems?.('studio') || [];
        const existing = collectLibraryFolders(projects, studioUi.libraryCustomFolders);
        const newName = generateNextFolderName(existing, 'Katalog');
        studioUi.libraryCustomFolders = collectLibraryFolders(projects, [...studioUi.libraryCustomFolders, newName]);
        persistCustomStudioFolders(studioUi.libraryCustomFolders);
        studioUi.libraryFolder = newName;
        studioUi.libraryRenamingFolder = newName;
        renderAllStudio();
        const inp = document.getElementById('studioLibRenameInput');
        if (inp) { inp.focus(); inp.select(); }
        return;
      }
      case 'lib-rename-folder-start': {
        const targetFolder = normalizeFolderName(actionEl.getAttribute('data-folder'));
        if (!targetFolder || targetFolder.toLowerCase() === BUILTIN_DEMO_FOLDER.toLowerCase()) {
          showToast('Folder „Demo” jest wbudowany i nie można zmienić jego nazwy');
          return;
        }
        studioUi.libraryRenamingFolder = targetFolder;
        renderAllStudio();
        {
          const inp = document.getElementById('studioLibRenameInput');
          if (inp) { inp.focus(); inp.select(); }
        }
        return;
      }
      case 'lib-rename-folder-cancel':
        studioUi.libraryRenamingFolder = null;
        renderAllStudio();
        return;
      case 'lib-rename-folder-save': {
        const oldName = actionEl.getAttribute('data-old-folder') || studioUi.libraryRenamingFolder || '';
        const inp = document.getElementById('studioLibRenameInput');
        commitLibraryFolderRename(oldName, inp ? inp.value : oldName);
        return;
      }
      case 'lib-delete-folder': {
        const delFolder = normalizeFolderName(actionEl.getAttribute('data-folder'));
        if (!delFolder || delFolder.toLowerCase() === BUILTIN_DEMO_FOLDER.toLowerCase()) {
          showToast('Folder „Demo” jest wbudowany i nie można go usunąć');
          return;
        }
        const host = getHost();
        const projects = host?.getLibraryItems?.('studio') || [];
        studioUi.libraryCustomFolders = studioUi.libraryCustomFolders.filter(
          f => normalizeFolderName(f).toLowerCase() !== delFolder.toLowerCase()
        );
        persistCustomStudioFolders(studioUi.libraryCustomFolders);
        studioUi.libraryRenamingFolder = null;
        if (normalizeFolderName(studioUi.libraryFolder).toLowerCase() === delFolder.toLowerCase()) {
          studioUi.libraryFolder = '__all__';
        }
        Promise.all(
          projects
            .filter(pr => normalizeFolderName(pr.folder).toLowerCase() === delFolder.toLowerCase())
            .map(pr => (host && typeof host.saveLibraryItem === 'function')
              ? host.saveLibraryItem('studio', { ...pr, folder: '' })
              : Promise.resolve())
        ).then(() => {
          showToast(`Usunięto katalog „${delFolder}”`);
          renderAllStudio();
        });
        return;
      }
      case 'lib-set-view-mode': {
        const nextView = actionEl.getAttribute('data-mode') === 'grid' ? 'grid' : 'desktop';
        studioUi.libraryViewMode = nextView;
        renderAllStudio();
        return;
      }
      case 'lib-reset-desktop-layout': {
        studioUi.desktopPositions = {};
        persistDesktopPositions({});
        showToast('Wyrównano ikony na Pulpicie Studia TAB');
        renderAllStudio();
        return;
      }
      case 'lib-template-new': {
        const tpl = actionEl.getAttribute('data-template') || 'guitar_drums';
        player.stopDrumPreview();
        player.stop();
        pushUndoSnapshot();
        studioUi.savedProjectId = null;
        studioUi.proBackup = null;
        studioUi.selPosAnalysis = null;
        studioUi.activeDuration = null;
        const tplTitle = tpl === 'guitar_solo'
          ? 'Gitara solo'
          : (tpl === 'bass_drums' ? 'Bas + Perkusja' : 'Nowy projekt');
        const nextSong = createEmptySong({ title: tplTitle, bpm: 120, measureCount: 1 });
        if (tpl === 'guitar_solo' && nextSong.tracks.length > 1) {
          removeTrack(nextSong, 1);
        } else if (tpl === 'bass_drums') {
          addTrack(nextSong, 'bass');
          removeTrack(nextSong, 0);
        }
        studioUi.song = nextSong;
        if (tpl !== 'bass_drums') syncTrackWithGlobalTuning(studioUi.song.tracks?.[0]);
        studioUi.activeTrackIdx = 0;
        studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
        studioUi.loopStart = 0;
        studioUi.loopEnd = 0;
        studioUi.beatSelection = null;
        studioUi.selectionStart = null;
        studioUi.selectionEnd = null;
        studioUi.lastPlacedNote = null;
        studioUi.lastClickedTabCellKey = '';
        studioUi.toolbarMenu = null;
        studioUi.positionAreaRange = null;
        studioUi.savedPositionAreaRange = null;
        studioUi.phrasePositions = [];
        studioUi.selectedPhrasePosIdx = -1;
        studioUi.workMode = 'edit';
        if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
        reloadPlayerFromSong();
        studioUi.libraryOpen = false;
        getHost()?.setStudioSubtab?.('editor');
        showToast(`Utworzono z szablonu: ${tplTitle}`);
        renderAllStudio();
        return;
      }
      case 'lib-clone-demo': {
        const demoKey = actionEl.getAttribute('data-demo') || 'rock_riff_em';
        const host = getHost();
        const cloned = createDemoSong(demoKey);
        const cloneName = `${cloned.title || 'Demo'} (Kopia)`;
        cloned.title = cloneName;
        const destFolder = (studioUi.libraryFolder &&
          studioUi.libraryFolder !== '__all__' &&
          studioUi.libraryFolder !== '__uncat__' &&
          studioUi.libraryFolder.toLowerCase() !== BUILTIN_DEMO_FOLDER.toLowerCase())
          ? studioUi.libraryFolder
          : '';
        if (host && typeof host.saveLibraryItem === 'function') {
          Promise.resolve(host.saveLibraryItem('studio', {
            id: `stu_demo_${Date.now().toString(36)}`,
            name: cloneName,
            title: cloneName,
            folder: destFolder,
            source: 'saved',
            song: serializeStudioSong(cloned)
          })).then(() => {
            showToast(`Zapisano kopię „${cloneName}” w Twoich projektach`);
            renderAllStudio();
          });
        }
        return;
      }
      case 'lib-open-project': {
        const id = actionEl.getAttribute('data-id');
        const found = (getHost()?.getLibraryItems?.('studio') || []).find(it => it.id === id);
        if (found) {
          applyLoadedStudioItem(found, { savedId: found.id });
          studioUi.libraryOpen = false;
          getHost()?.setStudioSubtab?.('editor');
          showToast(`Otwarto „${studioUi.song.title}”`);
          renderAllStudio();
        }
        return;
      }
      case 'lib-open-demo': {
        const demoKey = actionEl.getAttribute('data-demo') || 'rock_riff_em';
        player.stop();
        pushUndoSnapshot();
        studioUi.savedProjectId = null;
        studioUi.proBackup = null;
        studioUi.selPosAnalysis = null;
        studioUi.savedPositionAreaRange = null;
        studioUi.demoId = demoKey;
        studioUi.song = createDemoSong(demoKey);
        studioUi.activeTrackIdx = 0;
        studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
        studioUi.beatSelection = null;
        studioUi.selectionStart = null;
        studioUi.selectionEnd = null;
        studioUi.lastPlacedNote = null;
        studioUi.positionAreaRange = null;
        studioUi.phrasePositions = [];
        studioUi.selectedPhrasePosIdx = -1;
        if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
        studioUi.loopEnd = Math.min(3, Math.max(0, getMasterMeasureCount(studioUi.song) - 1));
        reloadPlayerFromSong();
        studioUi.libraryOpen = false;
        getHost()?.setStudioSubtab?.('editor');
        showToast(`Otwarto przykład „${studioUi.song.title}”`);
        renderAllStudio();
        return;
      }
      case 'lib-export-project': {
        const id = actionEl.getAttribute('data-id');
        const host = getHost();
        const found = (host?.getLibraryItems?.('studio') || []).find(it => it.id === id);
        if (found && host && typeof host.exportLibraryItem === 'function') {
          host.exportLibraryItem('studio', found);
          showToast(`Wyeksportowano „${found.name || found.title || 'Projekt'}”`);
        }
        return;
      }
      case 'lib-delete-project': {
        const id = actionEl.getAttribute('data-id');
        const host = getHost();
        if (id && host && typeof host.deleteLibraryItem === 'function') {
          Promise.resolve(host.deleteLibraryItem('studio', id)).then(() => {
            if (studioUi.savedProjectId === id) studioUi.savedProjectId = null;
            showToast('Usunięto utwór z biblioteki');
            renderAllStudio();
          });
        }
        return;
      }
      case 'import-json-trigger': {
        const fileInp = document.getElementById('studioJsonFileInput');
        if (fileInp) fileInp.click();
        return;
      }
      case 'undo': {
        const prev = studioUi.history.undo(studioUi.song);
        if (prev) {
          studioUi.song = prev;
          studioUi.activeTrackIdx = Math.max(0, Math.min((studioUi.song.tracks?.length || 1) - 1, studioUi.activeTrackIdx));
          studioUi.beatSelection = null;
          studioUi.selectionStart = null;
          studioUi.selectionEnd = null;
          studioUi.lastPlacedNote = null;
          studioUi.positionAreaRange = null;
          studioUi.savedPositionAreaRange = null;
          studioUi.selPosAnalysis = null;
          studioUi.phrasePositions = [];
          studioUi.selectedPhrasePosIdx = -1;
          clampCursor();
          reloadPlayerFromSong();
          renderAllStudio();
        }
        return;
      }
      case 'redo': {
        const next = studioUi.history.redo(studioUi.song);
        if (next) {
          studioUi.song = next;
          studioUi.activeTrackIdx = Math.max(0, Math.min((studioUi.song.tracks?.length || 1) - 1, studioUi.activeTrackIdx));
          studioUi.beatSelection = null;
          studioUi.selectionStart = null;
          studioUi.selectionEnd = null;
          studioUi.lastPlacedNote = null;
          studioUi.positionAreaRange = null;
          studioUi.savedPositionAreaRange = null;
          studioUi.selPosAnalysis = null;
          studioUi.phrasePositions = [];
          studioUi.selectedPhrasePosIdx = -1;
          clampCursor();
          reloadPlayerFromSong();
          renderAllStudio();
        }
        return;
      }
      case 'fb-click': {
        if (suppressNextFretClick) {
          suppressNextFretClick = false;
          return;
        }
        const s = Number(actionEl.getAttribute('data-fb-string')) || 0;
        const f = Number(actionEl.getAttribute('data-fb-fret')) || 0;
        inputCtrl.handleFretClick(s, f, { shiftKey: Boolean(origEvent?.shiftKey) });
        return;
      }
      case 'palette-cmd': {
        const cmd = actionEl.getAttribute('data-cmd');
        if (cmd) inputCtrl.executeCommand(cmd);
        return;
      }
      case 'set-clip-scope':
        studioUi.clipboardScope = actionEl.getAttribute('data-scope') === 'all' ? 'all' : 'track';
        renderAllStudio();
        return;
      case 'set-paste-mode':
        studioUi.clipboardPasteMode = actionEl.getAttribute('data-mode') === 'insert' ? 'insert' : 'overwrite';
        renderAllStudio();
        return;
      case 'set-fret-mode':
        studioUi.fretInputMode = actionEl.getAttribute('data-mode') === 'audition' ? 'audition' : 'edit';
        renderAllStudio();
        return;
      case 'detect-key': {
        const res = detectKeyFromSongJs(studioUi.song, getAccMode());
        studioUi.song.keyRootPc = res.rootPc;
        studioUi.song.keyScaleId = res.scaleId;
        showToast(`Wykryto tonację: ${res.label}`);
        renderAllStudio();
        return;
      }
      case 'inline-prompt-preset':
        inputCtrl.submitInlinePrompt(actionEl.getAttribute('data-value') ?? '');
        return;
      case 'inline-prompt-submit': {
        const inp = document.getElementById('studioInlineInput');
        inputCtrl.submitInlinePrompt(inp ? inp.value : studioUi.inlinePrompt?.value);
        return;
      }
      case 'inline-prompt-cancel':
        inputCtrl.cancelInlinePrompt();
        return;
      case 'open-cmdk':
        studioUi.cmdPalette = { open: true, query: '', selectedIdx: 0 };
        renderAllStudio();
        return;
      case 'open-shortcuts':
        studioUi.shortcutsModalOpen = !studioUi.shortcutsModalOpen;
        renderAllStudio();
        return;
      case 'shortcuts-close':
        studioUi.shortcutsModalOpen = false;
        renderAllStudio();
        return;
      case 'shortcuts-backdrop':
        if (origEvent && origEvent.target === actionEl) {
          studioUi.shortcutsModalOpen = false;
          renderAllStudio();
        }
        return;
      case 'set-right-tab':
        studioUi.rightPanelTab = actionEl.getAttribute('data-tab') === 'settings' ? 'settings' : 'tools';
        renderAllStudio();
        return;
      case 'cmdk-close':
        studioUi.cmdPalette.open = false;
        renderAllStudio();
        return;
      case 'cmdk-backdrop':
        if (origEvent && origEvent.target === actionEl) {
          studioUi.cmdPalette.open = false;
          renderAllStudio();
        }
        return;
      case 'cmdk-run': {
        const cmd = actionEl.getAttribute('data-cmd');
        studioUi.cmdPalette.open = false;
        if (cmd) inputCtrl.executeCommand(cmd);
        return;
      }
      case 'drum-pad': {
        const kind = actionEl.getAttribute('data-drum-hit') || 'snare';
        player.auditionDrumHit(kind, 0.95);
        return;
      }
      case 'select-track': {
        const nextTrackIdx = Number(actionEl.getAttribute('data-track')) || 0;
        if (nextTrackIdx !== studioUi.activeTrackIdx) {
          player.stopDrumPreview();
        }
        studioUi.activeTrackIdx = nextTrackIdx;
        studioUi.beatSelection = null;
        studioUi.selectionStart = null;
        studioUi.selectionEnd = null;
        studioUi.lastPlacedNote = null;
        studioUi.positionAreaRange = null;
        studioUi.phrasePositions = [];
        studioUi.selectedPhrasePosIdx = -1;
        player.setActiveTrack(studioUi.activeTrackIdx);
        clampCursor();
        renderAllStudio();
        return;
      }
      case 'select-bar': {
        const mIdx = Number(actionEl.getAttribute('data-measure')) || 0;
        if (origEvent?.shiftKey) {
          const sA = (studioUi.selectionStart !== null) ? studioUi.selectionStart : studioUi.cursor.measureIdx;
          const sB = mIdx;
          studioUi.selectionStart = sA;
          studioUi.selectionEnd = sB;
          const tr = studioUi.song.tracks[studioUi.activeTrackIdx];
          const lo = Math.min(sA, sB);
          const hi = Math.max(sA, sB);
          const endBeats = Math.max(1, tr?.measures?.[hi]?.beats?.length || 1);
          studioUi.beatSelection = {
            trackIdx: studioUi.activeTrackIdx,
            anchor: { measureIdx: lo, beatIdx: 0 },
            focus: { measureIdx: hi, beatIdx: endBeats - 1 },
            fullMeasures: true
          };
        } else {
          studioUi.beatSelection = null;
          studioUi.selectionStart = null;
          studioUi.selectionEnd = null;
          studioUi.cursor.measureIdx = mIdx;
          studioUi.cursor.beatIdx = 0;
          clampCursor();
          retargetOrStopDrumPreviewForCursor(studioUi.activeTrackIdx);
          player.seekTo(mIdx, 0);
        }
        renderAllStudio();
        return;
      }
      case 'matrix-cell': {
        const tIdx = Number(actionEl.getAttribute('data-track')) || 0;
        const mIdx = Number(actionEl.getAttribute('data-measure')) || 0;
        const prevTrackIdx = studioUi.activeTrackIdx;
        if (studioUi.activeTrackIdx !== tIdx) {
          studioUi.beatSelection = null;
          studioUi.lastPlacedNote = null;
          studioUi.positionAreaRange = null;
          studioUi.phrasePositions = [];
          studioUi.selectedPhrasePosIdx = -1;
        }
        studioUi.activeTrackIdx = tIdx;
        player.setActiveTrack(tIdx);
        if (origEvent?.shiftKey) {
          retargetOrStopDrumPreviewForCursor(prevTrackIdx);
          const sA = (studioUi.selectionStart !== null) ? studioUi.selectionStart : studioUi.cursor.measureIdx;
          const sB = mIdx;
          studioUi.selectionStart = sA;
          studioUi.selectionEnd = sB;
          const tr = studioUi.song.tracks[tIdx];
          const lo = Math.min(sA, sB);
          const hi = Math.max(sA, sB);
          const endBeats = Math.max(1, tr?.measures?.[hi]?.beats?.length || 1);
          studioUi.beatSelection = {
            trackIdx: tIdx,
            anchor: { measureIdx: lo, beatIdx: 0 },
            focus: { measureIdx: hi, beatIdx: endBeats - 1 },
            fullMeasures: true
          };
        } else {
          studioUi.beatSelection = null;
          studioUi.selectionStart = null;
          studioUi.selectionEnd = null;
          studioUi.cursor.measureIdx = mIdx;
          studioUi.cursor.beatIdx = 0;
          player.seekTo(mIdx, 0);
        }
        clampCursor();
        retargetOrStopDrumPreviewForCursor(prevTrackIdx);
        renderAllStudio();
        return;
      }
      case 'toggle-solo': {
        const tIdx = Number(actionEl.getAttribute('data-track')) || 0;
        const tr = studioUi.song.tracks[tIdx];
        if (tr) {
          tr.solo = !tr.solo;
          reloadPlayerFromSong(true);
          renderAllStudio();
        }
        return;
      }
      case 'toggle-mute': {
        const tIdx = Number(actionEl.getAttribute('data-track')) || 0;
        const tr = studioUi.song.tracks[tIdx];
        if (tr) {
          tr.muted = !tr.muted;
          reloadPlayerFromSong(true);
          renderAllStudio();
        }
        return;
      }
      case 'toggle-track-visible': {
        const tIdx = Number(actionEl.getAttribute('data-track')) || 0;
        const tr = studioUi.song.tracks[tIdx];
        if (tr) {
          tr.visible = (tr.visible === false);
          renderAllStudio();
        }
        return;
      }
      case 'add-track': {
        const role = actionEl.getAttribute('data-role') || 'guitar2';
        pushUndoSnapshot();
        const added = addTrack(studioUi.song, role);
        if (added >= 0) {
          studioUi.activeTrackIdx = added;
          reloadPlayerFromSong();
          renderAllStudio();
        }
        return;
      }
      case 'duplicate-track': {
        pushUndoSnapshot();
        const added = duplicateTrack(studioUi.song, studioUi.activeTrackIdx);
        if (added >= 0) {
          studioUi.activeTrackIdx = added;
          reloadPlayerFromSong();
          renderAllStudio();
        }
        return;
      }
      case 'remove-track': {
        const tIdx = Number(actionEl.getAttribute('data-track')) || 0;
        pushUndoSnapshot();
        if (removeTrack(studioUi.song, tIdx)) {
          if (studioUi.activeTrackIdx >= studioUi.song.tracks.length) {
            studioUi.activeTrackIdx = studioUi.song.tracks.length - 1;
          }
          reloadPlayerFromSong();
          renderAllStudio();
        }
        return;
      }
      case 'add-measure': {
        pushUndoSnapshot();
        const inserted = addMeasure(studioUi.song, studioUi.cursor.measureIdx, Number.isInteger(studioUi.activeDuration) ? studioUi.activeDuration : null);
        if (inserted >= 0) {
          studioUi.cursor.measureIdx = inserted;
          studioUi.cursor.beatIdx = 0;
          studioUi.lastClickedTabCellKey = '';
          reloadPlayerFromSong();
          renderAllStudio();
        }
        return;
      }
      case 'append-and-focus-measure': {
        if (studioUi.workMode === 'listen') return;
        pushUndoSnapshot();
        const lastM = Math.max(0, getMasterMeasureCount(studioUi.song) - 1);
        const stickyDur = Number.isInteger(studioUi.activeDuration) ? studioUi.activeDuration : null;
        const inserted = addMeasure(studioUi.song, lastM, stickyDur);
        if (inserted >= 0) {
          studioUi.cursor.measureIdx = inserted;
          studioUi.cursor.beatIdx = 0;
          const svg = actionEl.closest('svg');
          const nStrings = Number(actionEl.getAttribute('data-nstrings')) || 0;
          const tabTop = Number(actionEl.getAttribute('data-tab-top'));
          const tabGap = Number(actionEl.getAttribute('data-tab-gap')) || 16;
          if (svg && nStrings > 0 && Number.isFinite(tabTop) && origEvent && typeof svg.getScreenCTM === 'function') {
            const ctm = svg.getScreenCTM();
            if (ctm && ctm.d !== 0) {
              const svgY = (origEvent.clientY - ctm.f) / ctm.d;
              const row = Math.round((svgY - tabTop) / tabGap);
              if (row >= 0 && row < nStrings) studioUi.cursor.stringIdx = nStrings - 1 - row;
            }
          }
          studioUi.lastClickedTabCellKey = '';
          clampCursor();
          reloadPlayerFromSong();
          player.seekTo(inserted, 0);
          showToast(`Dodano takt ${inserted + 1}`);
          renderAllStudio();
        }
        return;
      }
      case 'remove-measure': {
        pushUndoSnapshot();
        if (removeMeasure(studioUi.song, studioUi.cursor.measureIdx)) {
          studioUi.lastClickedTabCellKey = '';
          clampCursor();
          reloadPlayerFromSong();
          renderAllStudio();
        }
        return;
      }
      case 'toggle-tb-menu': {
        const menu = actionEl.getAttribute('data-menu') || null;
        studioUi.toolbarMenu = (studioUi.toolbarMenu === menu) ? null : menu;
        renderAllStudio();
        return;
      }
      case 'clear-current-scope': {
        if (studioUi.workMode === 'listen') return;
        const tr = studioUi.song.tracks?.[studioUi.activeTrackIdx];
        if (!tr) return;
        const sel = normalizeBeatSelection(studioUi.song, studioUi);
        const isDrumTr = tr.instrumentType === 'drums' || Boolean(tr.isPercussion);
        pushUndoSnapshot();
        if (!isDrumTr && sel && sel.beatCount > 1) {
          const cnt = deleteSelectionNotes(studioUi.song, studioUi.activeTrackIdx, sel);
          showToast(`Wyczyszczono ${cnt} zaznaczonych uderzeń (Ctrl+Z aby cofnąć)`);
        } else if (isDrumTr) {
          resetMeasureDrumGrid(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx);
          showToast(`Wyczyszczono takt perkusji T.${studioUi.cursor.measureIdx + 1}`);
        } else {
          clearMeasureAt(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx);
          studioUi.cursor.beatIdx = 0;
          showToast(`Wyczyszczono takt T.${studioUi.cursor.measureIdx + 1} (Ctrl+Z aby cofnąć)`);
        }
        studioUi.lastClickedTabCellKey = '';
        studioUi.toolbarMenu = null;
        reloadPlayerFromSong(true);
        renderAllStudio();
        return;
      }
      case 'clear-active-track': {
        if (studioUi.workMode === 'listen') return;
        const tr = studioUi.song.tracks?.[studioUi.activeTrackIdx];
        if (!tr) return;
        const isDrumTr = tr.instrumentType === 'drums' || Boolean(tr.isPercussion);
        pushUndoSnapshot();
        tr.measures = (tr.measures || []).map(m =>
          createEmptyMeasure(m.numerator || 4, m.denominator || 4, isDrumTr ? (m.drumBlockId || 'rock_8th') : '', isDrumTr)
        );
        studioUi.cursor.measureIdx = 0;
        studioUi.cursor.beatIdx = 0;
        studioUi.beatSelection = null;
        studioUi.selectionStart = null;
        studioUi.selectionEnd = null;
        studioUi.lastClickedTabCellKey = '';
        studioUi.toolbarMenu = null;
        reloadPlayerFromSong();
        showToast(`Wyczyszczono ścieżkę „${tr.name}” (Ctrl+Z aby cofnąć)`);
        renderAllStudio();
        return;
      }
      case 'clear-whole-song': {
        if (studioUi.workMode === 'listen') return;
        player.stopDrumPreview();
        player.stop();
        pushUndoSnapshot();
        studioUi.proBackup = null;
        (studioUi.song.tracks || []).forEach(tr => {
          const isDrumTr = tr.instrumentType === 'drums' || Boolean(tr.isPercussion);
          const firstM = tr.measures?.[0];
          tr.measures = [createEmptyMeasure(firstM?.numerator || 4, firstM?.denominator || 4, isDrumTr ? 'rock_8th' : '', isDrumTr)];
        });
        studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
        studioUi.loopStart = 0;
        studioUi.loopEnd = 0;
        studioUi.beatSelection = null;
        studioUi.selectionStart = null;
        studioUi.selectionEnd = null;
        studioUi.lastPlacedNote = null;
        studioUi.lastClickedTabCellKey = '';
        studioUi.toolbarMenu = null;
        reloadPlayerFromSong();
        showToast('Wyczyszczono projekt do 1 pustego taktu (Ctrl+Z aby cofnąć)');
        renderAllStudio();
        return;
      }
      case 'set-key-root-pc': {
        const pc = Number(actionEl.getAttribute('data-pc'));
        if (Number.isFinite(pc)) {
          studioUi.song.keyRootPc = ((Math.round(pc) % 12) + 12) % 12;
          studioUi.showScaleHints = true;
          renderAllStudio();
        }
        return;
      }
      default:
        return;
    }
  }

  if (eventType === 'input') {
    if (action === 'lib-search') {
      const caretStart = actionEl.selectionStart ?? actionEl.value.length;
      const caretEnd = actionEl.selectionEnd ?? caretStart;
      studioUi.libraryQuery = String(actionEl.value || '');
      renderAllStudio();
      const searchEl = document.getElementById('studioLibSearchInput');
      if (searchEl) {
        searchEl.focus();
        try { searchEl.setSelectionRange(caretStart, caretEnd); } catch (_) {}
      }
      return;
    }
    if (action === 'speed-slider') {
      const pct = Number(actionEl.value) || 100;
      studioUi.speedPercent = pct;
      player.setSpeedPercent(pct);
      const effBpm = player.getEffectiveBpm();
      const lbl = document.getElementById('studioEffectiveBpmLabel');
      if (lbl) lbl.textContent = pct === 100 ? `${effBpm} BPM` : `${effBpm} BPM (${pct}%)`;
      const popEff = document.getElementById('studioPopoverEffBpm');
      if (popEff) popEff.textContent = `Efektywnie: ${effBpm} BPM (${pct}%)`;
      document.querySelectorAll('.studio-speed-pill').forEach(btn => {
        btn.classList.toggle('active', Number(btn.getAttribute('data-speed')) === pct);
      });
      return;
    }
    if (action === 'track-volume') {
      const tIdx = Number(actionEl.getAttribute('data-track')) || 0;
      const tr = studioUi.song.tracks[tIdx];
      if (tr) tr.volume = Math.max(0, Math.min(1, Number(actionEl.value) / 100));
      return;
    }
    if (action === 'track-pan') {
      const tIdx = Number(actionEl.getAttribute('data-track')) || 0;
      const tr = studioUi.song.tracks[tIdx];
      if (tr) tr.pan = Math.max(-1, Math.min(1, Number(actionEl.value) / 100));
      return;
    }
    if (action === 'master-volume') {
      const vol = Math.max(0, Math.min(1, Number(actionEl.value) / 100));
      studioUi.masterVolume = vol;
      player.setMasterVolume?.(vol);
      const pctEl = document.querySelector('.studio-gp-master-pct');
      if (pctEl) pctEl.textContent = `${Math.round(vol * 100)}%`;
      return;
    }
    if (action === 'studio-detect-mode' || action === 'studio-sensitivity') {
      const modeVal = action === 'studio-detect-mode'
        ? Math.max(1, Math.min(3, Math.round(Number(actionEl.value) || 2)))
        : thresholdsToDetectMode(null, Number(actionEl.value) || 0);
      const mapped = detectModeToThresholds(modeVal);
      studioUi.studioPrefs.detectMode = mapped.mode;
      studioUi.studioPrefs.detectSensitivityOffset = mapped.offset;
      studioUi.studioPrefs.detectSensitivity = mapped.thresholdOn;
      studioUi.studioPrefs.detectHighThresholdOn = mapped.highThresholdOn;
      const valEl = document.getElementById('studioDetectModeVal') || document.getElementById('studioSensitivityVal');
      if (valEl) valEl.textContent = formatDetectModeLabel(mapped.mode);
      micCtrl.syncThresholdToDetector();
      persistPrefsToHost();
      return;
    }
    if (action === 'studio-mindur') {
      const ms = Math.max(20, Math.min(300, Math.round(Number(actionEl.value) || 80)));
      studioUi.studioPrefs.minNoteDurationMs = ms;
      const valEl = document.getElementById('studioMinDurVal');
      if (valEl) valEl.textContent = `${ms} ms`;
      micCtrl.syncThresholdToDetector();
      persistPrefsToHost();
      return;
    }
    if (action === 'inline-prompt-input' && studioUi.inlinePrompt) {
      studioUi.inlinePrompt.value = actionEl.value;
      return;
    }
    if (action === 'cmdk-input' && studioUi.cmdPalette) {
      studioUi.cmdPalette.query = actionEl.value;
      studioUi.cmdPalette.selectedIdx = 0;
      const listEl = document.querySelector('.studio-cmdk-list');
      if (listEl) {
        const items = filterStudioCommands(studioUi.cmdPalette.query);
        listEl.innerHTML = items.length === 0
          ? `<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:12.5px;">Brak pasujących akcji dla „${escapeHtml(studioUi.cmdPalette.query)}”.</div>`
          : items.slice(0, 14).map((cmd, i) => `
              <button type="button" class="studio-cmdk-item ${i === 0 ? 'selected' : ''}" data-action="cmdk-run" data-cmd="${escapeHtml(cmd.id)}">
                <div style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;">
                  <span style="font-weight:700;font-size:12.5px;">${escapeHtml(cmd.label)}</span>
                  <span style="font-size:10.5px;color:var(--text-muted);">${escapeHtml(cmd.category)}</span>
                </div>
                ${cmd.shortcut ? `<kbd class="studio-cmdk-kbd">${escapeHtml(cmd.shortcut)}</kbd>` : ''}
              </button>
            `).join('');
      }
      return;
    }
  }

  if (eventType === 'change') {
    if (action === 'palette-dynamic') {
      inputCtrl.executeCommand('beat:dynamic', Number(actionEl.value) || 6);
      return;
    }
    if (action === 'palette-bend') {
      inputCtrl.executeCommand(`bend:${actionEl.value || 'clear'}`);
      return;
    }
    if (action === 'palette-whammy') {
      inputCtrl.executeCommand(`whammy:${actionEl.value || 'clear'}`);
      return;
    }
    if (action === 'studio-detect-mode' || action === 'studio-sensitivity') {
      renderAllStudio();
      return;
    }
    if (action === 'set-timesig') {
      const parts = String(actionEl.value || '4/4').split('/');
      const num = Number(parts[0]) || 4;
      const den = Number(parts[1]) || 4;
      pushUndoSnapshot();
      setMeasureTimeSignature(studioUi.song, studioUi.cursor.measureIdx, num, den, true);
      studioUi.song.metronomePattern = normalizeMetronomePattern(studioUi.song.metronomePattern, num);
      reloadPlayerFromSong();
      renderAllStudio();
      return;
    }
    if (action === 'drum-seq-preset') {
      const tr = studioUi.song.tracks[studioUi.activeTrackIdx];
      const m = tr?.measures?.[studioUi.cursor.measureIdx];
      if (tr && m) {
        if (studioUi.fretInputMode === 'audition') {
          player.previewDrumBlock({
            blockId: actionEl.value,
            numerator: m.numerator || 4,
            denominator: m.denominator || 4,
            track: tr,
            measureIdx: studioUi.cursor.measureIdx,
            loop: false
          });
          renderAllStudio();
          return;
        }
        pushUndoSnapshot();
        m.drumBlockId = actionEl.value;
        m.customDrumGrid = null;
        reloadPlayerFromSong(true);
        player.refreshDrumPreview();
        renderAllStudio();
      }
      return;
    }
    if (action === 'set-bars-per-row') {
      const val = actionEl.value;
      studioUi.barsPerRow = (val === 'auto') ? 'auto' : (Number(val) || 4);
      renderAllStudio();
      return;
    }
    if (action === 'studio-grid') {
      studioUi.studioPrefs.quantizeGrid = Number(actionEl.value);
      persistPrefsToHost();
      return;
    }
    if (action === 'import-sf2-file') {
      const file = actionEl.files?.[0];
      if (!file) return;
      file.arrayBuffer().then(buf => {
        try {
          const st = soundFontSynth.loadFromArrayBuffer(buf, file.name);
          studioUi.studioPrefs.soundMode = 'sf2';
          player.setSoundFontEnabled(true);
          persistPrefsToHost();
          showToast(`Załadowano SoundFont2: ${st.name} (${st.presetCount} brzmień)`);
          renderAllStudio();
        } catch (err) {
          showToast(err?.message || 'Błąd odczytu pliku .sf2');
        }
      });
      return;
    }
    if (action === 'load-project') {
      const val = String(actionEl.value || '');
      if (val.startsWith('saved:')) {
        const targetId = val.slice(6);
        const found = (getHost()?.getLibraryItems?.('studio') || []).find(it => it.id === targetId);
        if (found) {
          applyLoadedStudioItem(found, { savedId: found.id });
          showToast(`Wczytano „${studioUi.song.title}”`);
          renderAllStudio();
        }
        return;
      }
      const demoKey = val.startsWith('demo:') ? val.slice(5) : (val || 'rock_riff_em');
      player.stop();
      pushUndoSnapshot();
      studioUi.savedProjectId = null;
      studioUi.proBackup = null;
      studioUi.selPosAnalysis = null;
      studioUi.savedPositionAreaRange = null;
      studioUi.demoId = demoKey;
      studioUi.song = createDemoSong(demoKey);
      studioUi.activeTrackIdx = 0;
      studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
      studioUi.beatSelection = null;
      studioUi.selectionStart = null;
      studioUi.selectionEnd = null;
      studioUi.lastPlacedNote = null;
      studioUi.positionAreaRange = null;
      studioUi.phrasePositions = [];
      studioUi.selectedPhrasePosIdx = -1;
      if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
      studioUi.loopEnd = Math.min(3, Math.max(0, getMasterMeasureCount(studioUi.song) - 1));
      reloadPlayerFromSong();
      renderAllStudio();
      return;
    }
    if (action === 'load-demo') {
      player.stop();
      pushUndoSnapshot();
      studioUi.savedProjectId = null;
      studioUi.proBackup = null;
      studioUi.selPosAnalysis = null;
      studioUi.savedPositionAreaRange = null;
      studioUi.demoId = actionEl.value;
      studioUi.song = createDemoSong(studioUi.demoId);
      studioUi.activeTrackIdx = 0;
      studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
      studioUi.beatSelection = null;
      studioUi.selectionStart = null;
      studioUi.selectionEnd = null;
      studioUi.lastPlacedNote = null;
      studioUi.positionAreaRange = null;
      studioUi.phrasePositions = [];
      studioUi.selectedPhrasePosIdx = -1;
      if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
      studioUi.loopEnd = Math.min(3, Math.max(0, getMasterMeasureCount(studioUi.song) - 1));
      reloadPlayerFromSong();
      renderAllStudio();
      return;
    }
    if (action === 'drum-block') {
      const tIdx = Number(actionEl.getAttribute('data-track')) || 0;
      const mIdx = Number(actionEl.getAttribute('data-measure')) || 0;
      pushUndoSnapshot();
      setDrumBlockForMeasure(studioUi.song, tIdx, mIdx, actionEl.value);
      reloadPlayerFromSong(true);
      player.refreshDrumPreview();
      renderAllStudio();
      return;
    }
    if (action === 'import-json-file') {
      const files = actionEl.files;
      if (!files || files.length === 0) return;
      importStudioFiles(files).catch(err => {
        showToast(err?.message || 'Błąd wczytywania plików do biblioteki');
      }).finally(() => {
        actionEl.value = '';
      });
      return;
    }
    // Akcje prawego inspektora
    const track = studioUi.song.tracks[studioUi.activeTrackIdx];
    if (action === 'insp-track-name' && track) {
      pushUndoSnapshot();
      track.name = actionEl.value || 'Ścieżka';
      renderAllStudio();
      return;
    }
    if (action === 'insp-track-tone' && track) {
      track.tonePreset = actionEl.value;
      reloadPlayerFromSong();
      renderAllStudio();
      return;
    }
    if (action === 'insp-track-tuning' && track) {
      pushUndoSnapshot();
      setTrackTuning(track, actionEl.value);
      reloadPlayerFromSong();
      renderAllStudio();
      return;
    }
    if (action === 'insp-track-capo' && track) {
      pushUndoSnapshot();
      track.capo = Math.max(0, Math.min(12, Number(actionEl.value) || 0));
      reloadPlayerFromSong();
      renderAllStudio();
      return;
    }
    if (action === 'insp-drum-block' && track) {
      pushUndoSnapshot();
      setDrumBlockForMeasure(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx, actionEl.value);
      reloadPlayerFromSong(true);
      player.refreshDrumPreview();
      renderAllStudio();
      return;
    }
    if (action === 'insp-drum-autofill' && track) {
      pushUndoSnapshot();
      track.drumAutoFill = Number(actionEl.value) || 0;
      reloadPlayerFromSong(true);
      player.refreshDrumPreview();
      renderAllStudio();
      return;
    }
    if (action === 'insp-drum-crash1' && track) {
      pushUndoSnapshot();
      track.drumCrashOnOne = Boolean(actionEl.checked);
      reloadPlayerFromSong(true);
      player.refreshDrumPreview();
      renderAllStudio();
      return;
    }
    if (action === 'insp-song-title') {
      studioUi.song.title = actionEl.value || 'Bez tytułu';
      renderAllStudio();
      return;
    }
    if (action === 'insp-song-artist') {
      studioUi.song.artist = actionEl.value || '';
      return;
    }
    if (action === 'insp-song-bpm' || action === 'toolbar-song-bpm') {
      studioUi.song.tempoBpm = Math.max(30, Math.min(280, Math.round(Number(actionEl.value) || 120)));
      reloadPlayerFromSong();
      renderAllStudio();
      return;
    }
    if (action === 'insp-key-root') {
      studioUi.song.keyRootPc = Number(actionEl.value) || 0;
      studioUi.showScaleHints = true;
      renderAllStudio();
      return;
    }
    if (action === 'insp-key-scale') {
      studioUi.song.keyScaleId = actionEl.value || 'natural_minor';
      studioUi.showScaleHints = true;
      renderAllStudio();
      return;
    }
    if (action === 'set-octave-anchor') {
      const parsed = Number(actionEl.value);
      studioUi.studioPrefs.octaveAnchorPc = Number.isInteger(parsed) ? (((parsed % 12) + 12) % 12) : null;
      persistPrefsToHost();
      updateLiveFretboard();
      renderAllStudio();
      return;
    }
  }
}

let hoverTipEl = null;
let hoverTipTarget = null;
let resizeBound = false;
let resizeTimer = null;
let tabDragSel = null;
let fbPhraseDrag = null;
let suppressNextBeatClick = false;
let suppressNextFretClick = false;

function applySelectedPhraseTarget(targetPos, kindHint = null) {
  if (!targetPos) return false;
  const posObj = targetPos.pos || targetPos;
  const kind = kindHint || targetPos.kind || (Number(posObj.octaveShift) ? 'octave' : 'same');
  pushUndoSnapshot();
  const applied = applyPhrasePosition(studioUi.song, studioUi.activeTrackIdx, posObj);
  if (applied > 0) {
    studioUi.positionAreaRange = (posObj.maxFret > 0 || posObj.minFret > 0)
      ? { minFret: posObj.minFret, maxFret: posObj.maxFret, label: posObj.label }
      : null;
    studioUi.savedPositionAreaRange = studioUi.positionAreaRange ? { ...studioUi.positionAreaRange } : null;
    reloadPlayerFromSong(true);
    showToast(kind === 'octave'
      ? `Przeniesiono frazę: ${posObj.label}`
      : `Zmieniono pozycję frazy na ${posObj.shortRange}`);
    renderAllStudio();
    return true;
  }
  showToast('Nie można zastosować tej pozycji (kolizja lub zakres strun).');
  return false;
}

function mapClientPointToFretboardCoords(svgEl, clientX, clientY) {
  if (!svgEl || typeof svgEl.getBoundingClientRect !== 'function') return null;
  const rect = svgEl.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const vbW = Number(svgEl.getAttribute('data-vb-w')) || 1240;
  const vbH = Number(svgEl.getAttribute('data-vb-h')) || 177;
  const nutX = Number(svgEl.getAttribute('data-nut-x')) || 56;
  const fretW = Number(svgEl.getAttribute('data-fret-w')) || 48.5;
  const fretCount = Math.max(12, Math.min(24, Number(svgEl.getAttribute('data-fret-count')) || 24));
  const topPad = Number(svgEl.getAttribute('data-top-pad')) || 18;
  const stringGap = Number(svgEl.getAttribute('data-string-gap')) || 27;
  const nStrings = Math.max(4, Math.min(8, Number(svgEl.getAttribute('data-n-strings')) || 6));

  const svgX = ((clientX - rect.left) / rect.width) * vbW;
  const svgY = ((clientY - rect.top) / rect.height) * vbH;
  const rawFret = svgX < nutX ? 0 : ((svgX - nutX) / fretW + 0.5);
  const rawString = (nStrings - 1) - (svgY - topPad) / stringGap;
  return {
    fretFloat: Math.max(0, Math.min(fretCount, rawFret)),
    stringFloat: Math.max(0, Math.min(nStrings - 1, rawString)),
    fret: Math.max(0, Math.min(fretCount, svgX < nutX ? 0 : Math.ceil((svgX - nutX) / fretW))),
    string: Math.max(0, Math.min(nStrings - 1, Math.round(rawString))),
    inside: clientX >= rect.left - 18 && clientX <= rect.right + 18 && clientY >= rect.top - 22 && clientY <= rect.bottom + 22
  };
}

function refreshSvgBeatSelectionLive() {
  const svg = document.getElementById('studioTabSvg');
  if (!svg) return;
  const norm = normalizeBeatSelection(studioUi.song, studioUi);
  svg.querySelectorAll('.studio-beat-sel-bg').forEach(rect => {
    const tIdx = Number(rect.getAttribute('data-track'));
    const mIdx = Number(rect.getAttribute('data-measure'));
    const bIdx = Number(rect.getAttribute('data-beat'));
    const active = Boolean(norm && tIdx === norm.trackIdx && isBeatInSelection(norm, mIdx, bIdx));
    rect.setAttribute('opacity', active ? '1' : '0');
  });
}

function ensureHoverTipEl() {
  if (typeof document === 'undefined') return null;
  if (!hoverTipEl || !hoverTipEl.isConnected) {
    hoverTipEl = document.getElementById('studioHoverTip');
    if (!hoverTipEl) {
      hoverTipEl = document.createElement('div');
      hoverTipEl.id = 'studioHoverTip';
      hoverTipEl.className = 'studio-hover-tip';
      document.body.appendChild(hoverTipEl);
    }
  }
  return hoverTipEl;
}

function hideHoverTip() {
  hoverTipTarget = null;
  if (hoverTipEl) hoverTipEl.classList.remove('show');
}

function showHoverTipFor(targetEl) {
  if (!targetEl || typeof window === 'undefined') return;
  const tipEl = ensureHoverTipEl();
  if (!tipEl) return;
  const name = targetEl.getAttribute('data-tip-name') || '';
  const kbd = targetEl.getAttribute('data-tip-kbd') || '';
  const desc = targetEl.getAttribute('data-tip-desc') || '';
  if (!name && !desc) return;

  hoverTipTarget = targetEl;
  tipEl.innerHTML = `<div class="studio-tip-head">
    <span class="studio-tip-name">${escapeHtml(name)}</span>
    ${kbd ? `<kbd class="studio-tip-kbd">${escapeHtml(kbd)}</kbd>` : ''}
  </div>${desc ? `<div class="studio-tip-desc">${escapeHtml(desc)}</div>` : ''}`;
  tipEl.style.left = '0px';
  tipEl.style.top = '0px';
  tipEl.classList.add('show');

  const bodyZoom = Math.max(0.5, parseFloat(document.body?.style?.zoom) || 1);
  const rect = targetEl.getBoundingClientRect();
  const tipRect = tipEl.getBoundingClientRect();
  const tipW = tipRect.width || 220;
  const tipH = tipRect.height || 64;
  const pad = 10;
  const rightRail = targetEl.closest('.right-inspector');

  let left = rect.left + (rect.width - tipW) / 2;
  let top = rect.top - tipH - 8;

  if (rightRail) {
    const railRect = rightRail.getBoundingClientRect();
    const prefLeft = railRect.left - tipW - 10;
    if (prefLeft >= pad) {
      left = prefLeft;
      top = rect.top + (rect.height - tipH) / 2;
    } else {
      left = Math.max(pad, railRect.left - tipW * 0.65);
      top = rect.top - tipH - 8;
    }
  } else if (top < pad) {
    top = rect.bottom + 8;
  }

  left = Math.max(pad, Math.min(window.innerWidth - tipW - pad, left));
  top = Math.max(pad, Math.min(window.innerHeight - tipH - pad, top));
  let cssLeft = left / bodyZoom;
  let cssTop = top / bodyZoom;
  tipEl.style.left = `${Math.round(cssLeft)}px`;
  tipEl.style.top = `${Math.round(cssTop)}px`;

  // Samoweryfikacja końcowa w przestrzeni ekranu (eliminuje wyjście poza viewport przy dowolnym zoom/DPI)
  const actual = tipEl.getBoundingClientRect();
  if (actual.right > window.innerWidth - pad) {
    cssLeft -= (actual.right - (window.innerWidth - pad)) / bodyZoom;
  }
  if (actual.left < pad) {
    cssLeft += (pad - actual.left) / bodyZoom;
  }
  if (actual.bottom > window.innerHeight - pad) {
    cssTop -= (actual.bottom - (window.innerHeight - pad)) / bodyZoom;
  }
  if (actual.top < pad) {
    cssTop += (pad - actual.top) / bodyZoom;
  }
  tipEl.style.left = `${Math.round(cssLeft)}px`;
  tipEl.style.top = `${Math.round(cssTop)}px`;
}

let draggedLibraryProjectId = null;

function clearLibraryDragIndicators(rootEl) {
  if (!rootEl) return;
  rootEl.querySelectorAll('.studio-lib-card.dragging').forEach(node => node.classList.remove('dragging'));
  rootEl.querySelectorAll('[data-lib-drop-kind].drag-over').forEach(node => node.classList.remove('drag-over'));
  const panel = rootEl.querySelector('#studioLibraryPanel');
  if (panel) panel.classList.remove('file-drag-over');
}

function bindContainerDelegates(el) {
  if (!el || boundContainers.has(el)) return;
  boundContainers.add(el);
  const isStudioActive = () => {
    const hs = getHost()?.getState?.();
    return !hs || hs.mainView === 'studio';
  };
  el.addEventListener('click', e => {
    if (!isStudioActive()) return;
    hideHoverTip();
    handleStageAction(e.target, 'click', e);
  });
  el.addEventListener('keydown', e => {
    if (!isStudioActive()) return;
    const bpmInp = e.target?.closest?.('[data-action="toolbar-song-bpm"]');
    if (bpmInp) {
      if (e.key === 'Enter') {
        e.preventDefault();
        studioUi.song.tempoBpm = Math.max(30, Math.min(280, Math.round(Number(bpmInp.value) || 120)));
        reloadPlayerFromSong();
        renderAllStudio();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        studioUi.toolbarMenu = null;
        renderAllStudio();
      }
      return;
    }
    const renameInp = e.target?.closest?.('[data-action="lib-rename-folder-input"]');
    if (!renameInp) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      commitLibraryFolderRename(renameInp.getAttribute('data-old-folder') || '', renameInp.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      studioUi.libraryRenamingFolder = null;
      renderAllStudio();
    }
  });
  el.addEventListener('dragstart', e => {
    if (!isStudioActive()) return;
    const card = e.target?.closest?.('[data-lib-project-id]');
    if (!card || !e.dataTransfer) return;
    const pId = card.getAttribute('data-lib-project-id') || '';
    if (!pId) return;
    draggedLibraryProjectId = pId;
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('application/x-gitara-studio-item', pId);
      e.dataTransfer.setData('text/plain', pId);
    } catch (_) {}
    card.classList.add('dragging');
  });
  el.addEventListener('dragend', () => {
    draggedLibraryProjectId = null;
    clearLibraryDragIndicators(el);
  });
  el.addEventListener('dragover', e => {
    if (!isStudioActive()) return;
    const hasFiles = e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    const panel = e.target?.closest?.('#studioLibraryPanel');
    if (hasFiles && panel) {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      panel.classList.add('file-drag-over');
      return;
    }
    const dropEl = e.target?.closest?.('[data-lib-drop-kind]');
    if (!dropEl || !draggedLibraryProjectId) return;
    if (dropEl.getAttribute('data-lib-project-id') === draggedLibraryProjectId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    el.querySelectorAll('[data-lib-drop-kind].drag-over').forEach(node => {
      if (node !== dropEl) node.classList.remove('drag-over');
    });
    dropEl.classList.add('drag-over');
  });
  el.addEventListener('dragleave', e => {
    if (!isStudioActive()) return;
    const panel = e.target?.closest?.('#studioLibraryPanel');
    if (panel && e.relatedTarget && !panel.contains(e.relatedTarget)) {
      panel.classList.remove('file-drag-over');
    }
    const dropEl = e.target?.closest?.('[data-lib-drop-kind]');
    if (dropEl && (!e.relatedTarget || !dropEl.contains(e.relatedTarget))) {
      dropEl.classList.remove('drag-over');
    }
  });
  el.addEventListener('drop', e => {
    if (!isStudioActive()) return;
    const hasFiles = Boolean(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0);
    const panel = e.target?.closest?.('#studioLibraryPanel');
    if (hasFiles && panel) {
      e.preventDefault();
      clearLibraryDragIndicators(el);
      importStudioFiles(e.dataTransfer.files).catch(err => {
        showToast(err?.message || 'Błąd importu upuszczonych plików');
      });
      return;
    }
    const dropEl = e.target?.closest?.('[data-lib-drop-kind]');
    if (!dropEl) {
      clearLibraryDragIndicators(el);
      return;
    }
    e.preventDefault();
    const draggedId = draggedLibraryProjectId || e.dataTransfer?.getData('application/x-gitara-studio-item') || '';
    const targetKind = dropEl.getAttribute('data-lib-drop-kind') || '';
    const targetFolder = dropEl.getAttribute('data-folder') || '';
    const targetProjectId = dropEl.getAttribute('data-lib-project-id') || '';
    draggedLibraryProjectId = null;
    clearLibraryDragIndicators(el);
    if (!draggedId || !targetKind) return;
    applyLibraryDropCatalog({ draggedId, targetKind, targetFolder, targetProjectId }).catch(err => {
      showToast(err?.message || 'Nie udało się skatalogować utworu');
    });
  });
  el.addEventListener('dblclick', e => {
    if (!isStudioActive()) return;
    const tile = e.target?.closest?.('.studio-desk-tile');
    if (!tile || e.target?.closest?.('button, input')) return;
    const kind = tile.getAttribute('data-desktop-kind');
    if (kind === 'folder') {
      studioUi.libraryFolder = tile.getAttribute('data-folder') || '__all__';
      studioUi.libraryRenamingFolder = null;
      renderAllStudio();
      return;
    }
    if (kind === 'demo') {
      const btn = tile.querySelector('[data-action="lib-open-demo"]');
      if (btn) btn.click();
      return;
    }
    if (kind === 'project') {
      const btn = tile.querySelector('[data-action="lib-open-project"]');
      if (btn) btn.click();
    }
  });
  el.addEventListener('pointerdown', e => {
    if (!isStudioActive()) return;
    if (e.button !== 0) return;

    // 1. Przeciąganie całej zaznaczonej frazy (inna pozycja lub inna oktawa) bezpośrednio na gryfie
    const phraseHandle = e.target?.closest?.('#studioFretboardSvg [data-fb-drag-phrase="1"]');
    if (phraseHandle && studioUi.workMode !== 'listen') {
      const svgEl = document.getElementById('studioFretboardSvg');
      const targets = buildPhraseDragTargets(studioUi.selPosAnalysis);
      if (svgEl && targets.length > 0) {
        e.preventDefault();
        const startX = e.clientX;
        const startY = e.clientY;
        const dragState = {
          active: true,
          moved: false,
          targets,
          snappedTarget: null
        };
        const mountEl = document.getElementById('studioFretboardMount');

        const onPhraseMove = (mv) => {
          const dist = Math.hypot(mv.clientX - startX, mv.clientY - startY);
          if (!dragState.moved && dist < 5) return;
          if (!dragState.moved) {
            dragState.moved = true;
            fbPhraseDrag = dragState;
            hideHoverTip();
            if (mountEl) mountEl.classList.add('is-dragging-phrase');
          }
          const curSvg = document.getElementById('studioFretboardSvg');
          const pt = mapClientPointToFretboardCoords(curSvg, mv.clientX, mv.clientY);
          const nextSnapped = pt ? pickNearestPhraseDragTarget(dragState.targets, pt.fretFloat, pt.stringFloat) : null;
          if (dragState.snappedTarget !== nextSnapped) {
            dragState.snappedTarget = nextSnapped;
            updateLiveFretboard();
          } else if (dist >= 5 && !curSvg?.querySelector('.studio-fb-drop-zone')) {
            updateLiveFretboard();
          }
        };

        const onPhraseUp = () => {
          window.removeEventListener('pointermove', onPhraseMove);
          window.removeEventListener('pointerup', onPhraseUp);
          window.removeEventListener('pointercancel', onPhraseUp);
          const wasMoved = dragState.moved;
          const targetToApply = dragState.snappedTarget;
          fbPhraseDrag = null;
          const curMount = document.getElementById('studioFretboardMount');
          if (curMount) curMount.classList.remove('is-dragging-phrase');
          if (wasMoved) {
            suppressNextFretClick = true;
            setTimeout(() => { suppressNextFretClick = false; }, 60);
            if (targetToApply && !targetToApply.isCurrent) {
              applySelectedPhraseTarget(targetToApply, targetToApply.kind);
            } else {
              updateLiveFretboard();
            }
          }
        };

        window.addEventListener('pointermove', onPhraseMove);
        window.addEventListener('pointerup', onPhraseUp);
        window.addEventListener('pointercancel', onPhraseUp);
        return;
      }
    }

    // 2. Przeciąganie pojedynczej aktywnej nuty na inny próg lub strunę na gryfie
    const singleHandle = e.target?.closest?.('#studioFretboardSvg [data-fb-drag-single="1"]');
    if (singleHandle && studioUi.workMode !== 'listen') {
      const fromS = Number(singleHandle.getAttribute('data-fb-string'));
      const fromF = Number(singleHandle.getAttribute('data-fb-fret'));
      if (Number.isFinite(fromS) && Number.isFinite(fromF)) {
        e.preventDefault();
        const startX = e.clientX;
        const startY = e.clientY;
        let movedSingle = false;
        let previewPos = null;

        const onSingleMove = (mv) => {
          if (!movedSingle && Math.hypot(mv.clientX - startX, mv.clientY - startY) < 6) return;
          if (!movedSingle) {
            movedSingle = true;
            hideHoverTip();
            const mEl = document.getElementById('studioFretboardMount');
            if (mEl) mEl.classList.add('is-dragging-phrase');
          }
          const curSvg = document.getElementById('studioFretboardSvg');
          const pt = mapClientPointToFretboardCoords(curSvg, mv.clientX, mv.clientY);
          if (!pt || !pt.inside) {
            previewPos = null;
            fbPhraseDrag = null;
            updateLiveFretboard();
            return;
          }
          const toS = pt.string;
          const toF = pt.fret;
          if (!previewPos || previewPos.string !== toS || previewPos.fret !== toF) {
            previewPos = { string: toS, fret: toF };
            const track = studioUi.song.tracks?.[studioUi.activeTrackIdx];
            const gf = getGlobalFretboardSettings();
            if (track && toF <= gf.maxFret) {
              const midi = noteToMidi(track, { string: toS, fret: toF });
              const nStr = (track.openStringMidis?.length || 6) - toS;
              fbPhraseDrag = {
                active: true,
                moved: true,
                targets: [{
                  kind: 'same',
                  targetIdx: 0,
                  isCurrent: (toS === fromS && toF === fromF),
                  minFret: toF,
                  maxFret: toF,
                  minString: toS,
                  maxString: toS,
                  shortBadge: `S${nStr} · Pr. ${toF}`,
                  assignments: [{ newString: toS, newFret: toF, midi }]
                }],
                snappedTarget: null
              };
              fbPhraseDrag.snappedTarget = fbPhraseDrag.targets[0];
              updateLiveFretboard();
            }
          }
        };

        const onSingleUp = () => {
          window.removeEventListener('pointermove', onSingleMove);
          window.removeEventListener('pointerup', onSingleUp);
          window.removeEventListener('pointercancel', onSingleUp);
          fbPhraseDrag = null;
          const mEl = document.getElementById('studioFretboardMount');
          if (mEl) mEl.classList.remove('is-dragging-phrase');
          if (movedSingle) {
            suppressNextFretClick = true;
            setTimeout(() => { suppressNextFretClick = false; }, 60);
            const track = studioUi.song.tracks?.[studioUi.activeTrackIdx];
            if (previewPos && track && (previewPos.string !== fromS || previewPos.fret !== fromF)) {
              const existingNote = getNoteAt(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx, studioUi.cursor.beatIdx, fromS);
              if (existingNote) {
                const gf = getGlobalFretboardSettings();
                const midi = noteToMidi(track, { string: previewPos.string, fret: previewPos.fret });
                const scalePcs = new Set(getScaleHintPitchClasses(studioUi.song.keyRootPc ?? 4, studioUi.song.keyScaleId || 'natural_minor'));
                const blockedByScale = gf.lockUnmarkedNotes && studioUi.showScaleHints !== false && midi !== null && !scalePcs.has(((midi % 12) + 12) % 12);
                if (blockedByScale) {
                  showToast('Zablokowano dźwięki spoza skali (ustawienie globalne gryfu)');
                  updateLiveFretboard();
                  return;
                }
                pushUndoSnapshot();
                const origProps = { ...existingNote };
                deleteNoteAt(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx, studioUi.cursor.beatIdx, fromS);
                setNoteAt(studioUi.song, studioUi.activeTrackIdx, studioUi.cursor.measureIdx, studioUi.cursor.beatIdx, previewPos.string, previewPos.fret, origProps);
                studioUi.cursor.stringIdx = previewPos.string;
                player.auditionFret(track, previewPos.string, previewPos.fret);
                reloadPlayerFromSong(true);
                renderAllStudio();
                return;
              }
            }
            updateLiveFretboard();
          }
        };

        window.addEventListener('pointermove', onSingleMove);
        window.addEventListener('pointerup', onSingleUp);
        window.addEventListener('pointercancel', onSingleUp);
        return;
      }
    }

    if (e.target?.closest?.('button, input, a, select')) return;
    const tile = e.target?.closest?.('.studio-desk-tile[data-desktop-key]');
    const canvas = tile ? tile.closest('#studioDesktopCanvas') : null;
    if (!tile || !canvas) return;
    const desktopKey = tile.getAttribute('data-desktop-key') || '';
    const desktopKind = tile.getAttribute('data-desktop-kind') || '';
    const projId = tile.getAttribute('data-lib-project-id') || '';
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = parseFloat(tile.style.left || '18') || 18;
    const origTop = parseFloat(tile.style.top || '18') || 18;
    let moved = false;
    let hoverDropTarget = null;

    const findDropTargetAtPoint = (cx, cy) => {
      if (desktopKind !== 'project' || !projId) return null;
      const prevVis = tile.style.pointerEvents;
      tile.style.pointerEvents = 'none';
      const hitEl = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(cx, cy) : null;
      tile.style.pointerEvents = prevVis;
      const dropEl = hitEl?.closest?.('[data-lib-drop-kind]');
      if (!dropEl || dropEl === tile) return null;
      if (dropEl.getAttribute('data-lib-project-id') === projId) return null;
      const dFolder = normalizeFolderName(dropEl.getAttribute('data-folder'));
      if (dFolder && dFolder.toLowerCase() === BUILTIN_DEMO_FOLDER.toLowerCase()) return null;
      return dropEl;
    };

    const onMove = (mv) => {
      const dx = mv.clientX - startX;
      const dy = mv.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) {
        moved = true;
        tile.classList.add('is-dragging');
        hideHoverTip();
      }
      const nextLeft = Math.max(8, Math.round(origLeft + dx));
      const nextTop = Math.max(8, Math.round(origTop + dy));
      tile.style.left = `${nextLeft}px`;
      tile.style.top = `${nextTop}px`;

      const candDrop = findDropTargetAtPoint(mv.clientX, mv.clientY);
      if (hoverDropTarget && hoverDropTarget !== candDrop) {
        hoverDropTarget.classList.remove('drag-over');
      }
      hoverDropTarget = candDrop;
      if (hoverDropTarget) hoverDropTarget.classList.add('drag-over');
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!moved) return;
      tile.classList.remove('is-dragging');
      if (hoverDropTarget) hoverDropTarget.classList.remove('drag-over');

      if (hoverDropTarget && desktopKind === 'project' && projId) {
        const targetKind = hoverDropTarget.getAttribute('data-lib-drop-kind') || '';
        const targetFolder = hoverDropTarget.getAttribute('data-folder') || '';
        const targetProjectId = hoverDropTarget.getAttribute('data-lib-project-id') || '';
        applyLibraryDropCatalog({ draggedId: projId, targetKind, targetFolder, targetProjectId }).catch(err => {
          showToast(err?.message || 'Nie udało się przenieść utworu');
        });
        return;
      }

      const rawL = parseFloat(tile.style.left || String(origLeft)) || origLeft;
      const rawT = parseFloat(tile.style.top || String(origTop)) || origTop;
      const snappedX = Math.max(8, Math.round((rawL - 18) / 16) * 16 + 18);
      const snappedY = Math.max(8, Math.round((rawT - 18) / 16) * 16 + 18);
      studioUi.desktopPositions = { ...(studioUi.desktopPositions || {}), [desktopKey]: { x: snappedX, y: snappedY } };
      persistDesktopPositions(studioUi.desktopPositions);
      tile.style.left = `${snappedX}px`;
      tile.style.top = `${snappedY}px`;
      suppressNextBeatClick = true;
      setTimeout(() => { suppressNextBeatClick = false; }, 30);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });
  el.addEventListener('mousedown', e => {
    if (!isStudioActive()) return;
    hideHoverTip();
    if (e.button !== 0) return;
    const hit = e.target?.closest?.('.studio-beat-hit');
    if (!hit) return;
    e.preventDefault();
    const hitTrackAttr = hit.getAttribute('data-track');
    const tIdx = hitTrackAttr !== null ? (Number(hitTrackAttr) || 0) : studioUi.activeTrackIdx;
    const mIdx = Number(hit.getAttribute('data-measure')) || 0;
    const bIdx = Number(hit.getAttribute('data-beat')) || 0;
    if (e.shiftKey) {
      const prevNorm = normalizeBeatSelection(studioUi.song, studioUi);
      const anchor = (prevNorm && prevNorm.trackIdx === tIdx)
        ? (studioUi.beatSelection?.anchor || prevNorm.start)
        : (studioUi.activeTrackIdx === tIdx ? { measureIdx: studioUi.cursor.measureIdx, beatIdx: studioUi.cursor.beatIdx } : { measureIdx: mIdx, beatIdx: bIdx });
      const hitTrack = studioUi.song.tracks?.[tIdx];
      const isDrumHit = Boolean(hitTrack && (hitTrack.instrumentType === 'drums' || hitTrack.isPercussion));
      studioUi.activeTrackIdx = tIdx;
      studioUi.beatSelection = {
        trackIdx: tIdx,
        anchor,
        focus: { measureIdx: mIdx, beatIdx: bIdx },
        fullMeasures: isDrumHit
      };
      const norm = normalizeBeatSelection(studioUi.song, studioUi);
      if (norm) {
        studioUi.selectionStart = norm.startMeasure;
        studioUi.selectionEnd = norm.endMeasure;
      }
      studioUi.cursor.measureIdx = mIdx;
      studioUi.cursor.beatIdx = bIdx;
      suppressNextBeatClick = true;
      setTimeout(() => { suppressNextBeatClick = false; }, 30);
      player.setActiveTrack(tIdx);
      clampCursor();
      renderAllStudio();
      return;
    }
    if (studioUi.workMode === 'listen') return;
    tabDragSel = {
      active: true,
      moved: false,
      trackIdx: tIdx,
      anchor: { measureIdx: mIdx, beatIdx: bIdx },
      focus: { measureIdx: mIdx, beatIdx: bIdx }
    };
  });
  el.addEventListener('input', e => {
    if (!isStudioActive()) return;
    handleStageAction(e.target, 'input', e);
  });
  el.addEventListener('change', e => {
    if (!isStudioActive()) return;
    handleStageAction(e.target, 'change', e);
  });
  el.addEventListener('mouseover', e => {
    if (!isStudioActive()) return;
    const posTarget = e.target?.closest?.('[data-pos-min][data-pos-max]');
    if (posTarget) {
      const pMin = Number(posTarget.getAttribute('data-pos-min'));
      const pMax = Number(posTarget.getAttribute('data-pos-max'));
      if (Number.isFinite(pMin) && Number.isFinite(pMax) && (pMax > 0 || pMin > 0)) {
        studioUi.positionAreaRange = { minFret: pMin, maxFret: pMax, label: posTarget.getAttribute('data-tip-name') || '' };
        updateLiveFretboard();
      }
    }
    const tipTarget = e.target?.closest?.('[data-tip-name]');
    if (!tipTarget) {
      if (hoverTipTarget) hideHoverTip();
      return;
    }
    if (tipTarget !== hoverTipTarget) showHoverTipFor(tipTarget);
  });
  el.addEventListener('mouseout', e => {
    if (!isStudioActive()) return;
    const posTarget = e.target?.closest?.('[data-pos-min][data-pos-max]');
    if (posTarget) {
      const relatedPos = e.relatedTarget?.closest?.('[data-pos-min][data-pos-max]');
      if (!relatedPos) {
        studioUi.positionAreaRange = studioUi.savedPositionAreaRange ? { ...studioUi.savedPositionAreaRange } : null;
        updateLiveFretboard();
      }
    }
    if (!hoverTipTarget) return;
    const related = e.relatedTarget?.closest?.('[data-tip-name]');
    if (related !== hoverTipTarget) hideHoverTip();
  });
  el.addEventListener('focusin', e => {
    if (!isStudioActive()) return;
    const tipTarget = e.target?.closest?.('[data-tip-name]');
    if (tipTarget) showHoverTipFor(tipTarget);
  });
  el.addEventListener('focusout', () => hideHoverTip());
  el.addEventListener('scroll', () => hideHoverTip(), { passive: true });
}

function ensureResizeBinding() {
  if (resizeBound || typeof window === 'undefined') return;
  resizeBound = true;
  window.addEventListener('resize', () => {
    hideHoverTip();
    if (!studioUi.lastStageEl || !studioUi.lastStageEl.isConnected) return;
    if (window.__gitaraStudioHost?.getState?.()?.mainView !== 'studio') return;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderAllStudio(), 120);
  });
  window.addEventListener('mousemove', e => {
    if (!tabDragSel?.active || typeof document === 'undefined') return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const hit = el?.closest?.('.studio-beat-hit');
    if (!hit) return;
    const hitTrackAttr = hit.getAttribute('data-track');
    const tIdx = hitTrackAttr !== null ? (Number(hitTrackAttr) || 0) : tabDragSel.trackIdx;
    if (tIdx !== tabDragSel.trackIdx) return;
    const mIdx = Number(hit.getAttribute('data-measure')) || 0;
    const bIdx = Number(hit.getAttribute('data-beat')) || 0;
    if (mIdx !== tabDragSel.focus.measureIdx || bIdx !== tabDragSel.focus.beatIdx) {
      tabDragSel.moved = true;
      tabDragSel.focus = { measureIdx: mIdx, beatIdx: bIdx };
      const dragTr = studioUi.song.tracks?.[tabDragSel.trackIdx];
      const isDrumDrag = Boolean(dragTr && (dragTr.instrumentType === 'drums' || dragTr.isPercussion));
      studioUi.activeTrackIdx = tabDragSel.trackIdx;
      studioUi.beatSelection = {
        trackIdx: tabDragSel.trackIdx,
        anchor: tabDragSel.anchor,
        focus: tabDragSel.focus,
        fullMeasures: isDrumDrag
      };
      const norm = normalizeBeatSelection(studioUi.song, studioUi);
      if (norm) {
        studioUi.selectionStart = norm.startMeasure;
        studioUi.selectionEnd = norm.endMeasure;
      }
      refreshSvgBeatSelectionLive();
    }
  });
  window.addEventListener('mouseup', () => {
    if (!tabDragSel?.active) return;
    const wasMoved = tabDragSel.moved;
    const endFocus = tabDragSel.focus;
    const dragTrack = tabDragSel.trackIdx;
    tabDragSel = null;
    if (wasMoved) {
      studioUi.activeTrackIdx = dragTrack;
      studioUi.cursor.measureIdx = endFocus.measureIdx;
      studioUi.cursor.beatIdx = endFocus.beatIdx;
      suppressNextBeatClick = true;
      setTimeout(() => { suppressNextBeatClick = false; }, 30);
      player.setActiveTrack(dragTrack);
      clampCursor();
      renderAllStudio();
    }
  });
}

function render(stageEl, inspEl) {
  syncPrefsFromHost();
  if (studioUi.studioPrefs?.uiMode !== 'pro' && !studioUi.proBackup) {
    enterSimpleModeProjection();
  }
  player.setSoundFontEnabled(studioUi.studioPrefs.soundMode === 'sf2' && soundFontSynth.isLoaded());
  studioUi.lastStageEl = stageEl;
  studioUi.lastInspEl = inspEl;
  bindContainerDelegates(stageEl);
  bindContainerDelegates(inspEl);
  ensureResizeBinding();
  reloadPlayerFromSong();
  renderAllStudio();
}

function stopPlayback() {
  if (resizeTimer) {
    clearTimeout(resizeTimer);
    resizeTimer = null;
  }
  studioUi.cmdPalette.open = false;
  studioUi.shortcutsModalOpen = false;
  studioUi.inlinePrompt = null;
  hideHoverTip();
  player.stopDrumPreview();
  player.stop();
  micCtrl.setMode('off');
  micCtrl.restoreGlobalConfig();
}

function refreshFromGlobalSettings(opts = {}) {
  if (isRefreshingFromGlobal) return;
  isRefreshingFromGlobal = true;
  try {
    const st = getHost()?.getState?.();
    if (st && Number.isFinite(Number(st.fretboardZoom))) {
      studioUi.studioPrefs.fretboardZoom = getGlobalFretboardSettings().fretboardZoom;
    }
    let tuningSynced = false;
    if (opts?.syncActiveTrackTuning && (st?.mainView === 'studio' || !studioUi.savedProjectId)) {
      const activeTr = studioUi.song?.tracks?.[studioUi.activeTrackIdx];
      const targetTr = (activeTr && (activeTr.instrumentType === 'guitar' || activeTr.instrumentType === 'bass'))
        ? activeTr
        : studioUi.song?.tracks?.find(t => t && (t.instrumentType === 'guitar' || t.instrumentType === 'bass'));
      if (targetTr && syncTrackWithGlobalTuning(targetTr)) {
        clampCursor();
        tuningSynced = true;
        if (st?.mainView === 'studio') {
          reloadPlayerFromSong(true);
        }
      }
    }
    if (!opts?.skipRender && (studioUi.lastStageEl && studioUi.lastStageEl.isConnected) && st?.mainView === 'studio') {
      renderAllStudio();
    } else if (!opts?.skipRender && tuningSynced && studioUi.lastStageEl && studioUi.lastStageEl.isConnected) {
      renderAllStudio();
    }
  } finally {
    isRefreshingFromGlobal = false;
  }
}

function handleKeyDown(e) {
  if (getHost()?.getState?.()?.studioSubtab === 'library') return;
  inputCtrl.handleKeyDown(e);
}

function onMidiNote(midi) {
  inputCtrl.handleMidiNote(midi);
}

function onPitchFrame(payload) {
  micCtrl.onPitchFrame(payload);
}

function onDetectorReady() {
  micCtrl.onDetectorReady();
}

function importSteps(steps, opts = {}) {
  const num = Math.max(1, Math.min(16, Number(opts.numerator) || 4));
  const den = [1, 2, 4, 8, 16].includes(Number(opts.denominator)) ? Number(opts.denominator) : 4;
  const measures = buildMeasuresFromSteps(steps, {
    numerator: num,
    denominator: den,
    defaultDuration: opts.defaultDuration ?? 1,
    sectionMarker: opts.sectionMarker || opts.title || ''
  });
  pushUndoSnapshot();
  studioUi.proBackup = null;
  studioUi.selPosAnalysis = null;
  studioUi.savedPositionAreaRange = null;
  if (opts.replaceSong) {
    studioUi.savedProjectId = null;
    studioUi.song = createEmptySong({
      title: opts.title || 'Importowane ćwiczenie',
      bpm: Number(opts.bpm) || studioUi.song.tempoBpm || 110,
      numerator: num,
      denominator: den,
      measureCount: measures.length
    });
    if (Array.isArray(opts.tuningMidis) && opts.tuningMidis.length >= 4) {
      studioUi.song.tracks[0].openStringMidis = opts.tuningMidis.slice();
      studioUi.song.tracks[0].stringCount = opts.tuningMidis.length;
      if (opts.tuningMidis.length === 4) {
        studioUi.song.tracks[0].instrumentType = 'bass';
        studioUi.song.tracks[0].tuningId = 'bass_standard';
      }
    }
    studioUi.song.tracks[0].measures = measures;
    studioUi.song.tracks[1].measures = measures.map(() => createEmptyMeasure(num, den, 'rock_8th', true));
    studioUi.activeTrackIdx = 0;
  } else {
    const tr = studioUi.song.tracks[studioUi.activeTrackIdx];
    if (tr && tr.instrumentType !== 'drums') {
      if (Array.isArray(opts.tuningMidis) && opts.tuningMidis.length >= 4 && tr.instrumentType !== 'keys') {
        tr.openStringMidis = opts.tuningMidis.slice();
        tr.stringCount = opts.tuningMidis.length;
      }
      tr.measures = measures;
      for (let t = 0; t < studioUi.song.tracks.length; t++) {
        if (t === studioUi.activeTrackIdx) continue;
        const other = studioUi.song.tracks[t];
        while (other.measures.length < measures.length) {
          other.measures.push(createEmptyMeasure(num, den, 'rock_8th', other.instrumentType === 'drums'));
        }
      }
    }
  }
  studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
  studioUi.positionAreaRange = null;
  if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
  micCtrl.refreshPhrasePositions();
  reloadPlayerFromSong();
  if (studioUi.lastStageEl) renderAllStudio();
  showToast(`Zaimportowano ${measures.length} taktów do Studia TAB`);
}

function importChordProgression(chords, opts = {}) {
  const num = Math.max(1, Math.min(16, Number(opts.numerator) || 4));
  const den = [1, 2, 4, 8, 16].includes(Number(opts.denominator)) ? Number(opts.denominator) : 4;
  const steps = [];
  const barSectionMarkers = [];

  (Array.isArray(chords) ? chords : []).forEach((ch, idx) => {
    const notes = [];
    if (Array.isArray(ch.frets)) {
      ch.frets.forEach((f, sIdx) => {
        if (Number.isFinite(f) && f >= 0) {
          notes.push({ string: sIdx, fret: f });
        }
      });
    } else if (Array.isArray(ch.notes)) {
      ch.notes.forEach(n => notes.push(n));
    }
    const sym = ch.symbol || ch.chordSymbol || `Akord ${idx + 1}`;
    const barCount = (ch.bars === 2) ? 2 : 1;
    barSectionMarkers.push(ch.sectionName || '');
    steps.push({
      notes,
      duration: ch.duration ?? -2,
      chordSymbol: sym
    });
    if (barCount === 2) {
      barSectionMarkers.push('');
      steps.push({
        notes: notes.map(n => ({ ...n, tied: true })),
        duration: ch.duration ?? -2,
        chordSymbol: `(${sym})`
      });
    }
  });

  importSteps(steps, {
    title: opts.title || 'Progresja akordów',
    bpm: opts.bpm || 100,
    numerator: num,
    denominator: den,
    defaultDuration: -2,
    tuningMidis: opts.tuningMidis,
    replaceSong: opts.replaceSong !== false
  });

  const chordTrackRef = studioUi.song?.tracks?.[0];
  const hasCompiledBeats = Array.isArray(chords) && chords.some(ch => Array.isArray(ch?.beats) && ch.beats.length > 0);
  if (hasCompiledBeats && chordTrackRef && Array.isArray(chordTrackRef.measures)) {
    const customMeasures = [];
    (Array.isArray(chords) ? chords : []).forEach((ch, idx) => {
      const m = createEmptyMeasure(num, den, '', false);
      if (ch.sectionName) m.sectionMarker = ch.sectionName;
      if (Array.isArray(ch.beats) && ch.beats.length > 0) {
        m.beats = ch.beats.map(b => createBeat({
          duration: b.duration ?? 0,
          dotted: Boolean(b.dotted),
          isRest: Boolean(b.rest || b.isRest),
          chordSymbol: b.chordSymbol || '',
          palmMute: Boolean(b.palmMute),
          letRing: Boolean(b.letRing),
          notes: Array.isArray(b.notes) ? b.notes.map(n => ({
            string: n.string,
            fret: n.fret,
            tied: Boolean(n.tied),
            palmMute: Boolean(n.palmMute || b.palmMute),
            letRing: Boolean(n.letRing || b.letRing)
          })) : []
        }));
      } else {
        const notes = [];
        if (Array.isArray(ch.frets)) {
          ch.frets.forEach((f, sIdx) => {
            if (Number.isFinite(f) && f >= 0) notes.push({ string: sIdx, fret: f });
          });
        }
        m.beats = [createBeat({
          duration: ch.duration ?? -2,
          chordSymbol: ch.symbol || `Akord ${idx + 1}`,
          notes
        })];
      }
      customMeasures.push(m);
    });
    if (customMeasures.length > 0) {
      chordTrackRef.measures = customMeasures;
      studioUi.song.tracks.forEach(tr => {
        if (!tr || tr === chordTrackRef) return;
        const isDrum = tr.instrumentType === 'drums' || tr.isPercussion;
        tr.measures = customMeasures.map(refM => {
          const nm = createEmptyMeasure(num, den, isDrum ? (opts.drumBlockId || 'rock_8th') : '', isDrum);
          if (refM.sectionMarker) nm.sectionMarker = refM.sectionMarker;
          return nm;
        });
      });
    }
  }

  if (studioUi.song) {
    if (Number.isInteger(opts.keyRootPc)) {
      studioUi.song.keyRootPc = ((opts.keyRootPc % 12) + 12) % 12;
    }
    if (opts.keyScaleId) {
      studioUi.song.keyScaleId = opts.keyScaleId;
    }
    const chordTrack = studioUi.song.tracks?.[0];
    if (chordTrack && Array.isArray(chordTrack.measures)) {
      chordTrack.measures.forEach((m, mIdx) => {
        if (barSectionMarkers[mIdx]) m.sectionMarker = barSectionMarkers[mIdx];
      });
    }
    if (opts.drumBlockId) {
      const drumTrack = studioUi.song.tracks.find(t => t && (t.instrumentType === 'drums' || t.isPercussion));
      if (drumTrack && Array.isArray(drumTrack.measures)) {
        drumTrack.measures.forEach(m => { m.drumBlockId = opts.drumBlockId; });
      }
    }
    if (opts.createBassTrack && chordTrack && studioUi.song.tracks.length < MAX_STUDIO_TRACKS) {
      const mCount = Math.max(1, chordTrack.measures.length);
      const bassTrack = createTrackPreset('bass', mCount, num, den);
      const openG = Array.isArray(chordTrack.openStringMidis) && chordTrack.openStringMidis.length >= 4
        ? chordTrack.openStringMidis
        : [40, 45, 50, 55, 59, 64];
      const openB = bassTrack.openStringMidis || [28, 33, 38, 43];
      bassTrack.measures.forEach((bm, mIdx) => {
        const refM = chordTrack.measures[mIdx];
        if (refM?.sectionMarker) bm.sectionMarker = refM.sectionMarker;
        const firstPlayed = refM?.beats?.find(b => b && !b.isRest && Array.isArray(b.notes) && b.notes.length > 0);
        if (firstPlayed) {
          const lowest = firstPlayed.notes.reduce((a, b) => (a.string <= b.string ? a : b));
          let bassMidi = (openG[lowest.string] ?? 40) + (Number(lowest.fret) || 0) - 12;
          while (bassMidi < openB[0]) bassMidi += 12;
          let bestS = 0;
          let bestF = 0;
          let bestScore = 999;
          for (let s = 0; s < openB.length; s++) {
            const f = bassMidi - openB[s];
            if (f >= 0 && f <= 12 && f < bestScore) { bestScore = f; bestS = s; bestF = f; }
          }
          bm.beats = refM.beats.map(b => createBeat({
            duration: b.duration ?? 0,
            dotted: Boolean(b.dotted),
            isRest: Boolean(b.isRest),
            notes: b.isRest ? [] : [{ string: bestS, fret: bestF, tied: Boolean(b.notes?.[0]?.tied) }]
          }));
        }
      });
      studioUi.song.tracks.push(bassTrack);
    }
    if (opts.createLeadTrack && chordTrack && studioUi.song.tracks.length >= 2 && studioUi.song.tracks.length < MAX_STUDIO_TRACKS) {
      chordTrack.name = 'Podkład (Akordy)';
      const mCount = Math.max(1, chordTrack.measures.length);
      const leadTrack = createTrackPreset('guitar2', mCount, num, den);
      leadTrack.name = 'Lead / Melodia';
      leadTrack.tonePreset = 'lead';
      if (Array.isArray(chordTrack.openStringMidis) && chordTrack.openStringMidis.length >= 4) {
        leadTrack.openStringMidis = chordTrack.openStringMidis.slice();
        leadTrack.stringCount = chordTrack.openStringMidis.length;
      }
      leadTrack.measures.forEach((m, mIdx) => {
        const refM = chordTrack.measures[mIdx];
        if (refM?.sectionMarker) m.sectionMarker = refM.sectionMarker;
        if (refM?.beats?.[0]?.chordSymbol && m.beats?.[0]) {
          m.beats[0].chordSymbol = refM.beats[0].chordSymbol;
        }
      });
      studioUi.song.tracks.splice(1, 0, leadTrack);
      studioUi.activeTrackIdx = 0;
      studioUi.scoreAllTracks = false;
      studioUi.showScaleHints = true;
      studioUi.workMode = 'edit';
      studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
      studioUi.proBackup = null;
      if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
      player.setActiveTrack(0);
      reloadPlayerFromSong();
      if (studioUi.lastStageEl && studioUi.lastStageEl.isConnected) renderAllStudio();
      showToast(`Zaimportowano podkład akordowy (${mCount} t.) + ścieżkę Lead / Melodia`);
    } else {
      studioUi.proBackup = null;
      if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
      player.setActiveTrack(0);
      reloadPlayerFromSong();
      if (studioUi.lastStageEl && studioUi.lastStageEl.isConnected) renderAllStudio();
    }
  }
}

function isStudioMeasureEmpty(m) {
  if (!m || !Array.isArray(m.beats) || m.beats.length === 0) return true;
  return m.beats.every(b => !b || b.isRest || !Array.isArray(b.notes) || b.notes.length === 0);
}

function insertStepsIntoCurrentSong(steps, opts = {}) {
  if (!studioUi.song || !Array.isArray(studioUi.song.tracks) || !studioUi.song.tracks.length) {
    importSteps(steps, { ...opts, replaceSong: true });
    return { ok: true, measureIdx: 0, count: 1 };
  }
  const num = Math.max(1, Math.min(16, Number(opts.numerator || studioUi.song.tracks[0]?.measures?.[0]?.timeSignature?.numerator) || 4));
  const den = [1, 2, 4, 8, 16].includes(Number(opts.denominator || studioUi.song.tracks[0]?.measures?.[0]?.timeSignature?.denominator))
    ? Number(opts.denominator || studioUi.song.tracks[0]?.measures?.[0]?.timeSignature?.denominator)
    : 4;
  const newMeasures = buildMeasuresFromSteps(steps, {
    numerator: num,
    denominator: den,
    defaultDuration: opts.defaultDuration ?? 2,
    sectionMarker: opts.sectionMarker || opts.title || ''
  });
  if (!newMeasures.length) return { ok: false, count: 0 };

  let targetTrackIdx = studioUi.activeTrackIdx || 0;
  let tr = studioUi.song.tracks[targetTrackIdx];
  if (!tr || tr.instrumentType === 'drums' || tr.isPercussion || tr.instrumentType === 'keys') {
    const leadIdx = studioUi.song.tracks.findIndex(t => t && /lead/i.test(t.name || '') && t.instrumentType !== 'drums' && t.instrumentType !== 'keys');
    const firstGuitarIdx = studioUi.song.tracks.findIndex(t => t && t.instrumentType !== 'drums' && !t.isPercussion && t.instrumentType !== 'keys');
    targetTrackIdx = leadIdx >= 0 ? leadIdx : (firstGuitarIdx >= 0 ? firstGuitarIdx : -1);
    if (targetTrackIdx < 0) return { ok: false, count: 0 };
    tr = studioUi.song.tracks[targetTrackIdx];
  }

  pushUndoSnapshot();
  studioUi.proBackup = null;
  studioUi.selPosAnalysis = null;
  studioUi.savedPositionAreaRange = null;

  if (!Array.isArray(tr.measures)) tr.measures = [];
  const rawCursor = Math.max(0, Math.min(Math.max(0, tr.measures.length - 1), Number(opts.measureIdx ?? studioUi.cursor?.measureIdx) || 0));
  let insertedAt = rawCursor;

  if (opts.insertMode === 'append' || tr.measures.length === 0) {
    insertedAt = tr.measures.length;
    tr.measures.push(...newMeasures);
  } else if (isStudioMeasureEmpty(tr.measures[rawCursor])) {
    let emptySpan = 0;
    while (rawCursor + emptySpan < tr.measures.length &&
           emptySpan < newMeasures.length &&
           isStudioMeasureEmpty(tr.measures[rawCursor + emptySpan])) {
      emptySpan++;
    }
    tr.measures.splice(rawCursor, emptySpan, ...newMeasures);
    insertedAt = rawCursor;
  } else {
    insertedAt = rawCursor + 1;
    tr.measures.splice(insertedAt, 0, ...newMeasures);
  }

  for (let t = 0; t < studioUi.song.tracks.length; t++) {
    if (t === targetTrackIdx) continue;
    const other = studioUi.song.tracks[t];
    if (!Array.isArray(other.measures)) other.measures = [];
    while (other.measures.length < tr.measures.length) {
      other.measures.push(createEmptyMeasure(num, den, 'rock_8th', other.instrumentType === 'drums'));
    }
  }

  studioUi.activeTrackIdx = targetTrackIdx;
  studioUi.cursor = { measureIdx: insertedAt, beatIdx: 0, stringIdx: 0 };
  studioUi.positionAreaRange = null;
  if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
  micCtrl.refreshPhrasePositions();
  reloadPlayerFromSong();
  if (studioUi.lastStageEl && studioUi.lastStageEl.isConnected) renderAllStudio();
  showToast(`Wstawiono ${newMeasures.length} t. do „${tr.name}” (T.${insertedAt + 1}) — Ctrl+Z cofa`);
  return { ok: true, measureIdx: insertedAt, count: newMeasures.length, trackIdx: targetTrackIdx };
}

function openProjectById(id) {
  const found = (getHost()?.getLibraryItems?.('studio') || []).find(it => it.id === id);
  if (!found) return false;
  applyLoadedStudioItem(found, { savedId: found.id });
  studioUi.libraryOpen = false;
  getHost()?.setStudioSubtab?.('editor');
  showToast(`Otwarto „${studioUi.song.title}”`);
  if (studioUi.lastStageEl && studioUi.lastStageEl.isConnected) renderAllStudio();
  return true;
}

function openDemoByKey(demoKey = 'rock_riff_em') {
  player.stop();
  pushUndoSnapshot();
  studioUi.savedProjectId = null;
  studioUi.proBackup = null;
  studioUi.selPosAnalysis = null;
  studioUi.savedPositionAreaRange = null;
  studioUi.demoId = demoKey;
  studioUi.song = createDemoSong(demoKey);
  studioUi.activeTrackIdx = 0;
  studioUi.cursor = { measureIdx: 0, beatIdx: 0, stringIdx: 0 };
  studioUi.beatSelection = null;
  studioUi.selectionStart = null;
  studioUi.selectionEnd = null;
  studioUi.lastPlacedNote = null;
  studioUi.positionAreaRange = null;
  studioUi.phrasePositions = [];
  studioUi.selectedPhrasePosIdx = -1;
  if (studioUi.studioPrefs?.uiMode !== 'pro') enterSimpleModeProjection();
  studioUi.loopEnd = Math.min(3, Math.max(0, getMasterMeasureCount(studioUi.song) - 1));
  reloadPlayerFromSong();
  studioUi.libraryOpen = false;
  getHost()?.setStudioSubtab?.('editor');
  showToast(`Otwarto przykład „${studioUi.song.title}”`);
  if (studioUi.lastStageEl && studioUi.lastStageEl.isConnected) renderAllStudio();
  return true;
}

function copyStepsToClipboard(steps, opts = {}) {
  const clip = buildBeatsClipboardFromSteps(steps, opts);
  if (!clip || clip.beatCount === 0) return { ok: false, beatCount: 0 };
  studioUi.clipboard = clip;
  if (studioUi.lastStageEl && studioUi.lastStageEl.isConnected) {
    renderAllStudio();
  }
  showToast(`Skopiowano ${clip.label || 'sekwencję'} (${clip.beatCount} nut) — użyj Ctrl+V w Studio TAB`);
  return { ok: true, beatCount: clip.beatCount };
}

if (typeof window !== 'undefined') {
  window.StudioTab = {
    render,
    stopPlayback,
    refreshFromGlobalSettings,
    handleKeyDown,
    onMidiNote,
    onPitchFrame,
    onDetectorReady,
    importSteps,
    insertStepsIntoCurrentSong,
    importChordProgression,
    copyStepsToClipboard,
    openProjectById,
    openDemoByKey,
    getBuiltinDemoSongs: () => buildBuiltinDemoLibraryItems(),
    getSoundFontSynth: () => soundFontSynth,
    isSoundFontEnabled: () => Boolean(studioUi.soundFontEnabled),
    onLayoutResize: () => {
      if (studioUi.lastStageEl && studioUi.lastStageEl.isConnected &&
          getHost()?.getState?.()?.mainView === 'studio' &&
          getHost()?.getState?.()?.studioSubtab !== 'library') {
        renderAllStudio();
      }
    },
    setWorkMode: (mode) => setStudioWorkMode(mode),
    getWorkMode: () => studioUi.workMode,
    getCurrentSongSnapshot: () => {
      const tracks = studioUi.song?.tracks || [];
      const tr = tracks[studioUi.activeTrackIdx || 0] || tracks[0];
      const mIdx = Math.max(0, studioUi.cursor?.measureIdx || 0);
      const bIdx = Math.max(0, studioUi.cursor?.beatIdx || 0);
      const curBeat = tr?.measures?.[mIdx]?.beats?.[bIdx] || tr?.measures?.[mIdx]?.beats?.[0];
      const chordTrack = tracks.find(t => t && Array.isArray(t.measures) && t.measures[mIdx]?.beats?.some(b => b?.chordSymbol));
      const chordSym = curBeat?.chordSymbol
        || tr?.measures?.[mIdx]?.sectionMarker
        || chordTrack?.measures?.[mIdx]?.beats?.find(b => b?.chordSymbol)?.chordSymbol
        || '';
      const hasNotes = tracks.some(t => t && t.instrumentType !== 'drums' && !t.isPercussion && !t.instrumentType?.includes('key') &&
        Array.isArray(t.measures) && t.measures.some(m => !isStudioMeasureEmpty(m)));
      return {
        song: studioUi.song ? cloneSong(studioUi.song) : null,
        activeTrackIdx: studioUi.activeTrackIdx || 0,
        activeTrackName: tr?.name || 'Ścieżka 1',
        cursorMeasureIdx: mIdx,
        currentChordSymbol: chordSym,
        hasNotes,
        bpm: studioUi.song?.tempoBpm || 110
      };
    },
    getState: () => studioUi
  };
}

export { studioUi, render, stopPlayback, handleKeyDown };
