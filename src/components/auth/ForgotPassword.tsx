import { useState } from 'react';
import { Loader, Mail } from 'lucide-react';
import { accountApi } from '@/lib/account';

/** Asks for a reset link. The answer is the same whether or not an account uses the email. */
export default function ForgotPassword({ initialEmail = '', onBack }: { initialEmail?: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      setSent((await accountApi.requestReset(email.trim())).detail);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the link.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <h2 className="text-2xl text-ivory">Reset your password</h2>
      {sent ? (
        <p role="status" className="rounded-xl border border-volt/30 bg-volt/[.06] p-4 text-[.9rem] text-white/80">{sent}</p>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <p className="text-[.88rem] text-white/60">Enter the email you signed up with. We will send a link that works once, for 30 minutes.</p>
          <label htmlFor="reset-email" className="sr-only">Email</label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/55" aria-hidden="true" />
            <input id="reset-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="w-full rounded-xl border border-white/10 bg-white/[.04] py-3.5 pl-11 pr-4 text-ivory outline-none focus:border-champagne/60" />
          </div>
          {error && <p role="alert" className="text-[.82rem] text-red-200">{error}</p>}
          <button type="submit" disabled={busy || !email.includes('@')} className="lx-btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-full text-[.9rem] disabled:opacity-50">{busy && <Loader className="h-4 w-4 animate-spin" aria-hidden="true" />} Send reset link</button>
        </form>
      )}
      <button type="button" onClick={onBack} className="text-[.85rem] text-white/60 underline-offset-4 hover:text-ivory hover:underline">Back to sign in</button>
    </div>
  );
}
