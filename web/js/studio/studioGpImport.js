/**
 * Natywny, w 100% offline parser plików Guitar Pro (.gp3 / .gp4 / .gp5) do modelu StudioSong.
 * Obsługuje wersje GP3, GP4, GP5.00 oraz GP5.10 (bez zależności zewnętrznych).
 */
import {
  MAX_STUDIO_TRACKS,
  createBeat,
  createEmptyBeat,
  createEmptyMeasure,
  createTrackPreset,
  durationToQuarterNotes,
  normalizeMetronomePattern
} from './studioModel.js';
import { createEmptyDrumGrid } from './studioDrumBlocks.js';

const MAX_IMPORT_MEASURES_PARSE = 1024;
const MAX_IMPORT_BARS = 256;

const MAJOR_FIFTHS_TO_PC = {
  '-7': 11, '-6': 6, '-5': 1, '-4': 8, '-3': 3, '-2': 10, '-1': 5,
  '0': 0,
  '1': 7, '2': 2, '3': 9, '4': 4, '5': 11, '6': 6, '7': 1
};

const MINOR_FIFTHS_TO_PC = {
  '-7': 8, '-6': 3, '-5': 10, '-4': 5, '-3': 0, '-2': 7, '-1': 2,
  '0': 9,
  '1': 4, '2': 11, '3': 6, '4': 1, '5': 8, '6': 3, '7': 10
};

function decodeGpText(bytes) {
  if (!bytes || bytes.length === 0) return '';
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  if (end === 0) return '';
  const slice = bytes.subarray(0, end);
  if (typeof TextDecoder === 'function') {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(slice).replace(/\0+/g, '').trim();
    } catch (_) {
      try {
        return new TextDecoder('windows-1250').decode(slice).replace(/\0+/g, '').trim();
      } catch (_2) {
        try {
          return new TextDecoder('latin1').decode(slice).replace(/\0+/g, '').trim();
        } catch (_3) {
          // fallback below
        }
      }
    }
  }
  let s = '';
  for (let i = 0; i < slice.length; i++) s += String.fromCharCode(slice[i]);
  return s.replace(/\0+/g, '').trim();
}

function gmDrumNoteToLane(noteNum) {
  if (noteNum === 35 || noteNum === 36) return 'kick';
  if ([37, 38, 39, 40, 41, 43, 45, 47, 48, 50].includes(noteNum)) return 'snare';
  if ([49, 52, 55, 57].includes(noteNum)) return 'crash';
  if ([51, 53, 59].includes(noteNum)) return 'ride';
  return 'hihat';
}

function mapProgramToTonePreset(prog, roleKind) {
  if (roleKind === 'bass') return 'bass';
  if (roleKind === 'keys') return 'piano';
  if (prog === 24) return 'nylon';
  if (prog === 25) return 'acoustic';
  if (prog >= 26 && prog <= 28) return 'clean';
  if (prog >= 29 && prog <= 31) return 'overdrive';
  if (prog >= 32 && prog <= 39) return 'bass';
  return 'clean';
}

function classifyGpTrackRole(trackInfo) {
  if (trackInfo.isPercussion || trackInfo.channel === 10) return 'drums';
  const prog = trackInfo.midiProgram;
  const nameLower = String(trackInfo.name || '').toLowerCase();
  if ((prog >= 32 && prog <= 39) || trackInfo.stringCount === 4 || /\bbass\b|\bbas\b/.test(nameLower)) {
    return 'bass';
  }
  if ((prog >= 0 && prog <= 23) || (prog >= 80 && prog <= 95) || /\bpiano\b|\bkeys\b|\borgan\b|\bsynth\b|\bklawisz\b/.test(nameLower)) {
    return 'keys';
  }
  return 'guitar';
}

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return new Uint8Array(input || 0);
}

class GpReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = 0;
    this.len = bytes.length;
  }

  ensure(n) {
    if (n < 0 || this.pos + n > this.len) {
      throw new Error(`Nieoczekiwany koniec pliku Guitar Pro (offset ${this.pos}, potrzebne ${n} B, rozmiar ${this.len} B).`);
    }
  }

  skip(n) {
    this.ensure(n);
    this.pos += n;
  }

  readU8() {
    this.ensure(1);
    return this.bytes[this.pos++];
  }

  readI8() {
    this.ensure(1);
    const v = this.dv.getInt8(this.pos);
    this.pos += 1;
    return v;
  }

  readI16() {
    this.ensure(2);
    const v = this.dv.getInt16(this.pos, true);
    this.pos += 2;
    return v;
  }

  readI32() {
    this.ensure(4);
    const v = this.dv.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }

  readByteSizeString(maxLen) {
    this.ensure(1 + maxLen);
    const strLen = Math.min(this.readU8(), maxLen);
    const start = this.pos;
    this.pos += maxLen;
    return decodeGpText(this.bytes.subarray(start, start + strLen));
  }

  readIntSizeString() {
    const strLen = this.readI32();
    if (strLen <= 0) return '';
    this.ensure(strLen);
    const start = this.pos;
    this.pos += strLen;
    return decodeGpText(this.bytes.subarray(start, start + strLen));
  }

  readIntByteSizeString() {
    const totalSize = this.readI32();
    if (totalSize <= 0) return '';
    this.ensure(totalSize);
    const start = this.pos;
    const strLen = this.readU8();
    const readLen = Math.min(strLen, Math.max(0, totalSize - 1));
    const text = decodeGpText(this.bytes.subarray(this.pos, this.pos + readLen));
    this.pos = start + totalSize;
    return text;
  }
}

/**
 * Wykrywa wersję pliku Guitar Pro na podstawie pierwszych bajtów.
 */
export function detectGuitarProVersion(input) {
  const bytes = toUint8Array(input);
  if (bytes.length < 4) {
    throw new Error('Plik jest zbyt mały, aby był poprawnym plikiem Guitar Pro.');
  }
  const magic4 = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic4 === 'BCFZ' || magic4 === 'BCFS' || (bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04)) {
    throw new Error('Format .gpx / .gp (Guitar Pro 6–8) nie jest jeszcze obsługiwany. Zapisz plik jako .gp5 (np. w TuxGuitar) lub .mid i wczytaj ponownie.');
  }
  if (bytes.length < 31) {
    throw new Error('Niepoprawny nagłówek pliku Guitar Pro.');
  }
  const strLen = Math.min(bytes[0], 30);
  const versionStr = decodeGpText(bytes.subarray(1, 1 + strLen));
  if (!/^FICHIER GUITAR PRO/i.test(versionStr)) {
    throw new Error(`Nieobsługiwany nagłówek pliku Guitar Pro: „${versionStr || 'brak'}”.`);
  }
  let major = 0;
  let minor = 0;
  const vm = versionStr.match(/v(\d+)\.(\d+)/i);
  if (vm) {
    major = parseInt(vm[1], 10) || 0;
    minor = parseInt(vm[2], 10) || 0;
  } else {
    const lm = versionStr.match(/L(\d+)\.(\d+)/i);
    if (lm) {
      major = parseInt(lm[1], 10) || 0;
      minor = parseInt(lm[2], 10) || 0;
    }
  }
  if (![3, 4, 5].includes(major)) {
    throw new Error(`Nieobsługiwana wersja Guitar Pro: „${versionStr}” (obsługiwane: GP3, GP4, GP5).`);
  }
  return { versionStr, major, minor };
}

function keySigToRootAndScale(keySig, isMinor) {
  const k = String(Math.max(-7, Math.min(7, Math.round(Number(keySig) || 0))));
  if (isMinor) {
    return {
      keyRootPc: MINOR_FIFTHS_TO_PC[k] ?? 9,
      keyScaleId: 'natural_minor'
    };
  }
  return {
    keyRootPc: MAJOR_FIFTHS_TO_PC[k] ?? 0,
    keyScaleId: 'major'
  };
}

