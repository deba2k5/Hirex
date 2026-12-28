import { useEffect, useState, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Building2, Eye, EyeOff, GraduationCap, IdCard, KeyRound, Lock, Mail, ShieldCheck, User as UserIcon, Video, FileCheck2 } from 'lucide-react';
import MeadowStage from '@/components/shell/MeadowStage';
import { apiPost, setToken } from '@/lib/api';
import { BrandMark } from '@/components/landing/brand';
import ForgotPassword from './ForgotPassword';
import { accountApi } from '@/lib/account';

interface AuthGateProps {
  onBack: () => void;
  onAuthenticated: () => Promise<void> | void;
}

const input =
  'w-full rounded-lg border border-[#dcdce2] bg-white py-3 pl-11 pr-4 text-[.95rem] text-ink placeholder:text-ink/40 outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10';

function Field({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[.8rem] font-medium text-ink/75">{label}</span>
      <span className="relative block">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink/55">{icon}</span>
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
    <div className="relative grid min-h-screen overflow-hidden bg-white text-ink lg:grid-cols-[minmax(0,1fr)_1.05fr]">
      {/* ------------------------------------------------------------ the form */}
      <div className="relative z-10 flex items-center justify-center px-4 py-10 sm:px-10">
        <div className="relative w-full max-w-md">
          <button onClick={onBack} className="mb-7 inline-flex items-center gap-2 text-sm text-ink/65 transition-colors hover:text-ink">
            <ArrowLeft className="h-4 w-4" /> Back to site
          </button>

          <div>
            <BrandMark className="mb-7 h-11 w-11" />
            <p className="mw-chip"><i><UserIcon /></i>Candidate access</p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={mode}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.25 }}
              >
                <h1 className="mt-4 font-display text-[3.2rem] leading-none text-ink">
                  {mode === 'signup' ? <>Create your <em>account</em></> : <>Welcome <em>back</em></>}
                </h1>
                <p className="mt-3 text-[.95rem] text-ink/65">
                  {mode === 'signup' ? 'Set up your candidate profile to take assessments.' : 'Sign in to continue to your assessments.'}
                </p>
              </motion.div>
            </AnimatePresence>

            {/* mode switch */}
            <div role="tablist" aria-label="Sign in or create an account" className="relative mt-7 grid grid-cols-2 rounded-full bg-[#ededf0] p-1">
              {(['signin', 'signup'] as const).map((m) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => switchMode(m)}
                  className={`relative z-10 rounded-full py-2.5 text-[.82rem] font-medium transition-colors ${mode === m ? 'text-ink' : 'text-ink/60 hover:text-ink'}`}
                >
                  {mode === m && (
                    <motion.span layoutId="auth-tab" className="absolute inset-0 -z-10 rounded-full bg-white shadow-[0_1px_3px_rgba(16,24,40,.12)]" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />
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
                  className="lx-btn-glass flex h-12 w-full items-center justify-center gap-2 rounded-lg text-[.9rem] text-ink"
                >
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  {mode === 'signup' ? 'Sign up with Auth0' : 'Continue with Auth0'}
                </button>
                <p className="mt-4 flex items-center gap-3 text-[.72rem] uppercase tracking-[.14em] text-ink/55">
                  <span className="h-px flex-1 bg-[#e4e4ea]" />or with email<span className="h-px flex-1 bg-[#e4e4ea]" />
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
                <div role="alert" className="rounded-xl border border-red-600/25 bg-red-500/10 px-4 py-3 text-sm text-red-800">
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
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-ink/55 transition-colors hover:text-ink"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </Field>
              {mode === 'signup' && <p className="-mt-1 text-xs text-ink/65">At least 6 characters.</p>}
              {mode === 'signin' && <button type="button" onClick={() => setForgot(true)} className="-mt-1 text-[.8rem] text-ink/70 underline-offset-4 hover:text-ink hover:underline">Forgot your password?</button>}

              <button
                type="submit"
                disabled={!canSubmit || isLoading}
                className="lx-btn-gold mt-2 flex h-12 w-full items-center justify-center rounded-lg text-[.95rem] disabled:cursor-not-allowed"
              >
                {isLoading ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}
              </button>
            </form>
            </>
            )}
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------ the brief, on the blue sky */}
      <MeadowStage
        eyebrow="Before you start"
        aside={<><span className="h-1.5 w-1.5 rounded-full bg-white" />Proctored</>}
        points={[
          [ShieldCheck, 'Scored on the server, the same way for everyone'],
          [Video, 'Camera and screen share only while a section runs'],
          [FileCheck2, 'Every answer and event appears in your report'],
        ].map(([Icon, text]) => {
          const I = Icon as typeof ShieldCheck;
          return <><I className="mt-1 h-4 w-4 flex-none" aria-hidden="true" />{text as string}</>;
        })}
      >
        <div className="w-full max-w-[520px]">
          <p className="font-display text-[clamp(2.8rem,4.2vw,4.2rem)] leading-[.98] tracking-[-0.045em]">
            A calm room to <em className="sx-serif">do your best work</em>
          </p>
          <ol className="mt-10 grid grid-cols-2 gap-2">
            {['Hard Aptitude', 'English Communication', 'AI Literacy & Tech', 'Coding I · DSA', 'Coding II · AI-assisted', 'Voice interview'].map((t, i) => (
              <li key={t} className="flex items-center gap-3 rounded-lg border border-white/20 bg-white/[.08] px-3.5 py-3 text-[.9rem] backdrop-blur-sm">
                <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-white text-[.66rem] font-semibold text-brand">{i + 1}</span>
                {t}
              </li>
            ))}
          </ol>
        </div>
      </MeadowStage>
    </div>
  );
};

export default AuthGate;
