// One place that turns a spoken answer into text: Sarvam Saaras for short answers (it handles Indian
// accents best, but takes at most 30 s per request), Groq Whisper for longer ones or if Sarvam fails.
import { groqEnabled, groqTranscribe } from './groq.js';
import { log } from './logger.js';
import { SARVAM_STT_MAX_SECONDS, sarvamEnabled, sarvamTranscribe } from './sarvam.js';

// Opus in WebM runs at roughly 3–4 KB per second of speech, so this byte size stands in for 30 s when
// the browser did not say how long the recording is.
const SHORT_BYTES = 110_000;

export const transcriptionEnabled = () => sarvamEnabled() || groqEnabled();

export async function transcribeAnswer(audio, contentType, seconds) {
  const short = Number.isFinite(seconds) && seconds > 0 ? seconds <= SARVAM_STT_MAX_SECONDS : audio.length <= SHORT_BYTES;
  if (sarvamEnabled() && short) {
    try {
      const text = await sarvamTranscribe(audio, contentType);
      if (text) return text;
    } catch (err) {
      log.warn('Sarvam transcription failed, trying Whisper', { error: String(err?.message ?? err).slice(0, 300) });
    }
  }
  if (groqEnabled()) return groqTranscribe(audio, contentType);
  return '';
}
