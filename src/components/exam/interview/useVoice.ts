import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceEnergy } from './AvaAvatar';
import { getToken } from '@/lib/api';

const API_BASE = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:8787' : '');

const PREFERRED = [/aria/i, /jenny/i, /samantha/i, /google uk english female/i, /zira/i, /female/i, /google us english/i, /natural/i];

function pickVoice(): SpeechSynthesisVoice | null {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices().filter((v) => /^en(-|_|$)/i.test(v.lang));
  for (const re of PREFERRED) {
    const v = voices.find((x) => re.test(x.name));
    if (v) return v;
  }
  return voices[0] ?? null;
}

export function toBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  return btoa(binary);
}

export interface Recording {
  blob: Blob;
  mimeType: string;
  seconds: number;
  heardSpeech: boolean;
}

interface ListenOptions {
  /** Stop by itself after this much silence once the candidate has spoken. */
  autoStop: boolean;
  silenceMs?: number;
  maxMs?: number;
}

/** Asks the server for Ava's line spoken by Sarvam AI; null if it is unavailable, so the browser voice takes over. */
async function fetchSpeech(sessionId: string, text: string, signal: AbortSignal): Promise<Blob | null> {
  try {
    const token = getToken();
    const res = await fetch(`${API_BASE}/api/exam/sessions/${sessionId}/interview/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ text }),
      signal,
    });
    if (!res.ok || !res.headers.get('content-type')?.includes('audio')) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

/**
 * Interviewer voice (Sarvam AI speech when the session allows it, else the browser's speech synthesis; either
 * drives the avatar's mouth) and candidate microphone (MediaRecorder + a level meter with end-of-speech detection).
 */
export function useVoice(sessionId?: string) {
  const energy = useRef<VoiceEnergy>({ speaking: false, kick: 0, level: 0 });
  const [speaking, setSpeaking] = useState(false);
  const [spokenChars, setSpokenChars] = useState(0);
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  // once Sarvam fails in this interview, stop asking and use the browser voice for the rest
  const cloudOk = useRef(true);

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const load = () => { voiceRef.current = pickVoice(); };
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', load);
      window.speechSynthesis.cancel();
    };
  }, []);

  /** Speaks the text; resolves when done (or when cancelled). Falls back to a timed "speech" without TTS. */
  const speakBrowser = useCallback((text: string) => new Promise<void>((resolve) => {
    const e = energy.current;
    let finished = false;
    let fallback = 0;
    let pulse = 0;
    const done = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(fallback);
      window.clearInterval(pulse);
      e.speaking = false;
      setSpeaking(false);
      setSpokenChars(text.length);
      resolve();
    };
    cancelRef.current = () => { window.speechSynthesis?.cancel(); done(); };
    e.speaking = true;
    setSpeaking(true);
    setSpokenChars(0);
    const words = text.split(/\s+/).length;
    const estimateMs = 900 + words * 390;
    // word pulses for the mouth even if the engine sends no boundary events
    let chars = 0;
    pulse = window.setInterval(() => {
      e.kick = 1;
      chars = Math.min(text.length, chars + Math.ceil(text.length / Math.max(1, words)));
      setSpokenChars((c) => Math.max(c, chars));
    }, 390);
    const hasTts = typeof window.speechSynthesis !== 'undefined';
    if (!hasTts) {
      fallback = window.setTimeout(done, estimateMs);
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (voiceRef.current) u.voice = voiceRef.current;
    u.rate = 1;
    u.pitch = 1.04;
    u.onboundary = (ev) => {
      e.kick = 1;
      if (ev.charIndex >= 0) {
        window.clearInterval(pulse);
        setSpokenChars(ev.charIndex + (ev.charLength || 0));
      }
    };
    u.onend = done;
    u.onerror = done;
    // engines that never fire onend (or are muted) still move on
    fallback = window.setTimeout(done, estimateMs * 1.8 + 4000);
    window.speechSynthesis.speak(u);
  }), []);


  /** Plays Sarvam audio; the mouth follows the real loudness and the caption follows playback time. Resolves false if it could not play. */
  const speakCloud = useCallback(async (text: string): Promise<boolean> => {
    if (!sessionId || !cloudOk.current) return false;
    const e = energy.current;
    const ctrl = new AbortController();
    let cancelled = false;
    cancelRef.current = () => { cancelled = true; ctrl.abort(); };
    const blob = await fetchSpeech(sessionId, text, ctrl.signal);
    if (cancelled) return true;
    if (!blob) { cloudOk.current = false; return false; }
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    let ctx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    try {
      ctx = new AudioContext();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      const src = ctx.createMediaElementSource(audio);
      src.connect(analyser);
      analyser.connect(ctx.destination);
    } catch {
      ctx = null; analyser = null;
    }
    const buf = new Float32Array(analyser?.fftSize ?? 512);
    return new Promise<boolean>((resolve) => {
      let raf = 0;
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        cancelAnimationFrame(raf);
        audio.pause();
        URL.revokeObjectURL(url);
        void ctx?.close();
        e.speaking = false;
        e.level = 0;
        setSpeaking(false);
        setSpokenChars(text.length);
        resolve(ok);
      };
      cancelRef.current = () => finish(true);
      const tick = () => {
        if (analyser) {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let k = 0; k < buf.length; k++) sum += buf[k] * buf[k];
          const lv = Math.min(1, Math.sqrt(sum / buf.length) / 0.12);
          e.level = lv;
          if (lv > 0.25) e.kick = 1;
        } else {
          e.kick = 1;
        }
        if (audio.duration > 0) setSpokenChars(Math.round((audio.currentTime / audio.duration) * text.length));
        raf = requestAnimationFrame(tick);
      };
      audio.onended = () => finish(true);
      audio.onerror = () => { cloudOk.current = false; finish(false); };
      e.speaking = true;
      setSpeaking(true);
      setSpokenChars(0);
      audio.play().then(() => { raf = requestAnimationFrame(tick); }).catch(() => { cloudOk.current = false; finish(false); });
    });
  }, [sessionId]);

  /** Speaks the text with Sarvam AI when available, otherwise with the browser voice. Resolves when done or cancelled. */
  const speak = useCallback(async (text: string) => {
    window.speechSynthesis?.cancel();
    if (await speakCloud(text)) return;
    await speakBrowser(text);
  }, [speakCloud, speakBrowser]);

  const stopSpeaking = useCallback(() => cancelRef.current?.(), []);

  /** Records until stop() is called, or (autoStop) until the candidate goes quiet after speaking. */
  const listen = useCallback(async ({ autoStop, silenceMs = 2600, maxMs = 180_000 }: ListenOptions) => {
    if (!navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window)) throw new Error('Voice recording is not supported by this browser. Type your answer instead.');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      throw new Error('Microphone access was blocked. Allow it in the browser, or type your answer instead.');
    }
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) ?? 'audio/webm';
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);

    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let floor = 0.01;
    let heard = false;
    let lastVoice = started;
    let raf = 0;

    const result = new Promise<Recording>((resolve) => {
      recorder.onstop = () => {
        cancelAnimationFrame(raf);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        energy.current.level = 0;
        setLevel(0);
        setListening(false);
        stopRef.current = null;
        resolve({ blob: new Blob(chunks, { type: mimeType }), mimeType: mimeType.split(';')[0], seconds: (performance.now() - started) / 1000, heardSpeech: heard });
      };
    });
    const stop = () => recorder.state !== 'inactive' && recorder.stop();
    stopRef.current = stop;

    let frame = 0;
    const tick = () => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      if (now - started < 500) floor = Math.max(floor, rms);
      const threshold = Math.max(0.018, floor * 2.2);
      if (rms > threshold) { heard = true; lastVoice = now; }
      const lv = Math.min(1, rms / 0.12);
      energy.current.level = lv;
      if (++frame % 3 === 0) setLevel(lv);
      if (now - started > maxMs) return stop();
      if (autoStop && heard && now - lastVoice > silenceMs && now - started > 2500) return stop();
      raf = requestAnimationFrame(tick);
    };
    recorder.start(250);
    setListening(true);
    raf = requestAnimationFrame(tick);
    return result;
  }, []);

  const stopListening = useCallback(() => stopRef.current?.(), []);

  return { energy, speak, stopSpeaking, speaking, spokenChars, listen, stopListening, listening, level };
}
