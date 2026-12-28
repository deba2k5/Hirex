import { useEffect, useState } from 'react';
import { KeyRound, Loader } from 'lucide-react';
import { accountApi, type SsoSettings as Settings } from '@/lib/account';

/** An institution's OpenID Connect settings. The client secret can be replaced but is never shown. */
export default function SsoSettings() {
  const [s, setS] = useState<Settings | null>(null);
  const [redirectUri, setRedirectUri] = useState('');
  const [secret, setSecret] = useState('');
  const [domains, setDomains] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    accountApi.ssoSettings().then((r) => { setS(r.sso); setDomains(r.sso.domains.join(', ')); setRedirectUri(r.redirectUri); }).catch(() => setS(null));
  }, []);
  if (!s) return null;
  const save = async () => {
    setBusy(true); setError(''); setMsg('');
    try {
      const r = await accountApi.saveSso({ ...s, domains: domains.split(/[\s,;]+/).filter(Boolean), ...(secret ? { clientSecret: secret } : {}) });
      setS(r.sso);
      setSecret('');
      setMsg('Saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally { setBusy(false); }
  };
  const field = 'mt-1 block w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.86rem] text-ivory outline-none focus:border-volt/50';
  return (
    <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
      <h3 className="flex items-center gap-2 text-lg text-ivory"><KeyRound className="h-4 w-4 text-volt" aria-hidden="true" /> Single sign-on (OpenID Connect)</h3>
      <p className="mt-1 text-[.85rem] text-white/55">Let your recruiters sign in with your institution's identity provider (Google Workspace, Microsoft Entra ID, Okta, Keycloak…). Register Hirex there with this redirect URI:</p>
      <p className="sx-mono mt-2 break-all rounded-lg border border-white/10 bg-ink-950 px-3 py-2 text-[.75rem] text-white/75">{redirectUri}</p>
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="text-[.75rem] text-white/60 sm:col-span-2">Issuer URL<input value={s.issuer} onChange={(e) => setS({ ...s, issuer: e.target.value })} placeholder="https://login.microsoftonline.com/<tenant>/v2.0" className={field} /></label>
        <label className="text-[.75rem] text-white/60">Client ID<input value={s.clientId} onChange={(e) => setS({ ...s, clientId: e.target.value })} className={field} /></label>
        <label className="text-[.75rem] text-white/60">Client secret<input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={s.hasClientSecret ? 'Saved (type to replace)' : ''} className={field} /></label>
        <label className="text-[.75rem] text-white/60 sm:col-span-2">Email domains (comma-separated)<input value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="college.edu, staff.college.edu" className={field} /></label>
        <label className="flex items-center gap-2 text-[.84rem] text-white/75"><input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} className="h-4 w-4 accent-[#c8ff2e]" /> Turn on single sign-on</label>
        <label className="flex items-center gap-2 text-[.84rem] text-white/75"><input type="checkbox" checked={s.jitProvisioning} onChange={(e) => setS({ ...s, jitProvisioning: e.target.checked })} className="h-4 w-4 accent-[#c8ff2e]" /> Create a recruiter login on first sign-in (uses a seat)</label>
        <label className="flex items-center gap-2 text-[.84rem] text-white/75 sm:col-span-2"><input type="checkbox" checked={s.passwordLogin === 'disabled'} onChange={(e) => setS({ ...s, passwordLogin: e.target.checked ? 'disabled' : 'allowed' })} className="h-4 w-4 accent-[#c8ff2e]" /> Require single sign-on: turn off password login for our recruiters</label>
        <div className="flex items-center gap-3 sm:col-span-2">
          <button type="submit" disabled={busy} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">{busy && <Loader className="h-4 w-4 animate-spin" aria-hidden="true" />} Save</button>
          {msg && <span role="status" className="text-[.8rem] text-volt">{msg}</span>}
          {error && <span role="alert" className="text-[.8rem] text-red-200">{error}</span>}
        </div>
      </form>
    </section>
  );
}
