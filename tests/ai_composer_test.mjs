import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  RHYTHM_PRESETS,
  compileBarToStudioBeats,
  compileSectionDrumPlaybackEvents,
  compileSectionToPlaybackEvents,
  getBarQuarterLength,
  normalizeRhythmArray
} from '../web/js/ai/rhythmCompiler.js';
import {
  applyAiActionsToLabState,
  detectProviderFromApiKey,
  extractJsonFromAiReply,
  instantiateGenreSectionTemplate,
  matchGenrePatterns,
  runAiComposerTurn,
  validateAndNormalizeAiPlan
} from '../web/js/ai/aiComposer.js';
import {
  createConversationRecord,
  deleteConversationFromStore,
  upsertConversationInStore
} from '../web/js/ai/aiLabView.js';
import {
  DODGE_BUBBLES,
  DODGE_MOVES,
  IDLE_EMOTES,
  WALK_STYLES,
  buildMascotSvg,
  computeDodgeTargetLeft,
  mountAiMascotBuddy,
  pickNextDodgeMove,
  pickNextIdleEmote,
  pickNextWalkStyle,
  shouldDodgeClick,
  unmountAiMascotBuddy
} from '../web/js/ai/aiMascotBuddy.js';
import {
  createBeat,
  createEmptyMeasure,
  validateMeasureMeter
} from '../web/js/studio/studioModel.js';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const GENRE_DB = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'web/js/ai/genrePatterns.json'), 'utf8'));

function toValidatedMeasure(rawBeats, numerator = 4, denominator = 4) {
  const m = createEmptyMeasure(numerator, denominator, '', false);
  m.beats = rawBeats.map(b => createBeat({
    duration: b.duration,
    dotted: Boolean(b.dotted),
    isRest: Boolean(b.rest),
    chordSymbol: b.chordSymbol || '',
    palmMute: Boolean(b.palmMute),
    letRing: Boolean(b.letRing),
    notes: Array.isArray(b.notes) ? b.notes.map(n => ({ ...n })) : []
  }));
  return m;
}

test('rhythmCompiler: all RHYTHM_PRESETS compile to valid Studio TAB measures', () => {
  const amFrets = [-1, 0, 2, 2, 1, 0];
  assert.ok(RHYTHM_PRESETS.length >= 10);

  for (const preset of RHYTHM_PRESETS) {
    const [num, den] = preset.meter.split('/').map(Number);
    const beats = compileBarToStudioBeats(
      { chord: 'Am', rhythm: preset.rhythm, style: preset.style },
      amFrets,
      { numerator: num, denominator: den }
    );
    const measure = toValidatedMeasure(beats, num, den);
    const validation = validateMeasureMeter(measure);
    assert.equal(
      validation.status,
      'ok',
      `Preset ${preset.id} (${preset.meter}) failed meter check: ${JSON.stringify(validation)}`
    );
  }
});

