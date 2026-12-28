import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader, XCircle } from 'lucide-react';
import { accountApi, AUTH0_ERRORS, SSO_ERRORS, type AccountLink } from '@/lib/account';
import { setToken } from '@/lib/api';

const clearParams = () => window.history.replaceState(null, '', window.location.pathname);

const Shell = ({ children }: { children: React.ReactNode }) => (
  <div className="hirex-app-shell flex min-h-screen items-center justify-center p-4">
    <section className="w-full max-w-md rounded-[1.4rem] border border-white/10 bg-ink-900/80 p-6 sm:p-8">{children}</section>
  </div>
);

/** Finishes what an emailed or redirected link started, then hands back to the app. */
export default function AccountLinks({ link, onDone, onRecruiter }: {
  link: AccountLink;
  onDone: () => void;
  onRecruiter: () => void;
}) {
  const [state, setState] = useState<'working' | 'ok' | 'error' | 'form'>(link.key === 'reset' ? 'form' : 'working');
  const [message, setMessage] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  // the parent passes a new onDone each render; a ref keeps the one-time exchange from running twice
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (link.key === 'verify') {
      accountApi.verifyEmail(link.value)
        .then(() => { setState('ok'); setMessage('Your email is confirmed.'); })
        .catch((e) => { setState('error'); setMessage(e instanceof Error ? e.message : 'This link did not work.'); });
    } else if (link.key === 'sso_code') {
      accountApi.ssoExchange(link.value)
        .then((r) => { setToken(r.token); clearParams(); onRecruiter(); })
        .catch((e) => { setState('error'); setMessage(e instanceof Error ? e.message : 'Sign-in failed.'); });
    } else if (link.key === 'auth0_code') {
      accountApi.auth0Exchange(link.value)
        .then((r) => { setToken(r.token); clearParams(); onDoneRef.current(); })
        .catch((e) => { setState('error'); setMessage(e instanceof Error ? e.message : 'Sign-in failed.'); });
    } else if (link.key === 'auth0_error') {
      setState('error');
      setMessage(AUTH0_ERRORS[link.value] ?? 'Sign-in with Auth0 did not work. Please try again.');
    } else if (link.key === 'sso_error') {
      setState('error');
      setMessage(SSO_ERRORS[link.value] ?? 'Single sign-on did not work. Please try again.');
    }
  }, [link, onRecruiter]);

  const finish = () => { clearParams(); onDone(); };
  const reset = async () => {
    setState('working');
    try {
      await accountApi.confirmReset(link.value, password);
      setState('ok');
      setMessage('Your password is changed. Sign in with the new one.');
    } catch (e) {
      setState('error');
      setMessage(e instanceof Error ? e.message : 'This link did not work.');
    }
  };

  if (state === 'form') {
    const mismatch = confirm.length > 0 && confirm !== password;
    return (
      <Shell>
        <h1 className="text-2xl text-ivory">Choose a new password</h1>
        <p className="mt-2 text-[.88rem] text-white/60">Your exams, results and reports stay as they are.</p>
        <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); void reset(); }}>
          <label className="block text-[.75rem] text-white/60" htmlFor="new-password">New password (at least 8 characters)</label>
          <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-white/10 bg-ink-950 px-4 py-3 text-ivory outline-none focus:border-volt/50" />
          <label className="block text-[.75rem] text-white/60" htmlFor="confirm-password">Type it again</label>
          <input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={mismatch} className="w-full rounded-xl border border-white/10 bg-ink-950 px-4 py-3 text-ivory outline-none focus:border-volt/50" />
          {mismatch && <p role="alert" className="text-[.8rem] text-red-200">The two passwords do not match.</p>}
          <button type="submit" disabled={password.length < 8 || confirm !== password} className="lx-btn-gold h-12 w-full rounded-full text-[.9rem] disabled:opacity-40">Save new password</button>
          <button type="button" onClick={finish} className="w-full text-[.82rem] text-white/50 hover:text-ivory">Cancel</button>
        </form>
      </Shell>
    );
  }
  return (
    <Shell>
      {state === 'working' ? (
        <p className="flex items-center gap-2 text-white/70" role="status"><Loader className="h-4 w-4 animate-spin" aria-hidden="true" /> One moment…</p>
      ) : (
        <div role={state === 'error' ? 'alert' : 'status'}>
          <p className="flex items-start gap-2 text-[1rem] text-ivory">
            {state === 'ok' ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-volt" aria-hidden="true" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-signal-red" aria-hidden="true" />} {message}
          </p>
          <button onClick={finish} className="lx-btn-gold mt-6 h-11 w-full rounded-full text-[.88rem]">Continue</button>
        </div>
      )}
    </Shell>
  );
}
