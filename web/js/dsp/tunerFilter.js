// ============================================================================
// Stabilizator stroika gitarowego (TunerFilter):
// - Bramka szumów z histerezą (~5 dB) na prawdziwym RMS gałęzi stroika
// - 2-klatkowe potwierdzenie ataku + 55 ms blanking transjentu kostki
// - 5-klatkowy filtr medianowy zabijający pojedyncze skoki oktawowe
// - Wygładzanie EMA + tłumienie wskazówki zależne od dt (niezależne od 60/144 Hz)
// - Histereza struny (respektująca 4- i 6-str.) oraz półtonu (±14¢ przy ±50¢)
// - Czasowe podtrzymanie (700 ms) + throttling odczytu cyfrowego (105 ms)
// ============================================================================

export function computeRms(samples) {
  if (!samples || !samples.length) return 0;
  let sum = 0;
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const v = samples[i];
    sum += v * v;
  }
  return Math.sqrt(sum / n);
}

export function freqToExactMidi(hz, a4Hz = 440) {
  if (!(hz > 0) || !(a4Hz > 0)) return null;
  return 69 + 12 * Math.log2(hz / a4Hz);
}

export function exactMidiToFreq(exactMidi, a4Hz = 440) {
  if (!Number.isFinite(exactMidi) || !(a4Hz > 0)) return 0;
  return a4Hz * Math.pow(2, (exactMidi - 69) / 12);
}

function medianOf(arr) {
  if (!arr || arr.length === 0) return null;
  const sorted = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return (sorted.length % 2 === 1) ? sorted[mid] : ((sorted[mid - 1] + sorted[mid]) * 0.5);
}

const DAMPING_TAU_MS = Object.freeze({
  fast: 65,
  balanced: 120,
  precision: 210
});