function chooseBestTrackIndices(parsedTracks, maxCount) {
  if (parsedTracks.length <= maxCount) {
    return parsedTracks.map((_, idx) => idx);
  }
  const scored = parsedTracks.map((tr, idx) => {
    const noteCount = tr.noteCount || 0;
    let priority = 0;
    if (noteCount > 0) {
      if (tr.roleKind === 'guitar') priority = 3000;
      else if (tr.roleKind === 'bass') priority = 2500;
      else if (tr.roleKind === 'drums') priority = 2200;
      else priority = 1500;
    }
    return { idx, roleKind: tr.roleKind, noteCount, priority };
  });

  const picked = new Set();
  const pickByRole = (role, limit) => {
    const candidates = scored
      .filter(s => s.roleKind === role && s.noteCount > 0 && !picked.has(s.idx))
      .sort((a, b) => (b.noteCount - a.noteCount) || (a.idx - b.idx));
    for (const c of candidates) {
      if (picked.size >= maxCount || limit <= 0) break;
      picked.add(c.idx);
      limit--;
    }
  };

  pickByRole('guitar', 3);
  pickByRole('bass', 1);
  pickByRole('drums', 1);

  if (picked.size < maxCount) {
    const rest = scored
      .filter(s => !picked.has(s.idx))
      .sort((a, b) => (b.priority - a.priority) || (b.noteCount - a.noteCount) || (a.idx - b.idx));
    for (const c of rest) {
      if (picked.size >= maxCount) break;
      picked.add(c.idx);
    }
  }

  return Array.from(picked).sort((a, b) => a - b);
}

/**
 * Parsuje plik Guitar Pro (.gp3 / .gp4 / .gp5) i zwraca obiekt StudioSong.
 */
