import { useState } from 'react';
import ForgotPassword from '@/components/auth/ForgotPassword';
import { accountApi } from '@/lib/account';
import { ArrowLeft, ArrowRight, Building2, Check, Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import MeadowStage from '@/components/shell/MeadowStage';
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
  'h-12 w-full rounded-lg border border-[#dcdce2] bg-white px-4 text-ink placeholder:text-ink/40 outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10';

const CAPABILITIES = [
  'Live proctoring: face, gaze, tab and screen events',
  'AI-graded voice interviews with transcripts',
  'Section scores, flags and CSV export in one place',
];

/** Recruiter sign-in: the form on white, the console on the landing page's blue sky. */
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
    <div className="relative grid min-h-screen overflow-hidden bg-white text-ink lg:grid-cols-[1fr_1fr]">
      {/* form */}
      <div className="relative z-10 flex flex-col p-5 sm:p-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3"><BrandMark className="h-9 w-9" /><Wordmark /></div>
          <button
            onClick={onCancel}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm text-ink/65 transition-colors hover:bg-ink/[.04] hover:text-ink"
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
            <p className="mw-chip"><i><Lock /></i>Recruiter access</p>
            <h1 className="mt-4 font-display text-[3.4rem] leading-[1] text-ink">Open the <em>console</em></h1>
            <p className="mt-4 text-ink/65">Sign in with your institution email or admin ID to review candidates, reports and integrity signals.</p>

            <div className="mt-9 space-y-5">
              <div>
                <label htmlFor="admin-id" className="mb-2 block text-[.8rem] font-medium text-ink/75">Email or admin ID</label>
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
                <label htmlFor="admin-password" className="mb-2 block text-[.8rem] font-medium text-ink/75">Password</label>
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
                    className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-ink/55 hover:text-ink"
                  >
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            {error && (
              <div role="alert" className="mt-5 rounded-xl border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-red-800">
                {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="lx-btn-gold mt-8 flex h-12 w-full items-center justify-center gap-2 rounded-lg text-[.92rem] disabled:opacity-60">
              {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : <Lock className="h-4 w-4" />}
              {loading ? 'Checking…' : 'Sign in to console'}
            </button>
            <button type="button" onClick={() => void sso()} disabled={ssoBusy} className="lx-btn-glass mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-lg text-[.88rem] disabled:opacity-60">
              {ssoBusy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink/30 border-t-ink" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />} Sign in with your institution
            </button>
            {ssoMsg && <p role="status" className="mt-3 text-center text-[.8rem] text-ink/75">{ssoMsg}</p>}
            <button type="button" onClick={() => setForgot(true)} className="mt-4 block w-full text-center text-[.8rem] text-ink/70 underline-offset-4 hover:text-ink hover:underline">Forgot your password?</button>
            <p className="mt-5 text-center text-[.75rem] text-ink/55">Recruiter accounts only · sessions are signed and expire</p>
            {onEnterprise && (
              <button type="button" onClick={onEnterprise} className="group mt-8 flex w-full items-center gap-4 rounded-xl border border-[#dcdce2] bg-white p-4 text-left transition hover:border-brand/50 hover:bg-[#f6f8ff]">
                <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-brand text-white"><Building2 className="h-5 w-5" /></span>
                <span className="flex-1"><span className="block text-[.92rem] text-ink">New college? Get Hirex Enterprise</span><span className="block text-[.78rem] text-ink/60">2 recruiters · 500 students · from ₹20,000</span></span>
                <ArrowRight className="h-4 w-4 text-ink/55 transition group-hover:translate-x-0.5 group-hover:text-brand" />
              </button>
            )}
          </form>
          )}
        </div>
      </div>

      {/* console preview on the blue sky */}
      <MeadowStage
        eyebrow={<><span className="h-2 w-2 animate-pulse-ring rounded-full bg-white" /> Hirex recruiter console</>}
        points={CAPABILITIES.map((t) => <><Check className="mt-1 h-4 w-4 flex-none" aria-hidden="true" />{t}</>)}
      >
        {/* stylised section grid, as candidates appear in the console */}
        <div aria-hidden="true" className="w-full max-w-[460px] rounded-xl bg-white p-5 text-ink shadow-[0_30px_80px_rgba(4,20,110,.35)]">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[.9rem] font-medium">Best score per section</span>
            <span className="rounded bg-[#f1f1f4] px-1.5 py-0.5 text-[.62rem] font-medium uppercase tracking-wider text-ink/55">preview</span>
          </div>
          {[
            ['Asha K.', 'CSE', [82, 74, 91, null, 66, 78]],
            ['Ravi M.', 'ECE', [58, 63, null, 47, null, 71]],
            ['Meera S.', 'IT', [94, 88, 79, 85, 90, null]],
          ].map(([name, dept, row]) => (
            <div key={name as string} className="flex items-center gap-3 border-t border-[#ececef] py-3 first:border-t-0">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-[.68rem] font-semibold text-brand">{(name as string).slice(0, 1)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[.84rem] font-medium">{name as string}</span>
                <span className="block text-[.72rem] text-ink/50">{dept as string}</span>
              </span>
              <span className="flex gap-1">
                {(row as (number | null)[]).map((v, i) => (
                  <span
                    key={i}
                    className={`sx-mono grid h-7 w-8 place-items-center rounded-md text-[.66rem] font-medium ${
                      v == null ? 'bg-[#f4f4f6] text-ink/30' : v >= 70 ? 'bg-brand-soft text-brand' : 'bg-[#fdf0d5] text-[#7a4b00]'
                    }`}
                  >
                    {v ?? '–'}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      </MeadowStage>
    </div>
  );
}
