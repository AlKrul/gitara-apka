import assert from 'node:assert/strict';
import {
  computeRms,
  freqToExactMidi,
  exactMidiToFreq,
  createTunerStabilizer
} from '../web/js/dsp/tunerFilter.js';

// 1. Pomiar RMS oraz konwersja Hz <-> MIDI przy różnych kalibracjach A4
assert.equal(computeRms([]), 0);
assert.ok(Math.abs(computeRms([1, -1, 1, -1]) - 1) < 1e-9);
assert.ok(Math.abs(freqToExactMidi(440, 440) - 69) < 1e-9);
assert.ok(Math.abs(freqToExactMidi(432, 432) - 69) < 1e-9);
assert.ok(Math.abs(exactMidiToFreq(69, 432) - 432) < 1e-9);

// 2. Bramka szumów z histerezą (~5 dB) oraz 55 ms blanking ataku + 2-klatkowe potwierdzenie
{
  const stab = createTunerStabilizer({ openRms: 0.008, closeRatio: 0.55, attackBlankMs: 55 });
  const strings6 = [40, 45, 50, 55, 59, 64];

  // Szum poniżej progu -> gateOpen = false
  let r = stab.step({ nowMs: 100, rms: 0.005, hz: 82.407, clarity: 0.92, activeStrings: strings6 });
  assert.equal(r.gateOpen, false);
  assert.equal(r.active, false);

  // Otwarcie bramki -> pierwsze 55 ms to blanking transjentu kostki (ignoruje dziki skok częstotliwości)
  r = stab.step({ nowMs: 200, rms: 0.025, hz: 247.0, clarity: 0.95, activeStrings: strings6 });
  assert.equal(r.gateOpen, true);
  assert.equal(r.isTransient, true);
  assert.equal(r.active, false);

  r = stab.step({ nowMs: 230, rms: 0.024, hz: 210.0, clarity: 0.95, activeStrings: strings6 });
  assert.equal(r.isTransient, true);
  assert.equal(r.active, false);

  // Po blankingu wymagane są 2 potwierdzone klatki ataku
  r = stab.step({ nowMs: 265, rms: 0.020, hz: 82.407, clarity: 0.92, activeStrings: strings6 });
  assert.equal(r.active, false);
  r = stab.step({ nowMs: 282, rms: 0.019, hz: 82.407, clarity: 0.92, activeStrings: strings6 });
  assert.equal(r.active, true);
  assert.equal(r.targetMidi, 40);

  // Wybrzmiewanie pomiędzy closeRms (0.0044) a openRms (0.008): bramka pozostaje otwarta
  r = stab.step({ nowMs: 300, rms: 0.0060, hz: 82.407, clarity: 0.90, activeStrings: strings6 });
  assert.equal(r.gateOpen, true);
  assert.equal(r.active, true);

  // Spadek poniżej closeRms (0.0044): bramka się zamyka (aktywny hold)
  r = stab.step({ nowMs: 318, rms: 0.0030, hz: 0, clarity: 0, activeStrings: strings6 });
  assert.equal(r.gateOpen, false);
  assert.equal(r.holding, true);
  console.log('[OK] Tuner DSP Test 1: Bramka z histerezą, blanking ataku 55 ms i 2-klatkowe potwierdzenie');
}

// 3. Filtr medianowy i odrzucanie pojedynczego skoku oktawowego na E2 (82.4 Hz -> 164.8 Hz)
{
  const stab = createTunerStabilizer({ openRms: 0.0075, attackBlankMs: 55 });
  const strings6 = [40, 45, 50, 55, 59, 64];
  stab.step({ nowMs: 0, rms: 0.02, hz: 82.407, clarity: 0.92, activeStrings: strings6 });
  stab.step({ nowMs: 65, rms: 0.02, hz: 82.407, clarity: 0.92, activeStrings: strings6 });
  stab.step({ nowMs: 82, rms: 0.02, hz: 82.407, clarity: 0.92, activeStrings: strings6 });
  stab.step({ nowMs: 99, rms: 0.02, hz: 82.407, clarity: 0.92, activeStrings: strings6 });
  const before = stab.step({ nowMs: 116, rms: 0.02, hz: 82.407, clarity: 0.92, activeStrings: strings6 });
  assert.equal(before.targetMidi, 40);
  assert.ok(Math.abs(before.needleCents) < 1.5);

  // Pojedynczy błąd oktawy (164.814 Hz przy clarity 0.86) nie może przestawić struny ani wskazówki
  const spike = stab.step({ nowMs: 133, rms: 0.02, hz: 164.814, clarity: 0.86, activeStrings: strings6 });
  assert.equal(spike.targetMidi, 40);
  assert.ok(Math.abs(spike.needleCents) < 2.5);
  console.log('[OK] Tuner DSP Test 2: Filtr medianowy + ochrona przed pojedynczym skokiem oktawy');
}