test('rhythmCompiler: irregular rhythms, splitChords, ties, gallop, arpeggio & overflow repair', () => {
  const amFrets = [-1, 0, 2, 2, 1, 0];
  const gFrets = [3, 2, 0, 0, 0, 3];

  // [1, 1, 2] -> 3 beats summing to 4/4
  const b112 = compileBarToStudioBeats({ chord: 'Am', rhythm: [1, 1, 2], style: 'strum' }, amFrets);
  assert.equal(b112.length, 3);
  assert.equal(validateMeasureMeter(toValidatedMeasure(b112, 4, 4)).status, 'ok');

  // [1.5, 1.5, 1] -> dotted quarters + quarter
  const bSync = compileBarToStudioBeats({ chord: 'F', rhythm: [1.5, 1.5, 1], style: 'palm_mute' }, [1, 3, 3, 2, 1, 1]);
  assert.equal(bSync.length, 3);
  assert.equal(bSync[0].dotted, true);
  assert.equal(bSync[0].palmMute, true);
  assert.equal(validateMeasureMeter(toValidatedMeasure(bSync, 4, 4)).status, 'ok');

  // [2, 2] splitChord -> both symbols present
  const bSplit = compileBarToStudioBeats(
    { chord: 'C', splitChord: 'G/B', rhythm: [2, 2], style: 'strum' },
    [-1, 3, 2, 0, 1, 0],
    { splitVoicingFrets: gFrets }
  );
  assert.equal(bSplit[0].chordSymbol, 'C');
  assert.equal(bSplit[1].chordSymbol, 'G/B');
  assert.equal(validateMeasureMeter(toValidatedMeasure(bSplit, 4, 4)).status, 'ok');

  // [2.5, 1.5] -> decomposes 2.5 into tied beats (2.0 + 0.5 tied)
  const bTie = compileBarToStudioBeats({ chord: 'Am', rhythm: [2.5, 1.5], style: 'strum' }, amFrets);
  assert.ok(bTie.length >= 3);
  assert.ok(bTie.some(b => b.notes.some(n => n.tied === true)), 'Expected tied continuation beat for 2.5q');
  assert.equal(validateMeasureMeter(toValidatedMeasure(bTie, 4, 4)).status, 'ok');

  // 3/4 [1, 2]
  const b34 = compileBarToStudioBeats({ chord: 'Dm', rhythm: [1, 2], style: 'strum' }, [-1, -1, 0, 2, 3, 1], { numerator: 3, denominator: 4 });
  assert.equal(validateMeasureMeter(toValidatedMeasure(b34, 3, 4)).status, 'ok');

  // Gallop & arpeggio_8th
  const bGal = compileBarToStudioBeats({ chord: 'E5', rhythm: null, style: 'gallop' }, [0, 2, 2, -1, -1, -1]);
  assert.equal(bGal.length, 12);
  assert.equal(validateMeasureMeter(toValidatedMeasure(bGal, 4, 4)).status, 'ok');

  const bArp = compileBarToStudioBeats({ chord: 'Am', rhythm: null, style: 'arpeggio_8th' }, amFrets);
  assert.equal(bArp.length, 8);
  assert.ok(bArp.every(b => b.notes.length === 1));
  assert.equal(validateMeasureMeter(toValidatedMeasure(bArp, 4, 4)).status, 'ok');

  // Malformed / overflow rhythm auto-repair
  const repaired = normalizeRhythmArray([3, 3, -1, NaN], getBarQuarterLength(4, 4));
  const sum = repaired.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 4.0) < 1e-4, `Expected sum 4.0, got ${sum}`);
  assert.ok(repaired.every(x => x > 0));

  // Playback timeline monotonic & positive
  const playback = compileSectionToPlaybackEvents([
    { chord: 'Am', rhythm: [1, 1, 2], style: 'strum', voicingFrets: amFrets },
    { chord: 'G', rhythm: [1.5, 1.5, 1], style: 'palm_mute', voicingFrets: gFrets }
  ], 120, { numerator: 4, denominator: 4 });
  assert.equal(playback.events.length, 6);
  assert.ok(playback.totalDurationSec > 3.9 && playback.totalDurationSec < 4.1);
  for (let i = 1; i < playback.events.length; i++) {
    assert.ok(playback.events[i].timeSec > playback.events[i - 1].timeSec);
  }
});

test('genrePatterns.json: 8 genres valid, compilable, and transpose cleanly', () => {
  assert.ok(Array.isArray(GENRE_DB.genres));
  assert.equal(GENRE_DB.genres.length, 8);

  const sampleFrets = [-1, 0, 2, 2, 1, 0];
  for (const genre of GENRE_DB.genres) {
    assert.ok(genre.id && genre.namePl && genre.sectionTemplates);
    for (const [secName, bars] of Object.entries(genre.sectionTemplates)) {
      assert.ok(Array.isArray(bars) && bars.length > 0, `${genre.id}/${secName} empty`);
      const inst = instantiateGenreSectionTemplate(genre, secName, {
        keyRootPc: 4,
        scaleId: genre.defaultScaleId || 'natural_minor',
        numerator: 4,
        denominator: 4
      });
      assert.equal(inst.length, bars.length);
      for (const bar of inst) {
        assert.ok(bar.chord.length > 0);
        const beats = compileBarToStudioBeats(bar, sampleFrets, { numerator: 4, denominator: 4 });
        assert.equal(
          validateMeasureMeter(toValidatedMeasure(beats, 4, 4)).status,
          'ok',
          `${genre.id}/${secName} bar failed meter check`
        );
      }
    }
  }

  // Verify transposition differs across roots
  const rock = GENRE_DB.genres.find(g => g.id === 'classic_rock');
  const inA = instantiateGenreSectionTemplate(rock, 'Zwrotka', { keyRootPc: 9, scaleId: 'natural_minor' });
  const inE = instantiateGenreSectionTemplate(rock, 'Zwrotka', { keyRootPc: 4, scaleId: 'natural_minor' });
  assert.notEqual(inA[0].chord, inE[0].chord);

  const matched = matchGenrePatterns(GENRE_DB, { genreId: 'thrash_metal', scaleId: 'phrygian' });
  assert.equal(matched.id, 'thrash_metal');
});

