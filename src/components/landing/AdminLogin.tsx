import { useState } from 'react';
import ForgotPassword from '@/components/auth/ForgotPassword';
import { accountApi } from '@/lib/account';
import { ArrowLeft, ArrowRight, Building2, Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { BrandMark, Wordmark } from './brand';

interface Props {
  credentials: { id: string; password: string };
  onChange: (next: { id: string; password: string }) => void;
  error: string;
  loading: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  /** a college without a licence buys Hirex Enterprise */
  onEnterprise?: () => void;
}

const field =
  'h-12 w-full rounded-xl border border-white/10 bg-ink-950/70 px-4 text-ivory placeholder:text-white/25 outline-none transition focus:border-volt/60 focus:ring-4 focus:ring-volt/10';

const CAPABILITIES: Array<[string, string]> = [
  ['01', 'Live proctoring signals: face, gaze, tab and screen events per attempt'],
  ['02', 'AI-graded voice interviews with transcripts and CV context'],
  ['03', 'A fresh question set for every attempt, checked before use'],
  ['04', 'Section scores, integrity flags and CSV export in one console'],
];

/** Recruiter sign-in, in the Signal language of the rest of the app. Behaviour is unchanged. */
export default function AdminLogin({ credentials, onChange, error, loading, onSubmit, onCancel, onEnterprise }: Props) {
  const [show, setShow] = useState(false);
  const [ssoBusy, setSsoBusy] = useState(false);
  const [ssoMsg, setSsoMsg] = useState('');
  const [forgot, setForgot] = useState(false);
  // SSO starts from the email: its domain picks the institution, never a value the user types in as an org
  const sso = async () => {
    const email = credentials.id.trim();
    if (!email.includes('@')) return setSsoMsg('Enter your institution email first.');
    setSsoBusy(true);
    setSsoMsg('');
    try {
      const r = await accountApi.ssoDiscover(email);
      if (r.sso) accountApi.ssoStart(email);
      else { setSsoMsg('Your institution does not use single sign-on. Sign in with your password.'); setSsoBusy(false); }
    } catch {
      setSsoMsg('Single sign-on is not available right now.');
      setSsoBusy(false);
    }
  };
  return (
    <div className="hirex-app-shell relative grid min-h-screen overflow-hidden lg:grid-cols-[1fr_1fr]">
      {/* form */}
      <div className="relative z-10 flex flex-col p-5 sm:p-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3"><BrandMark className="h-9 w-9" /><Wordmark /></div>
          <button
            onClick={onCancel}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm text-white/50 transition-colors hover:bg-white/[.05] hover:text-ivory"
          >
            <ArrowLeft className="h-4 w-4" /> Back to site
          </button>
        </div>

        <div className="flex flex-1 items-center justify-center py-12">
          {forgot ? <div className="w-full max-w-[400px]"><ForgotPassword initialEmail={credentials.id.includes('@') ? credentials.id : ''} onBack={() => setForgot(false)} /></div> : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
            className="w-full max-w-[400px]"
          >
            <p className="sx-eyebrow text-volt">Recruiter access</p>
            <h1 className="mt-3 text-5xl leading-[1.02] tracking-tight text-ivory">Open the <em>console.</em></h1>
            <p className="mt-4 text-white/50">Sign in with your institution email or admin ID to review candidates, reports and integrity signals.</p>

            <div className="mt-9 space-y-5">
              <div>
                <label htmlFor="admin-id" className="sx-mono mb-2 block text-[.68rem] uppercase tracking-[.16em] text-white/45">Email or admin ID</label>
                <input
                  id="admin-id"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={credentials.id}
                  onChange={(e) => onChange({ ...credentials, id: e.target.value })}
                  placeholder="placement@college.edu"
                  className={field}
                />
              </div>
              <div>
                <label htmlFor="admin-password" className="sx-mono mb-2 block text-[.68rem] uppercase tracking-[.16em] text-white/45">Password</label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={show ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={credentials.password}
                    onChange={(e) => onChange({ ...credentials, password: e.target.value })}
                    placeholder="••••••••••"
                    className={`${field} pr-12`}
                  />
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    aria-label={show ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-white/40 hover:text-ivory"
                  >
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            {error && (
              <div role="alert" className="mt-5 rounded-xl border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-red-200">
                {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="lx-btn-gold mt-8 flex h-12 w-full items-center justify-center gap-2 rounded-full text-[.92rem] disabled:opacity-60">
              {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink-950/30 border-t-ink-950" /> : <Lock className="h-4 w-4" />}
              {loading ? 'Checking…' : 'Sign in to console'}
            </button>
            <button type="button" onClick={() => void sso()} disabled={ssoBusy} className="lx-btn-glass mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full text-[.88rem] disabled:opacity-60">
              {ssoBusy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />} Sign in with your institution
            </button>
            {ssoMsg && <p role="status" className="mt-3 text-center text-[.8rem] text-white/65">{ssoMsg}</p>}
            <button type="button" onClick={() => setForgot(true)} className="mt-4 block w-full text-center text-[.8rem] text-white/60 underline-offset-4 hover:text-ivory hover:underline">Forgot your password?</button>
            <p className="sx-mono mt-5 text-center text-[.66rem] text-white/55">Recruiter accounts only · sessions are signed and expire</p>
            {onEnterprise && (
              <button type="button" onClick={onEnterprise} className="group mt-8 flex w-full items-center gap-4 rounded-2xl border border-volt/25 bg-volt/[.04] p-4 text-left transition hover:border-volt/50">
                <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-volt/15 text-volt"><Building2 className="h-5 w-5" /></span>
                <span className="flex-1"><span className="block text-[.92rem] text-ivory">New college? Get Hirex Enterprise</span><span className="block text-[.78rem] text-white/45">2 recruiters · 500 students · from ₹20,000</span></span>
                <ArrowRight className="h-4 w-4 text-white/40 transition group-hover:translate-x-0.5 group-hover:text-volt" />
              </button>
            )}
          </form>
          )}
        </div>
      </div>

      {/* console preview */}
      <div className="relative hidden overflow-hidden border-l border-white/[.06] bg-ink-900 lg:block">
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-[.35]"
          style={{
            backgroundImage: 'linear-gradient(rgba(237,234,227,.06) 1px, transparent 1px), linear-gradient(90deg, rgba(237,234,227,.06) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse at 60% 40%, #000 30%, transparent 75%)',
            WebkitMaskImage: 'radial-gradient(ellipse at 60% 40%, #000 30%, transparent 75%)',
          }}
        />
        <div aria-hidden="true" className="absolute -right-24 top-1/4 h-[420px] w-[420px] rounded-full bg-volt/[.07] blur-[120px]" />

        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="sx-mono flex items-center gap-2 text-[.7rem] uppercase tracking-[.2em] text-white/40">
            <span className="h-2 w-2 animate-pulse-ring rounded-full bg-volt" /> Hirex · recruiter console
          </div>

          {/* stylised section grid, as candidates appear in the console */}
          <div className="mx-auto w-full max-w-[440px] rounded-2xl border border-white/10 bg-ink-950/70 p-5 shadow-2xl backdrop-blur">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-[.85rem] text-ivory">Best score per section</span>
              <span className="sx-mono text-[.62rem] uppercase tracking-wider text-white/30">preview</span>
            </div>
            {[
              [82, 74, 91, null, 66, 78],
              [58, 63, null, 47, null, 71],
              [94, 88, 79, 85, 90, null],
            ].map((row, r) => (
              <div key={r} className="flex items-center gap-3 border-t border-white/[.05] py-3 first:border-t-0">
                <span className="h-8 w-8 shrink-0 rounded-full border border-white/10 bg-ink-700" />
                <span className="flex-1 space-y-1.5">
                  <span className="block h-2 w-24 rounded-full bg-white/15" />
                  <span className="block h-1.5 w-16 rounded-full bg-white/[.07]" />
                </span>
                <span className="flex gap-1">
                  {row.map((v, i) => (
                    <span
                      key={i}
                      className={`sx-mono grid h-7 w-8 place-items-center rounded-md border text-[.6rem] font-semibold ${
                        v == null ? 'border-white/[.06] text-white/20' : v >= 70 ? 'border-white/10 text-volt' : 'border-white/10 text-signal-amber'
                      }`}
                    >
                      {v ?? '–'}
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>

          <ul className="space-y-3">
            {CAPABILITIES.map(([n, text]) => (
              <li key={n} className="flex gap-4 text-[.88rem] text-white/60">
                <span className="sx-mono pt-0.5 text-[.7rem] text-volt">{n}</span>
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
