/**
 * Biblioteka projektów Studia TAB:
 *  - grupowanie i katalogowanie utworów metodą „przeciągnij i upuść” (w tym wspólne pole tworzenia katalogu),
 *  - konwersja plików Edytora TAB (.gitara-tab.json) oraz Standard MIDI (.mid/.midi) do StudioSong,
 *  - renderowanie zwartego panelu Biblioteki z wyszukiwaniem, otwieraniem, eksportem i usuwaniem.
 */
import {
  MAX_STUDIO_TRACKS,
  buildMeasuresFromSteps,
  createDemoSong,
  createEmptyMeasure,
  createEmptySong,
  createTrackPreset,
  findFretCandidatesForMidi,
  getMasterMeasureCount
} from './studioModel.js';
import { createEmptyDrumGrid } from './studioDrumBlocks.js';
import { escapeHtml } from './studioRenderer.js';
import { uiIcon } from '../uiIcons.js';

export const BUILTIN_DEMO_FOLDER = 'Demo';

export function buildBuiltinDemoLibraryItems() {
  return [
    {
      id: 'demo:rock_riff_em',
      demoKey: 'rock_riff_em',
      isBuiltinDemo: true,
      folder: BUILTIN_DEMO_FOLDER,
      source: 'demo',
      name: 'Neon Riff (Em)',
      song: createDemoSong('rock_riff_em')
    },
    {
      id: 'demo:blues_shuffle_a',
      demoKey: 'blues_shuffle_a',
      isBuiltinDemo: true,
      folder: BUILTIN_DEMO_FOLDER,
      source: 'demo',
      name: 'Blues Shuffle (A)',
      song: createDemoSong('blues_shuffle_a')
    },
    {
      id: 'demo:bach_bourree_em',
      demoKey: 'bach_bourree_em',
      isBuiltinDemo: true,
      folder: BUILTIN_DEMO_FOLDER,
      source: 'demo',
      name: 'Bach — Bourrée w e-moll',
      song: createDemoSong('bach_bourree_em')
    },
    {
      id: 'demo:paganini_caprice24',
      demoKey: 'paganini_caprice24',
      isBuiltinDemo: true,
      folder: BUILTIN_DEMO_FOLDER,
      source: 'demo',
      name: 'Paganini — Kaprys nr 24 (A moll)',
      song: createDemoSong('paganini_caprice24')
    },
    {
      id: 'demo:metal_gallop_em',
      demoKey: 'metal_gallop_em',
      isBuiltinDemo: true,
      folder: BUILTIN_DEMO_FOLDER,
      source: 'demo',
      name: 'Metalowy galop — 2 gitary (E moll)',
      song: createDemoSong('metal_gallop_em')
    },
    {
      id: 'demo:rock_ballad_am',
      demoKey: 'rock_ballad_am',
      isBuiltinDemo: true,
      folder: BUILTIN_DEMO_FOLDER,
      source: 'demo',
      name: 'Ballada rockowa (A moll)',
      song: createDemoSong('rock_ballad_am')
    }
  ];
}

export function normalizeFolderName(raw) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 60);
}

export function collectLibraryFolders(projects = [], customFolders = []) {
  const byLower = new Map();
  const addName = (raw) => {
    const norm = normalizeFolderName(raw);
    if (!norm) return;
    const key = norm.toLowerCase();
    if (!byLower.has(key)) byLower.set(key, norm);
  };
  for (const f of (Array.isArray(customFolders) ? customFolders : [])) {
    addName(f);
  }
  for (const pr of (Array.isArray(projects) ? projects : [])) {
    addName(pr?.folder);
  }
  return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b, 'pl', { sensitivity: 'base' }));
}

export function generateNextFolderName(existingFolders = [], base = 'Katalog') {
  const cleanBase = normalizeFolderName(base) || 'Katalog';
  const used = new Set((existingFolders || []).map(f => normalizeFolderName(f).toLowerCase()));
  let idx = 1;
  while (idx < 999) {
    const cand = `${cleanBase} ${idx}`;
    if (!used.has(cand.toLowerCase())) return cand;
    idx++;
  }
  return `${cleanBase} ${Date.now()}`;
}