test('aiComposer: extractJsonFromAiReply handles plain JSON, fences, <think>, and invalid text', () => {
  const plain = extractJsonFromAiReply('{"replyPl":"OK","actions":[]}');
  assert.equal(plain.ok, true);
  assert.equal(plain.data.replyPl, 'OK');

  const fenced = extractJsonFromAiReply('Oto propozycja:\n```json\n{"replyPl":"Fenced","actions":[]}\n```');
  assert.equal(fenced.ok, true);
  assert.equal(fenced.data.replyPl, 'Fenced');

  const deepseek = extractJsonFromAiReply('<think>Analizuje kadencje i-VI-VII-i...</think>\n```json\n{"replyPl":"Po namysle","actions":[]}\n```');
  assert.equal(deepseek.ok, true);
  assert.equal(deepseek.data.replyPl, 'Po namysle');
  assert.match(deepseek.reasoning, /Analizuje kadencje/);

  const bad = extractJsonFromAiReply('Przepraszam, nie moge tego zrobic.');
  assert.equal(bad.ok, false);
});

test('aiComposer: locks are preserved, sections/drums apply, and undoSnapshot restores state', () => {
  const initialState = {
    genreId: 'classic_rock',
    keyRootPc: 9,
    scaleId: 'natural_minor',
    bpm: 116,
    numerator: 4,
    denominator: 4,
    drumBlockId: 'rock_8th',
    activeSectionIdx: 0,
    sections: [
      {
        id: 'sec_1',
        name: 'Zwrotka',
        bars: [
          { chord: 'Am', splitChord: '', rhythm: [1, 1, 2], style: 'strum', octave: 'near', locked: true },
          { chord: 'F', splitChord: '', rhythm: [4], style: 'strum', octave: 'near', locked: false }
        ]
      }
    ]
  };

  const plan = validateAndNormalizeAiPlan({
    replyPl: 'Zmienilem 2. takt, dopisalem Refren i zmienilem perkusje.',
    actions: [
      {
        type: 'set_section_chords',
        section: 'Zwrotka',
        respectLocks: true,
        bars: [
          { chord: 'Dm', rhythm: [4], style: 'palm_mute', octave: 'up' },
          { chord: 'G', rhythm: [1.5, 1.5, 1], style: 'palm_mute', octave: 'near' }
        ]
      },
      {
        type: 'replace_slot',
        section: 'Zwrotka',
        slot: 0,
        chord: 'Bm'
      },
      {
        type: 'add_section',
        name: 'Refren',
        bars: [
          { chord: 'C', rhythm: [1, 1, 2], style: 'strum', octave: 'up' }
        ]
      },
      {
        type: 'set_drum_groove',
        drumBlockId: 'hard_rock'
      }
    ]
  }, { numerator: 4, denominator: 4 });

  const applied = applyAiActionsToLabState(initialState, plan);
  // Locked slot 0 MUST stay Am despite both set_section_chords and replace_slot
  assert.equal(applied.nextState.sections[0].bars[0].chord, 'Am');
  assert.equal(applied.nextState.sections[0].bars[0].locked, true);
  // Unlocked slot 1 updated
  assert.equal(applied.nextState.sections[0].bars[1].chord, 'G');
  assert.deepEqual(applied.nextState.sections[0].bars[1].rhythm, [1.5, 1.5, 1]);
  // New section added & drum groove updated
  assert.equal(applied.nextState.sections.length, 2);
  assert.equal(applied.nextState.sections[1].name, 'Refren');
  assert.equal(applied.nextState.drumBlockId, 'hard_rock');
  // Undo snapshot matches original exactly
  assert.deepEqual(applied.undoSnapshot, initialState);
});

