import { useEffect, useState, type ReactNode } from 'react';
import { Camera, FileAudio, Loader, Mic, ScanFace, ShieldCheck } from 'lucide-react';
import { allAccepted, privacyApi, type ConsentChoice, type Notice, type NoticeKey } from '@/lib/privacy';

const ICONS: Record<NoticeKey, typeof Camera> = { camera: Camera, microphone: Mic, recording: FileAudio, face_enrollment: ScanFace };

/**
 * Shows the plain-language notices for `notices` and renders `children` only after the candidate accepts the
 * current version of each. Declining is recorded too, and leaves the candidate a way back.
 */
export default function ConsentGate({ notices, onCancel, children }: { notices: NoticeKey[]; onCancel: () => void; children: ReactNode }) {
  const [texts, setTexts] = useState<Record<NoticeKey, Notice> | null>(null);
  const [consent, setConsent] = useState<Partial<Record<NoticeKey, ConsentChoice>>>({});
  const [busy, setBusy] = useState<'' | 'accept' | 'decline'>('');
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    privacyApi.consent()
      .then((r) => { setTexts(r.notices); setConsent(r.consent); })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the notices.'));
  }, []);

  if (texts && allAccepted(notices, consent)) return <>{children}</>;

  const pending = texts ? notices.filter((k) => !(consent[k]?.choice === 'accepted' && consent[k]?.current)) : [];
  const choose = async (choice: 'accepted' | 'declined') => {
    if (!texts) return;
    setBusy(choice === 'accepted' ? 'accept' : 'decline');
    setError('');
    try {
      const next = { ...consent };
      for (const k of pending) {
        const r = await privacyApi.choose(k, texts[k].version, choice);
        next[k] = { version: r.version, choice, at: r.at, current: true };
      }
      setConsent(next);
      setDeclined(choice === 'declined');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your choice.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="hirex-app-shell flex min-h-screen items-center justify-center p-4">
      <section aria-labelledby="consent-title" className="w-full max-w-2xl rounded-[1.4rem] border border-white/10 bg-ink-900/80 p-6 sm:p-8">
        <p className="sx-eyebrow flex items-center gap-2 text-volt"><ShieldCheck className="h-4 w-4" aria-hidden="true" /> Before you start</p>
        <h1 id="consent-title" className="mt-2 text-2xl text-ivory">How this exam uses your devices and data</h1>
        {!texts && !error && <p className="mt-6 flex items-center gap-2 text-white/50"><Loader className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…</p>}
        {error && <p role="alert" className="mt-5 rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-[.88rem] text-red-200">{error}</p>}
        {declined ? (
          <div className="mt-6 space-y-4" role="status">
            <p className="text-[.95rem] text-white/70">You chose not to allow this, so the proctored exam cannot start. Nothing was recorded. You can come back and change your mind at any time.</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setDeclined(false)} className="lx-btn-glass inline-flex h-11 items-center rounded-full px-5 text-[.85rem]">Read the notices again</button>
              <button onClick={onCancel} className="lx-btn-gold inline-flex h-11 items-center rounded-full px-5 text-[.85rem]">Back</button>
            </div>
          </div>
        ) : texts && (
          <>
            <ul className="mt-6 space-y-4">
              {pending.map((k) => {
                const Icon = ICONS[k];
                return (
                  <li key={k} className="rounded-2xl border border-white/[.08] bg-white/[.02] p-4">
                    <h2 className="flex items-center gap-2 text-[1rem] text-ivory"><Icon className="h-4 w-4 text-volt" aria-hidden="true" /> {texts[k].title}</h2>
                    <p className="mt-2 text-[.9rem] leading-relaxed text-white/70">{texts[k].text}</p>
                    <p className="sx-mono mt-2 text-[.68rem] text-white/55">Notice version {texts[k].version}</p>
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 flex flex-wrap gap-2">
              <button onClick={() => void choose('accepted')} disabled={!!busy} className="lx-btn-gold inline-flex h-11 items-center gap-2 rounded-full px-6 text-[.88rem] disabled:opacity-50">{busy === 'accept' && <Loader className="h-4 w-4 animate-spin" aria-hidden="true" />} I agree, continue</button>
              <button onClick={() => void choose('declined')} disabled={!!busy} className="lx-btn-glass inline-flex h-11 items-center gap-2 rounded-full px-5 text-[.85rem] disabled:opacity-50">{busy === 'decline' && <Loader className="h-4 w-4 animate-spin" aria-hidden="true" />} No, don't allow</button>
              <button onClick={onCancel} className="inline-flex h-11 items-center rounded-full px-4 text-[.85rem] text-white/50 hover:text-ivory">Cancel</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
