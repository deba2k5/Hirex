import { useEffect, useRef, useState, type ReactNode } from 'react';
import { grade, LIMITS, MIC_THRESHOLD, worst, type CheckState } from '@/lib/systemCheck';
import { ArrowLeft, Camera, CheckCircle2, Globe, Loader, Mic, MonitorUp, Wifi, XCircle, AlertTriangle } from 'lucide-react';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:8787' : '');

type State = CheckState;
interface Result { state: State; detail: string }
const idle: Result = { state: 'idle', detail: '' };

function browserCheck(): Result {
  const ua = navigator.userAgent;
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua);
  const media = Boolean(navigator.mediaDevices?.getUserMedia);
  const screen = Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices);
  const name = /Edg\//.test(ua) ? 'Microsoft Edge' : /Chrome\//.test(ua) ? 'Google Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'this browser';
  if (mobile || !screen) return { state: 'fail', detail: `${name} on this device cannot share a screen. Use a laptop or desktop with Chrome or Edge.` };
  if (!media) return { state: 'fail', detail: `${name} cannot use the camera here. Update it, or use Chrome or Edge.` };
  if (name === 'Safari' || name === 'Firefox') return { state: 'warn', detail: `${name} works, but Chrome or Edge is recommended for proctored exams.` };
  return { state: 'pass', detail: `${name} supports everything the exam needs.` };
}

const mbps = (bytes: number, ms: number) => (bytes * 8) / (ms / 1000) / 1_000_000;

async function measureNetwork(): Promise<Result> {
  if (!navigator.onLine) return { state: 'fail', detail: 'You are offline.' };
  const pings: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    const r = await fetch(`${BASE_URL}/api/system-check/ping?i=${i}-${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('Hirex could not be reached.');
    pings.push(performance.now() - t);
  }
  const latency = [...pings].sort((a, b) => a - b)[2];
  let t = performance.now();
  const down = await fetch(`${BASE_URL}/api/system-check/download?kb=768&t=${Date.now()}`, { cache: 'no-store' });
  if (!down.ok) throw new Error(down.status === 429 ? 'Too many checks. Try again in a few minutes.' : 'The download test failed.');
  const downBytes = (await down.arrayBuffer()).byteLength;
  const downMbps = mbps(downBytes, performance.now() - t);
  const payload = new Uint8Array(384 * 1024);
  crypto.getRandomValues(payload.subarray(0, 65536));
  t = performance.now();
  const up = await fetch(`${BASE_URL}/api/system-check/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: payload });
  if (!up.ok) throw new Error(up.status === 429 ? 'Too many checks. Try again in a few minutes.' : 'The upload test failed.');
  const upMbps = mbps(payload.byteLength, performance.now() - t);
  const state = worst(
    grade(latency, LIMITS.latencyWarnMs, LIMITS.latencyFailMs, true),
    grade(downMbps, LIMITS.downWarnMbps, LIMITS.downFailMbps),
    grade(upMbps, LIMITS.upWarnMbps, LIMITS.upFailMbps),
  );
  const facts = `${Math.round(latency)} ms response · ${downMbps.toFixed(1)} Mbps down · ${upMbps.toFixed(1)} Mbps up`;
  const advice = state === 'pass' ? 'Good for a proctored exam.' : state === 'warn' ? 'Usable, but move closer to the router or close other downloads.' : 'Too slow or unsteady for a proctored exam. Try another network.';
  return { state, detail: `${facts}. ${advice}` };
}

const Row = ({ icon, title, result, action, children }: { icon: ReactNode; title: string; result: Result; action?: ReactNode; children?: ReactNode }) => {
  const badge = {
    idle: <span className="text-[.72rem] text-white/40">Not checked</span>,
    running: <Loader className="h-4 w-4 animate-spin text-white/60" aria-label="Checking" />,
    pass: <CheckCircle2 className="h-5 w-5 text-volt" aria-label="Passed" />,
    warn: <AlertTriangle className="h-5 w-5 text-signal-amber" aria-label="Warning" />,
    fail: <XCircle className="h-5 w-5 text-signal-red" aria-label="Failed" />,
  }[result.state];
  return (
    <li className="rounded-2xl border border-white/10 bg-ink-900/70 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-white/60">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <p className="font-medium text-ivory">{title}</p>
            {badge}
          </div>
          {result.detail && <p className="mt-1 text-[.84rem] text-white/60" role={result.state === 'fail' ? 'alert' : undefined}>{result.detail}</p>}
          {children}
          {action && <div className="mt-3">{action}</div>}
        </div>
      </div>
    </li>
  );
};

