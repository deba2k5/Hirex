import { useState } from 'react';
import { MailCheck } from 'lucide-react';
import { accountApi } from '@/lib/account';

/** Reminds a candidate to confirm their email, with a resend button. */
export default function VerifyEmailBanner({ email }: { email: string | null | undefined }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const resend = async () => {
    setState('busy');
    try {
      await accountApi.resendVerification();
      setState('sent');
      setMessage(`A new link is on its way to ${email ?? 'your email'}.`);
    } catch (e) {
      setState('error');
      setMessage(e instanceof Error ? e.message : 'Could not send the email.');
    }
  };
  return (
    <div className="mx-auto mt-6 flex max-w-6xl flex-wrap items-center gap-3 rounded-2xl border border-champagne/30 bg-champagne/[.06] px-5 py-3 text-[.86rem] text-white/80" role="status">
      <MailCheck className="h-4 w-4 text-champagne" aria-hidden="true" />
      <span className="flex-1">{message || 'Please confirm your email address with the link we sent you. It helps you recover your account.'}</span>
      {state !== 'sent' && <button onClick={() => void resend()} disabled={state === 'busy'} className="rounded-full border border-champagne/40 px-4 py-1.5 text-[.8rem] text-champagne hover:bg-champagne/10 disabled:opacity-50">{state === 'busy' ? 'Sending…' : 'Send it again'}</button>}
    </div>
  );
}