export function filterStudioLibraryProjects(projects = [], { folder = '__all__', query = '' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const normFolder = (folder && folder !== '__all__' && folder !== '__uncat__')
    ? normalizeFolderName(folder).toLowerCase()
    : '';

  return (Array.isArray(projects) ? projects : []).filter(pr => {
    const prFolder = normalizeFolderName(pr?.folder);
    if (folder === '__uncat__') {
      if (prFolder) return false;
    } else if (normFolder) {
      if (prFolder.toLowerCase() !== normFolder) return false;
    }
    if (!q) return true;
    const title = String(pr?.name || pr?.title || pr?.song?.title || '').toLowerCase();
    const artist = String(pr?.song?.artist || '').toLowerCase();
    return title.includes(q) || artist.includes(q) || prFolder.toLowerCase().includes(q);
  });
}

/**
 * Wyznacza atomową akcję katalogowania dla upuszczenia przeciągniętego utworu:
 *  - targetKind: 'uncat' | 'folder' | 'new-folder' | 'project'
 */
export function resolveDropCatalogAction(
  projects = [],
  customFolders = [],
  { draggedId = '', targetKind = '', targetFolder = '', targetProjectId = '' } = {}
) {
  const list = Array.isArray(projects) ? projects : [];
  const dragged = list.find(p => p && p.id === draggedId);
  if (!dragged) {
    return { action: 'noop', updates: [], activeFolder: null, createdFolder: null };
  }

  const knownFolders = collectLibraryFolders(list, customFolders);
  const currentFolder = normalizeFolderName(dragged.folder);

  if (targetKind === 'uncat') {
    if (!currentFolder) {
      return { action: 'noop', updates: [], activeFolder: '__uncat__', createdFolder: null };
    }
    return {
      action: 'move',
      updates: [{ id: dragged.id, folder: '' }],
      activeFolder: '__uncat__',
      createdFolder: null
    };
  }

  if (targetKind === 'folder') {
    const dest = normalizeFolderName(targetFolder);
    if (!dest || dest.toLowerCase() === currentFolder.toLowerCase()) {
      return { action: 'noop', updates: [], activeFolder: dest || null, createdFolder: null };
    }
    return {
      action: 'move',
      updates: [{ id: dragged.id, folder: dest }],
      activeFolder: dest,
      createdFolder: null
    };
  }

  if (targetKind === 'new-folder') {
    const newName = generateNextFolderName(knownFolders, 'Katalog');
    return {
      action: 'create-and-move',
      updates: [{ id: dragged.id, folder: newName }],
      activeFolder: newName,
      createdFolder: newName
    };
  }

  if (targetKind === 'project') {
    if (!targetProjectId || targetProjectId === dragged.id) {
      return { action: 'noop', updates: [], activeFolder: null, createdFolder: null };
    }
    const targetProj = list.find(p => p && p.id === targetProjectId);
    if (!targetProj) {
      return { action: 'noop', updates: [], activeFolder: null, createdFolder: null };
    }
    const targetF = normalizeFolderName(targetProj.folder);
    if (targetF) {
      if (targetF.toLowerCase() === currentFolder.toLowerCase()) {
        return { action: 'noop', updates: [], activeFolder: targetF, createdFolder: null };
      }
      return {
        action: 'move',
        updates: [{ id: dragged.id, folder: targetF }],
        activeFolder: targetF,
        createdFolder: null
      };
    }
    const newName = generateNextFolderName(knownFolders, 'Katalog');
    return {
      action: 'create-and-move',
      updates: [
        { id: targetProj.id, folder: newName },
        { id: dragged.id, folder: newName }
      ],
      activeFolder: newName,
      createdFolder: newName
    };
  }

  return { action: 'noop', updates: [], activeFolder: null, createdFolder: null };
}

/**
 * Konwertuje ćwiczenie z Edytora TAB (.gitara-tab.json / recordedEvents) na projekt StudioSong.
 */
export function convertExerciseTabToStudioSong(tabObj, fallbackTitle = 'Ćwiczenie TAB') {
  const src = (tabObj && tabObj.item && Array.isArray(tabObj.item.recordedEvents))
    ? tabObj.item
    : tabObj;
  const evs = Array.isArray(src?.recordedEvents) ? src.recordedEvents : [];
  if (evs.length === 0) {
    throw new Error('Plik ćwiczenia TAB nie zawiera zapisanych dźwięków (recordedEvents).');
  }

  const bpm = Math.max(30, Math.min(280, Math.round(Number(src.tempoBpm) || 120)));
  const num = Math.max(1, Math.min(16, Math.round(Number(src.timeSigNum) || 4)));
  const den = [2, 4, 8, 16].includes(Number(src.timeSigDen)) ? Number(src.timeSigDen) : 4;
  const title = String(src.title || src.name || fallbackTitle || 'Ćwiczenie TAB').trim().slice(0, 120);

  const steps = evs.map(ev => {
    const dur = Number.isInteger(Number(ev?.dur)) ? Number(ev.dur) : 0;
    const isTuplet = Number(ev?.tuplet) === 3;
    const isRest = Boolean(ev?.rest || ev?.s === undefined || ev?.s < 0);
    const tech = String(ev?.tech || '');
    return {
      duration: dur,
      tupletNumerator: isTuplet ? 3 : 0,
      tupletDenominator: isTuplet ? 2 : 0,
      notes: isRest ? [] : [{
        string: Math.max(0, Math.min(5, Math.round(Number(ev.s) || 0))),
        fret: Math.max(0, Math.min(24, Math.round(Number(ev.f) || 0))),
        midi: Number.isFinite(Number(ev.midi)) ? Math.round(Number(ev.midi)) : undefined,
        hammerOn: tech === 'H' || tech === 'P',
        slide: tech === 'S' || tech === '/',
        tapped: tech === 'T',
        harmonicType: tech === '◊' ? 1 : 0
      }]
    };
  });

  const measures = buildMeasuresFromSteps(steps, {
    numerator: num,
    denominator: den,
    defaultDuration: 0
  });
  const song = createEmptySong({
    title,
    artist: 'Import TAB',
    bpm,
    numerator: num,
    denominator: den,
    measureCount: Math.max(1, measures.length)
  });
  song.tracks[0].measures = measures;
  if (song.tracks[1]) {
    song.tracks[1].muted = true;
    song.tracks[1].measures = measures.map(m => createEmptyMeasure(m.numerator, m.denominator, 'rock_8th', true));
  }
  return song;
}

function readMidiVlq(bytes, state) {
  let val = 0;
  let count = 0;
  while (state.pos < state.end && count < 4) {
    const b = bytes[state.pos++];
    val = (val << 7) | (b & 0x7f);
    count++;
    if ((b & 0x80) === 0) break;
  }
  return val;
}

function gmDrumNoteToLane(noteNum) {
  if (noteNum === 35 || noteNum === 36) return 'kick';
  if (noteNum === 37 || noteNum === 38 || noteNum === 39 || noteNum === 40 || noteNum === 41 || noteNum === 43 || noteNum === 45 || noteNum === 47 || noteNum === 48 || noteNum === 50) return 'snare';
  if (noteNum === 49 || noteNum === 52 || noteNum === 55 || noteNum === 57) return 'crash';
  if (noteNum === 51 || noteNum === 53 || noteNum === 59) return 'ride';
  return 'hihat';
}

function classifyMidiChannelRole(ch, prog, avgMidi) {
  if (ch === 9) return 'drums';
  if ((prog >= 32 && prog <= 39) || avgMidi < 44) return 'bass';
  if ((prog >= 0 && prog <= 23) || (prog >= 80 && prog <= 95)) return 'keys';
  return 'guitar';
}

/**
 * Parsuje binarny plik Standard MIDI (.mid/.midi, Format 0/1) i buduje StudioSong.
 */
export function parseMidiToStudioSong(arrayBuffer, fallbackTitle = 'Import MIDI') {
  const bytes = arrayBuffer instanceof Uint8Array
    ? arrayBuffer
    : (ArrayBuffer.isView(arrayBuffer)
        ? new Uint8Array(arrayBuffer.buffer, arrayBuffer.byteOffset, arrayBuffer.byteLength)
        : new Uint8Array(arrayBuffer || 0));

  if (bytes.length < 14 ||
      bytes[0] !== 0x4D || bytes[1] !== 0x54 || bytes[2] !== 0x68 || bytes[3] !== 0x64) {
    throw new Error('Niepoprawny plik MIDI (brak nagłówka MThd).');
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = dv.getUint32(4, false);
  const trackCount = dv.getUint16(10, false);
  const division = dv.getUint16(12, false);
  if (division & 0x8000 || division === 0) {
    throw new Error('Plik MIDI z kodowaniem SMPTE nie jest obsługiwany.');
  }
  const ppq = division;

  let bpm = 120;
  let num = 4;
  let den = 4;
  let songTitle = '';

  const notesByCh = new Map();
  const progByCh = new Map();
  const nameByCh = new Map();
  const activeNotes = new Map();

  let offset = 8 + headerLen;
  for (let t = 0; t < trackCount && offset + 8 <= bytes.length; t++) {
    const isMTrk = bytes[offset] === 0x4D && bytes[offset + 1] === 0x54 && bytes[offset + 2] === 0x72 && bytes[offset + 3] === 0x6B;
    const chunkLen = dv.getUint32(offset + 4, false);
    const start = offset + 8;
    const end = Math.min(bytes.length, start + chunkLen);
    offset = end;
    if (!isMTrk) continue;

    activeNotes.clear();
    const cur = { pos: start, end };
    let absTick = 0;
    let runningStatus = 0;
    let trackName = '';

    while (cur.pos < cur.end) {
      absTick += readMidiVlq(bytes, cur);
      if (cur.pos >= cur.end) break;

      let status = bytes[cur.pos];
      if (status < 0x80) {
        if (!runningStatus) break;
        status = runningStatus;
      } else {
        cur.pos++;
        if (status < 0xF0) runningStatus = status;
      }

      if (status === 0xFF) {
        if (cur.pos >= cur.end) break;
        const metaType = bytes[cur.pos++];
        const metaLen = readMidiVlq(bytes, cur);
        const dataStart = cur.pos;
        const dataEnd = Math.min(cur.end, dataStart + metaLen);
        if (metaType === 0x51 && metaLen >= 3) {
          const usPerQuarter = (bytes[dataStart] << 16) | (bytes[dataStart + 1] << 8) | bytes[dataStart + 2];
          if (usPerQuarter > 0) bpm = Math.max(30, Math.min(280, Math.round(60000000 / usPerQuarter)));
        } else if (metaType === 0x58 && metaLen >= 2 && absTick === 0) {
          const nn = bytes[dataStart];
          const ddPow = bytes[dataStart + 1];
          const ddVal = 1 << ddPow;
          if (nn >= 1 && nn <= 16 && [2, 4, 8, 16].includes(ddVal)) {
            num = nn;
            den = ddVal;
          }
        } else if (metaType === 0x03 && metaLen > 0) {
          const txt = new TextDecoder().decode(bytes.subarray(dataStart, dataEnd)).replace(/\0+$/, '').trim();
          if (txt) {
            trackName = txt;
            if (!songTitle && absTick === 0) songTitle = txt;
          }
        }
        cur.pos = dataEnd;
      } else if (status === 0xF0 || status === 0xF7) {
        const syxLen = readMidiVlq(bytes, cur);
        cur.pos = Math.min(cur.end, cur.pos + syxLen);
      } else {
        const msgType = status & 0xF0;
        const ch = status & 0x0F;
        const d1 = bytes[cur.pos++] ?? 0;
        const hasTwo = msgType !== 0xC0 && msgType !== 0xD0;
        const d2 = hasTwo ? (bytes[cur.pos++] ?? 0) : 0;

        if (msgType === 0xC0) {
          if (!progByCh.has(ch)) progByCh.set(ch, d1);
        } else if (msgType === 0x90 && d2 > 0) {
          if (!notesByCh.has(ch)) notesByCh.set(ch, []);
          const noteRec = { tick: absTick, endTick: null, midi: d1, vel: d2 };
          notesByCh.get(ch).push(noteRec);
          const nKey = `${ch}:${d1}`;
          if (!activeNotes.has(nKey)) activeNotes.set(nKey, []);
          activeNotes.get(nKey).push(noteRec);
          if (trackName && !nameByCh.has(ch)) nameByCh.set(ch, trackName);
        } else if (msgType === 0x80 || (msgType === 0x90 && d2 === 0)) {
          const nKey = `${ch}:${d1}`;
          const stack = activeNotes.get(nKey);
          if (stack && stack.length > 0) {
            const matched = stack.shift();
            if (matched && matched.endTick === null && absTick > matched.tick) {
              matched.endTick = absTick;
            }
          }
        }
      }
    }
  }

  const entries = Array.from(notesByCh.entries())
    .filter(([, list]) => list.length > 0)
    .sort((a, b) => {
      if (a[0] === 9) return 1;
      if (b[0] === 9) return -1;
      return b[1].length - a[1].length;
    })
    .slice(0, MAX_STUDIO_TRACKS);

  if (entries.length === 0) {
    throw new Error('Plik MIDI nie zawiera żadnych nut do zaimportowania.');
  }

  const measureQ = num * (4 / den);
  let maxBeatQ = measureQ;
  for (const [, list] of entries) {
    for (const n of list) {
      const q = n.tick / ppq;
      if (q > maxBeatQ) maxBeatQ = q;
    }
  }
  const maxBars = 256;
  const barCount = Math.max(1, Math.min(maxBars, Math.ceil((maxBeatQ + 0.01) / measureQ)));
  const titleClean = String(songTitle || fallbackTitle || 'Import MIDI').replace(/\.midi?$/i, '').trim().slice(0, 120) || 'Import MIDI';

  const song = {
    title: titleClean,
    artist: 'Import MIDI',
    album: '',
    tempoBpm: bpm,
    keyRootPc: 4,
    keyScaleId: 'natural_minor',
    tracks: []
  };

  let gIdx = 0;
  for (const [ch, rawList] of entries) {
    const list = rawList.filter(n => (n.tick / ppq) < barCount * measureQ);
    const avgMidi = list.length > 0 ? list.reduce((a, b) => a + b.midi, 0) / list.length : 60;
    const prog = progByCh.get(ch) ?? 25;
    const roleKind = classifyMidiChannelRole(ch, prog, avgMidi);

    if (roleKind === 'drums') {
      const tr = createTrackPreset('drums', barCount, num, den);
      tr.name = nameByCh.get(ch) || 'Perkusja (MIDI)';
      const spb = 4;
      const stepQ = (4 / den) / spb;
      for (let m = 0; m < barCount; m++) {
        tr.measures[m] = createEmptyMeasure(num, den, 'rock_8th', true);
        tr.measures[m].customDrumGrid = createEmptyDrumGrid(num, den, spb);
      }
      for (const n of list) {
        const q = n.tick / ppq;
        const mIdx = Math.min(barCount - 1, Math.floor(q / measureQ));
        const inBarQ = q - mIdx * measureQ;
        const grid = tr.measures[mIdx].customDrumGrid;
        const sIdx = Math.max(0, Math.min(grid.stepCount - 1, Math.round(inBarQ / stepQ)));
        const lane = gmDrumNoteToLane(n.midi);
        const lvl = n.vel >= 110 ? 3 : (n.vel <= 55 ? 1 : 2);
        if (grid.lanes[lane]) {
          grid.lanes[lane][sIdx] = Math.max(grid.lanes[lane][sIdx], lvl);
        }
      }
      song.tracks.push(tr);
      continue;
    }

    const presetRole = roleKind === 'bass'
      ? 'bass'
      : (roleKind === 'keys' ? 'keys' : (gIdx === 0 ? 'guitar1' : 'guitar2'));
    if (roleKind === 'guitar') gIdx++;
    const tr = createTrackPreset(presetRole, barCount, num, den);
    if (nameByCh.get(ch)) tr.name = nameByCh.get(ch);

    const stepQ = 0.25; // Siatka 1/16
    const slotsPerBar = Math.max(1, Math.round(measureQ / stepQ));
    const slotNoteMap = Array.from({ length: barCount }, () => new Map());

    for (const n of list) {
      const q = n.tick / ppq;
      const mIdx = Math.min(barCount - 1, Math.floor(q / measureQ));
      const slot = Math.max(0, Math.min(slotsPerBar - 1, Math.round((q - mIdx * measureQ) / stepQ)));
      if (!slotNoteMap[mIdx].has(slot)) slotNoteMap[mIdx].set(slot, []);
      slotNoteMap[mIdx].get(slot).push(n);
    }

    for (let m = 0; m < barCount; m++) {
      const slots = slotNoteMap[m];
      if (slots.size === 0) {
        tr.measures[m] = createEmptyMeasure(num, den);
        continue;
      }
      const steps = [];
      const sortedSlots = Array.from(slots.keys()).sort((a, b) => a - b);
      if (sortedSlots[0] > 0) {
        steps.push({ notes: [], duration: 2, _qSpan: sortedSlots[0] * stepQ });
      }
      for (let i = 0; i < sortedSlots.length; i++) {
        const sPos = sortedSlots[i];
        const nextPos = (i + 1 < sortedSlots.length) ? sortedSlots[i + 1] : slotsPerBar;
        const spanQ = Math.max(0.25, (nextPos - sPos) * stepQ);
        const rawNotes = slots.get(sPos) || [];
        const usedStrings = new Set();
        const mapped = [];
        for (const rn of rawNotes) {
          if (tr.instrumentType === 'keys') {
            if (mapped.length < 4 && !mapped.some(x => x.midi === rn.midi)) {
              mapped.push({ string: 0, fret: Math.max(21, Math.min(108, rn.midi)), midi: rn.midi, velocity: rn.vel });
            }
          } else {
            const cands = findFretCandidatesForMidi(tr, rn.midi, 0, 24);
            const pick = cands.find(c => !usedStrings.has(c.string));
            if (pick) {
              usedStrings.add(pick.string);
              mapped.push({ string: pick.string, fret: pick.fret, midi: rn.midi, velocity: rn.vel });
            }
          }
        }
        // Dobierz najbliższą wartość rytmiczną z tabeli Studio TAB (z uwzględnieniem Note Off)
        const durs = [
          { q: 4, dur: -2 }, { q: 2, dur: -1 }, { q: 1, dur: 0 }, { q: 0.5, dur: 1 }, { q: 0.25, dur: 2 }
        ];
        let remQ = spanQ;
        let noteTargetQ = spanQ;
        let maxEndQ = 0;
        let hasEndTick = false;
        for (const rn of rawNotes) {
          if (Number.isFinite(rn.endTick) && rn.endTick > rn.tick) {
            hasEndTick = true;
            maxEndQ = Math.max(maxEndQ, (rn.endTick - rn.tick) / ppq);
          }
        }
        if (hasEndTick && maxEndQ > 0 && spanQ - maxEndQ >= 0.25) {
          noteTargetQ = Math.max(0.25, maxEndQ);
        }
        if (mapped.length > 0) {
          const fit = durs.find(d => d.q <= noteTargetQ + 0.01) || durs[durs.length - 1];
          steps.push({ notes: mapped, duration: fit.dur });
          remQ -= fit.q;
        }
        while (remQ >= 0.24) {
          const rFit = durs.find(d => d.q <= remQ + 0.01) || durs[durs.length - 1];
          steps.push({ notes: [], duration: rFit.dur });
          remQ -= rFit.q;
        }
      }
      // Dla ewentualnej początkowej pauzy użyj pociętych pauz 1/4..1/16
      const normalizedSteps = [];
      for (const st of steps) {
        if (st._qSpan) {
          let rem = st._qSpan;
          const durs = [
            { q: 4, dur: -2 }, { q: 2, dur: -1 }, { q: 1, dur: 0 }, { q: 0.5, dur: 1 }, { q: 0.25, dur: 2 }
          ];
          while (rem >= 0.24) {
            const rFit = durs.find(d => d.q <= rem + 0.01) || durs[durs.length - 1];
            normalizedSteps.push({ notes: [], duration: rFit.dur });
            rem -= rFit.q;
          }
        } else {
          normalizedSteps.push(st);
        }
      }
      const built = buildMeasuresFromSteps(normalizedSteps, { numerator: num, denominator: den, defaultDuration: 1 });
      tr.measures[m] = built[0] || createEmptyMeasure(num, den);
    }
    song.tracks.push(tr);
  }

  return song;
}

/**
 * Renderuje Start Hub / Pulpit Studia TAB (szablony jak Word/MuseScore, pulpit z przesuwanymi ikonami i folderami,
 * wbudowany folder „Demo” z 2 melodiami oraz widok klasycznej siatki).
 */
export function renderStudioLibraryPanelHtml({
  projects = [],
  customFolders = [],
  activeFolder = '__all__',
  query = '',
  activeProjectId = null,
  activeDemoId = 'rock_riff_em',
  renamingFolder = null,
  fullPage = false,
  viewMode = 'grid',
  desktopPositions = {},
  activeSongTitle = '',
  hasOpenSong = false,
  includeBuiltinDemos = true
} = {}) {
  const userList = Array.isArray(projects) ? projects : [];
  const demoItems = includeBuiltinDemos ? buildBuiltinDemoLibraryItems() : [];
  const allItems = includeBuiltinDemos ? [...userList, ...demoItems] : userList;

  const userFolders = collectLibraryFolders(userList, customFolders).filter(
    f => f.toLowerCase() !== BUILTIN_DEMO_FOLDER.toLowerCase()
  );
  const folders = includeBuiltinDemos ? [BUILTIN_DEMO_FOLDER, ...userFolders] : userFolders;

  const counts = new Map();
  let uncatCount = 0;
  for (const f of folders) counts.set(f.toLowerCase(), 0);
  for (const pr of allItems) {
    const f = normalizeFolderName(pr?.folder);
    if (!f) uncatCount++;
    else counts.set(f.toLowerCase(), (counts.get(f.toLowerCase()) || 0) + 1);
  }

  const effFolder = (activeFolder === '__all__' || activeFolder === '__uncat__' ||
    folders.some(f => f.toLowerCase() === normalizeFolderName(activeFolder).toLowerCase()))
    ? activeFolder
    : '__all__';

  const visible = filterStudioLibraryProjects(allItems, { folder: effFolder, query });

  const folderPillsHtml = folders.map(fName => {
    const isDemoFolder = (fName.toLowerCase() === BUILTIN_DEMO_FOLDER.toLowerCase());
    const isAct = effFolder !== '__all__' && effFolder !== '__uncat__' &&
      normalizeFolderName(effFolder).toLowerCase() === fName.toLowerCase();
    const isRenaming = !isDemoFolder && renamingFolder && normalizeFolderName(renamingFolder).toLowerCase() === fName.toLowerCase();
    const cnt = counts.get(fName.toLowerCase()) || 0;
    if (isRenaming) {
      return `<div class="studio-lib-folder-pill editing ${isAct ? 'active' : ''}" data-lib-drop-kind="folder" data-folder="${escapeHtml(fName)}">
        ${uiIcon('folder')}
        <input id="studioLibRenameInput" type="text" class="studio-lib-rename-input" value="${escapeHtml(fName)}"
               data-action="lib-rename-folder-input" data-old-folder="${escapeHtml(fName)}" maxlength="60">
        <button type="button" class="studio-lib-mini-btn" data-action="lib-rename-folder-save" data-old-folder="${escapeHtml(fName)}" title="Zapisz nazwę">✓</button>
        <button type="button" class="studio-lib-mini-btn" data-action="lib-rename-folder-cancel" title="Anuluj">✕</button>
      </div>`;
    }
    return `<div class="studio-lib-folder-pill ${isAct ? 'active' : ''} ${isDemoFolder ? 'is-demo-folder' : ''}" data-lib-drop-kind="folder" data-folder="${escapeHtml(fName)}"
                 title="${isDemoFolder ? 'Wbudowany folder z przykładowymi melodiami' : 'Kliknij, aby otworzyć. Przeciągnij tu utwór, aby przenieść.'}">
      <button type="button" class="studio-lib-folder-select" data-action="lib-select-folder" data-folder="${escapeHtml(fName)}">
        ${uiIcon('folder')} <span>${escapeHtml(fName)}</span> <small>(${cnt})</small>
      </button>
      ${isDemoFolder ? '' : `
        <button type="button" class="studio-lib-mini-btn" data-action="lib-rename-folder-start" data-folder="${escapeHtml(fName)}" title="Zmień nazwę katalogu">${uiIcon('edit')}</button>
        <button type="button" class="studio-lib-mini-btn danger" data-action="lib-delete-folder" data-folder="${escapeHtml(fName)}" title="Usuń katalog (utwory trafią do „Bez katalogu”)">✕</button>
      `}
    </div>`;
  }).join('');

  const renderGridCard = (pr) => {
    const isDemo = Boolean(pr.isBuiltinDemo);
    const title = pr.name || pr.title || pr.song?.title || 'Projekt Studio TAB';
    const artist = pr.song?.artist || (isDemo ? 'Przykład wbudowany' : 'Apka Gitarowa');
    const bpm = pr.song?.tempoBpm || 120;
    const trackCnt = Array.isArray(pr.song?.tracks) ? pr.song.tracks.length : 1;
    const barCnt = pr.song ? getMasterMeasureCount(pr.song) : 0;
    const folderName = normalizeFolderName(pr.folder);
    const isCurrent = isDemo ? (!activeProjectId && activeDemoId === pr.demoKey) : (activeProjectId === pr.id);
    const srcBadge = isDemo ? 'Demo' : (pr.source === 'imported' ? 'Import' : 'Zapis');
    return `<div class="studio-lib-card ${isCurrent ? 'active-song' : ''} ${isDemo ? 'is-demo' : ''}" ${isDemo ? '' : 'draggable="true"'}
                 ${isDemo ? `data-lib-demo-key="${escapeHtml(pr.demoKey)}"` : `data-lib-project-id="${escapeHtml(pr.id)}" data-lib-drop-kind="project"`}
                 title="${isDemo ? 'Przykładowa melodia w folderze Demo' : 'Przeciągnij na folder powyżej albo na inny utwór, aby skatalogować'}">
      <div class="studio-lib-card-top">
        <span class="studio-lib-grip" aria-hidden="true">${isDemo ? '★' : '⋮⋮'}</span>
        <strong class="studio-lib-card-title">${escapeHtml(title)}</strong>
        <span class="studio-lib-src-badge ${isDemo ? 'demo' : ''}">${srcBadge}</span>
      </div>
      <div class="studio-lib-card-meta">
        <span>${escapeHtml(artist)}</span>
        <span>· ${bpm} BPM · ${trackCnt} ś. · ${barCnt} t.</span>
      </div>
      <div class="studio-lib-card-bottom">
        <span class="studio-lib-folder-tag ${folderName ? '' : 'muted'}">
          ${uiIcon('folder')} ${escapeHtml(folderName || 'Bez katalogu')}
        </span>
        <div class="studio-lib-card-btns">
          ${isDemo ? `
            <button type="button" class="studio-btn sm ${isCurrent ? 'primary' : ''}" data-action="lib-open-demo" data-demo="${escapeHtml(pr.demoKey)}">Otwórz</button>
            <button type="button" class="studio-btn sm" data-action="lib-clone-demo" data-demo="${escapeHtml(pr.demoKey)}" title="Zapisz własną kopię w bibliotece">+ Kopia</button>
          ` : `
            <button type="button" class="studio-btn sm ${isCurrent ? 'primary' : ''}" data-action="lib-open-project" data-id="${escapeHtml(pr.id)}">Otwórz</button>
            <button type="button" class="studio-btn sm" data-action="lib-export-project" data-id="${escapeHtml(pr.id)}" title="Eksportuj do pliku JSON">${uiIcon('upload')}</button>
            <button type="button" class="studio-btn sm danger" data-action="lib-delete-project" data-id="${escapeHtml(pr.id)}" title="Usuń z biblioteki">${uiIcon('trash')}</button>
          `}
        </div>
      </div>
    </div>`;
  };

  const renderDesktopCanvasHtml = () => {
    const posMap = (desktopPositions && typeof desktopPositions === 'object') ? desktopPositions : {};
    const tiles = [];

    if (effFolder === '__all__') {
      folders.forEach(fName => {
        const inFolder = allItems.filter(p => normalizeFolderName(p?.folder).toLowerCase() === fName.toLowerCase());
        tiles.push({
          key: `folder:${fName.toLowerCase()}`,
          kind: 'folder',
          folderName: fName,
          isDemoFolder: fName.toLowerCase() === BUILTIN_DEMO_FOLDER.toLowerCase(),
          count: inFolder.length,
          previewNames: inFolder.slice(0, 3).map(p => p.name || p.title || p.song?.title || 'Utwór')
        });
      });
      userList
        .filter(p => !normalizeFolderName(p?.folder))
        .forEach(pr => tiles.push({ key: `proj:${pr.id}`, kind: 'project', project: pr }));
    } else {
      tiles.push({ key: '__up__', kind: 'up', targetFolder: effFolder });
      visible.forEach(pr => tiles.push({
        key: pr.isBuiltinDemo ? `demo:${pr.demoKey}` : `proj:${pr.id}`,
        kind: pr.isBuiltinDemo ? 'demo' : 'project',
        project: pr
      }));
    }

    const colW = 224;
    const rowH = 152;
    const cols = 4;
    let maxBottom = 420;

    const tileHtmlList = tiles.map((tile, idx) => {
      const savedPos = tile.kind === 'up' ? null : posMap[tile.key];
      const defX = 18 + (idx % cols) * colW;
      const defY = 18 + Math.floor(idx / cols) * rowH;
      const x = Number.isFinite(savedPos?.x) ? Math.max(8, savedPos.x) : defX;
      const y = Number.isFinite(savedPos?.y) ? Math.max(8, savedPos.y) : defY;
      maxBottom = Math.max(maxBottom, y + 150);

      if (tile.kind === 'up') {
        return `<div class="studio-desk-tile is-up" style="left:${x}px;top:${y}px;"
                     data-action="lib-select-folder" data-folder="__all__"
                     data-lib-drop-kind="uncat" data-folder-drop="__uncat__"
                     title="Kliknij, aby wrócić na Pulpit. Upuść tu utwór, aby wypiąć go z folderu.">
          <div class="studio-desk-tile-icon">↖</div>
          <div class="studio-desk-tile-title">Wróć na Pulpit</div>
          <div class="studio-desk-tile-sub">Katalog nadrzędny</div>
        </div>`;
      }

      if (tile.kind === 'folder') {
        const preview = tile.previewNames.length > 0
          ? tile.previewNames.map(nm => `<span class="studio-desk-mini-item">${escapeHtml(nm)}</span>`).join('')
          : `<span class="studio-desk-mini-item muted">Pusty folder</span>`;
        return `<div class="studio-desk-tile is-folder ${tile.isDemoFolder ? 'is-demo' : ''}"
                     style="left:${x}px;top:${y}px;"
                     data-desktop-key="${escapeHtml(tile.key)}"
                     data-desktop-kind="folder"
                     data-lib-drop-kind="folder"
                     data-folder="${escapeHtml(tile.folderName)}"
                     title="Kliknij dwukrotnie, aby otworzyć folder. Przeciągnij, aby przestawić na pulpicie lub upuść utwór do środka.">
          <div class="studio-desk-folder-tab"></div>
          <div class="studio-desk-tile-head">
            <span class="studio-desk-tile-icon">${uiIcon('folder')}</span>
            <strong class="studio-desk-tile-title">${escapeHtml(tile.folderName)}</strong>
            <span class="studio-desk-count">${tile.count}</span>
          </div>
          <div class="studio-desk-preview-list">${preview}</div>
          <div class="studio-desk-tile-actions">
            <button type="button" class="studio-btn sm" data-action="lib-select-folder" data-folder="${escapeHtml(tile.folderName)}">Otwórz folder</button>
          </div>
        </div>`;
      }

      const pr = tile.project;
      const isDemo = tile.kind === 'demo';
      const title = pr.name || pr.title || pr.song?.title || 'Projekt Studio TAB';
      const artist = pr.song?.artist || (isDemo ? 'Przykład wbudowany' : 'Apka Gitarowa');
      const bpm = pr.song?.tempoBpm || 120;
      const barCnt = pr.song ? getMasterMeasureCount(pr.song) : 0;
      const isCurrent = isDemo ? (!activeProjectId && activeDemoId === pr.demoKey) : (activeProjectId === pr.id);

      return `<div class="studio-desk-tile ${isDemo ? 'is-demo' : 'is-project'} ${isCurrent ? 'active-song' : ''}"
                   style="left:${x}px;top:${y}px;"
                   data-desktop-key="${escapeHtml(tile.key)}"
                   data-desktop-kind="${isDemo ? 'demo' : 'project'}"
                   ${isDemo ? `data-demo-key="${escapeHtml(pr.demoKey)}"` : `data-lib-project-id="${escapeHtml(pr.id)}" data-lib-drop-kind="project"`}
                   title="Przeciągnij, aby ułożyć na pulpicie · Kliknij dwukrotnie lub „Otwórz”, aby wczytać">
        <div class="studio-desk-tile-head">
          <span class="studio-desk-tile-icon">${uiIcon('score')}</span>
          <strong class="studio-desk-tile-title">${escapeHtml(title)}</strong>
          <span class="studio-lib-src-badge ${isDemo ? 'demo' : ''}">${isDemo ? 'Demo' : 'TAB'}</span>
        </div>
        <div class="studio-desk-tile-sub">${escapeHtml(artist)} · ${bpm} BPM · ${barCnt} t.</div>
        <div class="studio-desk-tile-actions">
          ${isDemo ? `
            <button type="button" class="studio-btn sm ${isCurrent ? 'primary' : ''}" data-action="lib-open-demo" data-demo="${escapeHtml(pr.demoKey)}">Otwórz</button>
            <button type="button" class="studio-btn sm" data-action="lib-clone-demo" data-demo="${escapeHtml(pr.demoKey)}" title="Zapisz kopię w moich projektach">+ Kopia</button>
          ` : `
            <button type="button" class="studio-btn sm ${isCurrent ? 'primary' : ''}" data-action="lib-open-project" data-id="${escapeHtml(pr.id)}">Otwórz</button>
            <button type="button" class="studio-btn sm" data-action="lib-export-project" data-id="${escapeHtml(pr.id)}" title="Eksportuj">${uiIcon('upload')}</button>
            <button type="button" class="studio-btn sm danger" data-action="lib-delete-project" data-id="${escapeHtml(pr.id)}" title="Usuń">${uiIcon('trash')}</button>
          `}
        </div>
      </div>`;
    }).join('');

    return `<div id="studioDesktopCanvas" class="studio-desktop-canvas" style="min-height:${maxBottom}px;">
      ${tileHtmlList}
    </div>`;
  };

  const showDesktopMode = (viewMode === 'desktop' && !String(query || '').trim());
  const cardsHtml = visible.length > 0
    ? visible.map(renderGridCard).join('')
    : `<div class="studio-lib-empty">
        <strong>${userList.length === 0 ? 'Brak własnych utworów w tym widoku' : 'Brak pasujących utworów'}</strong>
        <span>Przeciągnij tu pliki <code>.gitara-studio.json</code>, <code>.gitara-tab.json</code> lub <code>.mid</code> albo wybierz szablon powyżej.</span>
      </div>`;

  const activeFolderLabel = (effFolder === '__all__')
    ? 'Wszystkie elementy'
    : (effFolder === '__uncat__' ? 'Bez katalogu' : effFolder);

  return `<div id="studioLibraryPanel" class="studio-lib-panel${fullPage ? ' fullpage' : ''}">
    <div class="studio-hub-templates">
      <div class="studio-hub-tpl-lead">
        <span class="section-label" style="margin:0;">UTWÓRZ NOWY LUB OTWÓRZ</span>
        ${hasOpenSong ? `<button type="button" class="studio-btn sm primary" data-action="toggle-library">${uiIcon('play')} Wróć do: ${escapeHtml(activeSongTitle || 'Edytora TAB')}</button>` : ''}
      </div>
      <div class="studio-hub-tpl-row">
        <button type="button" class="studio-hub-tpl-card primary-tpl" data-action="lib-template-new" data-template="guitar_drums">
          <span class="studio-hub-tpl-ico">${uiIcon('file-plus')}</span>
          <span class="studio-hub-tpl-meta"><strong>Pusty projekt</strong><small>Gitara + Perkusja · 4/4</small></span>
        </button>
        <button type="button" class="studio-hub-tpl-card" data-action="lib-template-new" data-template="guitar_solo">
          <span class="studio-hub-tpl-ico">${uiIcon('guitar')}</span>
          <span class="studio-hub-tpl-meta"><strong>Gitara solo</strong><small>1 ścieżka gitarowa</small></span>
        </button>
        <button type="button" class="studio-hub-tpl-card" data-action="lib-template-new" data-template="bass_drums">
          <span class="studio-hub-tpl-ico">${uiIcon('layers')}</span>
          <span class="studio-hub-tpl-meta"><strong>Sekcja rytmiczna</strong><small>Bas 4-str. + Perkusja</small></span>
        </button>
        <button type="button" class="studio-hub-tpl-card" data-action="import-json-trigger">
          <span class="studio-hub-tpl-ico">${uiIcon('folder')}</span>
          <span class="studio-hub-tpl-meta"><strong>Otwórz z dysku</strong><small>Plik .gp5/.gp4/.gp3, .mid, .json</small></span>
        </button>
      </div>
    </div>

    <div class="studio-lib-head">
      <div class="studio-lib-breadcrumbs">
        <button type="button" class="studio-btn sm ${effFolder === '__all__' ? 'active' : ''}" data-action="lib-select-folder" data-folder="__all__" data-lib-drop-kind="uncat" title="Pulpit główny (możesz tu upuścić utwór, aby wyjąć go z folderu)">
          ${uiIcon('grid')} Pulpit (${userList.length} własnych + ${demoItems.length} Demo)
        </button>
        ${effFolder !== '__all__' ? `<span class="studio-crumb-sep">›</span><span class="studio-crumb-cur">${uiIcon('folder')} ${escapeHtml(activeFolderLabel)}</span>` : ''}
      </div>
      <div class="studio-lib-actions">
        <div class="studio-dual-mode-switch" title="Przełącz widok Pulpit / Siatka">
          <button type="button" class="${viewMode === 'desktop' ? 'active' : ''}" data-action="lib-set-view-mode" data-mode="desktop">Pulpit</button>
          <button type="button" class="${viewMode !== 'desktop' ? 'active' : ''}" data-action="lib-set-view-mode" data-mode="grid">Siatka</button>
        </div>
        <input id="studioLibSearchInput" type="search" class="studio-lib-search" placeholder="Szukaj tytułu, artysty, folderu..."
               value="${escapeHtml(query)}" data-action="lib-search">
        <button type="button" class="studio-btn sm primary" data-action="save-project-local">${uiIcon('save')} Zapisz bieżący</button>
        <button type="button" class="studio-btn sm" data-action="lib-new-folder">${uiIcon('plus')} Folder</button>
        ${showDesktopMode ? `<button type="button" class="studio-btn sm" data-action="lib-reset-desktop-layout" title="Wyrównaj kafelki na pulpicie do siatki">${uiIcon('grid')} Wyrównaj</button>` : ''}
      </div>
    </div>

    <div class="studio-lib-folders">
      <button type="button" class="studio-lib-folder-pill ${effFolder === '__all__' ? 'active' : ''}" data-action="lib-select-folder" data-folder="__all__">
        ${uiIcon('layers')} <span>Wszystkie</span> <small>(${allItems.length})</small>
      </button>
      <div class="studio-lib-folder-pill ${effFolder === '__uncat__' ? 'active' : ''}" data-lib-drop-kind="uncat" data-folder="__uncat__"
           title="Przeciągnij tu utwór, aby odpiąć go od folderu">
        <button type="button" class="studio-lib-folder-select" data-action="lib-select-folder" data-folder="__uncat__">
          <span>Bez katalogu</span> <small>(${uncatCount})</small>
        </button>
      </div>
      ${folderPillsHtml}
      <div class="studio-lib-drop-new" data-lib-drop-kind="new-folder"
           title="Upuść tu dowolny utwór, aby utworzyć nowy folder i przenieść go do środka">
        ${uiIcon('plus')} Nowy folder — przeciągnij tu utwór
      </div>
    </div>

    ${showDesktopMode ? renderDesktopCanvasHtml() : `<div class="studio-lib-grid">${cardsHtml}</div>`}

    <div class="studio-lib-demos">
      <span class="section-label" style="margin:0;">FOLDER DEMO (SZYBKI START):</span>
      ${demoItems.map(d => `<button type="button" class="studio-btn sm ${!activeProjectId && activeDemoId === d.demoKey ? 'active' : ''}" data-action="lib-open-demo" data-demo="${escapeHtml(d.demoKey)}">${escapeHtml(d.name)}</button>`).join('')}
    </div>
  </div>`;
}