test('aiComposer: runAiComposerTurn supports Google AI Studio, DeepSeek reasoning, and 1-step Self-Repair', async () => {
  const baseLab = {
    genreId: 'classic_rock',
    keyRootPc: 9,
    scaleId: 'natural_minor',
    bpm: 116,
    numerator: 4,
    denominator: 4,
    drumBlockId: 'hard_rock',
    activeSectionIdx: 0,
    sections: [{ id: 's1', name: 'Zwrotka', bars: [{ chord: 'Am', splitChord: '', rhythm: [4], style: 'strum', octave: 'near', locked: false }] }]
  };

  // Google AI Studio mock
  const googleRes = await runAiComposerTurn({
    userMessage: 'Ustaw bicie 1+1+2',
    labState: baseLab,
    genreDb: GENRE_DB,
    fetchFn: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        model: 'gemini-2.5-flash',
        response: {
          choices: [{
            message: {
              content: JSON.stringify({
                replyPl: 'Gotowe z Gemini',
                actions: [{ type: 'set_slot_rhythm', section: 'Zwrotka', slot: 0, rhythm: [1, 1, 2], style: 'strum' }]
              })
            }
          }]
        }
      })
    })
  });
  assert.equal(googleRes.ok, true);
  assert.equal(googleRes.model, 'gemini-2.5-flash');
  assert.deepEqual(googleRes.nextState.sections[0].bars[0].rhythm, [1, 1, 2]);

  // DeepSeek mock with reasoning_content
  const dsRes = await runAiComposerTurn({
    userMessage: 'Zmien na Em',
    labState: baseLab,
    genreDb: GENRE_DB,
    fetchFn: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        model: 'deepseek-reasoner',
        response: {
          choices: [{
            message: {
              reasoning_content: 'Sprawdzam ruch basu.',
              content: '```json\n{"replyPl":"Gotowe z DeepSeek","actions":[{"type":"replace_slot","section":"Zwrotka","slot":0,"chord":"Em"}]}\n```'
            }
          }]
        }
      })
    })
  });
  assert.equal(dsRes.ok, true);
  assert.equal(dsRes.reasoning, 'Sprawdzam ruch basu.');
  assert.equal(dsRes.nextState.sections[0].bars[0].chord, 'Em');

  // 1-step Self-Repair when first reply is malformed JSON
  let calls = 0;
  const repairRes = await runAiComposerTurn({
    userMessage: 'Zmien na F',
    labState: baseLab,
    genreDb: GENRE_DB,
    fetchFn: async () => {
      calls++;
      if (calls === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            model: 'gemini-2.5-flash',
            response: { choices: [{ message: { content: 'Ups, oto zepsuty { json' } }] }
          })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          model: 'gemini-2.5-flash',
          response: {
            choices: [{
              message: {
                content: '{"replyPl":"Naprawiono","actions":[{"type":"replace_slot","section":"Zwrotka","slot":0,"chord":"F"}]}'
              }
            }]
          }
        })
      };
    }
  });
  assert.equal(calls, 2);
  assert.equal(repairRes.ok, true);
  assert.equal(repairRes.nextState.sections[0].bars[0].chord, 'F');
});

