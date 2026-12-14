import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { Activity, AlertTriangle, ExternalLink } from 'lucide-react';

interface Cluster {
  rps: number | null;
  errorRatePct: number | null;
  p95Seconds: number | null;
  inFlight: number | null;
  replicasUp: number | null;
  replicasTotal: number | null;
  eventLoopLagP99: number | null;
  groq429PerMin: number | null;
  groqP95Seconds: number | null;
  judgeP95Seconds: number | null;
  judgeErrorPct: number | null;
  mongoInUse: number | null;
  firingAlerts: number | null;
  alerts?: Array<{ name: string; severity: string; summary: string }>;
}

interface Instance {
  uptimeSec: number;
  requests: number;
  windowRequests: number;
  rps: number;
  errorRatePct: number;
  p95Seconds: number | null;
  inFlight: number;
  activeSessions: Record<string, number>;
  liveCandidates: number;
  groqRateLimited: number;
  groqCalls: number;
  judgeRuns: number;
  judgeErrors: number;
  generatedQuestions: number;
  heapMb: number;
  mongoInUse: number;
}

interface SystemResponse {
  generatedAt: string;
  source: 'prometheus' | 'instance';
  grafanaUrl: string | null;
  cluster: Cluster | null;
  instance: Instance;
}

const SECTION_SHORT: Record<string, string> = {
  english: 'English', aptitude: 'Aptitude', ai_technical: 'AI & Tech', coding1: 'Coding I', coding2: 'Coding II', technical_interview: 'Interview',
};

const ms = (s: number | null | undefined) => (s == null || !Number.isFinite(s) ? '—' : s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(1)} s`);
const num = (v: number | null | undefined, digits = 0) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits));
const uptime = (s: number) => (s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 86400)}d`);

