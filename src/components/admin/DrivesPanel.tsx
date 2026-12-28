import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Briefcase, CheckCircle2, Download, Loader, Lock, Pencil, Plus, RotateCcw, Send, Trash2, UserCheck, UserX, X } from 'lucide-react';
import {
  DRIVE_STATUS, driveCsv, drivesApi, placementApi, SECTION_NAMES,
  type Drive, type DriveCandidate, type DriveInput, type DriveStatus, type StageInput,
} from '@/lib/placement';
import { examsApi, type ScheduledExam } from '@/lib/scheduledExams';

const field = 'h-10 w-full rounded-xl border border-white/10 bg-ink-950/70 px-3 text-[.85rem] text-ivory outline-none placeholder:text-white/30 focus:border-volt/60';
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const pct = (v: number | null | undefined) => (typeof v === 'number' ? `${Math.round(v)}%` : '—');
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const stageName = (s: { kind: string; section?: string; label: string }) => (s.kind === 'section' ? `Practice · ${SECTION_NAMES[s.section ?? ''] ?? s.section}` : s.label);

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-3 py-1 text-[.75rem] transition ${on ? 'border-volt/50 bg-volt/15 text-volt' : 'border-white/10 text-white/60 hover:border-white/25 hover:text-ivory'}`}>
      {children}
    </button>
  );
}

const EMPTY: DriveInput = { company: '', role: '', ctc: '', location: '', notes: '', deadline: null, eligibility: { branches: [], batches: [], minCgpa: null }, stages: [{ kind: 'section', section: 'aptitude', cutoff: 60 }] };

/** Create or edit a drive: company and role, who is eligible, and the stages with their cutoffs. */
function DriveForm({ initial, onSaved, onCancel }: { initial?: Drive; onSaved: (d: Drive) => void; onCancel: () => void }) {
  const [form, setForm] = useState<DriveInput>(() => (initial ? {
    company: initial.company, role: initial.role, ctc: initial.ctc, location: initial.location, notes: initial.notes,
    deadline: initial.deadline ? initial.deadline.slice(0, 10) : null, eligibility: initial.eligibility,
    stages: initial.stages.map((s) => (s.kind === 'exam' ? { kind: 'exam', examId: s.examId!, cutoff: s.cutoff } : { kind: 'section', section: s.section!, cutoff: s.cutoff })),
  } : EMPTY));
  const [exams, setExams] = useState<ScheduledExam[]>([]);
  const [options, setOptions] = useState<{ branches: string[]; batches: string[]; sections: string[] }>({ branches: [], batches: [], sections: Object.keys(SECTION_NAMES).filter((k) => k !== 'full') });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    examsApi.list().then((r) => setExams(r.exams.filter((e) => e.status !== 'cancelled'))).catch(() => setExams([]));
    placementApi.dashboard({}).then((d) => setOptions(d.options)).catch(() => {});
  }, []);

  const set = <K extends keyof DriveInput>(k: K, v: DriveInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (k: 'branches' | 'batches', v: string) => setForm((f) => {
    const cur = f.eligibility[k];
    return { ...f, eligibility: { ...f.eligibility, [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] } };
  });
  const setStage = (i: number, s: StageInput) => set('stages', form.stages.map((x, j) => (j === i ? s : x)));

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const r = initial ? await drivesApi.update(initial.id, form) : await drivesApi.create(form);
      onSaved(r.drive);
    } catch (e) {
      setError(errText(e, 'Could not save the drive.'));
    } finally {
      setBusy(false);
    }
  };

  const label = 'text-[.72rem] text-white/50';
  return (
    <form className="space-y-5 rounded-2xl border border-volt/25 bg-ink-900/80 p-6" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg text-ivory">{initial ? 'Edit drive' : 'New company drive'}</h3>
        <button type="button" onClick={onCancel} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full border border-white/10 text-white/50 hover:text-ivory"><X className="h-4 w-4" /></button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Company<input required value={form.company} onChange={(e) => set('company', e.target.value)} placeholder="Acme Analytics" className={`${field} mt-1`} /></label>
        <label className={label}>Role<input required value={form.role} onChange={(e) => set('role', e.target.value)} placeholder="Graduate Engineer Trainee" className={`${field} mt-1`} /></label>
        <label className={label}>Package (optional)<input value={form.ctc} onChange={(e) => set('ctc', e.target.value)} placeholder="6.5 LPA" className={`${field} mt-1`} /></label>
        <label className={label}>Location (optional)<input value={form.location} onChange={(e) => set('location', e.target.value)} placeholder="Bengaluru" className={`${field} mt-1`} /></label>
        <label className={label}>Closes on (optional)<input type="date" value={form.deadline ?? ''} onChange={(e) => set('deadline', e.target.value || null)} className={`${field} mt-1`} /></label>
        <label className={label}>Minimum CGPA (optional)<input type="number" min={0} max={10} step={0.1} value={form.eligibility.minCgpa ?? ''} onChange={(e) => set('eligibility', { ...form.eligibility, minCgpa: e.target.value === '' ? null : Number(e.target.value) })} placeholder="Any" className={`${field} mt-1`} /></label>
      </div>

      <fieldset>
        <legend className={label}>Departments (none selected means all)</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {options.branches.length ? options.branches.map((b) => <Chip key={b} on={form.eligibility.branches.includes(b)} onClick={() => toggle('branches', b)}>{b}</Chip>)
            : <span className="text-[.75rem] text-white/35">Import a roster to choose departments.</span>}
        </div>
      </fieldset>
      <fieldset>
        <legend className={label}>Batches (none selected means all)</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {options.batches.length ? options.batches.map((b) => <Chip key={b} on={form.eligibility.batches.includes(b)} onClick={() => toggle('batches', b)}>{b}</Chip>)
            : <span className="text-[.75rem] text-white/35">No batches on the roster yet.</span>}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className={label}>Stages: a student must reach every cutoff to be shortlisted</legend>
        {form.stages.map((s, i) => (
          <div key={i} className="grid items-end gap-2 rounded-xl border border-white/[.08] bg-ink-950/50 p-3 sm:grid-cols-[2rem_10rem_minmax(0,1fr)_7rem_2.5rem]">
            <span className="sx-mono pb-2.5 text-[.8rem] text-white/40">{i + 1}</span>
            <label className={label}>Type
              <select value={s.kind} onChange={(e) => setStage(i, e.target.value === 'exam' ? { kind: 'exam', examId: exams[0]?.id ?? '', cutoff: s.cutoff } : { kind: 'section', section: 'aptitude', cutoff: s.cutoff })} className={`${field} mt-1`}>
                <option value="section">Practice section</option>
                <option value="exam">Scheduled exam</option>
              </select>
            </label>
            {s.kind === 'exam' ? (
              <label className={label}>Exam
                <select value={s.examId} onChange={(e) => setStage(i, { ...s, examId: e.target.value })} className={`${field} mt-1`}>
                  {!exams.length && <option value="">No scheduled exams yet</option>}
                  {exams.map((e) => <option key={e.id} value={e.id}>{e.title} · {day(e.startAt)}</option>)}
                </select>
              </label>
            ) : (
              <label className={label}>Section (best attempt counts)
                <select value={s.section} onChange={(e) => setStage(i, { ...s, section: e.target.value })} className={`${field} mt-1`}>
                  {options.sections.map((k) => <option key={k} value={k}>{SECTION_NAMES[k] ?? k}</option>)}
                </select>
              </label>
            )}
            <label className={label}>Cutoff %
              <input type="number" min={0} max={100} value={s.cutoff} onChange={(e) => setStage(i, { ...s, cutoff: Number(e.target.value) })} className={`${field} mt-1`} />
            </label>
            <button type="button" disabled={form.stages.length === 1} onClick={() => set('stages', form.stages.filter((_, j) => j !== i))} aria-label={`Remove stage ${i + 1}`} className="grid h-10 w-10 place-items-center rounded-full text-white/40 hover:bg-signal-red/10 hover:text-signal-red disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        {form.stages.length < 6 && (
          <button type="button" onClick={() => set('stages', [...form.stages, { kind: 'section', section: 'english', cutoff: 60 }])} className="inline-flex items-center gap-1.5 text-[.8rem] text-white/60 hover:text-ivory"><Plus className="h-4 w-4" /> Add a stage</button>
        )}
      </fieldset>

      <label className={label}>Notes for the team (optional)
        <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-white/10 bg-ink-950/70 px-3 py-2 text-[.85rem] text-ivory outline-none focus:border-volt/60" />
      </label>

      {error && <p role="alert" className="text-[.82rem] text-red-200">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.82rem] disabled:opacity-40">{busy && <Loader className="h-4 w-4 animate-spin" />} {initial ? 'Save changes' : 'Create drive'}</button>
        <button type="button" onClick={onCancel} className="h-10 px-4 text-[.82rem] text-white/55 hover:text-ivory">Cancel</button>
      </div>
    </form>
  );
}

/** Include, exclude or reset one student, with a reason. */
function DecisionControl({ row, locked, onDecide }: { row: DriveCandidate; locked: boolean; onDecide: (decision: 'include' | 'exclude' | null, note: string) => Promise<void> }) {
  const [open, setOpen] = useState<'' | 'include' | 'exclude'>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (locked) return row.decision ? <span className="text-[.72rem] text-white/40">By hand</span> : null;
  const run = async (d: 'include' | 'exclude' | null) => {
    setBusy(true);
    setError('');
    try { await onDecide(d, note); setOpen(''); setNote(''); } catch (e) { setError(errText(e, 'Could not save.')); } finally { setBusy(false); }
  };
  if (open) {
    return (
      <form className="flex min-w-[240px] flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); void run(open); }}>
        <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder={open === 'include' ? 'Why include them?' : 'Why exclude them?'} aria-label="Reason" className="h-8 rounded-lg border border-white/10 bg-ink-950 px-2 text-[.78rem] text-ivory outline-none focus:border-volt/50" />
        {error && <span role="alert" className="text-[.72rem] text-red-200">{error}</span>}
        <span className="flex gap-1.5">
          <button type="submit" disabled={busy || !note.trim()} className="rounded-full bg-volt px-3 py-1 text-[.72rem] text-ink-950 disabled:opacity-40">{open === 'include' ? 'Include' : 'Exclude'}</button>
          <button type="button" onClick={() => setOpen('')} className="px-2 text-[.72rem] text-white/50 hover:text-ivory">Cancel</button>
        </span>
      </form>
    );
  }
  return (
    <span className="flex items-center justify-end gap-1">
      {row.decision ? (
        <button disabled={busy} onClick={() => void run(null)} title="Back to the automatic result" className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1 text-[.72rem] text-white/60 hover:text-ivory"><RotateCcw className="h-3 w-3" /> Automatic</button>
      ) : (
        <>
          {row.status !== 'shortlisted' && row.joined && <button onClick={() => setOpen('include')} aria-label={`Include ${row.email}`} title="Include by hand" className="grid h-7 w-7 place-items-center rounded-full text-white/40 hover:bg-volt/10 hover:text-volt"><UserCheck className="h-3.5 w-3.5" /></button>}
          {row.status !== 'not_shortlisted' && <button onClick={() => setOpen('exclude')} aria-label={`Exclude ${row.email}`} title="Exclude by hand" className="grid h-7 w-7 place-items-center rounded-full text-white/40 hover:bg-signal-red/10 hover:text-signal-red"><UserX className="h-3.5 w-3.5" /></button>}
        </>
      )}
    </span>
  );
}

const FILTERS: Array<['all' | DriveStatus, string]> = [['all', 'Everyone'], ['shortlisted', 'Shortlisted'], ['pending', 'Pending'], ['not_shortlisted', 'Not shortlisted'], ['not_joined', 'Not joined']];

function DriveDetail({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const [data, setData] = useState<{ drive: Drive; candidates: DriveCandidate[] } | null>(null);
  const [filter, setFilter] = useState<'all' | DriveStatus>('all');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setData(await drivesApi.get(id)); } catch (e) { setError(errText(e, 'Could not load the drive.')); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError('');
    try { await fn(); await load(); onChanged(); } catch (e) { setError(errText(e, 'Something went wrong.')); } finally { setBusy(''); }
  };
  const rows = useMemo(() => (data ? data.candidates.filter((c) => filter === 'all' || c.status === filter) : []), [data, filter]);
  if (!data) return error ? <p role="alert" className="text-sm text-red-200">{error}</p> : <div className="flex justify-center py-16 text-white/50"><Loader className="h-5 w-5 animate-spin" /></div>;
  const { drive } = data;
  const counts = drive.counts!;
  const locked = drive.status === 'published';

  if (editing) return <DriveForm initial={drive} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); void load(); onChanged(); }} />;

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-[.82rem] text-white/55 hover:text-ivory"><ArrowLeft className="h-4 w-4" /> All drives</button>
      <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="sx-eyebrow text-[.62rem] text-volt">{drive.company}</p>
            <h3 className="mt-1 text-2xl text-ivory">{drive.role}</h3>
            <p className="mt-1 text-[.82rem] text-white/50">
              {[drive.ctc, drive.location, drive.deadline ? `closes ${day(drive.deadline)}` : ''].filter(Boolean).join(' · ') || 'No package or location set'}
            </p>
            <p className="mt-2 text-[.78rem] text-white/45">
              Eligible: {drive.eligibility.branches.length ? drive.eligibility.branches.join(', ') : 'all departments'} · {drive.eligibility.batches.length ? `batch ${drive.eligibility.batches.join(', ')}` : 'all batches'} · {typeof drive.eligibility.minCgpa === 'number' ? `CGPA ${drive.eligibility.minCgpa}+` : 'any CGPA'}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {drive.stages.map((s, i) => <span key={i} className="rounded-full border border-white/10 px-3 py-1 text-[.72rem] text-white/70"><span className="sx-mono text-white/40">{i + 1}</span> {stageName(s)} · cutoff {s.cutoff}%</span>)}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => download(`${drive.company}-${drive.role}-candidates.csv`.replace(/[^\w.-]+/g, '_'), driveCsv(drive, rows))} className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 px-4 text-[.8rem] text-white/75 hover:border-white/30 hover:text-ivory"><Download className="h-4 w-4" /> Export {filter === 'all' ? '' : 'filtered '}CSV</button>
            {!locked && <button onClick={() => setEditing(true)} className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 px-4 text-[.8rem] text-white/75 hover:border-white/30 hover:text-ivory"><Pencil className="h-4 w-4" /> Edit</button>}
            {locked
              ? <button disabled={Boolean(busy)} onClick={() => void act('reopen', () => drivesApi.reopen(drive.id))} className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 px-4 text-[.8rem] text-white/75 hover:text-ivory">{busy === 'reopen' ? <Loader className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Reopen</button>
              : <button disabled={Boolean(busy) || !counts.shortlisted} onClick={() => { if (window.confirm(`Publish the shortlist of ${counts.shortlisted} students? It is frozen until you reopen the drive.${counts.pending ? ` ${counts.pending} students are still pending.` : ''}`)) void act('publish', () => drivesApi.publish(drive.id)); }} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">{busy === 'publish' ? <Loader className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Publish shortlist</button>}
          </div>
        </div>
        {locked && drive.published && <p className="mt-4 inline-flex items-center gap-2 rounded-xl border border-volt/25 bg-volt/[.06] px-3 py-2 text-[.8rem] text-volt"><Lock className="h-3.5 w-3.5" /> Shortlist of {drive.published.count} published on {day(drive.published.at)}. Reopen to change it.</p>}
        {drive.notes && <p className="mt-3 text-[.8rem] text-white/55">{drive.notes}</p>}
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {([['Eligible', counts.eligible], ['Shortlisted', counts.shortlisted], ['Pending', counts.pending], ['Not shortlisted', counts.not_shortlisted], ['Not joined', counts.not_joined]] as Array<[string, number]>).map(([k, v]) => (
          <div key={k} className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-4"><p className="sx-eyebrow text-[.6rem] text-white/40">{k}</p><p className="sx-mono mt-1.5 text-2xl font-semibold text-ivory">{v}</p></div>
        ))}
      </div>

      {error && <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-sm text-red-200">{error}</p>}

      <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter candidates">
          {FILTERS.map(([k, l]) => <Chip key={k} on={filter === k} onClick={() => setFilter(k)}>{l}{k !== 'all' ? ` · ${counts[k]}` : ''}</Chip>)}
        </div>
        {rows.length === 0 ? (
          <p className="mt-6 rounded-2xl border border-dashed border-white/10 p-8 text-center text-[.88rem] text-white/50">{counts.eligible ? 'No students in this group.' : 'No students meet the eligibility rules. Check the departments, batches and minimum CGPA, or import the roster.'}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-[.82rem]">
              <thead className="text-[.72rem] text-white/40">
                <tr>
                  <th className="py-2 pr-3 font-normal">Student</th>
                  <th className="py-2 pr-3 font-normal">Department</th>
                  <th className="py-2 pr-3 text-right font-normal">CGPA</th>
                  {drive.stages.map((s, i) => <th key={i} className="py-2 pr-3 text-right font-normal" title={stageName(s)}>Stage {i + 1} <span className="text-white/30">≥{s.cutoff}</span></th>)}
                  <th className="py-2 pr-3 font-normal">Status</th>
                  <th className="py-2 font-normal"><span className="sr-only">Decision</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.email} className="border-t border-white/[.06] align-top">
                    <td className="py-2.5 pr-3"><p className="text-ivory">{r.name || r.email}</p><p className="text-[.72rem] text-white/40">{r.enrollmentNo ? `${r.enrollmentNo} · ` : ''}{r.email}</p></td>
                    <td className="py-2.5 pr-3 text-white/70">{r.branch || '—'}</td>
                    <td className="sx-mono py-2.5 pr-3 text-right text-white/75">{typeof r.cgpa === 'number' ? r.cgpa.toFixed(1) : '—'}</td>
                    {r.stages.map((s, i) => (
                      <td key={i} className="py-2.5 pr-3 text-right">
                        <span className={`sx-mono ${s.result === 'pass' ? 'text-volt' : s.result === 'fail' ? 'text-white/45 line-through decoration-white/30' : 'text-white/30'}`}>{pct(s.pct)}</span>
                        <span className="sr-only">{s.result === 'pass' ? 'cleared' : s.result === 'fail' ? 'below cutoff' : 'not taken'}</span>
                      </td>
                    ))}
                    <td className="py-2.5 pr-3">
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[.7rem] ${DRIVE_STATUS[r.status].tone}`}>{r.status === 'shortlisted' && <CheckCircle2 className="h-3 w-3" />}{DRIVE_STATUS[r.status].label}</span>
                      {r.decision && <p className="mt-1 max-w-[220px] text-[.7rem] text-white/45">By hand: {r.decision.note}</p>}
                    </td>
                    <td className="py-2 text-right">
                      <DecisionControl row={r} locked={locked} onDecide={async (d, note) => { await drivesApi.decide(drive.id, r.email, d, note); await load(); onChanged(); }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!locked && (
        <button onClick={() => { if (window.confirm(`Delete the ${drive.company} drive? Students' results are not affected.`)) void act('delete', async () => { await drivesApi.remove(drive.id); onBack(); }); }} className="inline-flex items-center gap-1.5 text-[.78rem] text-white/40 hover:text-signal-red"><Trash2 className="h-3.5 w-3.5" /> Delete drive</button>
      )}
    </div>
  );
}