test('rhythmCompiler: arpeggio/sweep/gallop hitFrets are always integer arrays and drum timeline works', () => {
  const amFrets = [-1, 0, 2, 2, 1, 0];
  const e5Frets = [0, 2, 2, -1, -1, -1];
  const playback = compileSectionToPlaybackEvents([
    { chord: 'Am', rhythm: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], style: 'arpeggio_8th', voicingFrets: amFrets },
    { chord: 'Am', rhythm: Array(16).fill(0.25), style: 'sweep', voicingFrets: amFrets },
    { chord: 'E5', rhythm: [0.5, 0.25, 0.25, 0.5, 0.25, 0.25], style: 'gallop', voicingFrets: e5Frets }
  ], 120, { numerator: 4, denominator: 4 });

  assert.ok(playback.events.length > 20);
  for (const ev of playback.events) {
    assert.ok(Array.isArray(ev.frets), `Expected frets array for style=${ev.style}`);
    assert.ok(ev.frets.every(f => typeof f === 'number' && Number.isInteger(f)),
      `Expected integer fret entries for style=${ev.style}, got ${JSON.stringify(ev.frets)}`);
    if (ev.isArpNote) {
      assert.equal(ev.notes.length, 1);
      const n = ev.notes[0];
      assert.equal(ev.frets[n.string], n.fret);
    }
  }

  // Alias metal_double_kick -> metal_16th (16 steps per 4/4 bar)
  const metalDrums = compileSectionDrumPlaybackEvents(1, 'metal_double_kick', 120, {
    numerator: 4,
    denominator: 4,
    crashOnOne: false,
    autoFillLastBar: false
  });
  assert.equal(metalDrums.events.length, 16);
  assert.ok(Math.abs(metalDrums.totalDurationSec - 2.0) < 1e-4);
  for (let i = 1; i < metalDrums.events.length; i++) {
    assert.ok(metalDrums.events[i].timeSec > metalDrums.events[i - 1].timeSec);
  }

  // 3/4 drum timeline length at 60 BPM: 2 bars * 3 beats * 1.0s = 6.0s
  const waltzDrums = compileSectionDrumPlaybackEvents(2, 'ballad', 60, {
    numerator: 3,
    denominator: 4
  });
  assert.ok(waltzDrums.events.length >= 6);
  assert.ok(Math.abs(waltzDrums.totalDurationSec - 6.0) < 1e-4);
});

test('aiComposer: set_song_params updates key/scale/bpm/meter/genre before normalizing sibling bar rhythms', () => {
  const initialState = {
    genreId: 'classic_rock',
    keyRootPc: 9,
    scaleId: 'natural_minor',
    bpm: 116,
    numerator: 4,
    denominator: 4,
    drumBlockId: 'hard_rock',
    activeSectionIdx: 0,
    sections: [
      {
        id: 'sec_1',
        name: 'Zwrotka',
        bars: [
          { chord: 'Am', splitChord: '', rhythm: [1, 1, 2], style: 'strum', octave: 'near', locked: false }
        ]
      },
      {
        id: 'sec_2',
        name: 'Bridge',
        bars: [
          { chord: 'F', splitChord: '', rhythm: [4], style: 'strum', octave: 'near', locked: false }
        ]
      }
    ]
  };

  // Even when set_song_params appears AFTER set_section_chords in raw AI output,
  // rhythm [1, 2] MUST be validated against the new 3/4 meter (not padded to 4/4).
  const plan = validateAndNormalizeAiPlan({
    replyPl: 'Ballada w D moll, 3/4, 72 BPM',
    actions: [
      {
        type: 'set_section_chords',
        section: 'Zwrotka',
        respectLocks: true,
        bars: [
          { chord: 'Dm', rhythm: [1, 2], style: 'arpeggio_8th', octave: 'near' },
          { chord: 'Bb', rhythm: [1, 1, 1], style: 'strum', octave: 'near' }
        ]
      },
      {
        type: 'set_song_params',
        keyRootPc: 'D',
        scaleId: 'minor',
        bpm: 72,
        numerator: 3,
        denominator: 4,
        genreId: 'rock_ballad'
      }
    ]
  }, { numerator: 4, denominator: 4 });

  assert.equal(plan.actions[0].type, 'set_song_params');
  const applied = applyAiActionsToLabState(initialState, plan);
  assert.equal(applied.nextState.keyRootPc, 2);
  assert.equal(applied.nextState.scaleId, 'natural_minor');
  assert.equal(applied.nextState.bpm, 72);
  assert.equal(applied.nextState.numerator, 3);
  assert.equal(applied.nextState.denominator, 4);
  assert.equal(applied.nextState.genreId, 'rock_ballad');
  assert.deepEqual(applied.nextState.sections[0].bars[0].rhythm, [1, 2]);
  assert.deepEqual(applied.nextState.sections[0].bars[1].rhythm, [1, 1, 1]);
  // Existing untouched Bridge section gets re-normalized to 3/4 too
  assert.deepEqual(applied.nextState.sections[1].bars[0].rhythm, [3]);
  assert.match(applied.appliedSummaryPl, /Parametry:/);
  assert.deepEqual(applied.undoSnapshot, initialState);
});