export function createTunerStabilizer(initialOpts = {}) {
  let opts = {
    openRms: 0.0075,
    closeRatio: 0.55,
    acquireClarity: 0.84,
    holdClarity: 0.76,
    attackBlankMs: 55,
    confirmFrames: 2,
    holdMs: 700,
    digitThrottleMs: 105,
    dampingMode: 'balanced',
    a4Hz: 440,
    ...initialOpts
  };

  let gateOpen = false;
  let prevRms = 0;
  let transientUntilMs = 0;
  let onsetStreak = 0;
  let lastValidMs = -Infinity;
  let lastSampleMs = null;

  let midiHistory = [];
  let smoothedExactMidi = null;
  let needleCents = 0;

  let latchedStringIdx = -1;
  let pendingStringIdx = -1;
  let pendingStringCount = 0;

  let latchedSemiMidi = null;
  let pendingSemiMidi = null;
  let pendingSemiCount = 0;

  let lastDigitUpdateMs = -Infinity;
  let displayHz = 0;
  let displayCents = 0;

  function reset() {
    gateOpen = false;
    prevRms = 0;
    transientUntilMs = 0;
    onsetStreak = 0;
    lastValidMs = -Infinity;
    lastSampleMs = null;
    midiHistory = [];
    smoothedExactMidi = null;
    needleCents = 0;
    latchedStringIdx = -1;
    pendingStringIdx = -1;
    pendingStringCount = 0;
    latchedSemiMidi = null;
    pendingSemiMidi = null;
    pendingSemiCount = 0;
    lastDigitUpdateMs = -Infinity;
    displayHz = 0;
    displayCents = 0;
  }

  function updateOptions(next = {}) {
    if (!next || typeof next !== 'object') return;
    opts = { ...opts, ...next };
  }

  function resolveTarget(exactMidi, activeStrings, lockedStringIdx) {
    const strings = Array.isArray(activeStrings) ? activeStrings : [];
    const hasStrings = strings.length > 0;

    if (Number.isInteger(lockedStringIdx) && lockedStringIdx >= 0 && lockedStringIdx < strings.length) {
      latchedStringIdx = lockedStringIdx;
      const targetMidi = strings[lockedStringIdx];
      return {
        stringIdx: lockedStringIdx,
        targetMidi,
        cents: (exactMidi - targetMidi) * 100
      };
    }

    if (hasStrings) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let s = 0; s < strings.length; s++) {
        const d = Math.abs(exactMidi - strings[s]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = s;
        }
      }
      if (latchedStringIdx < 0 || latchedStringIdx >= strings.length) {
        latchedStringIdx = bestIdx;
        pendingStringIdx = -1;
        pendingStringCount = 0;
      } else if (bestIdx !== latchedStringIdx) {
        const latchedDist = Math.abs(exactMidi - strings[latchedStringIdx]);
        // Wymagaj wyraźnej przewagi (±0.65 półtonu) lub 3 kolejnych klatek
        if (bestDist + 0.65 < latchedDist) {
          latchedStringIdx = bestIdx;
          pendingStringIdx = -1;
          pendingStringCount = 0;
        } else {
          if (pendingStringIdx === bestIdx) {
            pendingStringCount++;
          } else {
            pendingStringIdx = bestIdx;
            pendingStringCount = 1;
          }
          if (pendingStringCount >= 3 && bestDist + 0.15 < latchedDist) {
            latchedStringIdx = bestIdx;
            pendingStringIdx = -1;
            pendingStringCount = 0;
          }
        }
      } else {
        pendingStringIdx = -1;
        pendingStringCount = 0;
      }
      const targetMidi = strings[latchedStringIdx];
      return {
        stringIdx: latchedStringIdx,
        targetMidi,
        cents: (exactMidi - targetMidi) * 100
      };
    }

    // Tryb chromatyczny z histerezą półtonu (±14¢ przy granicy ±50¢)
    const nearest = Math.round(exactMidi);
    if (latchedSemiMidi === null) {
      latchedSemiMidi = nearest;
      pendingSemiMidi = null;
      pendingSemiCount = 0;
    } else if (nearest !== latchedSemiMidi) {
      const distLatched = Math.abs(exactMidi - latchedSemiMidi);
      // Dopiero powyżej ±0.64 półtonu (±64¢) lub przez 3 stabilne klatki > ±0.53 półtonu
      if (distLatched >= 0.64) {
        latchedSemiMidi = nearest;
        pendingSemiMidi = null;
        pendingSemiCount = 0;
      } else if (distLatched >= 0.53) {
        if (pendingSemiMidi === nearest) pendingSemiCount++;
        else { pendingSemiMidi = nearest; pendingSemiCount = 1; }
        if (pendingSemiCount >= 3) {
          latchedSemiMidi = nearest;
          pendingSemiMidi = null;
          pendingSemiCount = 0;
        }
      } else {
        pendingSemiMidi = null;
        pendingSemiCount = 0;
      }
    } else {
      pendingSemiMidi = null;
      pendingSemiCount = 0;
    }

    return {
      stringIdx: -1,
      targetMidi: latchedSemiMidi,
      cents: (exactMidi - latchedSemiMidi) * 100
    };
  }

  function step({
    nowMs = 0,
    rms = 0,
    hz = 0,
    clarity = 0,
    ambiguous = false,
    activeStrings = [],
    lockedStringIdx = -1,
    a4Hz = null
  } = {}) {
    const refA4 = (a4Hz && a4Hz > 0) ? a4Hz : opts.a4Hz;
    const dtMs = (lastSampleMs === null) ? 16.7 : Math.max(2, Math.min(120, nowMs - lastSampleMs));
    lastSampleMs = nowMs;

    const openRms = Math.max(0.001, Number(opts.openRms) || 0.0075);
    const closeRms = openRms * (Number(opts.closeRatio) || 0.55);

    const wasGateOpen = gateOpen;
    if (gateOpen) {
      if (rms < closeRms) gateOpen = false;
    } else {
      if (rms >= openRms) gateOpen = true;
    }

    // Blanking transjentu kostki przy otwarciu bramki lub gwałtownym szarpnięciu (+9 dB ~ 2.8x RMS)
    if ((!wasGateOpen && gateOpen) || (gateOpen && prevRms > 0 && rms > prevRms * 2.8 && rms >= openRms * 1.4)) {
      transientUntilMs = nowMs + (opts.attackBlankMs || 55);
      onsetStreak = 0;
      midiHistory = [];
    }
    prevRms = rms;

    const hasActiveHold = (nowMs - lastValidMs) <= (opts.holdMs || 700);
    const reqClarity = hasActiveHold ? (opts.holdClarity || 0.76) : (opts.acquireClarity || 0.84);
    const acceptPitch = gateOpen &&
      (nowMs >= transientUntilMs) &&
      (hz > 0) &&
      (clarity >= reqClarity) &&
      (!ambiguous || hasActiveHold);

    if (acceptPitch) {
      onsetStreak++;
    } else if (!gateOpen) {
      onsetStreak = 0;
    }

    const confirmed = acceptPitch && (hasActiveHold || onsetStreak >= (opts.confirmFrames || 2));

    if (confirmed) {
      const rawExactMidi = freqToExactMidi(hz, refA4);
      if (rawExactMidi !== null) {
        lastValidMs = nowMs;

        // Odrzuć oczywiste pojedyncze skoki oktawowe wobec stabilnej historii (jeśli nie zmienił się trwale)
        if (midiHistory.length >= 3 && smoothedExactMidi !== null) {
          const jump = Math.abs(rawExactMidi - smoothedExactMidi);
          if (Math.abs(jump - 12) < 0.85 && clarity < 0.94) {
            midiHistory.push(smoothedExactMidi);
          } else {
            midiHistory.push(rawExactMidi);
          }
        } else {
          midiHistory.push(rawExactMidi);
        }
        if (midiHistory.length > 5) midiHistory.shift();

        const medMidi = medianOf(midiHistory);
        const tauMs = DAMPING_TAU_MS[opts.dampingMode] || DAMPING_TAU_MS.balanced;
        const emaAlpha = 1 - Math.exp(-dtMs / Math.max(25, tauMs * 0.75));
        const clarityWeight = Math.max(0.35, Math.min(1.0, (clarity - 0.65) / 0.30));

        if (smoothedExactMidi === null || Math.abs(medMidi - smoothedExactMidi) > 1.8) {
          smoothedExactMidi = medMidi;
          midiHistory = [medMidi];
        } else {
          smoothedExactMidi = smoothedExactMidi + (medMidi - smoothedExactMidi) * (emaAlpha * clarityWeight);
        }

        const resolved = resolveTarget(smoothedExactMidi, activeStrings, lockedStringIdx);
        const rawCents = Math.max(-50, Math.min(50, resolved.cents));
        const needleAlpha = 1 - Math.exp(-dtMs / tauMs);
        needleCents = needleCents + (rawCents - needleCents) * needleAlpha;

        const smoothedHz = exactMidiToFreq(smoothedExactMidi, refA4);
        if ((nowMs - lastDigitUpdateMs) >= (opts.digitThrottleMs || 105) || displayHz === 0) {
          lastDigitUpdateMs = nowMs;
          displayHz = smoothedHz;
          displayCents = rawCents;
        }

        return {
          active: true,
          holding: false,
          gateOpen,
          isTransient: false,
          rms,
          dtMs,
          targetMidi: resolved.targetMidi,
          stringIdx: resolved.stringIdx,
          exactMidi: smoothedExactMidi,
          hz: smoothedHz,
          rawCents,
          needleCents,
          displayHz,
          displayCents
        };
      }
    }

    // Podtrzymanie (holdMs) z powolnym tłumieniem wskazówki po wybrzmieniu struny
    if (smoothedExactMidi !== null && (nowMs - lastValidMs) <= (opts.holdMs || 700)) {
      const resolved = resolveTarget(smoothedExactMidi, activeStrings, lockedStringIdx);
      const decayAlpha = 1 - Math.exp(-dtMs / 240);
      needleCents = needleCents + (Math.max(-50, Math.min(50, resolved.cents)) - needleCents) * decayAlpha;
      return {
        active: true,
        holding: true,
        gateOpen,
        isTransient: gateOpen && nowMs < transientUntilMs,
        rms,
        dtMs,
        targetMidi: resolved.targetMidi,
        stringIdx: resolved.stringIdx,
        exactMidi: smoothedExactMidi,
        hz: exactMidiToFreq(smoothedExactMidi, refA4),
        rawCents: resolved.cents,
        needleCents,
        displayHz,
        displayCents
      };
    }

    // Cisza dłuższa niż holdMs — łagodny powrót wskazówki do 0 i reset stanu nuty
    const idleAlpha = 1 - Math.exp(-dtMs / 180);
    needleCents = needleCents * (1 - idleAlpha);
    if (Math.abs(needleCents) < 0.05) needleCents = 0;

    if ((nowMs - lastValidMs) > (opts.holdMs || 700)) {
      smoothedExactMidi = null;
      midiHistory = [];
      latchedSemiMidi = null;
      pendingSemiMidi = null;
      pendingSemiCount = 0;
      if (!gateOpen) {
        latchedStringIdx = -1;
      }
      displayHz = 0;
      displayCents = 0;
    }

    return {
      active: false,
      holding: false,
      gateOpen,
      isTransient: gateOpen && nowMs < transientUntilMs,
      rms,
      dtMs,
      targetMidi: null,
      stringIdx: -1,
      exactMidi: null,
      hz: 0,
      rawCents: 0,
      needleCents,
      displayHz: 0,
      displayCents: 0
    };
  }

  return {
    reset,
    updateOptions,
    step,
    getState: () => ({
      gateOpen,
      needleCents,
      smoothedExactMidi,
      latchedStringIdx,
      latchedSemiMidi
    })
  };
}
