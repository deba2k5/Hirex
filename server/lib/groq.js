// Thin Groq client (OpenAI-compatible API): chat completions for CV parsing / question writing / grading,
// and Whisper for speech-to-text. The key comes from GROQ_API_KEY and never reaches the browser.
import { groqDuration, groqRateLimited } from './metrics.js';

const BASE = 'https://api.groq.com/openai/v1';
const CHAT_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const STT_MODEL = 'whisper-large-v3-turbo';

export const groqEnabled = () => Boolean(process.env.GROQ_API_KEY);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(path, init, opts) {
  const end = groqDuration.startTimer({ endpoint: path.split('/').pop() });
  try {
    const out = await postRaw(path, init, opts);
    end({ outcome: 'ok' });
    return out;
  } catch (err) {
    end({ outcome: /Groq 429/.test(err?.message) ? 'rate_limited' : 'error' });
    throw err;
  }
}

async function postRaw(path, init, { retries = 3 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${process.env.GROQ_API_KEY}`, ...(init.headers ?? {}) },
    });
    if (res.ok) return res.json();
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    // rate limited (tokens per minute): wait as long as Groq asks, then try again
    if (res.status === 429) groqRateLimited.inc();
    if (res.status === 429 && attempt < retries) {
      const hinted = Number(res.headers.get('retry-after')) || Number(/try again in ([\d.]+)s/i.exec(detail)?.[1]);
      await sleep(Math.min(25_000, Math.max(1_500, (hinted || 4) * 1000 + 400)));
      continue;
    }
    throw new Error(`Groq ${res.status}: ${detail}`);
  }
}

/**
 * Ask for a JSON object. Tries the large model (openai/gpt-oss-120b), then the small one.
 * `reasoning` sets gpt-oss's reasoning effort: 'medium' for CV parsing and question writing,
 * 'low' for quick grading. Reasoning tokens count against the budget, so allow headroom.
 */
export async function groqJson(system, user, { maxTokens = 3000, reasoning = 'low' } = {}) {
  if (!groqEnabled()) throw new Error('GROQ_API_KEY is not configured');
  let lastErr;
  for (const model of CHAT_MODELS) {
    try {
      const data = await post('/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          top_p: 1,
          max_completion_tokens: Math.max(maxTokens, 1500),
          reasoning_effort: reasoning,
          response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        }),
      });
      const text = data.choices?.[0]?.message?.content ?? '';
      return JSON.parse(text);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

/** Transcribe an audio buffer with Whisper. */
export async function groqTranscribe(buffer, contentType = 'audio/webm') {
  if (!groqEnabled()) throw new Error('GROQ_API_KEY is not configured');
  const ext = contentType.includes('ogg') ? 'ogg' : contentType.includes('mp4') ? 'm4a' : contentType.includes('wav') ? 'wav' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: contentType }), `answer.${ext}`);
  form.append('model', STT_MODEL);
  form.append('language', 'en');
  form.append('response_format', 'json');
  form.append('temperature', '0');
  const data = await post('/audio/transcriptions', { method: 'POST', body: form });
  return String(data.text ?? '').trim();
}

/** Plain-text chat reply (used by the coding tutor). */
export async function groqChat(messages, { maxTokens = 600 } = {}) {
  if (!groqEnabled()) throw new Error('GROQ_API_KEY is not configured');
  let lastErr;
  for (const model of CHAT_MODELS) {
    try {
      const data = await post('/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, temperature: 0.4, max_completion_tokens: maxTokens, reasoning_effort: 'low', messages }),
      });
      const text = data.choices?.[0]?.message?.content?.trim();
      if (text) return text;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('Empty reply');
}
