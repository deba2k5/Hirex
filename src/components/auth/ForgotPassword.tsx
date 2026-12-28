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
      <h2 className="text-2xl text-ink">Reset your password</h2>
      {sent ? (
        <p role="status" className="rounded-xl border border-brand/30 bg-brand/[.06] p-4 text-[.9rem] text-ink/85">{sent}</p>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <p className="text-[.88rem] text-ink/70">Enter the email you signed up with. We will send a link that works once, for 30 minutes.</p>
          <label htmlFor="reset-email" className="sr-only">Email</label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/65" aria-hidden="true" />
            <input id="reset-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="w-full rounded-xl border border-ink/[.12] bg-paper-50 py-3.5 pl-11 pr-4 text-ink outline-none focus:border-brand/60" />
          </div>
          {error && <p role="alert" className="text-[.82rem] text-red-800">{error}</p>}
          <button type="submit" disabled={busy || !email.includes('@')} className="lx-btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-full text-[.9rem] disabled:opacity-50">{busy && <Loader className="h-4 w-4 animate-spin" aria-hidden="true" />} Send reset link</button>
        </form>
      )}
      <button type="button" onClick={onBack} className="text-[.85rem] text-ink/70 underline-offset-4 hover:text-ink hover:underline">Back to sign in</button>
    </div>
  );
}