test('aiComposer: detectProviderFromApiKey infers provider cleanly from key prefix', () => {
  assert.equal(detectProviderFromApiKey('AIzaSyABCDEF123456', 'deepseek'), 'google_ai_studio');
  assert.equal(detectProviderFromApiKey('sk-or-v1-1234567890abcdef', 'google_ai_studio'), 'openai_compat');
  assert.equal(detectProviderFromApiKey('sk-proj-1234567890abcdef', 'google_ai_studio'), 'openai');
  assert.equal(detectProviderFromApiKey('sk-1234567890abcdef123456', 'google_ai_studio'), 'deepseek');
  assert.equal(detectProviderFromApiKey('sk-1234567890abcdef123456', 'openai'), null);
  assert.equal(detectProviderFromApiKey('short', 'google_ai_studio'), null);
});

test('aiMascotBuddy & aiLabView: drawer and mascot modules parse cleanly', () => {
  const mascotSrc = fs.readFileSync(path.join(ROOT_DIR, 'web/js/ai/aiMascotBuddy.js'), 'utf8');
  const labSrc = fs.readFileSync(path.join(ROOT_DIR, 'web/js/ai/aiLabView.js'), 'utf8');
  assert.ok(mascotSrc.includes('export function mountAiMascotBuddy('));
  assert.equal(typeof mountAiMascotBuddy, 'function');
  assert.equal(typeof unmountAiMascotBuddy, 'function');
  assert.ok(labSrc.includes('export async function mountDrawer('));
  assert.ok(labSrc.includes('export function syncExternalProgression('));

  assert.ok(WALK_STYLES.length >= 5);
  assert.ok(IDLE_EMOTES.includes('emote-guitar-solo'));

  // pickNextWalkStyle nigdy nie powtarza poprzedniego stylu
  for (const prev of WALK_STYLES) {
    assert.notEqual(pickNextWalkStyle(prev, () => 0), prev);
    assert.notEqual(pickNextWalkStyle(prev, () => 0.99), prev);
  }

  // pickNextIdleEmote wymusza easter egg przy >= 3 krokach i nie powtarza poprzedniego przy zwykłym losowaniu
  assert.equal(pickNextIdleEmote('emote-wave', 3, () => 0.9), 'emote-guitar-solo');
  assert.equal(pickNextIdleEmote('emote-sit', 0, () => 0.1), 'emote-guitar-solo');
  assert.notEqual(pickNextIdleEmote('emote-wave', 0, () => 0.5), 'emote-wave');
  assert.notEqual(pickNextIdleEmote('emote-wave', 0, () => 0.5), 'emote-guitar-solo');

  // SVG pluszowej błękitnej gitary + warstwa Easter Egga (mini-gitara)
  const svg = buildMascotSvg('is-meta-shred').trim();
  assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'));
  assert.ok(svg.includes('#a8d4f7'), 'Powinien zawierać pastelowy błękitny korpus');
  assert.ok(svg.includes('#9a4f20') && svg.includes('#e8cf87'), 'Powinien zawierać karmelowe nóżki/gryf i kremową główkę');
  assert.ok(svg.includes('class="ab-eyes-normal"'));
  assert.ok(svg.includes('class="ab-eyes-happy"'));
  assert.ok(svg.includes('class="ab-eyes-cool"'));
  assert.ok(svg.includes('class="ab-mini-guitar"'));
  assert.ok(svg.includes('class="ab-shred-hand-l"'));
  assert.ok(svg.includes('class="ab-shred-hand-r"'));
  assert.ok(!mascotSrc.includes('position: fixed'));

  // Unik z efektami FX: Matrix Limbo, Naleśnik, Ninja, Ślizg i Salto (50% szans za każdym razem)
  assert.ok(DODGE_MOVES.length >= 5);
  assert.ok(DODGE_MOVES.includes('dodge-matrix'));
  assert.ok(DODGE_MOVES.includes('dodge-pancake'));
  assert.ok(DODGE_MOVES.includes('dodge-ninja'));
  assert.ok(DODGE_BUBBLES.length >= 5);
  assert.ok(svg.includes('class="ab-dodge-fx"'));
  assert.ok(svg.includes('class="ab-fx-matrix"'));
  assert.ok(svg.includes('class="ab-fx-poof"'));
  assert.ok(svg.includes('class="ab-fx-whoosh"'));
  assert.equal(shouldDodgeClick(() => 0.49), true);
  assert.equal(shouldDodgeClick(() => 0.5), false);
  for (const prev of DODGE_MOVES) {
    assert.notEqual(pickNextDodgeMove(prev, () => 0), prev);
    assert.notEqual(pickNextDodgeMove(prev, () => 0.99), prev);
  }
  assert.ok(computeDodgeTargetLeft(20, 6, 220, () => 0.5) > 100);
  assert.ok(computeDodgeTargetLeft(200, 6, 220, () => 0.5) < 120);

  // Fizyka kierunków uników (pocisk z lewej -> wygięcie w prawo; fikołek w prawo -> obrót +360deg)
  const matrixRightBlock = mascotSrc.match(/@keyframes abDodgeMatrixLimboRight\s*\{[\s\S]*?\n  \}/);
  const matrixLeftBlock = mascotSrc.match(/@keyframes abDodgeMatrixLimboLeft\s*\{[\s\S]*?\n  \}/);
  const flipRightBlock = mascotSrc.match(/@keyframes abDodgeBackflipRight\s*\{[\s\S]*?\n  \}/);
  const flipLeftBlock = mascotSrc.match(/@keyframes abDodgeBackflipLeft\s*\{[\s\S]*?\n  \}/);
  assert.ok(matrixRightBlock && matrixRightBlock[0].includes('rotate(66deg)'));
  assert.ok(matrixLeftBlock && matrixLeftBlock[0].includes('rotate(-66deg)'));
  assert.ok(flipRightBlock && flipRightBlock[0].includes('rotate(360deg)'));
  assert.ok(flipLeftBlock && flipLeftBlock[0].includes('rotate(-360deg)'));
  assert.ok(mascotSrc.includes('@keyframes abFxWhooshRight'));
  assert.ok(mascotSrc.includes('@keyframes abFxWhooshLeft'));
});

