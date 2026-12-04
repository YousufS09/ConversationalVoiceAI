// Short, quiet tones that tell you the mic opened or closed without looking.

let ctx: AudioContext | null = null;

function context(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tones(frequencies: number[]) {
  try {
    const ac = context();
    const start = ac.currentTime + 0.01;
    frequencies.forEach((freq, i) => {
      const t = start + i * 0.09;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.06, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      osc.connect(gain).connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.09);
    });
  } catch {
    // Sound cues are a nicety; never let them break the conversation.
  }
}

/** Rising two-note cue: the mic is open. */
export const playMicOpen = () => tones([660, 880]);

/** Falling two-note cue: the mic closed and your question was sent. */
export const playMicClose = () => tones([880, 660]);