const btn = 'lx-btn-glass inline-flex h-9 items-center gap-2 rounded-full px-4 text-[.8rem] disabled:opacity-40';

/** Checks the browser, camera, microphone, screen sharing and connection a proctored exam needs. Nothing is recorded. */
export default function SystemCheck({ onBack }: { onBack: () => void }) {
  const [browser] = useState<Result>(browserCheck);
  const [camera, setCamera] = useState<Result>(idle);
  const [mic, setMic] = useState<Result>(idle);
  const [screen, setScreen] = useState<Result>(idle);
  const [net, setNet] = useState<Result>(idle);
  const [level, setLevel] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streams = useRef<MediaStream[]>([]);
  const audioCtx = useRef<AudioContext | null>(null);

  const stopAll = () => {
    streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    streams.current = [];
    void audioCtx.current?.close().catch(() => {});
    audioCtx.current = null;
  };
  useEffect(() => stopAll, []);

  const checkCamera = async () => {
    setCamera({ state: 'running', detail: 'Allow camera access when your browser asks.' });
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      streams.current.push(s);
      if (videoRef.current) {
        videoRef.current.srcObject = s;
        await videoRef.current.play().catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 800));
      const v = videoRef.current;
      const ok = Boolean(v && v.videoWidth > 0);
      setCamera(ok
        ? { state: 'pass', detail: `Camera works (${v!.videoWidth}×${v!.videoHeight}). Sit facing a light, not a window.` }
        : { state: 'fail', detail: 'The camera opened but sent no picture. Close other apps using it and try again.' });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      setCamera({ state: 'fail', detail: name === 'NotAllowedError' ? 'Camera access was blocked. Allow it in the address bar\'s site settings, then try again.' : name === 'NotFoundError' ? 'No camera was found.' : 'The camera could not start. Close other apps using it and try again.' });
    }
  };

  const checkMic = async () => {
    setMic({ state: 'running', detail: 'Allow microphone access, then say a few words.' });
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      streams.current.push(s);
      const ctx = new AudioContext();
      audioCtx.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let peak = 0;
      const end = performance.now() + 5000;
      await new Promise<void>((resolve) => {
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const v of data) sum += ((v - 128) / 128) ** 2;
          const rms = Math.sqrt(sum / data.length);
          peak = Math.max(peak, rms);
          setLevel(Math.min(1, rms * 6));
          if (performance.now() < end) requestAnimationFrame(tick); else resolve();
        };
        tick();
      });
      s.getTracks().forEach((t) => t.stop());
      setLevel(0);
      setMic(peak >= MIC_THRESHOLD
        ? { state: 'pass', detail: 'We could hear you clearly.' }
        : { state: 'warn', detail: 'Your microphone is very quiet or muted. Check it is selected and unmuted, then try again.' });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      setMic({ state: 'fail', detail: name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in the site settings, then try again.' : 'No working microphone was found.' });
    }
  };

  const checkScreen = async () => {
    setScreen({ state: 'running', detail: 'Choose "Entire screen" when your browser asks.' });
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = s.getVideoTracks()[0];
      const surface = (track?.getSettings() as MediaTrackSettings & { displaySurface?: string }).displaySurface;
      s.getTracks().forEach((t) => t.stop());
      setScreen(surface && surface !== 'monitor'
        ? { state: 'warn', detail: 'Sharing works, but you shared a window or tab. In the exam, share your entire screen.' }
        : { state: 'pass', detail: 'Screen sharing works.' });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      setScreen({ state: 'fail', detail: name === 'NotAllowedError' ? 'Screen sharing was cancelled or blocked. On a Mac, allow your browser under System Settings → Privacy & Security → Screen Recording.' : 'Screen sharing is not available here.' });
    }
  };

  const checkNet = async () => {
    setNet({ state: 'running', detail: 'Measuring your connection to Hirex…' });
    try {
      setNet(await measureNetwork());
    } catch (e) {
      setNet({ state: 'fail', detail: e instanceof Error ? e.message : 'The connection test failed.' });
    }
  };

  const runAll = async () => {
    await checkCamera();
    await checkMic();
    await checkNet();
  };

  const results = [browser, camera, mic, screen, net];
  const done = results.every((r) => r.state !== 'idle' && r.state !== 'running');
  const overall = done ? worst(...results.map((r) => r.state)) : null;
  const busy = results.some((r) => r.state === 'running');

  return (
    <div className="hirex-app-shell min-h-screen px-4 pb-20 pt-6 sm:px-8">
      <div className="mx-auto max-w-2xl">
        <button onClick={() => { stopAll(); onBack(); }} className="inline-flex items-center gap-2 text-[.85rem] text-white/60 hover:text-ivory"><ArrowLeft className="h-4 w-4" />Back</button>
        <h1 className="mt-6 text-[clamp(1.8rem,4vw,2.6rem)] font-semibold tracking-[-0.04em] text-ivory">System check</h1>
        <p className="mt-2 text-[.92rem] text-white/60">Run this on the computer and network you will use on exam day. Nothing is recorded or sent to recruiters.</p>

        <div className="mt-5 flex flex-wrap gap-2">
          <button onClick={() => void runAll()} disabled={busy} className="lx-btn-gold inline-flex h-11 items-center gap-2 rounded-full px-6 text-[.88rem] disabled:opacity-40">Check camera, mic and internet</button>
          <button onClick={() => void checkScreen()} disabled={busy} className={btn}><MonitorUp className="h-4 w-4" />Test screen sharing</button>
        </div>

        {overall && (
          <p role="status" className={`mt-5 rounded-xl border p-3 text-[.9rem] ${overall === 'pass' ? 'border-volt/30 bg-volt/[.06] text-volt' : overall === 'warn' ? 'border-signal-amber/30 bg-signal-amber/[.06] text-signal-amber' : 'border-signal-red/30 bg-signal-red/10 text-red-200'}`}>
            {overall === 'pass' ? 'You are ready for exam day.' : overall === 'warn' ? 'You can take the exam, but fix the warnings below for a smoother run.' : 'Fix the failed checks below before exam day.'}
          </p>
        )}

        <ul className="mt-5 space-y-3">
          <Row icon={<Globe className="h-5 w-5" />} title="Browser and device" result={browser} />
          <Row icon={<Camera className="h-5 w-5" />} title="Camera" result={camera} action={<button onClick={() => void checkCamera()} disabled={busy} className={btn}>Test camera</button>}>
            <video ref={videoRef} muted playsInline className={`mt-3 aspect-video w-full max-w-sm rounded-xl bg-black object-cover ${camera.state === 'idle' ? 'hidden' : ''}`} />
          </Row>
          <Row icon={<Mic className="h-5 w-5" />} title="Microphone" result={mic} action={<button onClick={() => void checkMic()} disabled={busy} className={btn}>Test microphone</button>}>
            {mic.state === 'running' && (
              <div className="mt-3 h-2 w-full max-w-sm overflow-hidden rounded-full bg-white/10" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
                <div className="h-full bg-volt transition-[width] duration-75" style={{ width: `${level * 100}%` }} />
              </div>
            )}
          </Row>
          <Row icon={<MonitorUp className="h-5 w-5" />} title="Screen sharing" result={screen} action={<button onClick={() => void checkScreen()} disabled={busy} className={btn}>Test screen sharing</button>} />
          <Row icon={<Wifi className="h-5 w-5" />} title="Internet connection" result={net} action={<button onClick={() => void checkNet()} disabled={busy} className={btn}>Test connection</button>} />
        </ul>
      </div>
    </div>
  );
}