test('aiComposer: plain-text advice fallback & multipart content array do not fail with JSON error', async () => {
  const baseLab = {
    genreId: 'classic_rock',
    keyRootPc: 8,
    scaleId: 'natural_minor',
    bpm: 110,
    numerator: 4,
    denominator: 4,
    drumBlockId: 'hard_rock',
    activeSectionIdx: 0,
    sections: [{ id: 's1', name: 'Intro', bars: [{ chord: 'G#7(no3)', splitChord: '', rhythm: [4], style: 'strum', octave: 'near', locked: false }] }]
  };

  // Plain-text advice on both attempts returns ok: true with replyPl instead of red JSON error
  const adviceRes = await runAiComposerTurn({
    userMessage: 'jak zrobic refren kwinte wyzej?',
    labState: baseLab,
    genreDb: GENRE_DB,
    fetchFn: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        model: 'deepseek-flash',
        response: {
          choices: [{
            message: {
              content: 'Na refren możesz wejść na D#m7 / Bmaj7 i dołożyć otwarte bicie.'
            }
          }]
        }
      })
    })
  });
  assert.equal(adviceRes.ok, true);
  assert.match(adviceRes.replyPl, /D#m7/);
  assert.equal(adviceRes.appliedSummaryPl, '');
  assert.equal(adviceRes.undoSnapshot, null);

  // Multipart content array format [{ type: 'text', text: '...' }]
  const arrayRes = await runAiComposerTurn({
    userMessage: 'Zmien na Am',
    labState: baseLab,
    genreDb: GENRE_DB,
    fetchFn: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        model: 'gemini-2.5-flash',
        response: {
          choices: [{
            message: {
              content: [{ type: 'text', text: '{"replyPl":"OK z tablicy","actions":[{"type":"replace_slot","section":"Intro","slot":0,"chord":"Am"}]}' }]
            }
          }]
        }
      })
    })
  });
  assert.equal(arrayRes.ok, true);
  assert.equal(arrayRes.replyPl, 'OK z tablicy');
  assert.equal(arrayRes.nextState.sections[0].bars[0].chord, 'Am');
});

