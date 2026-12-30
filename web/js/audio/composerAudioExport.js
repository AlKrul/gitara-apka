/**
 * Eksport audio Kompozytora Progresji (sekcje Intro/Refren oraz cały utwór)
 * do uniwersalnego formatu MP3 (128 kbps, mono, 44.1 kHz) z wykorzystaniem
 * samowystarczalnego modułu @breezystack/lamejs (LGPL-3.0).
 */
import { Mp3Encoder } from '../../vendor/lamejs/lamejs.js';

const POLISH_CHAR_MAP = {
  ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
  Ą: 'A', Ć: 'C', Ę: 'E', Ł: 'L', Ń: 'N', Ó: 'O', Ś: 'S', Ź: 'Z', Ż: 'Z'
};

function transliteratePolish(str) {
  return String(str || '').replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (ch) => POLISH_CHAR_MAP[ch] || ch);
}

function sanitizeSlug(raw, fallback) {
  let out = transliteratePolish(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (out.length > 40) {
    out = out.slice(0, 40).replace(/_+$/g, '');
  }
  return out || fallback;
}

/**
 * Buduje bezpieczną nazwę pliku ASCII dla klipu sekcji lub całego utworu.
 * @param {{ scope?: 'section'|'song', sectionName?: string, songTitle?: string, bpm?: number, ext?: string }} opts
 */
export function buildClipFilename({ scope = 'section', sectionName = '', songTitle = '', bpm = 92, ext = 'mp3' } = {}) {
  const safeExt = (String(ext || 'mp3').toLowerCase() === 'wav') ? 'wav' : 'mp3';
  const safeBpm = Math.max(40, Math.min(200, Math.round(Number(bpm) || 92)));
  let stem;
  if (scope === 'song') {
    const cleanTitle = String(songTitle || '').trim();
    const isMeaningful = cleanTitle.length >= 2 && cleanTitle.toLowerCase() !== 'nowa progresja';
    stem = isMeaningful ? sanitizeSlug(cleanTitle, 'Caly_utwor') : 'Caly_utwor';
  } else {
    stem = sanitizeSlug(sectionName, 'Sekcja');
  }
  return `${stem}_${safeBpm}bpm.${safeExt}`;
}

/**
 * Liczy oś czasu zdarzeń (start, czas trwania, rozstrzelenie kostkowania)
 * z naturalnym wybrzmieniem ostatniego akordu.
 * @param {Array<{ durSec?: number, freqs?: number[] }>} steps
 * @param {{ leadInSec?: number, tailSec?: number }} opts
 */
export function computeComposerClipTimeline(steps, opts = {}) {
  const leadInSec = Number.isFinite(opts.leadInSec) ? Math.max(0, opts.leadInSec) : 0.02;
  const tailSec = Number.isFinite(opts.tailSec) ? Math.max(0.05, opts.tailSec) : 0.75;
  const list = Array.isArray(steps) ? steps.filter((s) => s && Array.isArray(s.freqs) && s.freqs.length > 0) : [];

  const items = [];
  let cursorSec = leadInSec;
  let maxEndSec = leadInSec;

  for (let i = 0; i < list.length; i++) {
    const step = list[i];
    const isLast = (i === list.length - 1);
    const durSec = Math.max(0.18, Number(step.durSec) || 0.65);
    const strumStepSec = Math.min(0.016, Math.max(0.008, durSec * 0.035));
    const noteDur = isLast
      ? Math.min(2.4, Math.max(durSec * 1.1, durSec + 0.50))
      : Math.max(0.22, Math.min(2.6, durSec * 0.96));
    const freqs = step.freqs.filter((f) => Number.isFinite(f) && f > 20);
    if (freqs.length === 0) continue;

    const lastStrumOffset = Math.max(0, freqs.length - 1) * strumStepSec;
    const endSec = cursorSec + lastStrumOffset + noteDur;
    if (endSec > maxEndSec) maxEndSec = endSec;

    items.push({
      step,
      index: i,
      startSec: cursorSec,
      durSec,
      noteDur,
      strumStepSec,
      freqs,
      isLast
    });
    cursorSec += durSec;
  }

  const totalDurationSec = items.length > 0
    ? Math.max(cursorSec + tailSec, maxEndSec + 0.12)
    : leadInSec + tailSec;

  return { items, totalDurationSec };
}

/**
 * Konwertuje próbki Float32 [-1..1] na Int16 z łagodnym wyrównaniem głośności
 * (ochrona przed przesterowaniem i lekkie wzmocnienie cichych nagrań na telefon).
 * @param {Float32Array|number[]} float32
 */
export function float32ToInt16(float32) {
  const len = float32 ? float32.length : 0;
  const out = new Int16Array(len);
  if (len === 0) return out;

  let peak = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(float32[i]);
    if (a > peak) peak = a;
  }

  let scale = 1.0;
  if (peak > 0.95) {
    scale = 0.94 / peak;
  } else if (peak > 0.015 && peak < 0.55) {
    scale = Math.min(3.0, 0.86 / peak);
  }

  for (let i = 0; i < len; i++) {
    const v = Math.max(-1, Math.min(1, float32[i] * scale));
    out[i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
  }
  return out;
}

function concatUint8Chunks(chunks) {
  let total = 0;
  for (let i = 0; i < chunks.length; i++) total += chunks[i].length;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return merged;
}

/**
 * Koduje mono PCM 16-bit do pliku MP3 (MPEG-1/2 Layer III).
 * @param {Int16Array} int16Samples
 * @param {number} sampleRate
 * @param {number} kbps
 * @returns {Uint8Array}
 */
export function encodeMonoPcmToMp3(int16Samples, sampleRate = 44100, kbps = 128) {
  const sr = Number(sampleRate) || 44100;
  const bitrate = Number(kbps) || 128;
  const encoder = new Mp3Encoder(1, sr, bitrate);
  const blockSize = 1152;
  const chunks = [];

  for (let i = 0; i < int16Samples.length; i += blockSize) {
    const chunk = int16Samples.subarray(i, Math.min(i + blockSize, int16Samples.length));
    const encoded = encoder.encodeBuffer(chunk);
    if (encoded && encoded.length > 0) {
      chunks.push(new Uint8Array(encoded.buffer, encoded.byteOffset, encoded.byteLength));
    }
  }
  const tail = encoder.flush();
  if (tail && tail.length > 0) {
    chunks.push(new Uint8Array(tail.buffer, tail.byteOffset, tail.byteLength));
  }
  return concatUint8Chunks(chunks);
}

/**
 * Koduje mono PCM 16-bit do awaryjnego pliku WAV (44-bajtowy nagłówek RIFF/WAVE).
 * @param {Int16Array} int16Samples
 * @param {number} sampleRate
 * @returns {Uint8Array}
 */
export function encodeMonoPcmToWav(int16Samples, sampleRate = 44100) {
  const sr = Math.max(8000, Math.round(Number(sampleRate) || 44100));
  const dataBytes = int16Samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);      // rozmiar chunku PCM
  view.setUint16(20, 1, true);       // format PCM
  view.setUint16(22, 1, true);       // mono
  view.setUint32(24, sr, true);      // sampleRate
  view.setUint32(28, sr * 2, true);  // byteRate
  view.setUint16(32, 2, true);       // blockAlign
  view.setUint16(34, 16, true);      // bitsPerSample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let pos = 44;
  for (let i = 0; i < int16Samples.length; i++, pos += 2) {
    view.setInt16(pos, int16Samples[i], true);
  }
  return new Uint8Array(buf);
}