/** Live monitoring strip for the recruiter console: Prometheus-wide numbers when available, else this API instance. */
export default function SystemHealth() {
  const [data, setData] = useState<SystemResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => apiGet<SystemResponse>('/api/admin/system')
      .then((d) => alive && (setData(d), setFailed(false)))
      .catch(() => alive && setFailed(true));
    void load();
    const t = window.setInterval(load, 15_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  if (!data) {
    return (
      <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5 text-sm text-white/40">
        {failed ? 'System metrics are unavailable right now.' : 'Loading system health…'}
      </section>
    );
  }

  const c = data.cluster;
  const i = data.instance;
  const errorPct = c?.errorRatePct ?? i.errorRatePct;
  const p95 = c?.p95Seconds ?? i.p95Seconds;
  const alerts = c?.alerts ?? [];
  const down = c != null && c.replicasTotal != null && (c.replicasUp ?? 0) === 0;
  const degraded = !down && ((errorPct ?? 0) >= 2 || (p95 ?? 0) >= 1.5 || alerts.length > 0 || (c != null && (c.replicasUp ?? 0) < (c.replicasTotal ?? 0)));
  const state = down
    ? { label: 'Down', cls: 'border-signal-red/40 bg-signal-red/10 text-signal-red', dot: 'bg-signal-red' }
    : degraded
      ? { label: 'Degraded', cls: 'border-signal-amber/40 bg-signal-amber/10 text-signal-amber', dot: 'bg-signal-amber' }
      : { label: 'Healthy', cls: 'border-volt/40 bg-volt/10 text-volt', dot: 'bg-volt' };

  const active = Object.entries(i.activeSessions ?? {}).sort((a, b) => b[1] - a[1]);
  const activeTotal = active.reduce((n, [, v]) => n + v, 0);

  const tiles: Array<{ k: string; v: string; sub?: string; warn?: boolean }> = c
    ? [
        { k: 'Throughput', v: `${num(c.rps, 1)}/s`, sub: `${num(c.inFlight)} in flight` },
        { k: 'Error rate', v: `${num(c.errorRatePct, 2)}%`, sub: '5xx, last 5 min', warn: (c.errorRatePct ?? 0) >= 2 },
        { k: 'Latency p95', v: ms(c.p95Seconds), sub: 'excl. AI routes', warn: (c.p95Seconds ?? 0) >= 1.5 },
        { k: 'Replicas', v: `${num(c.replicasUp)}/${num(c.replicasTotal)}`, sub: `loop lag p99 ${ms(c.eventLoopLagP99)}`, warn: (c.replicasUp ?? 0) < (c.replicasTotal ?? 0) },
        { k: 'AI (Groq)', v: ms(c.groqP95Seconds), sub: `${num(c.groq429PerMin, 1)} rate-limits/min`, warn: (c.groq429PerMin ?? 0) > 5 },
        { k: 'Code runner', v: ms(c.judgeP95Seconds), sub: `${num(c.judgeErrorPct, 1)}% failed`, warn: (c.judgeErrorPct ?? 0) > 5 },
        { k: 'Database', v: `${num(c.mongoInUse)}`, sub: 'connections in use' },
      ]
    : [
        { k: 'Throughput', v: `${i.rps}/s`, sub: `${i.inFlight} in flight · up ${uptime(i.uptimeSec)}` },
        { k: 'Error rate', v: `${i.errorRatePct}%`, sub: '5xx, last 5 min', warn: i.errorRatePct >= 2 },
        { k: 'Latency p95', v: ms(i.p95Seconds), sub: 'last 5 min, excl. AI', warn: (i.p95Seconds ?? 0) >= 1.5 },
        { k: 'AI (Groq)', v: `${i.groqCalls}`, sub: `${i.groqRateLimited} rate-limited`, warn: i.groqRateLimited > 20 },
        { k: 'Code runner', v: `${i.judgeRuns}`, sub: `${i.judgeErrors} failed`, warn: i.judgeErrors > 5 },
        { k: 'Memory', v: `${i.heapMb} MB`, sub: `${i.mongoInUse} DB connections` },
      ];

  return (
    <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5" aria-label="System health">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="flex items-center gap-2 text-[.95rem] font-medium text-ivory"><Activity className="h-4 w-4 text-white/50" /> System health</h2>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[.7rem] ${state.cls}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${state.dot} ${state.label === 'Healthy' ? 'animate-pulse-ring' : ''}`} />{state.label}
          </span>
          <span className="sx-mono text-[.66rem] uppercase tracking-wider text-white/30">{data.source === 'prometheus' ? 'all replicas · prometheus' : 'this instance'}</span>
        </div>
        {data.grafanaUrl && (
          <a href={data.grafanaUrl} target="_blank" rel="noreferrer" className="lx-btn-glass inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[.74rem]">
            Open Grafana <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map((t) => (
          <div key={t.k} className={`rounded-xl border p-3 ${t.warn ? 'border-signal-amber/30 bg-signal-amber/[.04]' : 'border-white/[.06] bg-ink-950/50'}`}>
            <p className="sx-eyebrow text-[.56rem] text-white/35">{t.k}</p>
            <p className={`sx-mono mt-1.5 text-lg font-semibold leading-none ${t.warn ? 'text-signal-amber' : 'text-ivory'}`}>{t.v}</p>
            {t.sub && <p className="mt-1.5 truncate text-[.66rem] text-white/35">{t.sub}</p>}
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-[.72rem]">
        <span className="text-white/40">Live now:</span>
        <span className="sx-mono rounded-full border border-white/10 px-2.5 py-0.5 text-ivory">{i.liveCandidates} online</span>
        <span className="sx-mono rounded-full border border-white/10 px-2.5 py-0.5 text-ivory">{activeTotal} attempts running</span>
        {active.map(([k, v]) => (
          <span key={k} className="rounded-full border border-signal-blue/25 px-2.5 py-0.5 text-signal-blue">{SECTION_SHORT[k] ?? k} <span className="sx-mono">{v}</span></span>
        ))}
        {i.generatedQuestions > 0 && <span className="text-white/35">· {i.generatedQuestions} new questions written</span>}
      </div>

      {alerts.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {alerts.map((a, idx) => (
            <li key={idx} className="flex items-start gap-2 rounded-lg border border-signal-amber/25 bg-signal-amber/[.05] px-3 py-2 text-[.75rem] text-white/75">
              <AlertTriangle className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${a.severity === 'critical' ? 'text-signal-red' : 'text-signal-amber'}`} />
              <span><strong className="text-ivory">{a.name}</strong>{a.summary && ` — ${a.summary}`}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
