import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BellRing, Bot, CheckCircle2, Loader, Mail, Play, RefreshCw, RotateCcw, Send, XCircle } from 'lucide-react';
import { countdown, examsApi, type MailStatus } from '@/lib/scheduledExams';
import { CopyButton } from './ExamScheduler';

const KIND: Record<string, string> = { scheduled: 'Schedule', rescheduled: 'Reschedule', reminder: 'Reminder', cancelled: 'Cancellation', test: 'Test' };
const STATUS_CLS: Record<string, string> = {
  sent: 'text-volt', queued: 'text-signal-blue', sending: 'text-signal-blue', retry: 'text-signal-amber', failed: 'text-signal-red', not_configured: 'text-white/40',
};
const fmt = (v: string | null) => (v ? new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');

const SMTP_ENV = `MAIL_FROM="Hirex Exams <your.address@gmail.com>"
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=your.address@gmail.com
SMTP_PASS=<16-character Google app password>`;

const RESEND_ENV = `MAIL_FROM="Hirex Exams <exams@your-domain.com>"
RESEND_API_KEY=<key from resend.com>`;

const MailAgentPanel = () => {
  const [status, setStatus] = useState<MailStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [to, setTo] = useState('');
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      setStatus(await examsApi.mailStatus());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the mail agent.');
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 15_000);
    const t2 = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(t2);
    };
  }, [load]);

  const run = async (name: string, fn: () => Promise<string>) => {
    setBusy(name);
    setNote('');
    setError('');
    try {
      setNote(await fn());
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work.');
    } finally {
      setBusy('');
    }
  };

  if (!status) {
    return error
      ? <div className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-4 text-sm text-red-200">{error}</div>
      : <div className="flex items-center justify-center py-24 text-white/50"><Loader className="mr-3 h-5 w-5 animate-spin" /> Loading mail agent…</div>;
  }
  const c = status.counts;
  const sent = c.sent ?? 0;
  const failed = c.failed ?? 0;
  const pending = (c.queued ?? 0) + (c.retry ?? 0) + (c.sending ?? 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <div className={`rounded-2xl border p-6 ${status.configured ? 'border-volt/20 bg-gradient-to-br from-volt/[.06] to-ink-900/70' : 'border-signal-amber/25 bg-signal-amber/[.04]'}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className={`grid h-11 w-11 place-items-center rounded-xl ${status.configured ? 'bg-volt/15 text-volt' : 'bg-signal-amber/15 text-signal-amber'}`}><Bot className="h-5 w-5" /></span>
              <div>
                <p className="text-lg text-ivory">Mail agent</p>
                <p className={`text-[.78rem] ${status.configured ? 'text-volt' : 'text-signal-amber'}`}>
                  {status.configured ? `Active · ${status.provider === 'smtp' ? 'SMTP' : 'Resend'}${status.from ? ` · from ${status.from}` : ''}` : 'Not configured: emails are logged, not delivered'}
                </p>
              </div>
            </div>
            <button onClick={() => void load()} className="text-white/40 hover:text-ivory" aria-label="Refresh"><RefreshCw className="h-4 w-4" /></button>
          </div>
          <p className="mt-4 text-[.83rem] leading-6 text-white/55">
            Emails every assigned candidate when an exam is published or rescheduled (with a calendar invite), and sends a bulk reminder automatically before each exam starts: 30 minutes by default. Failed sends are retried with back-off. Each candidate gets each message once, even with several servers running.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button onClick={() => void run('run', async () => { const r = await examsApi.mailRun(); const s = r.summary; return `Ran now: ${s.announced} schedule, ${s.reminded} reminder emails queued · ${s.sent} sent${s.failed ? ` · ${s.failed} failed` : ''}${s.closed ? ` · ${s.closed} overdue attempts closed` : ''}.`; })} disabled={!!busy} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem] disabled:opacity-40">
              {busy === 'run' ? <Loader className="h-4 w-4 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Run now
            </button>
            {status.configured && (failed > 0 || (c.not_configured ?? 0) > 0) && (
              <button onClick={() => void run('retry', async () => { const r = await examsApi.mailRetry(); return `${r.requeued} re-queued · ${r.sent} sent${r.failed ? ` · ${r.failed} failed` : ''}.`; })} disabled={!!busy} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem] disabled:opacity-40">
                {busy === 'retry' ? <Loader className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Retry failed
              </button>
            )}
          </div>
          {status.lastTickAt && <p className="sx-mono mt-3 text-[.68rem] text-white/35">last run {fmt(status.lastTickAt)}</p>}
        </div>

        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/[.08] bg-white/[.06]">
          {([['Delivered', sent, 'text-volt', CheckCircle2], ['Pending', pending, 'text-signal-blue', Send], ['Failed', failed, failed ? 'text-signal-red' : 'text-ivory', XCircle], ['Logged only', c.not_configured ?? 0, 'text-white/60', Mail]] as const).map(([k, v, cls, Icon]) => (
            <div key={k} className="bg-ink-900 p-5">
              <p className="flex items-center gap-1.5 text-[.62rem] uppercase tracking-wider text-white/40"><Icon className="h-3 w-3" /> {k}</p>
              <p className={`sx-mono mt-3 text-3xl font-semibold ${cls}`}>{v}</p>
              <p className="mt-1 text-[.65rem] text-white/30">last 7 days</p>
            </div>
          ))}
        </div>
      </div>

      {(note || error) && <div role="status" className={`rounded-xl border p-3.5 text-[.83rem] ${error ? 'border-signal-red/30 bg-signal-red/10 text-red-200' : 'border-volt/25 bg-volt/[.06] text-ivory'}`}>{error || note}</div>}

      {!status.configured && (
        <section className="space-y-4 rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
          <div className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-signal-amber" /><h3 className="text-lg text-ivory">Connect an email sender</h3></div>
          <p className="text-[.83rem] leading-6 text-white/55">
            Add these environment variables on the server (Vercel: Project → Settings → Environment Variables; Docker: <code className="text-white/75">.env</code>), then redeploy. Exams and reminders already logged can be re-sent with <em>Retry failed</em>.
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-white/[.08] bg-ink-950/60 p-4">
              <div className="flex items-center justify-between"><p className="text-[.85rem] text-ivory">Gmail (quickest)</p><CopyButton text={SMTP_ENV} /></div>
              <p className="mt-1 text-[.72rem] text-white/40">Turn on 2-step verification, then create an app password at myaccount.google.com/apppasswords. About 500 emails a day.</p>
              <pre className="mt-3 overflow-x-auto rounded-lg bg-black/40 p-3 text-[.72rem] leading-5 text-white/70">{SMTP_ENV}</pre>
            </div>
            <div className="rounded-xl border border-white/[.08] bg-ink-950/60 p-4">
              <div className="flex items-center justify-between"><p className="text-[.85rem] text-ivory">Resend (bulk, own domain)</p><CopyButton text={RESEND_ENV} /></div>
              <p className="mt-1 text-[.72rem] text-white/40">Verify a sending domain at resend.com. Better for thousands of candidates. Any SMTP service (Brevo, SES, Mailgun) also works with the SMTP variables.</p>
              <pre className="mt-3 overflow-x-auto rounded-lg bg-black/40 p-3 text-[.72rem] leading-5 text-white/70">{RESEND_ENV}</pre>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <section className="space-y-4">
          <div className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
            <h3 className="text-[.95rem] text-ivory">Send a test email</h3>
            <p className="mt-1 text-[.75rem] text-white/40">Checks the sender end to end.</p>
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void run('test', async () => { const r = await examsApi.mailTest(to); return r.status === 'sent' ? `Test email delivered to ${to}.` : `Test email ${r.status.replace('_', ' ')}${r.error ? `: ${r.error}` : ''}.`; }); }}>
              <input type="email" required value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@example.com" className="min-w-0 flex-1 rounded-full border border-white/10 bg-ink-950 px-4 py-2 text-[.82rem] text-ivory outline-none focus:border-volt/50" />
              <button disabled={!!busy || !status.configured} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem] disabled:opacity-40">{busy === 'test' ? <Loader className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send</button>
            </form>
          </div>
          <div className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
            <h3 className="flex items-center gap-2 text-[.95rem] text-ivory"><BellRing className="h-4 w-4 text-signal-amber" /> Upcoming reminders</h3>
            {status.upcomingReminders.length === 0 ? <p className="mt-3 text-[.8rem] text-white/40">No reminders due. Publish an exam to schedule one.</p> : (
              <ul className="mt-3 space-y-2.5">
                {status.upcomingReminders.map((r) => (
                  <li key={r.examId} className="flex items-center justify-between gap-3 rounded-xl border border-white/[.06] bg-ink-950/40 px-3.5 py-2.5">
                    <span className="min-w-0"><span className="block truncate text-[.83rem] text-ivory">{r.title}</span><span className="text-[.7rem] text-white/40">exam {fmt(r.startAt)}</span></span>
                    <span className="text-right">{r.queued ? <span className="text-[.75rem] text-volt">sent</span> : <><span className="sx-mono block text-[.85rem] text-signal-amber">{countdown(+new Date(r.remindAt) - now)}</span><span className="text-[.62rem] text-white/35">until reminder</span></>}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-white/[.08] bg-ink-900/70">
          <div className="border-b border-white/[.06] px-5 py-3.5"><h3 className="text-[.95rem] text-ivory">Recent deliveries</h3></div>
          {status.recent.length === 0 ? <p className="p-10 text-center text-sm text-white/40">Nothing sent yet.</p> : (
            <ul className="max-h-[28rem] divide-y divide-white/[.04] overflow-y-auto">
              {status.recent.map((m) => (
                <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-5 py-2.5">
                  <span className="min-w-0"><span className="block truncate text-[.8rem] text-white/80">{m.subject ?? KIND[m.kind]}</span><span className="block truncate text-[.7rem] text-white/40">{KIND[m.kind] ?? m.kind} → {m.to}</span>{m.error && m.status !== 'not_configured' && <span className="block truncate text-[.68rem] text-signal-red/80">{m.error}</span>}</span>
                  <span className="text-right"><span className={`block text-[.75rem] ${STATUS_CLS[m.status] ?? 'text-white/50'}`}>{m.status.replace('_', ' ')}</span><span className="sx-mono text-[.65rem] text-white/30">{fmt(m.sentAt ?? m.createdAt)}</span></span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};

export default MailAgentPanel;
