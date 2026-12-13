import { useEffect, useMemo, useState } from 'react';
import { apiDelete, apiGet } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import AppHeader, { HeaderButton } from '@/components/shell/AppHeader';
import type { LucideIcon } from 'lucide-react';
import { motion } from 'framer-motion';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowLeft, BarChart3, Download, CheckCircle, Clock, Eye, FileText, Loader, Search, ShieldAlert, Trash2, Users, X } from 'lucide-react';

interface SessionSummary {
  id: string;
  section: string;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  percentage: number | null;
  integrityScore: number | null;
  violations: number;
}

interface Candidate {
  id: string;
  name: string;
  email: string;
  year: string;
  department: string;
  enrollmentNo: string;
  enrollmentStatus: string;
  createdAt: string | null;
  lastSeenAt?: string | null;
  currentPage?: string | null;
  sessions: SessionSummary[];
  completedAssessments: number;
  averagePercentage: number | null;
}

interface Overview {
  analytics: {
    registeredCandidates: number;
    completedAssessments: number;
    activeAssessments: number;
    averageScore: number;
    flaggedAssessments: number;
    liveCandidates: number;
  };
  candidates: Candidate[];
}

interface ReportSummary {
  report: {
    section: string | null;
    percentage: number;
    score: number;
    maxScore: number;
    answeredCount: number;
    unansweredCount: number;
    violations: Array<{ type: string; severity: string; message?: string }>;
    questions?: Array<{ id: string; prompt: string; answer: string; score: number; maxScore: number; transcript?: string | null; aiScore?: number | null; aiFeedback?: string | null }>;
    cv?: { fileName: string | null; profile: { name?: string; headline?: string; yearsExperience?: number } | null; skills: string[]; aiGenerated: boolean } | null;
  };
}

const sectionName = (section: string) => ({
  english: 'English Communication',
  aptitude: 'Hard Aptitude',
  ai_technical: 'AI & Technical',
  coding1: 'Coding 1',
  coding2: 'Coding 2',
  technical_interview: 'Technical Interview',
}[section] ?? section.replaceAll('_', ' '));

const isLive = (c: Candidate) => !!c.lastSeenAt && Date.now() - new Date(c.lastSeenAt).getTime() < 90_000;
type CandFilter = 'all' | 'live' | 'progress' | 'completed' | 'flagged';
type CandSort = 'newest' | 'name' | 'score';
const FILTERS: Array<[CandFilter, string]> = [['all', 'All'], ['live', 'Live now'], ['progress', 'In progress'], ['completed', 'Completed'], ['flagged', 'Flagged']];
const matchesFilter = (c: Candidate, f: CandFilter) =>
  f === 'all' ? true :
  f === 'live' ? isLive(c) :
  f === 'progress' ? c.sessions.some((x) => x.status === 'in_progress') :
  f === 'completed' ? c.completedAssessments > 0 :
  c.sessions.some((x) => x.violations > 0);

