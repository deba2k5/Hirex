import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Download, FileUp, GraduationCap, Loader, RefreshCw, Search, Trash2, X } from 'lucide-react';
import DrivesPanel from './DrivesPanel';
import { CohortTopicGaps, StudentSkillDialog } from './SkillGapsPanel';
import { placementApi, SECTION_NAMES, studentsCsv, type Dashboard, type Filters, type ImportResult } from '@/lib/placement';

const field = 'h-10 rounded-xl border border-white/10 bg-ink-950/70 px-3 text-[.85rem] text-ivory outline-none placeholder:text-white/30 focus:border-volt/60';
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const pct = (v: number | null | undefined) => (typeof v === 'number' ? `${Math.round(v)}%` : '—');
const gpa = (v: number | null | undefined) => (typeof v === 'number' ? v.toFixed(1) : '—');
const TEMPLATE = 'email,name,enrollment no,branch,batch,cgpa\nasha.rao@college.edu,Asha Rao,21CS001,CSE,2026,8.7\n';

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-4">
      <p className="sx-eyebrow text-[.6rem] text-white/40">{label}</p>
      <p className="sx-mono mt-1.5 text-2xl font-semibold text-ivory">{value}</p>
      {hint && <p className="mt-0.5 text-[.72rem] text-white/40">{hint}</p>}
    </div>
  );
}