// 4. Histereza struny (gitara 6-str. oraz bas 4-str.) i histereza półtonu w trybie chromatycznym
{
  const stab = createTunerStabilizer({ openRms: 0.0075, attackBlankMs: 40 });
  const bass4 = [28, 33, 38, 43]; // E1, A1, D2, G2

  // Łapiemy A1 (MIDI 33)
  stab.step({ nowMs: 0, rms: 0.03, hz: exactMidiToFreq(33), clarity: 0.93, activeStrings: bass4 });
  stab.step({ nowMs: 50, rms: 0.03, hz: exactMidiToFreq(33), clarity: 0.93, activeStrings: bass4 });
  const lockA = stab.step({ nowMs: 67, rms: 0.03, hz: exactMidiToFreq(33), clarity: 0.93, activeStrings: bass4 });
  assert.equal(lockA.stringIdx, 1);
  assert.equal(lockA.targetMidi, 33);

  // Tryb chromatyczny (activeStrings = []): na granicy +51¢ nie powinien skoczyć od razu na kolejny półton (+14¢ histerezy)
  stab.reset();
  stab.step({ nowMs: 0, rms: 0.03, hz: exactMidiToFreq(69), clarity: 0.95, activeStrings: [] });
  stab.step({ nowMs: 50, rms: 0.03, hz: exactMidiToFreq(69), clarity: 0.95, activeStrings: [] });
  const baseSemi = stab.step({ nowMs: 67, rms: 0.03, hz: exactMidiToFreq(69), clarity: 0.95, activeStrings: [] });
  assert.equal(baseSemi.targetMidi, 69);

  // Jednorazowe wychylenie na 69.52 (minimalnie za +50¢) zostaje przy MIDI 69 dzięki strefie ±14¢
  const edgeSemi = stab.step({ nowMs: 84, rms: 0.03, hz: exactMidiToFreq(69.52), clarity: 0.95, activeStrings: [] });
  assert.equal(edgeSemi.targetMidi, 69);
  console.log('[OK] Tuner DSP Test 3: Obsługa 4-str. basu oraz histereza półtonu ±14¢ w trybie chromatycznym');
}

// 5. Kalibracja A4=432 Hz vs A4=440 Hz
{
  const stab = createTunerStabilizer({ openRms: 0.0075, attackBlankMs: 40, a4Hz: 432 });
  stab.step({ nowMs: 0, rms: 0.025, hz: 432, clarity: 0.94, activeStrings: [] });
  stab.step({ nowMs: 50, rms: 0.025, hz: 432, clarity: 0.94, activeStrings: [] });
  const r432 = stab.step({ nowMs: 67, rms: 0.025, hz: 432, clarity: 0.94, activeStrings: [] });
  assert.equal(r432.targetMidi, 69);
  assert.ok(Math.abs(r432.rawCents) < 0.2);

  // Przy A4=440 Hz ta sama częstotliwość 432 Hz jest ~ -31.8¢ pod A4
  stab.reset();
  stab.updateOptions({ a4Hz: 440 });
  stab.step({ nowMs: 100, rms: 0.025, hz: 432, clarity: 0.94, activeStrings: [] });
  stab.step({ nowMs: 150, rms: 0.025, hz: 432, clarity: 0.94, activeStrings: [] });
  const r440 = stab.step({ nowMs: 167, rms: 0.025, hz: 432, clarity: 0.94, activeStrings: [] });
  assert.equal(r440.targetMidi, 69);
  assert.ok(Math.abs(r440.rawCents - (-31.766)) < 0.4);
  console.log('[OK] Tuner DSP Test 4: Kalibracja A4=432 Hz vs A4=440 Hz');
}

// 6. Podtrzymanie czasowe (700 ms) niezależne od klatek (60 FPS vs 144 FPS)
{
  function runHoldMeasure(dtMs) {
    const stab = createTunerStabilizer({ openRms: 0.0075, attackBlankMs: 40, holdMs: 700 });
    stab.step({ nowMs: 0, rms: 0.025, hz: 110, clarity: 0.94, activeStrings: [] });
    let t = 50;
    stab.step({ nowMs: t, rms: 0.025, hz: 110, clarity: 0.94, activeStrings: [] });
    t += dtMs;
    const locked = stab.step({ nowMs: t, rms: 0.025, hz: 110, clarity: 0.94, activeStrings: [] });
    assert.equal(locked.active, true);
    const validStopMs = t;

    // Symuluj ciszę przez 600 ms -> wciąż holding === true
    let cur = validStopMs;
    while (cur < validStopMs + 600) {
      cur += dtMs;
      const h = stab.step({ nowMs: cur, rms: 0, hz: 0, clarity: 0, activeStrings: [] });
      assert.equal(h.active, true);
      assert.equal(h.holding, true);
    }
    // Przekrocz 700 ms od ostatniej ważnej próbki -> aktywność gaśnie niezależnie od Hz ekranu
    while (cur <= validStopMs + 735) {
      cur += dtMs;
      stab.step({ nowMs: cur, rms: 0, hz: 0, clarity: 0, activeStrings: [] });
    }
    const ended = stab.step({ nowMs: cur + dtMs, rms: 0, hz: 0, clarity: 0, activeStrings: [] });
    assert.equal(ended.active, false);
  }
  runHoldMeasure(16.7);
  runHoldMeasure(6.9);
  console.log('[OK] Tuner DSP Test 5: Czasowy hold 700 ms niezależny od FPS (60 Hz vs 144 Hz)');
}

console.log('\nWszystkie testy stabilizacji stroika (5/5) zakończone sukcesem!');
