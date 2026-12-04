// Farlight Cartographer: small WebAudio bleeps, no audio files. A scan ping, a
// probe chime, a low fuel warning and soft thrust noise give the survey its
// feel. Everything is guarded so a browser without audio still plays quietly.

export function createSurveyAudio() {
  let context = null;
  let muted = false;
  let thrustNode = null;

  function ensureContext() {
    if (context) return context;
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      context = new AudioCtor();
    } catch {
      context = null;
    }
    return context;
  }

  function tone(frequency, seconds, type, volume, delay) {
    if (muted) return;
    const ctx = ensureContext();
    if (!ctx) return;
    try {
      const start = ctx.currentTime + (delay || 0);
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = type || 'sine';
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(volume || 0.08, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(start + seconds + 0.02);
    } catch {
      // Audio is decoration; a failure here must never stop the survey.
    }
  }

  return {
    /** A sonar ping that falls as the ring expands. */
    scanPing() {
      tone(880, 0.35, 'sine', 0.09, 0);
      tone(587, 0.4, 'sine', 0.06, 0.12);
    },
    /** A bright two note answer when a scan reveals a system. */
    revealChime() {
      tone(1175, 0.18, 'triangle', 0.08, 0);
      tone(1568, 0.28, 'triangle', 0.07, 0.09);
    },
    /** A small rising arpeggio when a probe stamps a find into the log. */
    discoveryChime(rare) {
      tone(659, 0.16, 'triangle', 0.09, 0);
      tone(880, 0.16, 'triangle', 0.09, 0.1);
      tone(1319, 0.3, 'triangle', 0.09, 0.2);
      if (rare) tone(1760, 0.45, 'sine', 0.08, 0.32);
    },
    /** A low double buzz for low fuel and refusals. */
    warningBuzz() {
      tone(196, 0.16, 'square', 0.05, 0);
      tone(196, 0.16, 'square', 0.05, 0.2);
    },
    /** A soft click for buttons and targeting. */
    click() {
      tone(1047, 0.06, 'sine', 0.05, 0);
    },
    /** A gentle docking hum while fuel flows. */
    dockHum() {
      tone(330, 0.5, 'sine', 0.04, 0);
    },
    /** Start or stop the soft thrust noise to match the engine. */
    setThrust(on) {
      if (muted) on = false;
      const ctx = ensureContext();
      if (!ctx) return;
      try {
        if (on && !thrustNode) {
          const oscillator = ctx.createOscillator();
          const gain = ctx.createGain();
          oscillator.type = 'sawtooth';
          oscillator.frequency.setValueAtTime(82, ctx.currentTime);
          gain.gain.setValueAtTime(0.018, ctx.currentTime);
          oscillator.connect(gain).connect(ctx.destination);
          oscillator.start();
          thrustNode = { oscillator, gain };
        } else if (!on && thrustNode) {
          thrustNode.oscillator.stop();
          thrustNode = null;
        }
      } catch {
        thrustNode = null;
      }
    },
    /** Toggle mute; returns the new muted state. */
    toggleMute() {
      muted = !muted;
      if (muted) this.setThrust(false);
      return muted;
    },
    isMuted() {
      return muted;
    },
  };
}