export function parseGuitarProToStudioSong(arrayBuffer, fallbackTitle = 'Import Guitar Pro') {
  const bytes = toUint8Array(arrayBuffer);
  const { major, minor } = detectGuitarProVersion(bytes);
  const r = new GpReader(bytes);

  // 1. Wersja (1 bajt długości + 30 bajtów bufora)
  r.readByteSizeString(30);

  // 2. Metadane utworu
  const title = r.readIntByteSizeString();
  r.readIntByteSizeString(); // subtitle
  const artist = r.readIntByteSizeString();
  const album = r.readIntByteSizeString();
  if (major >= 5) {
    r.readIntByteSizeString(); // words
    r.readIntByteSizeString(); // music
  } else {
    r.readIntByteSizeString(); // author
  }
  r.readIntByteSizeString(); // copyright
  r.readIntByteSizeString(); // tab
  r.readIntByteSizeString(); // instructions

  const noticeCount = Math.max(0, Math.min(256, r.readI32()));
  for (let i = 0; i < noticeCount; i++) {
    r.readIntByteSizeString();
  }

  // 3. Triplet feel (GP3/4) + Lyrics (GP4/5) + RSE Master Effect (GP5.10) + Page setup (GP5)
  if (major < 5) {
    r.readU8(); // tripletFeel
  }
  if (major >= 4) {
    r.readI32(); // lyricTrack
    for (let i = 0; i < 5; i++) {
      r.readI32(); // starting measure
      r.readIntSizeString(); // lyric line
    }
  }
  if (major === 5 && minor >= 10) {
    r.skip(4 + 4 + 11); // RSE master effect (19 B)
  }
  if (major >= 5) {
    r.skip(6 * 4 + 4 + 2); // page size, margins, score size, flags
    for (let i = 0; i < 10; i++) {
      r.readIntByteSizeString(); // header / footer strings
    }
  }

  // 4. Tempo i tonacja
  let tempoBpm = 120;
  let keySig = 0;
  let keyIsMinor = false;
  if (major === 3) {
    tempoBpm = r.readI32();
    keySig = r.readI32();
  } else if (major === 4) {
    tempoBpm = r.readI32();
    keySig = r.readI32();
    r.skip(1); // octave
  } else {
    r.readIntByteSizeString(); // tempo name
    tempoBpm = r.readI32();
    if (minor >= 10) r.skip(1); // hideTempo
    keySig = r.readI8();
    r.skip(4); // octave (i32)
  }
  tempoBpm = Math.max(30, Math.min(280, Math.round(Number(tempoBpm) || 120)));

  // 5. 64 kanały MIDI (4 porty × 16 kanałów)
  const midiChannels = new Array(64);
  for (let ch = 0; ch < 64; ch++) {
    const program = r.readI32();
    const volume = r.readU8();
    const balance = r.readU8();
    r.skip(6); // chorus, reverb, phaser, tremolo, 2x blank
    midiChannels[ch] = {
      program: Math.max(0, Math.min(127, program)),
      volume,
      balance
    };
  }

  // 6. Directions + Master Reverb (GP5)
  if (major >= 5) {
    r.skip(38 + 4);
  }

  const measureCount = r.readI32();
  const trackCount = r.readI32();
  if (measureCount <= 0 || trackCount <= 0) {
    throw new Error('Plik Guitar Pro nie zawiera żadnych taktów ani ścieżek.');
  }
  if (measureCount > MAX_IMPORT_MEASURES_PARSE) {
    throw new Error(`Plik Guitar Pro ma zbyt wiele taktów (${measureCount} > ${MAX_IMPORT_MEASURES_PARSE}).`);
  }
  if (trackCount > 64) {
    throw new Error(`Nieprawidłowa liczba ścieżek w pliku Guitar Pro: ${trackCount}.`);
  }

  // 7. Nagłówki taktów
  const measureHeaders = [];
  let curNum = 4;
  let curDen = 4;
  let foundKeyFromMeasure = false;
  for (let mIdx = 0; mIdx < measureCount; mIdx++) {
    if (major >= 5 && mIdx > 0) r.skip(1);
    const flags = r.readU8();
    if (flags & 0x01) {
      const n = r.readU8();
      if (n >= 1 && n <= 32) curNum = n;
    }
    if (flags & 0x02) {
      const d = r.readU8();
      if ([1, 2, 4, 8, 16, 32].includes(d)) curDen = d;
    }
    const repeatOpen = Boolean(flags & 0x04);
    let repeatClose = 0;
    if (flags & 0x08) {
      const rawRep = r.readU8();
      repeatClose = major >= 5 ? Math.max(2, rawRep) : Math.max(2, rawRep + 1);
    }

    let voltaMask = 0;
    let sectionMarker = '';
    let tripletFeel = 0;
    if (major < 5) {
      if (flags & 0x10) voltaMask = r.readU8();
      if (flags & 0x20) {
        sectionMarker = r.readIntByteSizeString();
        r.skip(4); // marker color
      }
      if (flags & 0x40) {
        const k = r.readI8();
        const isMin = r.readI8();
        if (!foundKeyFromMeasure && mIdx === 0) {
          keySig = k;
          keyIsMinor = Boolean(isMin);
          foundKeyFromMeasure = true;
        }
      }
    } else {
      if (flags & 0x20) {
        sectionMarker = r.readIntByteSizeString();
        r.skip(4); // marker color
      }
      if (flags & 0x40) {
        const k = r.readI8();
        const isMin = r.readI8();
        if (!foundKeyFromMeasure && mIdx === 0) {
          keySig = k;
          keyIsMinor = Boolean(isMin);
          foundKeyFromMeasure = true;
        }
      }
      if (flags & 0x10) voltaMask = r.readU8();
      if (flags & 0x03) r.skip(4); // beams
      if (!(flags & 0x10)) r.skip(1); // blank byte when no volta
      tripletFeel = r.readU8();
    }

    measureHeaders.push({
      numerator: curNum,
      denominator: curDen,
      repeatOpen,
      repeatClose,
      voltaMask,
      sectionMarker,
      isDoubleBar: Boolean(flags & 0x80),
      tripletFeel: Math.max(0, Math.min(3, tripletFeel))
    });
  }

  // Pomocnik RSE Instrument (GP5)
  const skipRseInstrument = (withExtras) => {
    r.skip(12); // instrument, unknown, soundBank (3 x i32)
    if (minor === 0) {
      r.skip(3); // GP5.00: i16 + u8 (15 B razem)
    } else {
      r.skip(4); // GP5.10: effectNumber (i32) (16 B razem)
    }
    if (withExtras && minor >= 10) {
      r.skip(4); // EQ (GP5.10)
      r.readIntByteSizeString(); // effect name
      r.readIntByteSizeString(); // effect category
    }
  };

  // 8. Nagłówki ścieżek
  const trackInfos = [];
  for (let tIdx = 0; tIdx < trackCount; tIdx++) {
    if (major >= 5 && (tIdx === 0 || minor === 0)) r.skip(1);
    const flags1 = r.readU8();
    const isPercussion = Boolean(flags1 & 0x01);
    const name = r.readByteSizeString(40);
    const rawStrCount = r.readI32();
    const stringCount = Math.max(1, Math.min(7, rawStrCount || 6));
    const rawStrings = [];
    for (let i = 0; i < 7; i++) {
      rawStrings.push(r.readI32());
    }
    // GP zapisuje struny od najwyższej (1) do najniższej — odwracamy do Studio TAB (0 = najniższa)
    const openStringMidis = [];
    for (let i = stringCount - 1; i >= 0; i--) {
      openStringMidis.push(Math.max(20, Math.min(90, rawStrings[i] || 40)));
    }
    const port = r.readI32();
    const channel = r.readI32(); // 1-indexed (10 = perkusja GM)
    r.readI32(); // fxChannel
    const frets = Math.max(12, Math.min(30, r.readI32() || 24));
    const capo = Math.max(0, Math.min(12, r.readI32() || 0));
    r.skip(4); // color

    if (major >= 5) {
      r.skip(2 + 1 + 1 + 1 + 12 + 12); // flags2, autoAccent, bank, humanize, 3x i32, 12B (29 B)
      skipRseInstrument(true);
    }

    const chIdx = Math.max(0, Math.min(63, (Math.max(1, port) - 1) * 16 + (Math.max(1, channel) - 1)));
    const mc = midiChannels[chIdx] || { program: 25, volume: 13 };
    const info = {
      name: name || `Ścieżka ${tIdx + 1}`,
      isPercussion: isPercussion || channel === 10,
      stringCount,
      openStringMidis,
      port,
      channel,
      frets,
      capo,
      midiProgram: mc.program,
      volume: mc.volume > 0 ? Math.max(0.15, Math.min(1.0, mc.volume / 16)) : 0.85,
      noteCount: 0,
      rawMeasures: []
    };
    info.roleKind = classifyGpTrackRole(info);
    trackInfos.push(info);
  }
  if (major >= 5) {
    r.skip(minor === 0 ? 2 : 1);
  }

  // Pomocniki czytania zawartości taktów
  const readBend = () => {
    r.skip(1); // type
    r.skip(4); // value
    const nPts = Math.max(0, r.readI32());
    const pts = [];
    for (let i = 0; i < nPts; i++) {
      const pos = r.readI32();
      const val = r.readI32();
      r.skip(1); // vibrato
      pts.push({ pos: Math.max(0, Math.min(60, pos)), val: Math.max(-200, Math.min(400, val)) });
    }
    return pts;
  };

  const readChord = () => {
    const newFmt = r.readU8();
    if (newFmt === 0) {
      const name = r.readIntByteSizeString();
      const firstFret = r.readI32();
      if (firstFret !== 0) r.skip(24);
      return name;
    }
    r.skip(1 + 3 + 1 + 1 + 1 + 4 + 4 + 1); // sharp, blank(3), root, type, extension, bass, tonality, add
    const name = r.readByteSizeString(20);
    r.skip(2 + 3 + 4); // blank(2), fifth, ninth, eleventh, firstFret
    r.skip(major >= 5 ? 28 : 24); // 7 vs 6 frets (i32)
    r.skip(1 + 5 + 5 + 5 + 7 + 1 + 7 + 1); // barres, omissions, fingering, show
    return name;
  };

  const readBeatEffects = () => {
    const fx = { brushStroke: '', pickStroke: 0, whammyPoints: null };
    if (major === 3) {
      const b1 = r.readU8();
      if (b1 & 0x20) {
        const slap = r.readU8();
        if (slap === 0) readBend();
        else r.skip(4);
      }
      if (b1 & 0x40) {
        const d = r.readU8();
        const u = r.readU8();
        if (d > 0) fx.brushStroke = 'down';
        else if (u > 0) fx.brushStroke = 'up';
      }
      return fx;
    }
    const b1 = r.readU8();
    const b2 = r.readU8();
    if (b1 & 0x20) r.readU8(); // slap/pop/tap
    if (b2 & 0x04) {
      const pts = readBend();
      if (pts.length >= 2) fx.whammyPoints = pts;
    }
    if (b1 & 0x40) {
      const d = r.readU8();
      const u = r.readU8();
      if (d > 0) fx.brushStroke = 'down';
      else if (u > 0) fx.brushStroke = 'up';
    }
    if (b2 & 0x02) {
      fx.pickStroke = r.readI8();
    }
    return fx;
  };

  const readMixTableChange = () => {
    r.readI8(); // instrument
    if (major >= 5) {
      skipRseInstrument(false);
    }
    const vol = r.readI8();
    const bal = r.readI8();
    const cho = r.readI8();
    const rev = r.readI8();
    const pha = r.readI8();
    const tre = r.readI8();
    if (major >= 5) r.readIntByteSizeString(); // tempo name
    const tempo = r.readI32();
    if (vol >= 0) r.skip(1);
    if (bal >= 0) r.skip(1);
    if (cho >= 0) r.skip(1);
    if (rev >= 0) r.skip(1);
    if (pha >= 0) r.skip(1);
    if (tre >= 0) r.skip(1);
    if (tempo >= 0) {
      r.skip(1);
      if (major === 5 && minor >= 10) r.skip(1); // hideTempo
    }
    if (major >= 4) r.skip(1); // allTracksFlags
    if (major >= 5) {
      r.skip(1); // wah
      if (minor >= 10) {
        r.readIntByteSizeString();
        r.readIntByteSizeString();
      }
    }
  };

  const readNoteEffects = () => {
    const out = {
      hammerOn: false,
      letRing: false,
      staccato: false,
      palmMute: false,
      slide: false,
      harmonicType: 0,
      trill: false,
      vibrato: false,
      bendPoints: null
    };
    if (major === 3) {
      const fx1 = r.readU8();
      if (fx1 & 0x01) out.bendPoints = readBend();
      if (fx1 & 0x02) out.hammerOn = true;
      if (fx1 & 0x04) out.slide = true;
      if (fx1 & 0x08) out.letRing = true;
      if (fx1 & 0x10) r.skip(4); // grace note
      return out;
    }
    const fx1 = r.readU8();
    const fx2 = r.readU8();
    if (fx1 & 0x01) out.bendPoints = readBend();
    if (fx1 & 0x02) out.hammerOn = true;
    if (fx1 & 0x08) out.letRing = true;
    if (fx1 & 0x10) {
      r.skip(major >= 5 ? 5 : 4); // grace note
    }
    if (fx2 & 0x01) out.staccato = true;
    if (fx2 & 0x02) out.palmMute = true;
    if (fx2 & 0x04) r.skip(1); // tremolo picking
    if (fx2 & 0x08) {
      r.skip(1); // slide flags
      out.slide = true;
    }
    if (fx2 & 0x10) {
      const hType = r.readU8();
      out.harmonicType = Math.max(1, Math.min(5, hType || 1));
      if (major >= 5) {
        if (hType === 2) r.skip(3); // artificial harmonic
        else if (hType === 3) r.skip(1); // tapped harmonic fret
      }
    }
    if (fx2 & 0x20) {
      r.skip(2); // trill fret + period
      out.trill = true;
    }
    if (fx2 & 0x40) out.vibrato = true;
    return out;
  };

  const readNote = (strIdx) => {
    const nf = r.readU8();
    const noteType = (nf & 0x20) ? r.readU8() : 1;
    if (major < 5 && (nf & 0x01)) r.skip(2); // timeIndependentDuration
    const dyn = (nf & 0x10) ? r.readI8() : 6;
    const fret = (nf & 0x20) ? r.readI8() : 0;
    if (nf & 0x80) r.skip(2); // fingering
    if (major >= 5 && (nf & 0x01)) r.skip(8); // durationPercent double
    if (major >= 5) r.readU8(); // flags2
    const fx = (nf & 0x08) ? readNoteEffects() : null;

    const noteObj = {
      string: strIdx,
      fret: Math.max(0, Math.min(127, fret)),
      midi: Math.max(0, Math.min(127, fret)),
      velocity: Math.max(20, Math.min(127, Math.round(50 + Math.max(1, Math.min(8, dyn)) * 9))),
      deadNote: noteType === 3,
      tied: noteType === 2,
      heavyAccented: Boolean(nf & 0x02),
      ghostNote: Boolean(nf & 0x04),
      accented: Boolean(nf & 0x40)
    };
    if (fx) {
      if (fx.hammerOn) noteObj.hammerOn = true;
      if (fx.letRing) noteObj.letRing = true;
      if (fx.staccato) noteObj.staccato = true;
      if (fx.palmMute) noteObj.palmMute = true;
      if (fx.slide) noteObj.slide = true;
      if (fx.harmonicType > 0) noteObj.harmonicType = fx.harmonicType;
      if (fx.trill) noteObj.trill = true;
      if (fx.vibrato) noteObj.vibrato = true;
      if (Array.isArray(fx.bendPoints) && fx.bendPoints.length >= 2) {
        noteObj.bendPoints = fx.bendPoints;
      }
    }
    return noteObj;
  };

  const readVoice = (trackInfo) => {
    const beatCount = Math.max(0, r.readI32());
    const beats = [];
    for (let bIdx = 0; bIdx < beatCount; bIdx++) {
      const bf = r.readU8();
      let isRest = false;
      if (bf & 0x40) {
        const status = r.readU8();
        isRest = (status === 0x02 || status === 0x00);
      }
      const rawDur = r.readI8();
      const duration = Math.max(-2, Math.min(4, rawDur));
      let tupletNum = 0;
      let tupletDen = 0;
      if (bf & 0x20) {
        tupletNum = Math.max(0, r.readI32());
        if (tupletNum === 3) tupletDen = 2;
        else if (tupletNum === 5 || tupletNum === 6 || tupletNum === 7) tupletDen = 4;
        else if (tupletNum > 1) tupletDen = tupletNum - 1;
      }
      let chordSymbol = '';
      if (bf & 0x02) chordSymbol = readChord();
      let text = '';
      if (bf & 0x04) text = r.readIntByteSizeString();
      const beatFx = (bf & 0x08) ? readBeatEffects() : null;
      if (bf & 0x10) readMixTableChange();

      const stringBits = r.readU8();
      const notes = [];
      for (let bit = 6; bit >= 0; bit--) {
        if (stringBits & (1 << bit)) {
          const gpStr = 6 - bit;
          const mappedStr = Math.max(0, Math.min(trackInfo.stringCount - 1, trackInfo.stringCount - 1 - gpStr));
          notes.push(readNote(mappedStr));
        }
      }

      if (major >= 5) {
        const flags2 = r.readI16();
        if (flags2 & 0x0800) r.skip(1); // breakSecondaryTuplet
      }

      const beat = createBeat({
        duration,
        dotted: Boolean(bf & 0x01),
        tupletNumerator: tupletNum,
        tupletDenominator: tupletDen,
        isRest: isRest || notes.length === 0,
        chordSymbol: chordSymbol || '',
        text: text || '',
        brushStroke: beatFx?.brushStroke || '',
        pickStroke: beatFx?.pickStroke || 0,
        notes: isRest ? [] : notes
      });
      if (beatFx?.whammyPoints && beat.notes.length > 0) {
        beat.notes[0].whammyPoints = beatFx.whammyPoints;
      }
      beats.push(beat);
    }
    return beats;
  };

  // 9. Zawartość taktów
  for (let mIdx = 0; mIdx < measureCount; mIdx++) {
    for (let tIdx = 0; tIdx < trackCount; tIdx++) {
      const trInfo = trackInfos[tIdx];
      let beats = [];
      if (major >= 5) {
        const v1 = readVoice(trInfo);
        const v2 = readVoice(trInfo);
        r.skip(1); // lineBreak
        const v1HasNotes = v1.some(b => !b.isRest && b.notes.length > 0);
        const v2HasNotes = v2.some(b => !b.isRest && b.notes.length > 0);
        beats = (!v1HasNotes && v2HasNotes) ? v2 : v1;
      } else {
        beats = readVoice(trInfo);
      }

      if (mIdx < MAX_IMPORT_BARS) {
        let measureNotes = 0;
        for (const b of beats) {
          if (!b.isRest) measureNotes += b.notes.length;
        }
        trInfo.noteCount += measureNotes;
        trInfo.rawMeasures.push(beats);
      }
    }
  }

  // 10. Budowa obiektu StudioSong (maks. MAX_STUDIO_TRACKS ścieżek, do 256 taktów)
  const keptBars = Math.min(measureCount, MAX_IMPORT_BARS);
  const { keyRootPc, keyScaleId } = keySigToRootAndScale(keySig, keyIsMinor);
  const chosenIdxs = chooseBestTrackIndices(trackInfos, MAX_STUDIO_TRACKS);
  let guitarSlot = 0;

  const tracks = chosenIdxs.map((origIdx) => {
    const info = trackInfos[origIdx];
    const presetRole = info.roleKind === 'drums'
      ? 'drums'
      : (info.roleKind === 'bass'
        ? 'bass'
        : (info.roleKind === 'keys' ? 'keys' : (guitarSlot++ === 0 ? 'guitar1' : 'guitar2')));
    const tr = createTrackPreset(presetRole, keptBars, measureHeaders[0]?.numerator || 4, measureHeaders[0]?.denominator || 4);
    tr.name = info.name;
    tr.volume = info.volume;
    tr.midiProgram = info.midiProgram;
    tr.tonePreset = mapProgramToTonePreset(info.midiProgram, info.roleKind);
    if (!info.isPercussion && info.roleKind !== 'keys') {
      tr.stringCount = info.stringCount;
      tr.openStringMidis = info.openStringMidis.slice(0, info.stringCount);
      tr.capo = info.capo;
    }

    for (let mIdx = 0; mIdx < keptBars; mIdx++) {
      const hdr = measureHeaders[mIdx] || { numerator: 4, denominator: 4 };
      const rawBeats = info.rawMeasures[mIdx] || [];
      if (info.isPercussion) {
        const m = createEmptyMeasure(hdr.numerator, hdr.denominator, 'rock_8th', true);
        m.repeatOpen = hdr.repeatOpen;
        m.repeatClose = hdr.repeatClose;
        m.voltaMask = hdr.voltaMask;
        m.sectionMarker = hdr.sectionMarker;
        m.isDoubleBar = hdr.isDoubleBar;
        m.tripletFeel = hdr.tripletFeel;
        const grid = createEmptyDrumGrid(hdr.numerator, hdr.denominator, 4);
        const stepQ = (4 / hdr.denominator) / 4;
        let qCursor = 0;
        for (const b of rawBeats) {
          if (!b.isRest && Array.isArray(b.notes)) {
            const sIdx = Math.max(0, Math.min(grid.stepCount - 1, Math.round(qCursor / stepQ)));
            for (const n of b.notes) {
              const gmNum = Number.isFinite(n.midi) ? n.midi : n.fret;
              const lane = gmDrumNoteToLane(gmNum);
              const lvl = n.velocity >= 110 ? 3 : (n.velocity <= 58 ? 1 : 2);
              if (grid.lanes[lane]) {
                grid.lanes[lane][sIdx] = Math.max(grid.lanes[lane][sIdx], lvl);
              }
            }
          }
          qCursor += durationToQuarterNotes(b);
        }
        m.customDrumGrid = grid;
        tr.measures[mIdx] = m;
        continue;
      }

      const m = createEmptyMeasure(hdr.numerator, hdr.denominator);
      m.repeatOpen = hdr.repeatOpen;
      m.repeatClose = hdr.repeatClose;
      m.voltaMask = hdr.voltaMask;
      m.sectionMarker = hdr.sectionMarker;
      m.isDoubleBar = hdr.isDoubleBar;
      m.tripletFeel = hdr.tripletFeel;
      if (rawBeats.length > 0) {
        m.beats = rawBeats.map(b => {
          if (info.roleKind === 'keys' && !b.isRest) {
            return {
              ...b,
              notes: b.notes.slice(0, 4).map(n => {
                const keyMidi = Number.isFinite(n.midi) ? n.midi : n.fret;
                return { ...n, midi: Math.max(21, Math.min(108, keyMidi || 60)) };
              })
            };
          }
          return {
            ...b,
            notes: (b.notes || []).map(n => ({
              ...n,
              midi: undefined,
              fret: Math.max(0, Math.min(24, n.fret))
            }))
          };
        });
      } else {
        m.beats = [createEmptyBeat(0, true)];
      }
      tr.measures[mIdx] = m;
    }
    return tr;
  });

  const cleanTitle = String(title || fallbackTitle || 'Import Guitar Pro')
    .replace(/\.gp[345]$/i, '')
    .trim()
    .slice(0, 120) || 'Import Guitar Pro';

  return {
    title: cleanTitle,
    artist: artist || `Import GP${major}`,
    album: album || '',
    tempoBpm,
    keyRootPc,
    keyScaleId,
    metronomePattern: normalizeMetronomePattern(null, measureHeaders[0]?.numerator || 4),
    tracks
  };
}