function exportCsv(rows: Candidate[]) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Name', 'Email', 'Department', 'Year', 'Enrollment', 'Joined', 'Completed', 'Sessions', 'Average %', 'Flags'];
  const body = rows.map((c) => [c.name, c.email, c.department, c.year, c.enrollmentNo, c.createdAt ?? '', c.completedAssessments, c.sessions.length, c.averagePercentage ?? '', c.sessions.reduce((n, x) => n + x.violations, 0)].map(esc).join(','));
  const blob = new Blob([[head.map(esc).join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `hirex-candidates-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

const dateLabel = (value: string | null) => value ? new Date(value).toLocaleString() : 'Not available';

const RecruiterPortal = ({ onBack }: { onBack: () => void }) => {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<Candidate | null>(null);
  const [selectedSession, setSelectedSession] = useState<SessionSummary | null>(null);
  const [report, setReport] = useState<ReportSummary['report'] | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CandFilter>('all');
  const [sort, setSort] = useState<CandSort>('newest');
  const [loading, setLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState('');

  const loadOverview = async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      setOverview(await apiGet<Overview>('/api/admin/overview'));
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Unable to load admin data.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
    // keep the live-candidate count fresh without flashing the loader
    const t = window.setInterval(() => void loadOverview(true), 15_000);
    return () => window.clearInterval(t);
  }, []);

  const filteredCandidates = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = (overview?.candidates ?? [])
      .filter((c) => matchesFilter(c, filter))
      .filter((c) => !query || [c.name, c.email, c.department, c.enrollmentNo].some((value) => (value ?? '').toLowerCase().includes(query)));
    return [...list].sort((x, y) =>
      sort === 'name' ? (x.name || x.email).localeCompare(y.name || y.email) :
      sort === 'score' ? (y.averagePercentage ?? -1) - (x.averagePercentage ?? -1) :
      new Date(y.createdAt ?? 0).getTime() - new Date(x.createdAt ?? 0).getTime());
  }, [overview, search, filter, sort]);

  const filterCounts = useMemo(() => Object.fromEntries(FILTERS.map(([k]) => [k, (overview?.candidates ?? []).filter((c) => matchesFilter(c, k)).length])) as Record<CandFilter, number>, [overview]);

  const sectionStats = useMemo(() => {
    const acc: Record<string, { sum: number; n: number }> = {};
    for (const c of overview?.candidates ?? []) for (const x of c.sessions) {
      if (x.percentage == null) continue;
      (acc[x.section] ??= { sum: 0, n: 0 });
      acc[x.section].sum += x.percentage;
      acc[x.section].n += 1;
    }
    return ['aptitude', 'english', 'ai_technical', 'coding1', 'coding2', 'technical_interview'].map((k) => ({
      name: sectionName(k).replace('English Communication', 'English').replace('Technical Interview', 'Interview').replace('AI & Technical', 'AI & Tech'),
      avg: acc[k] ? Math.round(acc[k].sum / acc[k].n) : 0,
      n: acc[k]?.n ?? 0,
    }));
  }, [overview]);

  const distribution = useMemo(() => {
    const buckets = [0, 0, 0, 0, 0];
    for (const c of overview?.candidates ?? []) for (const x of c.sessions) if (x.percentage != null) buckets[Math.min(4, Math.floor(x.percentage / 20))] += 1;
    return ['0–19', '20–39', '40–59', '60–79', '80–100'].map((name, i) => ({ name, count: buckets[i] }));
  }, [overview]);

  const openReport = async (session: SessionSummary) => {
    setSelectedSession(session);
    setReport(null);
    setReportLoading(true);
    try {
      const result = await apiGet<ReportSummary>(`/api/exam/sessions/${session.id}/report`);
      setReport(result.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load report.');
    } finally {
      setReportLoading(false);
    }
  };

  const deleteReport = async (session: SessionSummary) => {
    if (!window.confirm(`Delete the ${sectionName(session.section)} report? This permanently removes its assessment data.`)) return;
    try {
      await apiDelete(`/api/admin/sessions/${session.id}`);
      setSelectedSession(null);
      setReport(null);
      await loadOverview();
      setSelectedCandidate((candidate) => candidate ? { ...candidate, sessions: candidate.sessions.filter((item) => item.id !== session.id) } : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete report.');
    }
  };

  const deleteCandidate = async () => {
    if (!selectedCandidate || !window.confirm(`Delete ${selectedCandidate.name || selectedCandidate.email} and all assessment data? This cannot be undone.`)) return;
    try {
      await apiDelete(`/api/admin/candidates/${selectedCandidate.id}`);
      setSelectedCandidate(null);
      setSelectedSession(null);
      setReport(null);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete candidate.');
    }
  };

  return (
    <div className="hirex-app-shell min-h-screen text-white">
      <AppHeader section="Recruiter workspace">
        <span className="mr-1 hidden items-center gap-2 rounded-full border border-white/10 bg-white/[.04] px-3.5 py-2 text-[.78rem] text-white/70 sm:inline-flex">
          <span className={`h-2 w-2 rounded-full ${(overview?.analytics.liveCandidates ?? 0) > 0 ? 'animate-pulse-ring bg-emerald-400' : 'bg-white/25'}`} />
          {overview?.analytics.liveCandidates ?? 0} live
        </span>
        <HeaderButton onClick={onBack}>Sign out</HeaderButton>
      </AppHeader>
      <main className="mx-auto max-w-7xl space-y-8 px-5 py-8 sm:px-8">
        <div className="pt-6"><p className="mb-4 inline-flex items-center gap-3 text-[.72rem] font-semibold uppercase tracking-[.28em] text-champagne"><span className="h-px w-8 bg-champagne/60" />Hirex operations</p><h1 className="font-display text-5xl leading-[1] tracking-tight text-ivory sm:text-7xl">Candidate <em className="lx-text-gold">command center.</em></h1><p className="mt-5 max-w-2xl text-lg text-white/55">Review enrollment details, assessment progress, reports, and integrity signals in one place.</p></div>
        {error && <div className="rounded-xl border border-red-400/30 bg-red-400/10 p-4 text-sm text-red-200">{error}</div>}
        {loading ? <div className="flex items-center justify-center py-24 text-white/70"><Loader className="mr-3 h-5 w-5 animate-spin" />Loading candidate records...</div> : overview && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {([
                ['Registered', overview.analytics.registeredCandidates, Users],
                ['Completed tests', overview.analytics.completedAssessments, CheckCircle],
                ['In progress', overview.analytics.activeAssessments, Clock],
                ['Average score', `${overview.analytics.averageScore}%`, BarChart3],
                ['Flagged', overview.analytics.flaggedAssessments, ShieldAlert],
              ] as Array<[string, string | number, LucideIcon]>).map(([label, value, Icon]) => <Card key={String(label)} className="hirex-card"><CardContent className="p-6"><span className="mb-5 grid h-10 w-10 place-items-center rounded-xl border border-champagne/25 bg-champagne/10 text-champagne"><Icon className="h-4 w-4" /></span><p className="font-display text-5xl leading-none text-ivory">{value}</p><p className="mt-3 text-[.7rem] font-semibold uppercase tracking-[.18em] text-white/45">{label}</p></CardContent></Card>)}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="hirex-card">
                <CardHeader><CardTitle className="font-display text-2xl font-normal">Average score by section</CardTitle></CardHeader>
                <CardContent className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={sectionStats} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: 'rgba(255,255,255,.5)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: 'rgba(255,255,255,.4)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <Tooltip cursor={{ fill: 'rgba(216,185,122,.08)' }} contentStyle={{ background: '#0d1017', border: '1px solid rgba(255,255,255,.1)', borderRadius: 12, color: '#ece6d8' }} formatter={(v: number, _n: string, p: { payload?: { n?: number } }) => [`${v}% (${p.payload?.n ?? 0} attempts)`, 'Average']} />
                      <Bar dataKey="avg" radius={[8, 8, 0, 0]} animationDuration={900}>
                        {sectionStats.map((_, i) => <Cell key={i} fill="#d8b97a" fillOpacity={0.55 + (i % 3) * 0.15} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
              <Card className="hirex-card">
                <CardHeader><CardTitle className="font-display text-2xl font-normal">Score distribution</CardTitle></CardHeader>
                <CardContent className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={distribution} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: 'rgba(255,255,255,.5)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fill: 'rgba(255,255,255,.4)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <Tooltip cursor={{ fill: 'rgba(216,185,122,.08)' }} contentStyle={{ background: '#0d1017', border: '1px solid rgba(255,255,255,.1)', borderRadius: 12, color: '#ece6d8' }} formatter={(v: number) => [v, 'Attempts']} />
                      <Bar dataKey="count" fill="#a98643" radius={[8, 8, 0, 0]} animationDuration={900} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
            <Card className="hirex-card">
              <CardHeader className="flex flex-row items-center justify-between gap-4"><CardTitle>Registered candidates</CardTitle><div className="relative w-full max-w-sm"><Search className="absolute left-3 top-2.5 h-4 w-4 text-white/40" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, department..." className="w-full rounded-full border border-white/15 bg-black/40 py-2 pl-9 pr-4 text-sm text-white outline-none placeholder:text-white/40 focus:border-white/40" /></div></CardHeader>
              <CardContent>
                <div className="mb-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter candidates">
                  {FILTERS.map(([k, label]) => (
                    <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`relative rounded-full border px-4 py-1.5 text-[.8rem] transition ${filter === k ? 'border-champagne/50 text-ink-950' : 'border-white/10 text-white/60 hover:text-ivory'}`}>
                      {filter === k && <motion.span layoutId="cand-filter" className="absolute inset-0 rounded-full bg-gradient-to-b from-champagne-light to-champagne" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
                      <span className="relative z-10">{label} <span className="opacity-60">{filterCounts[k] ?? 0}</span></span>
                    </button>
                  ))}
                  <div className="ml-auto flex items-center gap-2">
                    <select value={sort} onChange={(e) => setSort(e.target.value as CandSort)} aria-label="Sort candidates" className="rounded-full border border-white/10 bg-white/[.05] px-4 py-1.5 text-[.8rem] text-ivory outline-none focus:border-champagne/60">
                      <option value="newest" className="bg-ink-900">Newest first</option>
                      <option value="name" className="bg-ink-900">Name A–Z</option>
                      <option value="score" className="bg-ink-900">Highest score</option>
                    </select>
                    <button onClick={() => exportCsv(filteredCandidates)} disabled={!filteredCandidates.length} className="lx-btn-glass inline-flex h-9 items-center gap-2 rounded-full px-4 text-[.8rem] disabled:opacity-40"><Download className="h-3.5 w-3.5" /> Export CSV</button>
                  </div>
                </div>
                <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b border-white/10 text-xs uppercase tracking-wide text-white/40"><tr><th className="px-3 py-3">Candidate</th><th className="px-3 py-3">Academic profile</th><th className="px-3 py-3">Assessments</th><th className="px-3 py-3">Average</th><th className="px-3 py-3">Action</th></tr></thead><tbody className="divide-y divide-white/10">{filteredCandidates.map((candidate) => <tr key={candidate.id} className="hover:bg-white/[.04]"><td className="px-3 py-4"><p className="flex items-center gap-2 font-medium">{isLive(candidate) && <span title={`Online${candidate.currentPage ? ` · ${candidate.currentPage}` : ''}`} className="h-2 w-2 shrink-0 animate-pulse-ring rounded-full bg-emerald-400" />}{candidate.name || 'Unnamed candidate'}</p><p className="text-xs text-white/40">{candidate.email}</p><p className="mt-1 text-xs text-slate-600">Joined {dateLabel(candidate.createdAt)}</p></td><td className="px-3 py-4 text-white/70"><p>{candidate.department || 'Department not provided'}</p><p className="text-xs text-white/40">{candidate.year} · {candidate.enrollmentNo}</p></td><td className="px-3 py-4"><span className="rounded-full bg-white/10 px-2.5 py-1 text-xs">{candidate.completedAssessments} completed / {candidate.sessions.length} total</span></td><td className="px-3 py-4 font-semibold">{candidate.averagePercentage == null ? '—' : `${candidate.averagePercentage}%`}</td><td className="px-3 py-4"><Button size="sm" variant="outline" className="border-white/20 text-white hover:bg-white/10" onClick={() => setSelectedCandidate(candidate)}><Eye className="mr-2 h-4 w-4" />View profile</Button></td></tr>)}</tbody></table>{filteredCandidates.length === 0 && <p className="py-12 text-center text-white/40">No candidates match these filters.</p>}</div></CardContent>
            </Card>
          </>
        )}
      </main>
      {selectedCandidate && <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm" onClick={() => setSelectedCandidate(null)}><aside className="h-full w-full max-w-2xl overflow-y-auto border-l border-white/10 bg-[#0b0b0b] p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}><div className="flex items-start justify-between"><div><p className="text-sm text-white/40">Candidate profile</p><h2 className="mt-1 text-2xl font-semibold">{selectedCandidate.name}</h2><p className="text-sm text-white/55">{selectedCandidate.email}</p></div><div className="flex items-center gap-2"><Button variant="outline" size="sm" className="border-red-400/40 text-red-200 hover:bg-red-400/10" onClick={() => void deleteCandidate()}><Trash2 className="mr-2 h-4 w-4" />Delete candidate</Button><Button variant="ghost" size="icon" onClick={() => setSelectedCandidate(null)}><X /></Button></div></div><div className="mt-6 grid grid-cols-2 gap-3 text-sm"><div className="rounded-xl border border-white/10 bg-white/[.04] p-4"><p className="text-white/40">Department</p><p className="mt-1">{selectedCandidate.department || '—'}</p></div><div className="rounded-xl border border-white/10 bg-white/[.04] p-4"><p className="text-white/40">Year</p><p className="mt-1">{selectedCandidate.year || '—'}</p></div><div className="rounded-xl border border-white/10 bg-white/[.04] p-4"><p className="text-white/40">Enrollment no.</p><p className="mt-1">{selectedCandidate.enrollmentNo || '—'}</p></div><div className="rounded-xl border border-white/10 bg-white/[.04] p-4"><p className="text-white/40">Account status</p><p className="mt-1 capitalize">{selectedCandidate.enrollmentStatus}</p></div></div><div className="mt-8"><h3 className="mb-3 text-lg font-semibold">Assessment reports</h3><div className="space-y-3">{selectedCandidate.sessions.length === 0 && <p className="text-sm text-white/40">No assessment sessions yet.</p>}{selectedCandidate.sessions.map((session) => <div key={session.id} className="rounded-xl border border-white/10 bg-white/[.04] p-4"><div className="flex items-center justify-between gap-3"><div><p className="font-medium capitalize">{sectionName(session.section)}</p><p className="text-xs text-white/40">{dateLabel(session.startedAt)}</p></div><Badge className={session.status === 'submitted' || session.status === 'auto_submitted' ? 'bg-white text-black' : 'bg-white/10 text-white'}>{session.status.replaceAll('_', ' ')}</Badge></div><div className="mt-4 flex items-center justify-between text-sm"><span className="text-white/55">Score: <strong className="text-white">{session.percentage == null ? '—' : `${session.percentage}%`}</strong></span><span className={session.violations ? 'text-red-300' : 'text-white/40'}>{session.violations} flags</span>      <div className="flex gap-2"><Button size="sm" variant="outline" className="border-white/20 text-white hover:bg-white/10" onClick={() => void openReport(session)}><FileText className="mr-2 h-4 w-4" />Report</Button><Button size="sm" variant="outline" className="border-red-400/40 text-red-200 hover:bg-red-400/10" onClick={() => void deleteReport(session)} aria-label={`Delete ${sectionName(session.section)} report`}><Trash2 className="h-4 w-4" /></Button></div></div></div>)}</div></div>{selectedSession && <div className="mt-8 rounded-xl border border-white/15 bg-white/[.06] p-5"><div className="flex items-center justify-between"><h3 className="font-semibold">{sectionName(selectedSession.section)} report</h3>{reportLoading && <Loader className="h-4 w-4 animate-spin" />}</div>{report && <div className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><p className="text-white/40">Percentage</p><p className="text-2xl font-semibold">{report.percentage}%</p></div><div><p className="text-white/40">Raw score</p><p className="text-2xl font-semibold">{report.score}/{report.maxScore}</p></div><div><p className="text-white/40">Answered</p><p>{report.answeredCount}</p></div><div><p className="text-white/40">Unanswered</p><p>{report.unansweredCount}</p></div><div className="col-span-2"><p className="text-white/40">Integrity flags</p><p className={report.violations.length ? 'text-red-300' : 'text-emerald-300'}>{report.violations.length ? `${report.violations.length} flags require review` : 'No recorded flags'}</p></div></div>}{report?.cv && <div className="mt-5 rounded-xl border border-volt/25 bg-volt/[.04] p-4"><p className="sx-eyebrow text-volt">CV · {report.cv.aiGenerated ? 'parsed by gpt-oss-120b' : 'keyword parse'}</p>{report.cv.profile?.name && <p className="mt-2 font-medium text-ivory">{report.cv.profile.name}{typeof report.cv.profile.yearsExperience === 'number' && <span className="text-white/45"> · {report.cv.profile.yearsExperience} yrs</span>}</p>}{report.cv.profile?.headline && <p className="text-sm text-white/60">{report.cv.profile.headline}</p>}{report.cv.skills.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{report.cv.skills.slice(0, 18).map((skill) => <span key={skill} className="rounded-full border border-white/15 px-2.5 py-0.5 text-xs text-white/70">{skill}</span>)}</div>}</div>}{report?.questions?.some((q) => q.transcript) && <div className="mt-5 space-y-3"><p className="sx-eyebrow text-white/50">Interview answers</p>{report.questions.filter((q) => q.transcript).map((q, i) => <div key={q.id} className="rounded-xl border border-white/10 bg-black/30 p-4 text-sm"><p className="text-ivory"><span className="sx-mono mr-2 text-xs text-white/35">{String(i + 1).padStart(2, '0')}</span>{q.prompt}</p><p className="mt-2 text-white/65">“{q.transcript}”</p>{(typeof q.aiScore === 'number' || q.aiFeedback) && <p className="mt-2 text-xs text-white/55">{typeof q.aiScore === 'number' && <strong className="mr-2 text-volt">AI {q.aiScore}/10</strong>}{q.aiFeedback}</p>}</div>)}</div>}</div>}</aside></div>}
    </div>
  );
};

export default RecruiterPortal;
