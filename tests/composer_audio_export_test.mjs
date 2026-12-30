import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClipFilename,
  computeComposerClipTimeline,
  float32ToInt16,
  encodeMonoPcmToMp3,
  encodeMonoPcmToWav
} from '../web/js/audio/composerAudioExport.js';

test('buildClipFilename transliterates Polish chars and formats section/song names', () => {
  assert.equal(
    buildClipFilename({ scope: 'section', sectionName: 'Refren żółty!', bpm: 92 }),
    'Refren_zolty_92bpm.mp3'
  );
  assert.equal(
    buildClipFilename({ scope: 'section', sectionName: 'Intro', bpm: 120, ext: 'mp3' }),
    'Intro_120bpm.mp3'
  );
  assert.equal(
    buildClipFilename({ scope: 'section', sectionName: 'Łącznik ćmów', bpm: 88, ext: 'wav' }),
    'Lacznik_cmow_88bpm.wav'
  );
  assert.equal(
    buildClipFilename({ scope: 'song', songTitle: '', bpm: 92 }),
    'Caly_utwor_92bpm.mp3'
  );
  assert.equal(
    buildClipFilename({ scope: 'song', songTitle: 'Nowa progresja', bpm: 100 }),
    'Caly_utwor_100bpm.mp3'
  );
  assert.equal(
    buildClipFilename({ scope: 'song', songTitle: 'Świt nad Wisłą', bpm: 110 }),
    'Swit_nad_Wisla_110bpm.mp3'
  );
  assert.equal(
    buildClipFilename({ scope: 'section', sectionName: '!!!', bpm: 300 }),
    'Sekcja_200bpm.mp3'
  );
  assert.equal(
    buildClipFilename({ scope: 'section', sectionName: 'A'.repeat(60), bpm: 20 }),
    `${'A'.repeat(40)}_40bpm.mp3`
  );
});

test('float32ToInt16 handles silence, prevents clipping, and boosts quiet signals', () => {
  const silence = float32ToInt16(new Float32Array([0, 0, 0, 0]));
  assert.deepEqual(Array.from(silence), [0, 0, 0, 0]);

  // Cichy sygnał (peak 0.25) powinien zostać łagodnie wzmocniony (max 3x, cel 0.86)
  const quiet = float32ToInt16(new Float32Array([0.25, -0.25, 0]));
  assert.ok(quiet[0] > 23000 && quiet[0] <= 26000, `expected boosted sample, got ${quiet[0]}`);
  assert.ok(quiet[1] < -23000 && quiet[1] >= -26000, `expected boosted negative sample, got ${quiet[1]}`);

  // Przesterowany sygnał (peak 1.8) powinien zostać przeskalowany w dół do ok. 0.94
  const hot = float32ToInt16(new Float32Array([1.8, -1.8, 0.9]));
  assert.ok(hot[0] <= 31000 && hot[0] >= 30500, `expected clamped peak, got ${hot[0]}`);
  assert.ok(hot[1] >= -31000 && hot[1] <= -30500, `expected clamped neg peak, got ${hot[1]}`);
});

test('computeComposerClipTimeline computes 4x faster step timing with musical tail', () => {
  const bpm = 92;
  const dur1 = 60 / bpm;
  const dur2 = (60 / bpm) * 2;
  const tl = computeComposerClipTimeline([
    { durSec: dur1, freqs: [110, 164.81, 220] },
    { durSec: dur1, freqs: [87.31, 130.81, 174.61] },
    { durSec: dur2, freqs: [130.81, 196.0, 261.63] }
  ]);

  assert.equal(tl.items.length, 3);
  assert.ok(Math.abs(tl.items[0].startSec - 0.02) < 1e-6);
  assert.ok(Math.abs(tl.items[1].startSec - (0.02 + dur1)) < 1e-6);
  assert.ok(Math.abs(tl.items[2].startSec - (0.02 + dur1 * 2)) < 1e-6);
  assert.ok(tl.items[2].isLast === true);
  assert.ok(tl.items[2].noteDur > tl.items[2].durSec, 'last chord should ring out longer');
  const expectedMinTotal = 0.02 + dur1 * 2 + dur2 + 0.75;
  assert.ok(tl.totalDurationSec >= expectedMinTotal - 1e-6);
});

test('encodeMonoPcmToMp3 produces valid MPEG-1 Layer III bytes for 1s 440Hz sine', () => {
  const sr = 44100;
  const pcm = new Int16Array(sr);
  for (let i = 0; i < sr; i++) {
    pcm[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * 22000);
  }
  const mp3 = encodeMonoPcmToMp3(pcm, sr, 128);
  assert.ok(mp3 instanceof Uint8Array);
  assert.ok(mp3.length >= 10000 && mp3.length <= 25000, `unexpected MP3 size: ${mp3.length}`);
  assert.equal(mp3[0], 0xff);
  assert.equal(mp3[1] & 0xe0, 0xe0);
});

test('encodeMonoPcmToWav produces valid RIFF/WAVE header and exact byte length', () => {
  const sr = 44100;
  const pcm = new Int16Array(1000);
  pcm[0] = 1234;
  pcm[999] = -1234;
  const wav = encodeMonoPcmToWav(pcm, sr);
  assert.equal(wav.length, 44 + 2000);
  const ascii = (off, len) => String.fromCharCode(...wav.slice(off, off + len));
  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(ascii(36, 4), 'data');
  const dv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(dv.getUint32(4, true), 36 + 2000);
  assert.equal(dv.getUint16(20, true), 1);
  assert.equal(dv.getUint16(22, true), 1);
  assert.equal(dv.getUint32(24, true), sr);
  assert.equal(dv.getInt16(44, true), 1234);
  assert.equal(dv.getInt16(44 + 1998, true), -1234);
});

