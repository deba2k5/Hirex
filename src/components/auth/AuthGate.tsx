import { useEffect, useState, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Building2, Eye, EyeOff, GraduationCap, IdCard, KeyRound, Lock, Mail, ShieldCheck, User as UserIcon, Video, FileCheck2 } from 'lucide-react';
import { apiPost, setToken } from '@/lib/api';
import { BrandMark } from '@/components/landing/brand';
import ForgotPassword from './ForgotPassword';
import { accountApi } from '@/lib/account';

interface AuthGateProps {
  onBack: () => void;
  onAuthenticated: () => Promise<void> | void;
}

const input =
  'w-full rounded-xl border border-white/10 bg-white/[.04] py-3.5 pl-11 pr-4 text-[.95rem] text-ivory placeholder:text-white/30 outline-none transition focus:border-champagne/60 focus:bg-white/[.06] focus:ring-4 focus:ring-champagne/10';

function Field({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[.68rem] font-semibold uppercase tracking-[.18em] text-white/50">{label}</span>
      <span className="relative block">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/35">{icon}</span>
        {children}
      </span>
    </label>
  );
}

/** Account access against the Express API. Camera access is requested only for exam proctoring. */
const AuthGate = ({ onBack, onAuthenticated }: AuthGateProps) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [year, setYear] = useState('');
  const [department, setDepartment] = useState('');
  const [enrollmentNo, setEnrollmentNo] = useState('');
  // optional: the code a college's placement cell shares; it puts the student in that institution
  const [institutionCode, setInstitutionCode] = useState(() => new URLSearchParams(window.location.search).get('code') ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [auth0, setAuth0] = useState(false);
  useEffect(() => { void accountApi.auth0Enabled().then(setAuth0); }, []);

  const isSignupValid =
    name.trim() &&
    email.trim() &&
    year.trim() &&
    department.trim() &&
    enrollmentNo.trim() &&
    password.length >= 6;
  const isSigninValid = email.trim() && password.length > 0;
  const canSubmit = mode === 'signup' ? !!isSignupValid : !!isSigninValid;

  const handleSubmit = async () => {
    setError('');
    setIsLoading(true);
    try {
      const path = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const body =
        mode === 'signup'
          ? { name, email, year, department, enrollmentNo, password, ...(institutionCode.trim() ? { institutionCode: institutionCode.trim() } : {}) }
          : { email, password };
      const { token } = await apiPost<{ token: string }>(path, body);
      setToken(token);
      await onAuthenticated();
    } catch (err) {
      const unreachable = err instanceof TypeError || (err instanceof Error && /failed to fetch|networkerror|load failed/i.test(err.message));
      setError(
        unreachable
          ? 'Cannot reach the Hirex server. Start it with "npm run server" (it listens on port 8787) and try again.'
          : err instanceof Error
            ? err.message
            : 'Authentication failed. Please try again.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const switchMode = (next: 'signin' | 'signup') => {
    setMode(next);
    setError('');
  };

  return (
    <div className="hirex-app-shell lx-grain relative grid min-h-screen overflow-hidden lg:grid-cols-[minmax(0,1fr)_1.05fr]">
      {/* ------------------------------------------------------------ the form */}
      <div className="relative z-10 flex items-center justify-center px-4 py-10 sm:px-10">
        <div aria-hidden="true" className="pointer-events-none absolute -top-32 left-1/2 h-[420px] w-[560px] -translate-x-1/2 rounded-full bg-champagne/[.10] blur-[110px]" />
        <div className="relative w-full max-w-md">
          <button onClick={onBack} className="mb-7 inline-flex items-center gap-2 text-sm text-white/50 transition-colors hover:text-ivory">
            <ArrowLeft className="h-4 w-4" /> Back to site
          </button>

          <div className="lx-glass rounded-[2rem] p-7 sm:p-9">
            <BrandMark className="mb-6 h-12 w-12" />
            <p className="sx-eyebrow text-volt">Candidate access</p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={mode}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.25 }}
              >
                <h1 className="mt-3 font-display text-[2.9rem] leading-none text-ivory">
                  {mode === 'signup' ? <>Create your <em className="text-volt">account.</em></> : <>Welcome <em className="text-volt">back.</em></>}
                </h1>
                <p className="mt-3 text-[.95rem] text-white/50">
                  {mode === 'signup' ? 'Set up your candidate profile to take assessments.' : 'Sign in to continue to your assessments.'}
                </p>
              </motion.div>
            </AnimatePresence>

            {/* mode switch */}
            <div role="tablist" aria-label="Sign in or create an account" className="relative mt-7 grid grid-cols-2 rounded-full border border-white/10 bg-white/[.03] p-1">
              {(['signin', 'signup'] as const).map((m) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => switchMode(m)}
                  className={`relative z-10 rounded-full py-2.5 text-[.82rem] font-medium transition-colors ${mode === m ? 'text-ink-950' : 'text-white/55 hover:text-ivory'}`}
                >
                  {mode === m && (
                    <motion.span layoutId="auth-tab" className="absolute inset-0 -z-10 rounded-full bg-volt" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />
                  )}
                  {m === 'signin' ? 'Sign in' : 'Create account'}
                </button>
              ))}
            </div>

            {forgot ? <div className="mt-7"><ForgotPassword initialEmail={email} onBack={() => setForgot(false)} /></div> : (
            <>
            {auth0 && (
              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => accountApi.auth0Start(mode)}
                  className="lx-btn-glass flex h-12 w-full items-center justify-center gap-2 rounded-full text-[.9rem] text-ivory"
                >
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  {mode === 'signup' ? 'Sign up with Auth0' : 'Continue with Auth0'}
                </button>
                <p className="mt-4 flex items-center gap-3 text-[.72rem] uppercase tracking-[.14em] text-white/35">
                  <span className="h-px flex-1 bg-white/10" />or with email<span className="h-px flex-1 bg-white/10" />
                </p>
              </div>
            )}
            <form
              className="mt-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (canSubmit && !isLoading) void handleSubmit();
              }}
            >
              {error && (
                <div role="alert" className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                  {error}
                </div>
              )}

              {mode === 'signup' && (
                <Field label="Full name" icon={<UserIcon className="h-4 w-4" />}>
                  <input autoComplete="name" className={input} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
              )}

              <Field label="Email" icon={<Mail className="h-4 w-4" />}>
                <input type="email" autoComplete="email" className={input} placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>

              {mode === 'signup' && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Year of study" icon={<GraduationCap className="h-4 w-4" />}>
                      <input className={input} placeholder="e.g. 3rd Year" value={year} onChange={(e) => setYear(e.target.value)} />
                    </Field>
                    <Field label="Department" icon={<Building2 className="h-4 w-4" />}>
                      <input className={input} placeholder="e.g. Computer Science" value={department} onChange={(e) => setDepartment(e.target.value)} />
                    </Field>
                  </div>
                  <Field label="Enrollment number" icon={<IdCard className="h-4 w-4" />}>
                    <input className={input} placeholder="Your enrollment number" value={enrollmentNo} onChange={(e) => setEnrollmentNo(e.target.value)} />
                  </Field>
                  <Field label="Institution code (optional)" icon={<KeyRound className="h-4 w-4" />}>
                    <input className={`${input} uppercase tracking-[.12em] placeholder:normal-case placeholder:tracking-normal`} placeholder="From your placement cell" maxLength={12} autoComplete="off" value={institutionCode} onChange={(e) => setInstitutionCode(e.target.value.toUpperCase())} />
                  </Field>
                </>
              )}

              <Field label="Password" icon={<Lock className="h-4 w-4" />}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  className={`${input} pr-12`}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-white/40 transition-colors hover:text-ivory"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </Field>
              {mode === 'signup' && <p className="-mt-1 text-xs text-white/55">At least 6 characters.</p>}
              {mode === 'signin' && <button type="button" onClick={() => setForgot(true)} className="-mt-1 text-[.8rem] text-white/60 underline-offset-4 hover:text-ivory hover:underline">Forgot your password?</button>}

              <button
                type="submit"
                disabled={!canSubmit || isLoading}
                className="lx-btn-gold mt-2 flex h-14 w-full items-center justify-center rounded-full text-[.95rem] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isLoading ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}
              </button>
            </form>
            </>
            )}
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------ the brief */}
      <aside className="relative hidden overflow-hidden border-l border-white/[.07] bg-ink-900/60 lg:flex lg:flex-col lg:justify-between lg:p-14">
        <div aria-hidden="true" className="lx-grid pointer-events-none absolute inset-0 opacity-60" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-40 top-1/3 h-[520px] w-[520px] rounded-full bg-volt/[.07] blur-[120px]" />

        <div className="relative flex items-center justify-between">
          <span className="sx-eyebrow">Before you start</span>
          <span className="sx-eyebrow flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-volt" />Proctored</span>
        </div>

        <div className="relative">
          <p className="text-[clamp(3rem,4.6vw,4.6rem)] font-semibold leading-[.92] tracking-[-0.055em] text-ivory">
            A calm room to <span className="sx-serif text-volt">do your best work.</span>
          </p>
          <ol className="mt-12 grid grid-cols-2 gap-x-8 gap-y-3 border-t border-white/10 pt-8">
            {['Hard Aptitude', 'English Communication', 'AI Literacy & Tech', 'Coding I · DSA', 'Coding II · AI-assisted', 'Voice interview'].map((t, i) => (
              <li key={t} className="flex items-baseline gap-3 text-[.95rem] text-white/70">
                <span className="sx-mono text-[.7rem] text-volt">0{i + 1}</span>
                {t}
              </li>
            ))}
          </ol>
        </div>

        <ul className="relative grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-3">
          {[
            [ShieldCheck, 'Fair', 'Scored on the server, by the same rules for everyone.'],
            [Video, 'Proctored', 'Camera and screen share, only while a section runs.'],
            [FileCheck2, 'Explained', 'Every answer and event appears in your report.'],
          ].map(([Icon, t, d]) => {
            const I = Icon as typeof ShieldCheck;
            return (
              <li key={t as string} className="bg-ink-950/90 p-5">
                <I className="h-4 w-4 text-volt" />
                <p className="mt-4 font-semibold tracking-[-0.02em] text-ivory">{t as string}</p>
                <p className="mt-1 text-[.85rem] leading-snug text-white/50">{d as string}</p>
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
};

export default AuthGate;
