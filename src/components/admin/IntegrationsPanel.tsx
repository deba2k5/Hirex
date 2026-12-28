import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Loader, Plug, RefreshCw, RotateCcw, Send, Trash2, Webhook as WebhookIcon } from 'lucide-react';
import { apiOrigin, integrationsApi, type ApiKey, type Delivery, type Webhook } from '@/lib/integrations';

const fmt = (v: string | null) => (v ? new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const errText = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.');

function Secret({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-volt/30 bg-volt/[.05] p-3" role="status">
      <p className="text-[.78rem] text-volt">{label} Copy it now: it will not be shown again.</p>
      <div className="mt-2 flex items-center gap-2">
        <code className="sx-mono min-w-0 flex-1 break-all text-[.78rem] text-ivory">{value}</code>
        <button type="button" onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))} aria-label="Copy" className="grid h-8 w-8 place-items-center rounded-lg text-white/60 hover:text-ivory">{copied ? <Check className="h-4 w-4 text-volt" /> : <Copy className="h-4 w-4" />}</button>
      </div>
    </div>
  );
}

function Deliveries({ hook }: { hook: Webhook }) {
  const [rows, setRows] = useState<Delivery[] | null>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => integrationsApi.deliveries(hook.id).then((r) => setRows(r.deliveries)).catch(() => setRows([])), [hook.id]);
  useEffect(() => { void load(); }, [load]);
  const replay = async (d: Delivery) => { setBusy(d.id); try { await integrationsApi.replay(hook.id, d.id); } finally { setBusy(''); void load(); } };
  if (!rows) return <p className="p-3 text-[.8rem] text-white/55">Loading deliveries…</p>;
  if (!rows.length) return <p className="p-3 text-[.8rem] text-white/55">No deliveries yet.</p>;
  return (
    <ul className="divide-y divide-white/[.05] text-[.78rem]">
      {rows.slice(0, 20).map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
          <span className={`w-20 ${d.status === 'delivered' ? 'text-volt' : d.status === 'failed' ? 'text-signal-red' : 'text-signal-amber'}`}>{d.status}</span>
          <span className="text-ivory">{d.event}</span>
          <span className="sx-mono text-white/55">{d.lastStatus ?? ''} {d.lastError ?? ''}</span>
          <span className="ml-auto text-white/55">{fmt(d.lastAttemptAt ?? d.createdAt)} · {d.attempts} attempt{d.attempts === 1 ? '' : 's'}</span>
          {d.event !== 'ping' && <button onClick={() => void replay(d)} disabled={busy === d.id} className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 text-white/70 hover:text-ivory disabled:opacity-50"><RotateCcw className="h-3 w-3" aria-hidden="true" /> Replay</button>}
        </li>
      ))}
    </ul>
  );
}