export default function DrivesPanel() {
  const [list, setList] = useState<Drive[] | null>(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(() => drivesApi.list().then((r) => setList(r.drives)).catch((e) => setError(errText(e, 'Could not load drives.'))), []);
  useEffect(() => { void load(); }, [load]);

  if (openId) return <DriveDetail id={openId} onBack={() => setOpenId(null)} onChanged={() => void load()} />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-[.85rem] text-white/50">A drive sets who may apply and the cutoff for each stage. Students are shortlisted automatically as their results come in, and you can include or exclude anyone with a reason.</p>
        {!creating && <button onClick={() => setCreating(true)} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem]"><Plus className="h-4 w-4" /> New drive</button>}
      </div>
      {creating && <DriveForm onCancel={() => setCreating(false)} onSaved={(d) => { setCreating(false); void load(); setOpenId(d.id); }} />}
      {error && <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-sm text-red-200">{error}</p>}
      {!list ? <div className="flex justify-center py-16 text-white/50"><Loader className="h-5 w-5 animate-spin" /></div>
        : list.length === 0 && !creating ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/10 p-12 text-center">
            <Briefcase className="h-8 w-8 text-white/30" />
            <p className="text-[.9rem] text-white/60">No drives yet. Create one for the next company visiting campus.</p>
          </div>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {list.map((d) => (
              <li key={d.id}>
                <button onClick={() => setOpenId(d.id)} className="w-full rounded-2xl border border-white/[.08] bg-ink-900/70 p-5 text-left transition hover:border-white/20">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="sx-eyebrow text-[.6rem] text-volt">{d.company}</p>
                      <p className="mt-1 text-[1.05rem] text-ivory">{d.role}</p>
                      <p className="mt-0.5 text-[.75rem] text-white/45">{d.stages.length} stage{d.stages.length === 1 ? '' : 's'}{d.ctc ? ` · ${d.ctc}` : ''}{d.deadline ? ` · closes ${day(d.deadline)}` : ''}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[.68rem] ${d.status === 'published' ? 'bg-volt/15 text-volt' : 'bg-white/[.06] text-white/60'}`}>{d.status === 'published' ? 'Published' : 'Open'}</span>
                  </div>
                  {d.counts && (
                    <p className="mt-4 text-[.78rem] text-white/55">
                      <span className="sx-mono text-ivory">{d.counts.shortlisted}</span> shortlisted · <span className="sx-mono">{d.counts.pending}</span> pending · <span className="sx-mono">{d.counts.eligible}</span> eligible
                    </p>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
