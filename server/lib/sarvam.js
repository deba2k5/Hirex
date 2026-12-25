// Sarvam AI client: Bulbul text-to-speech for the interviewer's voice and Saaras speech-to-text for
// Indian-English answers. The key comes from SARVAM_API_KEY and never reaches the browser.
const BASE = 'https://api.sarvam.ai';
const TTS_MODEL = process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash';
const TTS_SPEAKER = process.env.SARVAM_TTS_SPEAKER || 'simran_en_conversation';
const STT_MODEL = process.env.SARVAM_STT_MODEL || 'saaras:v4';

/** Saaras accepts at most 30 seconds of audio per REST request. */
export const SARVAM_STT_MAX_SECONDS = 29;

export const sarvamEnabled = () => Boolean(process.env.SARVAM_API_KEY);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Sarvam asks for retries only on these; 400/402/403 will not get better by trying again.
const RETRYABLE = new Set([429, 500, 502, 503]);

async function call(path, init, { retries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(25_000),
    });
    if (res.ok) return res.json();
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    if (RETRYABLE.has(res.status) && attempt < retries && !/seat_budget_exhausted/.test(detail)) {
      await sleep(600 * 2 ** attempt);
      continue;
    }
    throw new Error(`Sarvam ${res.status}: ${detail}`);
  }
}

/** Speaks `text` in Indian English; returns MP3 bytes. */
export async function sarvamSpeak(text, { pace = 1.0 } = {}) {
  if (!sarvamEnabled()) throw new Error('SARVAM_API_KEY is not configured');
  const data = await call('/text-to-speech', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text: String(text).slice(0, 2500),
      language_code: 'en-IN',
      model: TTS_MODEL,
      speaker: TTS_SPEAKER,
      pace,
      speech_sample_rate: 24000,
      output_audio_codec: 'mp3',
    }),
  });
  const b64 = Array.isArray(data.audios) ? (typeof data.audios[0] === 'string' ? data.audios[0] : data.audios[0]?.audio) : null;
  if (!b64) throw new Error('Sarvam returned no audio');
  return Buffer.from(b64, 'base64');
}

/** Transcribes up to 30 seconds of audio (webm/ogg/wav/mp3/m4a). */
export async function sarvamTranscribe(buffer, contentType = 'audio/webm') {
  if (!sarvamEnabled()) throw new Error('SARVAM_API_KEY is not configured');
  const ext = contentType.includes('ogg') ? 'ogg' : contentType.includes('mp4') ? 'm4a' : contentType.includes('wav') ? 'wav' : contentType.includes('mpeg') ? 'mp3' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: contentType }), `answer.${ext}`);
  form.append('model', STT_MODEL);
  form.append('mode', 'transcribe');
  form.append('language_code', 'en-IN');
  const data = await call('/speech-to-text', { method: 'POST', body: form });
  return String(data.transcript ?? '').trim();
}