/**
 * Renderuje kroki Kompozytora offline przez WebAudio OfflineAudioContext
 * i koduje gotowy plik MP3 (128 kbps, 44.1 kHz, mono).
 */
export async function renderStepsToMp3Bytes({
  steps,
  tone = 'acoustic',
  synthVolume = 0.85,
  buildStringBuffer,
  connectToneChain,
  sampleRate = 44100,
  kbps = 128
} = {}) {
  if (typeof buildStringBuffer !== 'function' || typeof connectToneChain !== 'function') {
    throw new Error('Brak funkcji syntezy gitary (buildStringBuffer / connectToneChain).');
  }
  const OfflineCtx = (typeof globalThis !== 'undefined')
    ? (globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext)
    : null;
  if (!OfflineCtx) {
    throw new Error('OfflineAudioContext nie jest dostępny w tej przeglądarce.');
  }

  const timeline = computeComposerClipTimeline(steps);
  if (timeline.items.length === 0) {
    throw new Error('Brak dźwięków do wyrenderowania.');
  }

  const sr = Number(sampleRate) || 44100;
  const totalFrames = Math.max(1152, Math.ceil(timeline.totalDurationSec * sr));
  const offlineCtx = new OfflineCtx(1, totalFrames, sr);

  // Tor sumujący zgodny z ensureAudioCtx() w DesktopGuiHtml.h
  const masterBus = offlineCtx.createGain();
  masterBus.gain.value = 0.62;
  const compressor = offlineCtx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-3.5, 0);
  compressor.knee.setValueAtTime(6.0, 0);
  compressor.ratio.setValueAtTime(14.0, 0);
  compressor.attack.setValueAtTime(0.002, 0);
  compressor.release.setValueAtTime(0.10, 0);
  masterBus.connect(compressor);
  compressor.connect(offlineCtx.destination);

  const volMul = Number.isFinite(Number(synthVolume)) ? Number(synthVolume) : 0.85;
  const nodesToStop = [];

  for (const item of timeline.items) {
    const reqDur = item.noteDur;
    const releaseSec = Math.min(item.isLast ? 0.16 : 0.055, Math.max(0.02, reqDur * 0.22));
    const effDur = Math.min(8.5, reqDur + releaseSec + 0.03);
    const decayHint = reqDur > 1.8 ? reqDur : 0;
    const gainScale = 1.0 / Math.sqrt(Math.max(1, item.freqs.length));
    const peakGain = Math.max(0.03, Math.min(1.5, gainScale * volMul));

    item.freqs.forEach((freqHz, fIdx) => {
      const t0 = item.startSec + fIdx * item.strumStepSec;
      const holdEnd = t0 + Math.max(0.02, reqDur - releaseSec * 0.35);
      const fadeEnd = holdEnd + releaseSec;

      const buffer = buildStringBuffer(offlineCtx, freqHz, effDur, tone, decayHint, false);
      const src = offlineCtx.createBufferSource();
      src.buffer = buffer;

      const noteOutGain = offlineCtx.createGain();
      noteOutGain.gain.setValueAtTime(peakGain, t0);
      noteOutGain.gain.setValueAtTime(peakGain, holdEnd);
      noteOutGain.gain.exponentialRampToValueAtTime(0.0005, fadeEnd);
      noteOutGain.connect(masterBus);

      connectToneChain(offlineCtx, src, noteOutGain, tone, t0, fadeEnd + 0.04, nodesToStop);
      src.start(t0);
      src.stop(fadeEnd + 0.03);
    });
  }

  const audioBuffer = await offlineCtx.startRendering();
  const monoFloat = audioBuffer.getChannelData(0);
  const pcm16 = float32ToInt16(monoFloat);
  const bytes = encodeMonoPcmToMp3(pcm16, audioBuffer.sampleRate || sr, kbps);

  return {
    bytes,
    mime: 'audio/mpeg',
    ext: 'mp3',
    durationSec: audioBuffer.duration || timeline.totalDurationSec
  };
}