/** API keys for the ATS API and MCP, and webhook endpoints, for the recruiter's institution. */
export default function IntegrationsPanel() {
  const [data, setData] = useState<{ scopes: Record<string, string>; events: Record<string, string>; keys: ApiKey[]; webhooks: Webhook[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [shown, setShown] = useState<{ label: string; value: string } | null>(null);
  const [keyName, setKeyName] = useState('');
  const [keyScopes, setKeyScopes] = useState<string[]>(['exams:read', 'results:read']);
  const [hookUrl, setHookUrl] = useState('');
  const [hookEvents, setHookEvents] = useState<string[]>(['exam.completed']);
  const [openHook, setOpenHook] = useState<string | null>(null);

  const load = useCallback(() => integrationsApi.overview().then(setData).catch((e) => setError(errText(e))), []);
  useEffect(() => { void load(); }, [load]);
  const act = async (name: string, fn: () => Promise<void>) => {
    setBusy(name); setError('');
    try { await fn(); await load(); } catch (e) { setError(errText(e)); } finally { setBusy(''); }
  };
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  if (!data) return error ? <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-4 text-sm text-red-200">{error}</p> : <div className="flex justify-center py-20 text-white/55"><Loader className="h-5 w-5 animate-spin" /></div>;
  const mcpUrl = `${apiOrigin()}/api/mcp`;

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-[.85rem] text-red-200">{error}</p>}
      {shown && <Secret label={shown.label} value={shown.value} />}

      <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
        <h3 className="flex items-center gap-2 text-lg text-ivory"><KeyRound className="h-4 w-4 text-volt" aria-hidden="true" /> API keys</h3>
        <p className="mt-1 text-[.85rem] text-white/55">For your ATS and for AI assistants. A key sees only your institution and only what its permissions allow.</p>
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); void act('key', async () => { const r = await integrationsApi.createKey(keyName, keyScopes); setShown({ label: `Key "${r.key.name}" created.`, value: r.secret }); setKeyName(''); }); }}>
          <label className="block text-[.75rem] text-white/60">Name<input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="ATS sync" className="mt-1 block w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.86rem] text-ivory outline-none focus:border-volt/50" /></label>
          <fieldset className="space-y-1.5"><legend className="text-[.75rem] text-white/60">Permissions</legend>
            {Object.entries(data.scopes).map(([k, label]) => (
              <label key={k} className="flex items-start gap-2 text-[.84rem] text-white/75"><input type="checkbox" checked={keyScopes.includes(k)} onChange={() => setKeyScopes((s) => toggle(s, k))} className="mt-1 h-4 w-4 accent-[#c8ff2e]" /><span><span className="sx-mono text-ivory">{k}</span> · {label}</span></label>
            ))}
          </fieldset>
          <button type="submit" disabled={!!busy || keyName.trim().length < 2 || !keyScopes.length} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">{busy === 'key' && <Loader className="h-4 w-4 animate-spin" />} Create key</button>
        </form>
        {data.keys.length > 0 && (
          <ul className="mt-5 divide-y divide-white/[.06] rounded-xl border border-white/[.08]">
            {data.keys.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[.82rem]">
                <span className="min-w-0 flex-1"><span className="block text-ivory">{k.name} <span className="sx-mono text-white/55">{k.prefix}…</span></span><span className="block text-[.72rem] text-white/55">{k.scopes.join(', ')} · last used {fmt(k.lastUsedAt)}</span></span>
                {k.revokedAt ? <span className="text-[.75rem] text-white/55">revoked {fmt(k.revokedAt)}</span> : <button onClick={() => { if (window.confirm(`Revoke "${k.name}"? Anything using it stops working at once.`)) void act(`rev-${k.id}`, () => integrationsApi.revokeKey(k.id).then(() => undefined)); }} className="h-8 rounded-full border border-signal-red/40 px-3 text-[.75rem] text-signal-red hover:bg-signal-red/10">Revoke</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
        <h3 className="flex items-center gap-2 text-lg text-ivory"><WebhookIcon className="h-4 w-4 text-volt" aria-hidden="true" /> Webhooks</h3>
        <p className="mt-1 text-[.85rem] text-white/55">Hirex POSTs signed events to your URL, retries failures for about an hour, and keeps a delivery log you can replay from.</p>
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); void act('hook', async () => { const r = await integrationsApi.createWebhook(hookUrl.trim(), hookEvents); setShown({ label: 'Webhook signing secret.', value: r.secret }); setHookUrl(''); }); }}>
          <label className="block text-[.75rem] text-white/60">Endpoint URL (https)<input value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} placeholder="https://ats.example.com/hooks/hirex" className="mt-1 block w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.86rem] text-ivory outline-none focus:border-volt/50" /></label>
          <fieldset className="space-y-1.5"><legend className="text-[.75rem] text-white/60">Events</legend>
            {Object.entries(data.events).map(([k, label]) => (
              <label key={k} className="flex items-start gap-2 text-[.84rem] text-white/75"><input type="checkbox" checked={hookEvents.includes(k)} onChange={() => setHookEvents((s) => toggle(s, k))} className="mt-1 h-4 w-4 accent-[#c8ff2e]" /><span><span className="sx-mono text-ivory">{k}</span> · {label}</span></label>
            ))}
          </fieldset>
          <button type="submit" disabled={!!busy || !hookUrl.startsWith('https://') || !hookEvents.length} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">{busy === 'hook' && <Loader className="h-4 w-4 animate-spin" />} Add endpoint</button>
        </form>
        {data.webhooks.map((h) => (
          <div key={h.id} className="mt-4 rounded-xl border border-white/[.08]">
            <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-[.82rem]">
              <span className="min-w-0 flex-1"><span className="sx-mono block break-all text-ivory">{h.url}</span><span className="block text-[.72rem] text-white/55">{h.events.join(', ')}{h.previousSecretUntil && new Date(h.previousSecretUntil) > new Date() ? ` · old secret valid until ${fmt(h.previousSecretUntil)}` : ''}</span></span>
              <button onClick={() => void act(`test-${h.id}`, async () => { const r = await integrationsApi.test(h.id); setShown(null); setError(r.status === 'delivered' ? '' : 'The test delivery failed: see the log below.'); setOpenHook(h.id); })} className="inline-flex h-8 items-center gap-1 rounded-full border border-white/15 px-3 text-[.75rem] text-white/70 hover:text-ivory"><Send className="h-3 w-3" aria-hidden="true" /> Test</button>
              <button onClick={() => setOpenHook(openHook === h.id ? null : h.id)} aria-expanded={openHook === h.id} className="h-8 rounded-full border border-white/15 px-3 text-[.75rem] text-white/70 hover:text-ivory">Deliveries</button>
              <button onClick={() => { if (window.confirm('Make a new signing secret? The old one keeps working for 24 hours.')) void act(`rot-${h.id}`, async () => { const r = await integrationsApi.rotate(h.id); setShown({ label: 'New signing secret.', value: r.secret }); }); }} className="inline-flex h-8 items-center gap-1 rounded-full border border-white/15 px-3 text-[.75rem] text-white/70 hover:text-ivory"><RefreshCw className="h-3 w-3" aria-hidden="true" /> Rotate secret</button>
              <button onClick={() => { if (window.confirm('Remove this endpoint? Pending deliveries are dropped.')) void act(`del-${h.id}`, () => integrationsApi.removeWebhook(h.id).then(() => undefined)); }} aria-label={`Remove ${h.url}`} className="grid h-8 w-8 place-items-center rounded-full text-white/55 hover:text-signal-red"><Trash2 className="h-4 w-4" /></button>
            </div>
            {openHook === h.id && <div className="border-t border-white/[.06]"><Deliveries hook={h} /></div>}
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
        <h3 className="flex items-center gap-2 text-lg text-ivory"><Plug className="h-4 w-4 text-volt" aria-hidden="true" /> AI assistants (MCP)</h3>
        <p className="mt-1 text-[.85rem] text-white/55">Connect an MCP client (Claude, or any client that speaks Streamable HTTP) to ask about your exams and candidates. Use an API key as the Bearer token. Read tools never return answers or answer keys. With the <span className="sx-mono">drafts:write</span> permission an assistant can prepare unpublished drafts, which are saved only after you confirm. It can never publish, email candidates or change scores.</p>
        <p className="sx-mono mt-3 break-all rounded-lg border border-white/10 bg-ink-950 px-3 py-2 text-[.78rem] text-white/75">{mcpUrl}</p>
      </section>
    </div>
  );
}