test('aiLabView: conversation history helpers manage records, sorting, limit, and deletion', () => {
  const labSrc = fs.readFileSync(path.join(ROOT_DIR, 'web/js/ai/aiLabView.js'), 'utf8');
  assert.ok(labSrc.includes('data-ailab-action="toggle-history"'), 'Brak przycisku historii rozmów toggle-history');
  assert.ok(labSrc.includes('data-ailab-action="new-chat"'), 'Brak przycisku nowej rozmowy new-chat');
  assert.ok(labSrc.includes('data-ailab-action="open-conversation"'), 'Brak otwierania zapisanej rozmowy');
  assert.ok(labSrc.includes('data-ailab-action="delete-conversation"'), 'Brak usuwania zapisanej rozmowy');

  const labSample = {
    keyRootPc: 9,
    scaleId: 'natural_minor',
    bpm: 120,
    activeSectionIdx: 0,
    sections: [{ id: 's1', name: 'Zwrotka', bars: [{ chord: 'Am', rhythm: [4], style: 'strum', octave: 'near' }] }]
  };
  let store = { activeId: '', items: [] };
  const c1 = createConversationRecord({
    id: 'c1',
    messages: [{ role: 'user', content: 'Zrób mroczny refren w A mol na 120 BPM do rocka' }, { role: 'assistant', content: 'Gotowe!' }],
    labState: labSample,
    nowIso: '2026-12-29T10:00:00.000Z'
  });
  assert.equal(c1.keyLabel, 'A Molowa nat. · 120 BPM');
  assert.ok(c1.title.includes('Zrób mroczny refren'));
  assert.equal(c1.labSnapshot.sections[0].bars[0].chord, 'Am');

  store = upsertConversationInStore(store, c1, 30);
  assert.equal(store.activeId, 'c1');
  assert.equal(store.items.length, 1);

  const c2 = createConversationRecord({
    id: 'c2',
    messages: [{ role: 'user', content: 'Blues w E' }],
    labState: { ...labSample, keyRootPc: 4, bpm: 96 },
    nowIso: '2026-12-29T11:00:00.000Z'
  });
  store = upsertConversationInStore(store, c2, 30);
  assert.equal(store.activeId, 'c2');
  assert.equal(store.items[0].id, 'c2');

  // Test limitu 30 rozmów
  for (let i = 0; i < 35; i++) {
    const rec = createConversationRecord({
      id: `bulk_${i}`,
      messages: [{ role: 'user', content: `Wątek ${i}` }],
      labState: labSample,
      nowIso: new Date(Date.UTC(2026, 11, 29, 12, i, 0)).toISOString()
    });
    store = upsertConversationInStore(store, rec, 30);
  }
  assert.equal(store.items.length, 30);
  assert.equal(store.items[0].id, 'bulk_34');

  // Usuwanie aktywnej rozmowy przełącza activeId na kolejną najnowszą
  store = deleteConversationFromStore(store, 'bulk_34');
  assert.equal(store.items.length, 29);
  assert.equal(store.activeId, 'bulk_33');
});

test('DesktopGuiHtml.h: main inline <script> parses without syntax errors', () => {
  const headerPath = path.join(ROOT_DIR, 'app/ui/DesktopGuiHtml.h');
  const src = fs.readFileSync(headerPath, 'utf8');
  const scriptRe = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let match;
  let checkedCount = 0;
  while ((match = scriptRe.exec(src)) !== null) {
    const code = match[1].trim();
    if (!code) continue;
    new vm.Script(code, { filename: `DesktopGuiHtml.h:script#${checkedCount + 1}` });
    checkedCount++;
  }
  assert.ok(checkedCount >= 1, 'Expected at least one inline <script> in DesktopGuiHtml.h');
});
