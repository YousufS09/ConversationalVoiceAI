// Whisper invents text for silence or noise ("." or "Thank you."), so a turn
// only counts as a question if the local recognizer (Vosk) heard real words.

// Words Vosk sometimes "hears" in noise; on their own they are not a question.
const NOISE_WORDS = new Set(["the", "a", "uh", "um", "huh", "hmm", "mm", "ah", "oh"]);

/** True if the text has at least one letter or digit (so "." or "..." is not speech). */
export function hasWords(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/** True if what Vosk heard is real speech rather than silence or noise. */
export function isRealSpeech(voskText: string): boolean {
  const words = voskText.toLowerCase().split(/\s+/).filter(Boolean);
  return words.some((w) => !NOISE_WORDS.has(w));
}

/** Lower-case words of a text, without punctuation. */
export function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
}

const MIN_INTERRUPT_WORDS = 2;
const MAX_ECHO_SHARE = 0.6;

/**
 * True if what the mic heard while the assistant was talking is the user
 * speaking, not the assistant's own voice leaking back from the speakers.
 * Echo is mostly words from the reply; a real interruption mostly isn't.
 */
export function isInterruption(heard: string, replyWords: ReadonlySet<string>): boolean {
  const words = wordsOf(heard).filter((w) => !NOISE_WORDS.has(w));
  if (words.length < MIN_INTERRUPT_WORDS) return false;
  const echoed = words.filter((w) => replyWords.has(w)).length;
  return echoed / words.length < MAX_ECHO_SHARE;
}