/** Upload or paste a roster CSV, check it, then import it. */
function ImportCard({ onImported, onClose }: { onImported: () => void; onClose: () => void }) {
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [check, setCheck] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<'' | 'check' | 'apply'>('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const run = async (apply: boolean) => {
    setBusy(apply ? 'apply' : 'check');
    setError('');
    try {
      const r = await placementApi.importCsv(csv, apply);
      if (apply) {
        setDone(`Imported ${r.summary.rows} students: ${r.summary.added} new, ${r.summary.updated} updated.`);
        setCheck(null);
        setCsv('');
        setFileName('');
        onImported();
      } else setCheck(r);
    } catch (e) {
      setError(errText(e, 'Could not read that file.'));
      setCheck(null);
    } finally {
      setBusy('');
    }
  };
  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setError('The file is larger than 2 MB.'); return; }
    setFileName(file.name);
    setCsv(await file.text());
    setCheck(null);
    setDone('');
    setError('');
  };

  return (
    <section className="rounded-2xl border border-volt/25 bg-ink-900/80 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg text-ivory">Import students</h3>
          <p className="mt-1 max-w-2xl text-[.85rem] text-white/50">
            A CSV with an <span className="sx-mono text-white/70">email</span> column, plus any of name, enrollment no, branch, batch and CGPA (0–10). Students are matched to their Hirex account by email; those who have not joined yet show as "not joined". A blank cell keeps what is already on file.
          </p>
        </div>
        <button onClick={onClose} aria-label="Close import" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/10 text-white/50 hover:text-ivory"><X className="h-4 w-4" /></button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-white/15 px-4 text-[.82rem] text-white/80 hover:border-white/30 hover:text-ivory">
          <FileUp className="h-4 w-4" /> {fileName || 'Choose a CSV file'}
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
        <button onClick={() => download('hirex-roster-template.csv', TEMPLATE)} className="text-[.8rem] text-white/50 underline-offset-4 hover:text-ivory hover:underline">Download a template</button>
      </div>
      <label className="mt-3 block text-[.75rem] text-white/45" htmlFor="roster-paste">Or paste it here</label>
      <textarea
        id="roster-paste"
        value={csv}
        onChange={(e) => { setCsv(e.target.value); setFileName(''); setCheck(null); setDone(''); }}
        rows={5}
        spellCheck={false}
        placeholder={TEMPLATE}
        className="sx-mono mt-1 w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.78rem] text-ivory outline-none placeholder:text-white/20 focus:border-volt/50"
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button disabled={!csv.trim() || Boolean(busy)} onClick={() => void run(false)} className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 px-5 text-[.82rem] text-ivory hover:border-white/30 disabled:opacity-40">
          {busy === 'check' && <Loader className="h-4 w-4 animate-spin" />} Check file
        </button>
        {check && (
          <button disabled={Boolean(busy)} onClick={() => void run(true)} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.82rem] disabled:opacity-40">
            {busy === 'apply' && <Loader className="h-4 w-4 animate-spin" />} Import {check.summary.rows} students
          </button>
        )}
      </div>

      {error && <p role="alert" className="mt-3 text-[.82rem] text-red-200">{error}</p>}
      {done && <p role="status" className="mt-3 text-[.82rem] text-volt">{done}</p>}
      {check && (
        <div className="mt-4 space-y-3 rounded-xl border border-white/[.08] bg-ink-950/60 p-4 text-[.82rem]">
          <p className="text-white/75">
            {check.summary.rows} students found: <span className="text-ivory">{check.summary.added} new</span>, {check.summary.updated} already on the roster, {check.summary.joined} already have a Hirex account.
            {check.summary.skipped > 0 && <span className="text-signal-amber"> {check.summary.skipped} rows will be skipped.</span>}
          </p>
          <p className="text-[.75rem] text-white/45">Columns read: {check.columns.join(', ')}</p>
          {check.errors.length > 0 && (
            <ul className="max-h-32 space-y-0.5 overflow-auto text-[.75rem] text-signal-amber">
              {check.errors.map((e) => <li key={`${e.line}-${e.message}`}>Line {e.line}: {e.message}</li>)}
            </ul>
          )}
          {check.preview && check.preview.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[.75rem]">
                <thead className="text-white/40"><tr>{['Email', 'Name', 'Enrollment', 'Branch', 'Batch', 'CGPA'].map((h) => <th key={h} className="py-1 pr-3 font-normal">{h}</th>)}</tr></thead>
                <tbody className="text-white/70">
                  {check.preview.map((r) => <tr key={r.email} className="border-t border-white/[.05]"><td className="py-1 pr-3">{r.email}</td><td className="pr-3">{r.name}</td><td className="pr-3">{r.enrollmentNo}</td><td className="pr-3">{r.branch}</td><td className="pr-3">{r.batch}</td><td className="sx-mono">{r.cgpa ?? ''}</td></tr>)}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Department averages: one row per branch with an inline bar for the average score. */
function Departments({ data, onPick, active }: { data: Dashboard; onPick: (branch: string) => void; active?: string }) {
  const sections = data.options.sections.filter((k) => data.departments.some((d) => d.sections[k] !== undefined));
  if (!data.departments.length) return null;
  return (
    <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
      <h3 className="text-lg text-ivory">Department averages</h3>
      <p className="mt-1 text-[.8rem] text-white/45">Each student's best score per section, averaged. Select a department to filter the list below.</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-[.82rem]">
          <thead className="text-[.72rem] text-white/40">
            <tr>
              <th className="py-2 pr-3 font-normal">Department</th>
              <th className="py-2 pr-3 text-right font-normal">Students</th>
              <th className="py-2 pr-3 text-right font-normal">Joined</th>
              <th className="py-2 pr-3 text-right font-normal">Attempted</th>
              <th className="py-2 pr-3 text-right font-normal">Avg CGPA</th>
              <th className="w-[26%] py-2 pr-3 font-normal">Avg score</th>
              {sections.map((k) => <th key={k} className="py-2 pr-3 text-right font-normal">{SECTION_NAMES[k] ?? k}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.departments.map((d) => (
              <tr
                key={d.branch}
                onClick={() => onPick(active === d.branch ? '' : d.branch)}
                className={`cursor-pointer border-t border-white/[.06] transition hover:bg-white/[.03] ${active === d.branch ? 'bg-volt/[.06]' : ''}`}
              >
                <td className="py-2.5 pr-3 text-ivory"><button type="button" aria-pressed={active === d.branch} onClick={(e) => { e.stopPropagation(); onPick(active === d.branch ? '' : d.branch); }} className="text-left underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none">{d.branch}</button></td>
                <td className="sx-mono pr-3 text-right text-white/75">{d.students}</td>
                <td className="sx-mono pr-3 text-right text-white/75">{d.joined}</td>
                <td className="sx-mono pr-3 text-right text-white/75">{d.attempted}</td>
                <td className="sx-mono pr-3 text-right text-white/75">{gpa(d.averageCgpa)}</td>
                <td className="pr-3">
                  <div className="flex items-center gap-2" title={`${d.branch}: average ${pct(d.averageScore)} across ${d.attempted} students who attempted`}>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[.06]">
                      <div className="h-full rounded-full bg-volt" style={{ width: `${Math.max(0, Math.min(100, d.averageScore ?? 0))}%` }} />
                    </div>
                    <span className="sx-mono w-10 text-right text-ivory">{pct(d.averageScore)}</span>
                  </div>
                </td>
                {sections.map((k) => <td key={k} className="sx-mono pr-3 text-right text-white/65">{pct(d.sections[k])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const STATUS = [['', 'Everyone'], ['joined', 'Joined Hirex'], ['not_joined', 'Not joined'], ['attempted', 'Attempted'], ['not_attempted', 'Not attempted']] as const;
const PAGE = 100;

function StudentsView() {
  const [filters, setFilters] = useState<Filters>({ sort: 'average' });
  const [search, setSearch] = useState('');
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [skillFor, setSkillFor] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  const req = useRef(0);

  const load = useCallback(async (f: Filters) => {
    const id = ++req.current;
    setLoading(true);
    setError('');
    try {
      const d = await placementApi.dashboard(f);
      if (id === req.current) { setData(d); setShown(PAGE); setLoads((n) => n + 1); }
    } catch (e) {
      if (id === req.current) setError(errText(e, 'Could not load the placement dashboard.'));
    } finally {
      if (id === req.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(filters); }, [filters, load]);
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search })), 300);
    return () => clearTimeout(t);
  }, [search]);

  const set = (k: keyof Filters, v: string) => setFilters((f) => ({ ...f, [k]: v }));
  const filtered = Boolean(filters.branch || filters.batch || filters.minCgpa || filters.maxCgpa || filters.status || filters.q);
  const sections = useMemo(() => (data ? data.options.sections.filter((k) => data.students.some((s) => s.sections[k] !== undefined)) : []), [data]);

  const remove = async (rosterId: string, email: string) => {
    if (!window.confirm(`Remove ${email} from the roster? Their Hirex account and results are kept.`)) return;
    try { await placementApi.remove(rosterId); await load(filters); } catch (e) { setError(errText(e, 'Could not remove the student.')); }
  };

  const o = data?.overall;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[.85rem] text-white/50">
          {data ? <>{data.matched === data.total ? `${data.total} students` : `${data.matched} of ${data.total} students`}</> : 'Loading students…'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void load(filters)} className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 px-4 text-[.8rem] text-white/75 hover:border-white/30 hover:text-ivory"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
          <button disabled={!data?.students.length} onClick={() => data && download(`hirex-placement-${new Date().toISOString().slice(0, 10)}.csv`, studentsCsv(data.students, data.options.sections))} className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 px-4 text-[.8rem] text-white/75 hover:border-white/30 hover:text-ivory disabled:opacity-40"><Download className="h-4 w-4" /> Export {filtered ? 'filtered ' : ''}CSV</button>
          <button onClick={() => setImporting((v) => !v)} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem]"><FileUp className="h-4 w-4" /> Import students</button>
        </div>
      </div>

      {importing && <ImportCard onClose={() => setImporting(false)} onImported={() => void load(filters)} />}

      {/* filters, one row */}
      <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-white/[.08] bg-ink-900/50 p-3" role="search">
        <label className="relative min-w-[200px] flex-1">
          <span className="sr-only">Search by name, email or enrollment number</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email or enrollment no" className={`${field} w-full pl-9`} />
        </label>
        <label className="text-[.7rem] text-white/45">Department
          <select value={filters.branch ?? ''} onChange={(e) => set('branch', e.target.value)} className={`${field} mt-1 block w-40`}>
            <option value="">All</option>
            {data?.options.branches.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label className="text-[.7rem] text-white/45">Batch
          <select value={filters.batch ?? ''} onChange={(e) => set('batch', e.target.value)} className={`${field} mt-1 block w-28`}>
            <option value="">All</option>
            {data?.options.batches.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label className="text-[.7rem] text-white/45">CGPA from
          <input type="number" min={0} max={10} step={0.1} value={filters.minCgpa ?? ''} onChange={(e) => set('minCgpa', e.target.value)} placeholder="0" className={`${field} mt-1 block w-20`} />
        </label>
        <label className="text-[.7rem] text-white/45">to
          <input type="number" min={0} max={10} step={0.1} value={filters.maxCgpa ?? ''} onChange={(e) => set('maxCgpa', e.target.value)} placeholder="10" className={`${field} mt-1 block w-20`} />
        </label>
        <label className="text-[.7rem] text-white/45">Status
          <select value={filters.status ?? ''} onChange={(e) => set('status', e.target.value)} className={`${field} mt-1 block w-36`}>
            {STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        {filtered && <button onClick={() => { setSearch(''); setFilters({ sort: filters.sort }); }} className="h-10 px-3 text-[.8rem] text-white/50 hover:text-ivory">Clear</button>}
      </div>

      {error && <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-sm text-red-200">{error}</p>}

      {data && o && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat label="Students" value={String(o.students)} hint={filtered ? 'matching the filters' : 'on the roster or joined'} />
          <Stat label="Joined Hirex" value={String(o.joined)} hint={o.students ? `${Math.round((o.joined / o.students) * 100)}% of them` : undefined} />
          <Stat label="Attempted" value={String(o.attempted)} hint="finished at least one test" />
          <Stat label="Average score" value={pct(o.averageScore)} hint="best per section" />
          <Stat label="Average CGPA" value={gpa(o.averageCgpa)} />
        </div>
      )}

      {data && <Departments data={data} active={filters.branch} onPick={(b) => set('branch', b)} />}
      {data && <CohortTopicGaps filters={filters} refreshKey={loads} />}
      {skillFor && <StudentSkillDialog studentId={skillFor} onClose={() => setSkillFor(null)} />}

      {data && (
        <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg text-ivory">Students</h3>
            <label className="flex items-center gap-2 text-[.75rem] text-white/45"><ArrowDownUp className="h-3.5 w-3.5" /> Sort by
              <select value={filters.sort ?? 'average'} onChange={(e) => set('sort', e.target.value)} className={`${field} h-8 text-[.78rem]`}>
                <option value="average">Average score</option><option value="cgpa">CGPA</option><option value="name">Name</option><option value="flags">Flags</option>
              </select>
            </label>
          </div>
          {data.students.length === 0 ? (
            <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/10 p-10 text-center">
              <GraduationCap className="h-8 w-8 text-white/30" />
              <p className="text-[.9rem] text-white/60">{data.total ? 'No students match these filters.' : 'No students yet. Import your roster to see branches, batches and CGPA here.'}</p>
              {!data.total && <button onClick={() => setImporting(true)} className="lx-btn-gold h-10 rounded-full px-5 text-[.8rem]">Import students</button>}
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-[.82rem]">
                <thead className="text-[.72rem] text-white/40">
                  <tr>
                    <th className="py-2 pr-3 font-normal">Student</th>
                    <th className="py-2 pr-3 font-normal">Department</th>
                    <th className="py-2 pr-3 font-normal">Batch</th>
                    <th className="py-2 pr-3 text-right font-normal">CGPA</th>
                    <th className="py-2 pr-3 text-right font-normal">Average</th>
                    {sections.map((k) => <th key={k} className="py-2 pr-3 text-right font-normal">{SECTION_NAMES[k] ?? k}</th>)}
                    <th className="py-2 pr-3 text-right font-normal">Flags</th>
                    <th className="py-2 font-normal"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.students.slice(0, shown).map((s) => (
                    <tr key={s.email || s.id} className="border-t border-white/[.06]">
                      <td className="py-2.5 pr-3">
                        {s.id && s.attempts > 0
                          ? <button onClick={() => setSkillFor(s.id)} className="text-left text-ivory underline-offset-4 hover:underline" title="Open the skill-gap report">{s.name || s.email}</button>
                          : <p className="text-ivory">{s.name || s.email}</p>}
                        <p className="text-[.72rem] text-white/40">{s.enrollmentNo ? `${s.enrollmentNo} · ` : ''}{s.email}</p>
                      </td>
                      <td className="pr-3 text-white/70">{s.branch || '—'}</td>
                      <td className="pr-3 text-white/70">{s.batch || '—'}</td>
                      <td className="sx-mono pr-3 text-right text-white/75">{gpa(s.cgpa)}</td>
                      <td className="pr-3 text-right">
                        {!s.joined ? <span className="rounded-full border border-white/10 px-2 py-0.5 text-[.68rem] text-white/45">Not joined</span>
                          : s.attempts === 0 ? <span className="text-[.75rem] text-white/40">No attempts</span>
                            : <span className="sx-mono text-ivory">{pct(s.average)}</span>}
                      </td>
                      {sections.map((k) => <td key={k} className="sx-mono pr-3 text-right text-white/60">{pct(s.sections[k])}</td>)}
                      <td className={`sx-mono pr-3 text-right ${s.flags ? 'text-signal-red' : 'text-white/35'}`}>{s.flags}</td>
                      <td className="text-right">
                        {s.rosterId && <button onClick={() => void remove(s.rosterId!, s.email)} aria-label={`Remove ${s.email} from the roster`} className="grid h-7 w-7 place-items-center rounded-full text-white/30 hover:bg-signal-red/10 hover:text-signal-red"><Trash2 className="h-3.5 w-3.5" /></button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.students.length > shown && (
                <button onClick={() => setShown((n) => n + PAGE)} className="mt-3 w-full rounded-xl border border-white/10 py-2 text-[.8rem] text-white/60 hover:text-ivory">Show {Math.min(PAGE, data.students.length - shown)} more of {data.students.length - shown}</button>
              )}
            </div>
          )}
        </section>
      )}
      {!data && loading && <div className="flex justify-center py-16 text-white/50"><Loader className="h-5 w-5 animate-spin" /></div>}
    </div>
  );
}

/** The placement cell: the student roster and dashboard, and company drives. */
export default function PlacementPanel() {
  const [view, setView] = useState<'students' | 'drives'>('students');
  return (
    <div className="space-y-5">
      <div className="inline-flex rounded-full border border-white/10 bg-ink-900/60 p-1" role="tablist" aria-label="Placement views">
        {([['students', 'Students'], ['drives', 'Company drives']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`rounded-full px-4 py-1.5 text-[.8rem] transition ${view === k ? 'bg-ivory text-ink-950' : 'text-white/60 hover:text-ivory'}`}>{l}</button>
        ))}
      </div>
      {view === 'students' ? <StudentsView /> : <DrivesPanel />}
    </div>
  );
}
