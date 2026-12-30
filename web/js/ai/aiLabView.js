/**
 * Zintegrowany panel boczny Asystenta AI (otwierany przez chodzącą maskotkę gitarową
 * lub przycisk „✦ Do AI” w Kompozytorze).
 * Zachowuje pełny silnik AI, szablony gatunków offline, odsłuch na AudioContext,
 * synchronizację dwukierunkową z Kompozytorem oraz eksport do Studio TAB.
 */

import {
  RHYTHM_PRESETS,
  compileBarToStudioBeats,
  compileSectionDrumPlaybackEvents,
  compileSectionToPlaybackEvents,
  getBarQuarterLength,
  getRhythmPresetById,
  getRhythmPresetsForMeter,
  normalizeRhythmArray
} from './rhythmCompiler.js';
import { playStudioDrumHit } from '../studio/studioDrumBlocks.js';
import {
  instantiateGenreSectionTemplate,
  runAiComposerTurn
} from './aiComposer.js';

const STORAGE_KEY = 'gitara_ai_lab_state_v1';
const CHAT_HISTORY_KEY = 'gitara_ai_chat_history_v1';
const MAX_CHAT_CONVERSATIONS = 30;
const NOTE_LABELS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const LOOKAHEAD_SEC = 0.12;
const SCHEDULER_INTERVAL_MS = 25;

const SCALE_OPTIONS = [
  { id: 'natural_minor', label: 'Molowa nat.' },
  { id: 'major', label: 'Durowa' },
  { id: 'harmonic_minor', label: 'Molowa harm.' },
  { id: 'melodic_minor', label: 'Molowa mel.' },
  { id: 'dorian', label: 'Dorycka' },
  { id: 'phrygian', label: 'Frygijska' },
  { id: 'phrygian_dominant', label: 'Fryg. dom.' },
  { id: 'lydian', label: 'Lidyjska' },
  { id: 'mixolydian', label: 'Miksolidyjska' },
  { id: 'locrian', label: 'Lokrycka' },
  { id: 'minor_pentatonic', label: 'Pent. molowa' },
  { id: 'major_pentatonic', label: 'Pent. durowa' },
  { id: 'blues', label: 'Bluesowa' }
];

const DRUM_OPTIONS = [
  { id: 'rock_8th', label: 'Rock 8th' },
  { id: 'hard_rock', label: 'Hard Rock' },
  { id: 'metal_double_kick', label: 'Metal Double Kick' },
  { id: 'blues_shuffle', label: 'Blues Shuffle' },
  { id: 'half_time', label: 'Half-Time' },
  { id: 'ballad', label: 'Ballad' },
  { id: 'funk', label: 'Funk' },
  { id: 'pop', label: 'Pop' }
];

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createDefaultLabState() {
  return {
    genreId: 'classic_rock',
    keyRootPc: 9,
    scaleId: 'natural_minor',
    bpm: 116,
    numerator: 4,
    denominator: 4,
    drumBlockId: 'hard_rock',
    playDrums: true,
    activeSectionIdx: 0,
    sections: [
      {
        id: 'sec_verse_1',
        name: 'Zwrotka',
        bars: [
          { chord: 'Am', splitChord: '', rhythm: [1, 1, 2], style: 'strum', octave: 'near', locked: false },
          { chord: 'F', splitChord: '', rhythm: [1.5, 1.5, 1], style: 'palm_mute', octave: 'near', locked: false },
          { chord: 'C', splitChord: '', rhythm: [1, 1, 2], style: 'strum', octave: 'near', locked: false },
          { chord: 'E7', splitChord: '', rhythm: [2, 2], style: 'arpeggio_8th', octave: 'up', locked: false }
        ]
      }
    ]
  };
}

function loadPersistedLabState() {
  if (typeof localStorage === 'undefined') return createDefaultLabState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultLabState();
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.sections) && parsed.sections.length > 0) {
      return parsed;
    }
  } catch (_) {}
  return createDefaultLabState();
}

function savePersistedLabState(st) {
  if (typeof localStorage === 'undefined') return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(st)); } catch (_) {}
}

function deriveConversationTitle(messages, fallback = 'Nowa rozmowa') {
  const firstUser = Array.isArray(messages) ? messages.find(m => m && m.role === 'user' && String(m.content || '').trim()) : null;
  if (!firstUser) return fallback;
  const clean = String(firstUser.content || '').replace(/\s+/g, ' ').trim();
  return clean.length > 42 ? `${clean.slice(0, 41)}…` : clean;
}

export function createConversationRecord({ id = '', messages = [], labState = null, title = '', nowIso = '' } = {}) {
  const safeMsgs = Array.isArray(messages)
    ? messages.map(m => ({
        role: m?.role === 'user' ? 'user' : 'assistant',
        content: String(m?.content || ''),
        ...(m?.summary ? { summary: String(m.summary) } : {}),
        ...(m?.reasoning ? { reasoning: String(m.reasoning) } : {}),
        ...(m?.model ? { model: String(m.model) } : {}),
        ...(m?.isError ? { isError: true } : {})
      }))
    : [];
  const ts = nowIso || new Date().toISOString();
  const keyRootPc = Number.isInteger(labState?.keyRootPc) ? ((labState.keyRootPc % 12) + 12) % 12 : 9;
  const scaleId = String(labState?.scaleId || 'natural_minor');
  const bpm = Number.isFinite(Number(labState?.bpm)) ? Math.max(40, Math.min(220, Math.round(Number(labState.bpm)))) : 116;
  const labSnapshot = (labState && Array.isArray(labState.sections) && labState.sections.length > 0)
    ? {
        sections: JSON.parse(JSON.stringify(labState.sections)),
        activeSectionIdx: Math.max(0, Math.min(labState.sections.length - 1, Number(labState.activeSectionIdx) || 0)),
        keyRootPc,
        scaleId,
        bpm
      }
    : null;
  return {
    id: String(id || `conv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    title: String(title || deriveConversationTitle(safeMsgs)).slice(0, 64),
    updatedAt: ts,
    keyLabel: `${NOTE_LABELS[keyRootPc]} ${getScaleLabel(scaleId)} · ${bpm} BPM`,
    messages: safeMsgs,
    labSnapshot
  };
}

export function upsertConversationInStore(store, conv, maxItems = MAX_CHAT_CONVERSATIONS) {
  const base = (store && typeof store === 'object') ? store : { activeId: '', items: [] };
  const items = Array.isArray(base.items) ? base.items.slice() : [];
  if (!conv || !conv.id) return { activeId: base.activeId || '', items };
  const idx = items.findIndex(it => it && it.id === conv.id);
  if (idx >= 0) items[idx] = conv;
  else items.push(conv);
  items.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
  const limit = Math.max(1, Number(maxItems) || MAX_CHAT_CONVERSATIONS);
  const trimmed = items.slice(0, limit);
  return {
    activeId: trimmed.some(it => it.id === conv.id) ? conv.id : (trimmed[0]?.id || ''),
    items: trimmed
  };
}

export function deleteConversationFromStore(store, convId) {
  const base = (store && typeof store === 'object') ? store : { activeId: '', items: [] };
  const items = (Array.isArray(base.items) ? base.items : []).filter(it => it && it.id !== convId);
  const nextActive = (base.activeId === convId) ? (items[0]?.id || '') : (base.activeId || '');
  return {
    activeId: items.some(it => it.id === nextActive) ? nextActive : (items[0]?.id || ''),
    items
  };
}

function loadChatHistoryStore() {
  if (typeof localStorage === 'undefined') return { activeId: '', items: [] };
  try {
    const raw = localStorage.getItem(CHAT_HISTORY_KEY);
    if (!raw) return { activeId: '', items: [] };
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.items)) {
      return {
        activeId: String(parsed.activeId || ''),
        items: parsed.items.filter(it => it && it.id && Array.isArray(it.messages))
      };
    }
  } catch (_) {}
  return { activeId: '', items: [] };
}

function saveChatHistoryStore(store) {
  if (typeof localStorage === 'undefined') return;
  try { localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(store)); } catch (_) {}
}

function formatConvTimestamp(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    return '';
  }
}

function matchPresetId(bar) {
  const r = JSON.stringify(bar?.rhythm || []);
  const s = bar?.style || 'strum';
  const hit = RHYTHM_PRESETS.find(p => JSON.stringify(p.rhythm) === r && p.style === s)
    || RHYTHM_PRESETS.find(p => JSON.stringify(p.rhythm) === r);
  return hit ? hit.id : 'custom';
}

function getScaleLabel(scaleId) {
  const hit = SCALE_OPTIONS.find(s => s.id === scaleId);
  return hit ? hit.label : String(scaleId || 'natural_minor');
}

function renderRhythmMiniBar(bar, barQ) {
  const rhythm = normalizeRhythmArray(bar?.rhythm || [barQ], barQ);
  const segs = rhythm.map(len => {
    const pct = Math.max(4, (len / barQ) * 100);
    const isPm = bar?.style === 'palm_mute' || bar?.style === 'gallop';
    const isArp = bar?.style === 'arpeggio_8th' || bar?.style === 'arpeggio_16th' || bar?.style === 'sweep';
    const bg = isArp ? 'rgba(56,189,248,0.22)' : (isPm ? 'rgba(245,158,11,0.22)' : 'rgba(243,146,55,0.24)');
    const border = isArp ? 'rgba(56,189,248,0.62)' : (isPm ? 'rgba(245,158,11,0.62)' : 'rgba(243,146,55,0.72)');
    return `<div style="flex:${pct} 0 0;min-width:12px;height:16px;background:${bg};border:1px solid ${border};border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700;color:var(--text);">${len}</div>`;
  }).join('');
  return `<div style="display:flex;gap:2px;width:100%;align-items:center;">${segs}</div>`;
}

let activeCleanup = null;
let activeBusyCheck = () => false;
let activeSyncHandler = null;
let activeRefreshConfigHandler = null;

export function isAiBusy() {
  return activeBusyCheck();
}

export function syncExternalProgression(payload, opts = {}) {
  if (typeof activeSyncHandler === 'function') {
    return activeSyncHandler(payload, opts);
  }
  return false;
}

export function refreshAiDrawerConfig() {
  if (typeof activeRefreshConfigHandler === 'function') {
    return activeRefreshConfigHandler();
  }
  return null;
}

export function unmount() {
  if (typeof activeCleanup === 'function') {
    activeCleanup();
    activeCleanup = null;
  }
  activeBusyCheck = () => false;
  activeSyncHandler = null;
  activeRefreshConfigHandler = null;
}

export async function mountDrawer(containerEl, hostApi, { isStandalone = false } = {}) {
  unmount();
  if (!containerEl) return;

  let destroyed = false;
  let labState = loadPersistedLabState();
  let genreDb = null;
  let aiConfig = { hasApiKey: false, provider: 'google_ai_studio', model: 'gemini-2.5-flash', maskedKey: '' };
  let historyStore = loadChatHistoryStore();
  let activeConversationId = '';
  let chatMessages = [];
  let historyOpen = false;
  if (historyStore.activeId) {
    const activeRec = historyStore.items.find(it => it.id === historyStore.activeId);
    if (activeRec && Array.isArray(activeRec.messages) && activeRec.messages.length > 0) {
      activeConversationId = activeRec.id;
      chatMessages = JSON.parse(JSON.stringify(activeRec.messages));
    }
  }
  let undoStack = [];
  let isBusy = false;
  let activeAbort = null;
  let isPlaying = false;
  let playIntervalId = null;
  let playRafId = null;
  let playSessionId = 0;
  let playingBarIdx = -1;
  let statusToast = '';
  let hasPendingExternalContext = false;
  let draftPromptText = '';

  const persistActiveConversation = () => {
    if (!Array.isArray(chatMessages) || chatMessages.length === 0) return;
    if (!activeConversationId) {
      activeConversationId = `conv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    }
    const existing = historyStore.items.find(it => it.id === activeConversationId);
    const rec = createConversationRecord({
      id: activeConversationId,
      messages: chatMessages,
      labState,
      title: existing?.title || ''
    });
    historyStore = upsertConversationInStore(historyStore, rec, MAX_CHAT_CONVERSATIONS);
    saveChatHistoryStore(historyStore);
  };

  const startNewConversation = ({ closeHistory = true, toast = '' } = {}) => {
    if (activeAbort) activeAbort.abort();
    persistActiveConversation();
    activeConversationId = '';
    chatMessages = [];
    undoStack = [];
    draftPromptText = '';
    historyStore = { ...historyStore, activeId: '' };
    saveChatHistoryStore(historyStore);
    if (closeHistory) historyOpen = false;
    if (toast) showToast(toast);
    else render();
    setTimeout(() => {
      const inp = containerEl.querySelector('#aiLabPromptInput');
      if (inp) inp.focus();
    }, 30);
  };

  const openConversationById = (convId) => {
    const rec = historyStore.items.find(it => it.id === convId);
    if (!rec) return;
    if (activeAbort) activeAbort.abort();
    persistActiveConversation();
    activeConversationId = rec.id;
    chatMessages = JSON.parse(JSON.stringify(rec.messages || []));
    if (rec.labSnapshot && Array.isArray(rec.labSnapshot.sections) && rec.labSnapshot.sections.length > 0) {
      labState.sections = JSON.parse(JSON.stringify(rec.labSnapshot.sections));
      labState.activeSectionIdx = Math.max(0, Math.min(labState.sections.length - 1, Number(rec.labSnapshot.activeSectionIdx) || 0));
      if (Number.isInteger(rec.labSnapshot.keyRootPc)) labState.keyRootPc = rec.labSnapshot.keyRootPc;
      if (rec.labSnapshot.scaleId) labState.scaleId = rec.labSnapshot.scaleId;
      if (Number.isFinite(Number(rec.labSnapshot.bpm))) labState.bpm = rec.labSnapshot.bpm;
      savePersistedLabState(labState);
    }
    historyStore = { ...historyStore, activeId: rec.id };
    saveChatHistoryStore(historyStore);
    historyOpen = false;
    render();
  };

  activeBusyCheck = () => isBusy;

  const notifyBusyState = () => {
    try { hostApi?.onBusyChange?.(isBusy); } catch (_) {}
  };

  const showToast = (msg) => {
    statusToast = String(msg || '');
    render();
    setTimeout(() => {
      if (!destroyed && statusToast === msg) {
        statusToast = '';
        render();
      }
    }, 3200);
  };

  const stopPlayback = (doRender = false) => {
    playSessionId++;
    if (playIntervalId !== null) {
      clearInterval(playIntervalId);
      playIntervalId = null;
    }
    if (playRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(playRafId);
      playRafId = null;
    }
    isPlaying = false;
    playingBarIdx = -1;
    if (hostApi && typeof hostApi.stopAllPreviewVoices === 'function') {
      try { hostApi.stopAllPreviewVoices(); } catch (_) {}
    }
    if (doRender && !destroyed) render();
  };

  const fetchJson = async (url, opts) => {
    const fn = hostApi?.apiFetch || fetch;
    return fn(url, opts);
  };

  const refreshConfig = async () => {
    try {
      const cRes = await fetchJson('/api/ai/config').then(r => r.json()).catch(() => null);
      if (!destroyed && cRes && cRes.ok) {
        aiConfig = cRes;
        render();
      }
    } catch (_) {}
  };
  activeRefreshConfigHandler = refreshConfig;

  const applyExternalPayload = (payload, { focusPrompt = true, toastMsg = '' } = {}) => {
    if (!payload || !Array.isArray(payload.sections) || payload.sections.length === 0) return false;
    undoStack.push(JSON.parse(JSON.stringify(labState)));
    if (undoStack.length > 15) undoStack.shift();
    labState.sections = JSON.parse(JSON.stringify(payload.sections));
    labState.activeSectionIdx = Math.max(0, Math.min(labState.sections.length - 1, Number(payload.activeSectionIdx) || 0));
    if (Number.isInteger(payload.keyRootPc)) labState.keyRootPc = ((payload.keyRootPc % 12) + 12) % 12;
    if (payload.scaleId) labState.scaleId = String(payload.scaleId);
    if (Number.isFinite(Number(payload.bpm))) labState.bpm = Math.max(40, Math.min(220, Math.round(Number(payload.bpm))));
    if (payload.selectedSummary && !draftPromptText) {
      draftPromptText = `Pracuję nad wybranym fragmentem: ${payload.selectedSummary}. `;
    }
    hasPendingExternalContext = true;
    savePersistedLabState(labState);
    if (toastMsg) showToast(toastMsg);
    else render();
    if (focusPrompt) {
      setTimeout(() => {
        const inp = containerEl.querySelector('#aiLabPromptInput');
        if (inp) {
          inp.focus();
          const end = inp.value.length;
          try { inp.setSelectionRange(end, end); } catch (_) {}
        }
      }, 40);
    }
    return true;
  };
  activeSyncHandler = applyExternalPayload;

  try {
    const [gRes, cRes] = await Promise.all([
      fetch('/web/js/ai/genrePatterns.json').then(r => r.json()).catch(() => null),
      fetchJson('/api/ai/config').then(r => r.json()).catch(() => null)
    ]);
    if (destroyed) return;
    if (gRes && Array.isArray(gRes.genres)) genreDb = gRes;
    if (cRes && cRes.ok) aiConfig = cRes;
  } catch (_) {}

  const resolveVoicingForChord = async (chordSym, octave = 'near') => {
    if (!chordSym) return { frets: [], freqs: [] };
    if (hostApi && typeof hostApi.resolveChordVoicing === 'function') {
      try {
        const res = await hostApi.resolveChordVoicing(chordSym, octave);
        if (res && Array.isArray(res.frets)) return res;
      } catch (_) {}
    }
    return { frets: [], freqs: [] };
  };

  const startPlayback = async () => {
    if (isPlaying) {
      stopPlayback(true);
      return;
    }
    const sec = labState.sections[labState.activeSectionIdx || 0];
    if (!sec || !Array.isArray(sec.bars) || sec.bars.length === 0) return;

    const mySession = ++playSessionId;
    const resolvedBars = [];
    for (const bar of sec.bars) {
      const mainV = await resolveVoicingForChord(bar.chord, bar.octave || 'near');
      const splitV = bar.splitChord ? await resolveVoicingForChord(bar.splitChord, bar.octave || 'near') : null;
      resolvedBars.push({
        ...bar,
        voicingFrets: mainV.frets,
        voicingFreqs: mainV.freqs,
        splitVoicingFrets: splitV ? splitV.frets : null,
        splitVoicingFreqs: splitV ? splitV.freqs : null
      });
    }
    if (destroyed || mySession !== playSessionId) return;

    const audioCtx = (hostApi && typeof hostApi.ensureAudioCtx === 'function')
      ? hostApi.ensureAudioCtx()
      : null;
    if (audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      try { await audioCtx.resume(); } catch (_) {}
    }
    if (destroyed || mySession !== playSessionId) return;

    const ctxInfo = hostApi?.getGuitarContext ? hostApi.getGuitarContext() : {};
    const openMidis = Array.isArray(ctxInfo?.openStringMidis) ? ctxInfo.openStringMidis : [40, 45, 50, 55, 59, 64];
    const midiToFreq = (m) => (Number(ctxInfo?.a4Hz) || 440) * Math.pow(2, (m - 69) / 12);

    const compiled = compileSectionToPlaybackEvents(resolvedBars, labState.bpm, {
      numerator: labState.numerator,
      denominator: labState.denominator
    });
    const drumCompiled = (labState.playDrums !== false)
      ? compileSectionDrumPlaybackEvents(resolvedBars.length, labState.drumBlockId || 'hard_rock', labState.bpm, {
          numerator: labState.numerator,
          denominator: labState.denominator
        })
      : { events: [], totalDurationSec: 0 };

    const barQ = getBarQuarterLength(labState.numerator, labState.denominator);
    const barDurSec = barQ * (60 / Math.max(40, Math.min(220, Number(labState.bpm) || 116)));
    const totalSec = Math.max(compiled.totalDurationSec, drumCompiled.totalDurationSec);

    isPlaying = true;
    playingBarIdx = 0;
    render();

    const startAudioTime = audioCtx ? (audioCtx.currentTime + 0.04) : (performance.now() / 1000 + 0.04);
    const nowClock = () => audioCtx ? audioCtx.currentTime : (performance.now() / 1000);
    let nextGuitarIdx = 0;
    let nextDrumIdx = 0;

    const updateBarHighlight = (idx) => {
      if (playingBarIdx === idx) return;
      playingBarIdx = idx;
      containerEl.querySelectorAll('[data-ailab-chip-idx]').forEach(el => {
        const cardIdx = Number(el.getAttribute('data-ailab-chip-idx'));
        el.classList.toggle('is-playing', cardIdx === playingBarIdx);
      });
    };

    const schedulerTick = () => {
      if (destroyed || !isPlaying || mySession !== playSessionId) return;
      const horizonSec = (nowClock() + LOOKAHEAD_SEC) - startAudioTime;

      while (nextGuitarIdx < compiled.events.length && compiled.events[nextGuitarIdx].timeSec <= horizonSec) {
        const ev = compiled.events[nextGuitarIdx++];
        const freqs = (ev.notes || [])
          .map(n => midiToFreq((openMidis[n.string] ?? 40) + (Number(n.fret) || 0)))
          .filter(f => Number.isFinite(f) && f > 40);
        if (freqs.length === 0) continue;
        const whenSec = startAudioTime + ev.timeSec;
        const noteOpts = { whenSec, strictDuration: true, palmMute: Boolean(ev.palmMute) };
        if (ev.isArpNote && hostApi?.pluckNote) {
          hostApi.pluckNote(freqs[0], ev.durationSec, 0.85, noteOpts);
        } else if (hostApi?.strumFreqs) {
          hostApi.strumFreqs(freqs, ev.durationSec, ev.palmMute ? 0.52 : 0.82, noteOpts);
        }
      }

      while (nextDrumIdx < drumCompiled.events.length && drumCompiled.events[nextDrumIdx].timeSec <= horizonSec) {
        const dEv = drumCompiled.events[nextDrumIdx++];
        const whenSec = startAudioTime + dEv.timeSec;
        for (const hit of (dEv.hits || [])) {
          playStudioDrumHit(hit.kind, Math.max(0.08, (hit.velocity ?? 0.85) * 0.55), hostApi, whenSec);
        }
      }

      const elapsed = nowClock() - startAudioTime;
      if (nextGuitarIdx >= compiled.events.length &&
          nextDrumIdx >= drumCompiled.events.length &&
          elapsed >= totalSec + 0.14) {
        stopPlayback(true);
      }
    };

    const rafLoop = () => {
      if (destroyed || !isPlaying || mySession !== playSessionId) return;
      const elapsed = nowClock() - startAudioTime;
      if (elapsed >= 0 && barDurSec > 0) {
        updateBarHighlight(Math.min(resolvedBars.length - 1, Math.floor(elapsed / barDurSec)));
      }
      if (typeof requestAnimationFrame === 'function') {
        playRafId = requestAnimationFrame(rafLoop);
      }
    };

    schedulerTick();
    playIntervalId = setInterval(schedulerTick, SCHEDULER_INTERVAL_MS);
    if (typeof requestAnimationFrame === 'function') {
      playRafId = requestAnimationFrame(rafLoop);
    }
  };

  const applyToComposer = () => {
    if (!hostApi?.applySectionsToComposer) {
      showToast('Kompozytor nie jest jeszcze gotowy');
      return;
    }
    const ok = hostApi.applySectionsToComposer(labState.sections, {
      activeSectionIdx: labState.activeSectionIdx || 0,
      keyRootPc: labState.keyRootPc,
      scaleId: labState.scaleId,
      bpm: labState.bpm
    });
    if (ok) showToast('✓ Wrzuceno progresję do Kompozytora!');
    else showToast('Nie udało się rozpoznać akordów');
  };

  const exportToStudioTab = async (opts = { includeBass: true, includeLead: true }) => {
    const sec = labState.sections[labState.activeSectionIdx || 0];
    if (!sec || !hostApi?.exportToStudioTab) return;
    const compiledBars = [];
    for (const bar of sec.bars) {
      const mainV = await resolveVoicingForChord(bar.chord, bar.octave || 'near');
      const splitV = bar.splitChord ? await resolveVoicingForChord(bar.splitChord, bar.octave || 'near') : null;
      const beats = compileBarToStudioBeats(bar, mainV.frets, {
        numerator: labState.numerator,
        denominator: labState.denominator,
        splitVoicingFrets: splitV ? splitV.frets : null
      });
      compiledBars.push({
        symbol: bar.chord,
        frets: mainV.frets,
        beats,
        sectionName: compiledBars.length === 0 ? sec.name : ''
      });
    }
    hostApi.exportToStudioTab(compiledBars, {
      title: `AI — ${sec.name} (${labState.bpm} BPM)`,
      bpm: labState.bpm,
      numerator: labState.numerator,
      denominator: labState.denominator,
      keyRootPc: labState.keyRootPc,
      keyScaleId: labState.scaleId,
      drumBlockId: labState.drumBlockId,
      createBassTrack: Boolean(opts.includeBass),
      createLeadTrack: Boolean(opts.includeLead)
    });
  };

  const sendToSweep = () => {
    const sec = labState.sections[labState.activeSectionIdx || 0];
    if (!sec || !hostApi?.sendChordsToSweep) return;
    hostApi.sendChordsToSweep(sec.bars.map(b => b.chord), labState.keyRootPc, labState.scaleId, labState.bpm);
  };

  const sendUserPrompt = async (promptText) => {
    const msg = String(promptText || '').trim();
    if (!msg || isBusy) return;
    if (!aiConfig.hasApiKey) {
      chatMessages.push({
        role: 'assistant',
        content: 'Brak zapisanego klucza API. Kliknij „⚙ API”, aby podpiąć Google AI Studio (Gemini), DeepSeek lub OpenAI.',
        isError: true
      });
      render();
      return;
    }
    if (chatMessages.length === 0 && !hasPendingExternalContext) {
      const autoSnap = hostApi?.getComposerSectionsSnapshot?.();
      if (autoSnap && Array.isArray(autoSnap.sections) && autoSnap.sections.length > 0) {
        labState.sections = JSON.parse(JSON.stringify(autoSnap.sections));
        labState.activeSectionIdx = Math.max(0, Math.min(labState.sections.length - 1, Number(autoSnap.activeSectionIdx) || 0));
        if (Number.isInteger(autoSnap.keyRootPc)) labState.keyRootPc = ((autoSnap.keyRootPc % 12) + 12) % 12;
        if (autoSnap.scaleId) labState.scaleId = String(autoSnap.scaleId);
        if (Number.isFinite(Number(autoSnap.bpm))) labState.bpm = Math.max(40, Math.min(220, Math.round(Number(autoSnap.bpm))));
        savePersistedLabState(labState);
      }
    }
    hasPendingExternalContext = false;
    draftPromptText = '';
    const liveInp = containerEl.querySelector('#aiLabPromptInput');
    if (liveInp) liveInp.value = '';
    isBusy = true;
    historyOpen = false;
    notifyBusyState();
    activeAbort = new AbortController();
    chatMessages.push({ role: 'user', content: msg });
    persistActiveConversation();
    render();

    const hostCtx = hostApi?.getGuitarContext ? hostApi.getGuitarContext() : {};
    try {
      const res = await runAiComposerTurn({
        userMessage: msg,
        labState,
        hostContext: hostCtx,
        chatHistory: chatMessages.slice(0, -1),
        genreDb,
        fetchFn: (u, o) => fetchJson(u, o),
        parseChordFn: hostApi?.parseChordSymbol || null,
        signal: activeAbort.signal
      });
      if (destroyed) return;
      if (!res.ok) {
        chatMessages.push({ role: 'assistant', content: res.errorPl || 'Błąd zapytania AI.', isError: true });
      } else {
        if (res.appliedSummaryPl) {
          undoStack.push(res.undoSnapshot);
          if (undoStack.length > 15) undoStack.shift();
          labState = res.nextState;
          savePersistedLabState(labState);
        }
        chatMessages.push({
          role: 'assistant',
          content: res.replyPl,
          summary: res.appliedSummaryPl,
          reasoning: res.reasoning || '',
          model: res.model || aiConfig.model
        });
        if (Array.isArray(res.postActions)) {
          for (const pa of res.postActions) {
            if (pa.type === 'generate_sweep') sendToSweep();
            if (pa.type === 'export_to_studio_tab') exportToStudioTab({ includeBass: pa.includeBass, includeLead: pa.includeLead });
          }
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        chatMessages.push({ role: 'assistant', content: 'Anulowano zapytanie AI.', isError: false });
      } else {
        chatMessages.push({ role: 'assistant', content: `Błąd połączenia: ${err?.message || err}`, isError: true });
      }
    } finally {
      isBusy = false;
      activeAbort = null;
      persistActiveConversation();
      notifyBusyState();
      if (!destroyed) render();
    }
  };

  const render = () => {
    if (destroyed) return;
    const prevInp = containerEl.querySelector('#aiLabPromptInput');
    if (prevInp && prevInp === document.activeElement) {
      draftPromptText = prevInp.value;
    }

    containerEl.innerHTML = `
      <div class="ai-drawer-inner" style="display:flex;flex-direction:column;flex:1 1 auto;min-height:0;height:100%;font-size:12px;color:var(--text);background:var(--bg-card);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px;border-bottom:1px solid var(--border);background:rgba(255,255,255,0.02);flex-shrink:0;">
          <div style="display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;">
            <strong style="font-size:12px;color:#7dd3fc;white-space:nowrap;">✦ AI</strong>
            <span style="font-size:10.5px;color:${aiConfig.hasApiKey ? '#4ade80' : 'var(--text-muted)'};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"
                  title="${aiConfig.hasApiKey ? escapeHtml(`Model: ${aiConfig.model}`) : 'Brak klucza API — kliknij ⚙'}">
              ${aiConfig.hasApiKey ? escapeHtml(aiConfig.model) : 'Brak klucza'}
            </span>
            ${statusToast ? `<span style="font-size:10px;color:#4ade80;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">· ${escapeHtml(statusToast)}</span>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:3px;flex-shrink:0;">
            <button type="button" class="chip-btn ${historyOpen ? 'active' : ''}" style="padding:2px 6px;font-size:11px;display:inline-flex;align-items:center;gap:3px;" data-ailab-action="toggle-history" title="Historia rozmów">🕒${historyStore.items.length > 0 ? `<span style="font-size:9.5px;font-weight:800;opacity:0.9;">${historyStore.items.length}</span>` : ''}</button>
            <button type="button" class="chip-btn" style="padding:2px 6px;font-size:11.5px;font-weight:800;" data-ailab-action="new-chat" title="Nowa rozmowa">＋</button>
            <button type="button" class="chip-btn" style="padding:2px 6px;font-size:11px;" data-ailab-action="import-fretboard-scale" title="Pobierz aktualną / wykrytą skalę z Gryfu">🎸</button>
            <button type="button" class="chip-btn" style="padding:2px 6px;font-size:11px;" data-ailab-action="open-ai-settings" title="Ustawienia klucza API i modelu">⚙</button>
            ${!isStandalone ? `<button type="button" class="chip-btn" style="padding:2px 7px;font-size:12px;font-weight:800;color:var(--text);border-color:rgba(255,255,255,0.22);cursor:pointer;" data-ailab-action="close-drawer" title="Schowaj czat AI (Esc)">✕</button>` : ''}
          </div>
        </div>

        <div id="aiLabChatList" style="flex:1 1 auto;min-height:100px;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding:8px;background:var(--bg-main, #110e0c);user-select:text;-webkit-user-select:text;">
          ${historyOpen ? `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:2px 2px 6px;border-bottom:1px solid var(--border);">
              <strong style="font-size:11.5px;color:var(--text);">Historia rozmów (${historyStore.items.length})</strong>
              <div style="display:flex;gap:4px;">
                <button type="button" class="chip-btn" style="padding:2px 7px;font-size:10.5px;border-color:#4ade80;color:#4ade80;" data-ailab-action="new-chat">+ Nowa</button>
                <button type="button" class="chip-btn" style="padding:2px 7px;font-size:10.5px;" data-ailab-action="toggle-history">← Wróć</button>
              </div>
            </div>
            ${historyStore.items.length === 0 ? `
              <div style="font-size:11.5px;color:var(--text-muted);line-height:1.45;padding:8px 4px;text-align:center;">
                Brak zapisanych rozmów. Napisz pierwszą wiadomość, aby rozpocząć historię.
              </div>
            ` : historyStore.items.map(conv => {
              const isActConv = conv.id === activeConversationId;
              const msgCount = Array.isArray(conv.messages) ? conv.messages.length : 0;
              return `
                <div role="button" tabindex="0"
                     data-ailab-action="open-conversation"
                     data-conv-id="${escapeHtml(conv.id)}"
                     style="display:flex;flex-direction:column;gap:3px;padding:7px 8px;border-radius:8px;cursor:pointer;background:${isActConv ? 'rgba(243,146,55,0.12)' : 'var(--bg-card)'};border:1px solid ${isActConv ? 'var(--accent)' : 'var(--border)'};transition:border-color 0.12s;">
                  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:6px;">
                    <strong style="font-size:11.5px;color:var(--text);line-height:1.3;word-break:break-word;">${escapeHtml(conv.title || 'Rozmowa')}</strong>
                    <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
                      ${isActConv ? `<span style="font-size:9.5px;font-weight:800;color:var(--accent);background:var(--accent-glow);padding:1px 5px;border-radius:4px;">Aktywna</span>` : ''}
                      <button type="button" class="chip-btn" style="padding:0 5px;font-size:10px;line-height:16px;color:#fca5a5;border-color:rgba(239,68,68,0.35);"
                              data-ailab-action="delete-conversation" data-conv-id="${escapeHtml(conv.id)}" title="Usuń rozmowę">✕</button>
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:var(--text-muted);">
                    <span>${escapeHtml(conv.keyLabel || '')}</span>
                    <span>${msgCount} wiad. · ${escapeHtml(formatConvTimestamp(conv.updatedAt))}</span>
                  </div>
                </div>`;
            }).join('')}
          ` : (chatMessages.length === 0 ? `
            <div style="font-size:11.5px;color:var(--text-muted);line-height:1.45;padding:2px 3px;">
              Napisz, co ułożyć lub zmienić — możesz też wkleić akordy (Ctrl+V).
            </div>
          ` : chatMessages.map(m => `
            <div style="align-self:${m.role === 'user' ? 'flex-end' : 'flex-start'};max-width:94%;padding:7px 9px;border-radius:8px;font-size:11.5px;line-height:1.42;background:${m.role === 'user' ? 'var(--accent-glow)' : (m.isError ? 'rgba(239,68,68,0.14)' : 'var(--bg-card)')};border:1px solid ${m.role === 'user' ? 'var(--accent)' : (m.isError ? 'rgba(239,68,68,0.45)' : 'var(--border)')};color:var(--text);">
              <div style="white-space:pre-wrap;word-break:break-word;">${escapeHtml(m.content)}</div>
              ${m.summary ? `
                <div style="margin-top:5px;font-size:10.5px;color:#4ade80;font-weight:700;">✓ ${escapeHtml(m.summary)}</div>
                <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:5px;">
                  <button type="button" class="chip-btn" style="padding:2px 7px;font-size:10.5px;border-color:#4ade80;color:#4ade80;" data-ailab-action="apply-composer">✓ Wstaw</button>
                  <button type="button" class="chip-btn" style="padding:2px 7px;font-size:10.5px;" data-ailab-action="toggle-play">${isPlaying ? '■ Stop' : '▶ Posłuchaj'}</button>
                  <button type="button" class="chip-btn" style="padding:2px 7px;font-size:10.5px;border-color:var(--accent);color:var(--accent);" data-ailab-action="export-tab">→ TAB</button>
                </div>` : ''}
              ${m.reasoning ? `<details style="margin-top:4px;font-size:10.5px;color:var(--text-muted);"><summary style="cursor:pointer;">Tok myślenia</summary><div style="margin-top:4px;white-space:pre-wrap;max-height:120px;overflow-y:auto;">${escapeHtml(m.reasoning)}</div></details>` : ''}
            </div>
          `).join(''))}
          ${!historyOpen && isBusy ? `<div style="font-size:11px;color:var(--accent);padding:2px 4px;">♪ Myślę...</div>` : ''}
        </div>

        <div style="padding:7px 8px 8px;display:flex;flex-direction:column;gap:5px;border-top:1px solid var(--border);background:var(--bg-card);flex-shrink:0;">
          <textarea id="aiLabPromptInput" rows="2" placeholder="Napisz do AI... (Enter = wyślij)" style="width:100%;resize:none;padding:6px 8px;font-size:11.5px;background:var(--bg-hover);color:var(--text);border:1px solid var(--border);border-radius:7px;font-family:inherit;user-select:text;-webkit-user-select:text;">${escapeHtml(draftPromptText)}</textarea>
          <div style="display:flex;justify-content:${undoStack.length > 0 ? 'space-between' : 'flex-end'};align-items:center;gap:6px;">
            ${undoStack.length > 0 ? `<button type="button" class="cc-quiet-btn" style="font-size:10.5px;padding:3px 7px;" data-ailab-action="undo-ai">↩ Cofnij</button>` : ''}
            ${isBusy
              ? `<button type="button" class="chip-btn" style="padding:4px 10px;font-size:11px;border-color:#ef4444;color:#fca5a5;" data-ailab-action="cancel-ai">Anuluj</button>`
              : `<button type="button" class="cc-play-primary" style="padding:4px 13px;font-size:11px;" data-ailab-action="send-ai">Wyślij</button>`}
          </div>
        </div>
      </div>`;

    const chatEl = containerEl.querySelector('#aiLabChatList');
    if (chatEl) chatEl.scrollTop = historyOpen ? 0 : chatEl.scrollHeight;
  };

  const onToggle = () => {};

  const onClick = (e) => {
    const actBtn = e.target.closest('[data-ailab-action]');
    if (!actBtn) return;
    const act = actBtn.getAttribute('data-ailab-action');
    if (act === 'close-drawer') {
      hostApi?.closeDrawer?.();
    } else if (act === 'toggle-history') {
      historyOpen = !historyOpen;
      render();
    } else if (act === 'new-chat') {
      startNewConversation({ closeHistory: true, toast: chatMessages.length > 0 ? 'Nowa rozmowa' : '' });
    } else if (act === 'delete-conversation') {
      e.stopPropagation();
      const convId = actBtn.getAttribute('data-conv-id');
      if (convId) {
        historyStore = deleteConversationFromStore(historyStore, convId);
        saveChatHistoryStore(historyStore);
        if (convId === activeConversationId) {
          activeConversationId = '';
          chatMessages = [];
        }
        render();
      }
    } else if (act === 'open-conversation') {
      const convId = actBtn.getAttribute('data-conv-id');
      if (convId) openConversationById(convId);
    } else if (act === 'toggle-play') startPlayback();
    else if (act === 'toggle-drums') {
      labState.playDrums = (labState.playDrums === false);
      savePersistedLabState(labState);
      render();
    } else if (act === 'apply-composer') applyToComposer();
    else if (act === 'import-fretboard-scale') {
      const snap = hostApi?.getFretboardScaleSnapshot?.();
      if (snap && Number.isInteger(snap.rootPc) && snap.scaleId) {
        labState.keyRootPc = snap.rootPc;
        labState.scaleId = snap.scaleId;
        savePersistedLabState(labState);
        const srcLabel = snap.source === 'detected' ? 'wykryta' : 'z Gryfu';
        showToast(`Skala (${srcLabel}): ${NOTE_LABELS[snap.rootPc]} ${snap.scaleName || snap.scaleId}`);
      } else {
        showToast('Nie udało się odczytać skali');
      }
    } else if (act === 'open-ai-settings') hostApi?.openAiSettings?.();
    else if (act === 'export-tab') exportToStudioTab({ includeBass: true, includeLead: true });
    else if (act === 'send-sweep') sendToSweep();
    else if (act === 'add-bar') {
      const sec = labState.sections[labState.activeSectionIdx];
      if (sec) {
        const barQ = getBarQuarterLength(labState.numerator, labState.denominator);
        sec.bars.push({ chord: sec.bars[sec.bars.length - 1]?.chord || 'Am', splitChord: '', rhythm: [1, 1, Math.max(1, barQ - 2)], style: 'strum', octave: 'near', locked: false });
        savePersistedLabState(labState);
        render();
      }
    } else if (act === 'undo-ai') {
      if (undoStack.length > 0) {
        labState = undoStack.pop();
        savePersistedLabState(labState);
        showToast('Cofnięto ostatnią zmianę AI');
      }
    } else if (act === 'send-ai') {
      const inp = containerEl.querySelector('#aiLabPromptInput');
      if (inp && inp.value.trim()) sendUserPrompt(inp.value.trim());
    } else if (act === 'cancel-ai') {
      if (activeAbort) activeAbort.abort();
    } else if (act === 'load-genre-template') {
      const g = (genreDb?.genres || []).find(x => x.id === labState.genreId);
      const sec = labState.sections[labState.activeSectionIdx];
      if (g && sec) {
        const tplBars = instantiateGenreSectionTemplate(g, sec.name, {
          keyRootPc: labState.keyRootPc,
          scaleId: g.defaultScaleId || labState.scaleId,
          numerator: labState.numerator,
          denominator: labState.denominator
        });
        if (tplBars) {
          undoStack.push(JSON.parse(JSON.stringify(labState)));
          sec.bars = tplBars;
          labState.bpm = g.defaultBpm || labState.bpm;
          labState.drumBlockId = g.defaultDrumBlockId || labState.drumBlockId;
          labState.scaleId = g.defaultScaleId || labState.scaleId;
          savePersistedLabState(labState);
          showToast(`Szablon: ${g.namePl}`);
        }
      }
    } else if (act === 'import-composer') {
      const snap = (hostApi?.getComposerSelectionOrAllSnapshot?.()) || hostApi?.getComposerSectionsSnapshot?.();
      if (snap && Array.isArray(snap.sections) && snap.sections.length > 0) {
        applyExternalPayload(snap, { focusPrompt: false, toastMsg: snap.toastMsg || 'Pobrano z Kompozytora' });
      } else {
        showToast('Brak aktywnej progresji');
      }
    }
  };

  const onChange = (e) => {
    const t = e.target;
    if (!t) return;
    if (t.id === 'aiLabGenreSel') { labState.genreId = t.value; savePersistedLabState(labState); return; }
    if (t.id === 'aiLabBpmInput') { labState.bpm = Math.max(40, Math.min(220, parseInt(t.value, 10) || 116)); savePersistedLabState(labState); return; }
    if (t.id === 'aiLabKeySel') { labState.keyRootPc = parseInt(t.value, 10) || 0; savePersistedLabState(labState); render(); return; }
    if (t.id === 'aiLabScaleSel') { labState.scaleId = t.value; savePersistedLabState(labState); render(); return; }
    if (t.id === 'aiLabDrumSel') { labState.drumBlockId = t.value; savePersistedLabState(labState); return; }
    if (t.id === 'aiLabMeterSel') {
      const [n, d] = String(t.value || '4/4').split('/').map(Number);
      labState.numerator = n || 4;
      labState.denominator = d || 4;
      const barQ = getBarQuarterLength(labState.numerator, labState.denominator);
      labState.sections.forEach(s => s.bars.forEach(b => { b.rhythm = normalizeRhythmArray(b.rhythm, barQ); }));
      savePersistedLabState(labState);
      render();
      return;
    }
    if (t.id === 'aiLabAddSecSel' && t.value) {
      const barQ = getBarQuarterLength(labState.numerator, labState.denominator);
      labState.sections.push({
        id: `sec_${Date.now()}`,
        name: t.value,
        bars: [{ chord: NOTE_LABELS[labState.keyRootPc] + 'm', splitChord: '', rhythm: [1, 1, Math.max(1, barQ - 2)], style: 'strum', octave: 'near', locked: false }]
      });
      labState.activeSectionIdx = labState.sections.length - 1;
      savePersistedLabState(labState);
      render();
      return;
    }
    const sec = labState.sections[labState.activeSectionIdx];
    if (!sec) return;
    const chIdx = t.getAttribute('data-ailab-chord');
    if (chIdx !== null && sec.bars[Number(chIdx)]) {
      sec.bars[Number(chIdx)].chord = t.value.trim() || 'Am';
      savePersistedLabState(labState);
      return;
    }
    const spIdx = t.getAttribute('data-ailab-split');
    if (spIdx !== null && sec.bars[Number(spIdx)]) {
      sec.bars[Number(spIdx)].splitChord = t.value.trim();
      savePersistedLabState(labState);
      return;
    }
    const rIdx = t.getAttribute('data-ailab-rhythm');
    if (rIdx !== null && sec.bars[Number(rIdx)] && t.value !== 'custom') {
      const preset = getRhythmPresetById(t.value);
      sec.bars[Number(rIdx)].rhythm = preset.rhythm.slice();
      sec.bars[Number(rIdx)].style = preset.style;
      savePersistedLabState(labState);
      render();
      return;
    }
    const oIdx = t.getAttribute('data-ailab-octave');
    if (oIdx !== null && sec.bars[Number(oIdx)]) {
      sec.bars[Number(oIdx)].octave = t.value;
      savePersistedLabState(labState);
    }
  };

  const onInput = (e) => {
    if (e.target && e.target.id === 'aiLabPromptInput') {
      draftPromptText = e.target.value;
    }
  };

  const onKeyDown = (e) => {
    if (e.target && e.target.id === 'aiLabPromptInput' && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (e.target.value.trim()) sendUserPrompt(e.target.value.trim());
    }
  };

  containerEl.addEventListener('click', onClick);
  containerEl.addEventListener('change', onChange);
  containerEl.addEventListener('input', onInput);
  containerEl.addEventListener('keydown', onKeyDown);
  containerEl.addEventListener('toggle', onToggle, true);

  render();

  activeCleanup = () => {
    destroyed = true;
    if (activeAbort) activeAbort.abort();
    stopPlayback(false);
    containerEl.removeEventListener('click', onClick);
    containerEl.removeEventListener('change', onChange);
    containerEl.removeEventListener('input', onInput);
    containerEl.removeEventListener('keydown', onKeyDown);
    containerEl.removeEventListener('toggle', onToggle, true);
  };
}

export async function mount(stageEl, hostApi) {
  return mountDrawer(stageEl, hostApi, { isStandalone: true });
}
