import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiDelete, apiGet, apiPost } from '@/lib/api';
import AppHeader, { HeaderButton } from '@/components/shell/AppHeader';
import SystemHealth from '@/components/admin/SystemHealth';
import DemoBanner from '@/components/admin/DemoBanner';
import ExamScheduler from '@/components/admin/ExamScheduler';
import MailAgentPanel from '@/components/admin/MailAgentPanel';
import PaymentsPanel from '@/components/admin/PaymentsPanel';
import InstitutionPanel from '@/components/admin/InstitutionPanel';
import ReviewsPanel from '@/components/admin/ReviewsPanel';
import AuditLogPanel from '@/components/admin/AuditLogPanel';
import IntegrationsPanel from '@/components/admin/IntegrationsPanel';
import PlacementPanel from '@/components/admin/PlacementPanel';
import CodeChecksPanel from '@/components/admin/CodeChecksPanel';
import { billingApi } from '@/lib/billing';
import { ApiError } from '@/lib/api';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, ArrowUpRight, Bot, CalendarClock, Users, ChevronRight, Download, FileText, Loader, LogOut, Menu, RefreshCw, Search, ShieldAlert, Trash2, UserCheck, X, CreditCard, Building2, Scale, ScrollText, Plug, GraduationCap, GitCompareArrows } from 'lucide-react';
import { BrandMark, Wordmark } from '@/components/landing/brand';
import FlagList, { type Flag } from './exam/FlagList';

interface SessionSummary {
  id: string;
  section: string;
  title?: string | null;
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
  generatedAt?: string;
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

interface ReportQuestion {
  id: string;
  prompt: string;
  answer: string;
  score: number;
  maxScore: number;
  topic?: string;
  transcript?: string | null;
  aiScore?: number | null;
  aiFeedback?: string | null;
}

interface ReportSummary {
  report: {
    section: string | null;
    percentage: number;
    score: number;
    maxScore: number;
    answeredCount: number;
    unansweredCount: number;
    violations: Flag[];
    questions?: ReportQuestion[];
    cv?: { fileName: string | null; profile: { name?: string; headline?: string; yearsExperience?: number } | null; skills: string[]; aiGenerated: boolean } | null;
  };
}

const SECTIONS: Array<{ key: string; name: string; short: string }> = [
  { key: 'english', name: 'English Communication', short: 'ENG' },
  { key: 'aptitude', name: 'Hard Aptitude', short: 'APT' },
  { key: 'ai_technical', name: 'AI & Technical', short: 'AI' },
  { key: 'coding1', name: 'Coding I', short: 'C1' },
  { key: 'coding2', name: 'Coding II', short: 'C2' },
  { key: 'technical_interview', name: 'Technical Interview', short: 'INT' },
];
const sectionName = (section: string) => section === 'scheduled' ? 'Scheduled exam' : SECTIONS.find((s) => s.key === section)?.name ?? section.replaceAll('_', ' ');

const DONE = ['submitted', 'auto_submitted'];
const STATUS: Record<string, { label: string; cls: string }> = {
  submitted: { label: 'Submitted', cls: 'border-brand/40 bg-brand/10 text-brand' },
  auto_submitted: { label: 'Auto-submitted', cls: 'border-signal-amber/40 bg-signal-amber/10 text-signal-amber' },
  in_progress: { label: 'In progress', cls: 'border-signal-blue/40 bg-signal-blue/10 text-signal-blue' },
  abandoned: { label: 'Exited', cls: 'border-ink/[.16] bg-paper-50 text-ink/60' },
  pending_manual_review: { label: 'Manual review', cls: 'border-signal-red/40 bg-[#fdecee] text-signal-red' },
  face_gate_pending: { label: 'Face check', cls: 'border-ink/[.16] bg-paper-50 text-ink/70' },
};
const statusOf = (s: string) => STATUS[s] ?? { label: s.replaceAll('_', ' '), cls: 'border-ink/[.16] bg-paper-50 text-ink/70' };

/** volt for strong, amber for middling, red for weak */
const tone = (pct: number | null | undefined) =>
  pct == null ? 'text-ink/45' : pct >= 70 ? 'text-brand' : pct >= 40 ? 'text-signal-amber' : 'text-signal-red';
const fill = (pct: number) => (pct >= 70 ? 'bg-brand' : pct >= 40 ? 'bg-signal-amber-fill' : 'bg-signal-red');

const isLive = (c: Candidate) => !!c.lastSeenAt && Date.now() - new Date(c.lastSeenAt).getTime() < 90_000;
type CandFilter = 'all' | 'live' | 'progress' | 'completed' | 'flagged';
type CandSort = 'newest' | 'name' | 'score' | 'active';
const FILTERS: Array<[CandFilter, string]> = [['all', 'All'], ['live', 'Live'], ['progress', 'In progress'], ['completed', 'Completed'], ['flagged', 'Flagged']];
const matchesFilter = (c: Candidate, f: CandFilter) =>
  f === 'all' ? true :
  f === 'live' ? isLive(c) :
  f === 'progress' ? c.sessions.some((x) => x.status === 'in_progress') :
  f === 'completed' ? c.completedAssessments > 0 :
  c.sessions.some((x) => x.violations > 0);

const bestBySection = (c: Candidate) => {
  const best: Record<string, number> = {};
  for (const s of c.sessions) {
    if (!DONE.includes(s.status) || s.percentage == null) continue;
    best[s.section] = Math.max(best[s.section] ?? 0, s.percentage);
  }
  return best;
};
const flagsOf = (c: Candidate) => c.sessions.reduce((n, x) => n + x.violations, 0);
const lastActivity = (c: Candidate) =>
  Math.max(new Date(c.lastSeenAt ?? 0).getTime(), ...c.sessions.map((s) => new Date(s.endedAt ?? s.startedAt ?? 0).getTime()));

function ago(value: string | number | null | undefined) {
  if (!value) return '—';
  const sec = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000);
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  if (sec < 86400 * 30) return `${Math.floor(sec / 86400)}d ago`;
  return new Date(value).toLocaleDateString();
}
const dateLabel = (value: string | null) => (value ? new Date(value).toLocaleString() : '—');
const initials = (c: Candidate) => ((c.name || c.email || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('') || '?').toUpperCase();

function exportCsv(rows: Candidate[]) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Name', 'Email', 'Department', 'Year', 'Enrollment', 'Joined', 'Completed', 'Sessions', 'Average %', 'Flags', ...SECTIONS.map((s) => `${s.name} best %`)];
  const body = rows.map((c) => {
    const best = bestBySection(c);
    return [c.name, c.email, c.department, c.year, c.enrollmentNo, c.createdAt ?? '', c.completedAssessments, c.sessions.length, c.averagePercentage ?? '', flagsOf(c), ...SECTIONS.map((s) => best[s.key] ?? '')].map(esc).join(',');
  });
  const blob = new Blob([[head.map(esc).join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `hirex-candidates-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ----------------------------------------------------------------- small pieces */

function Avatar({ c, size = 'h-9 w-9 text-xs' }: { c: Candidate; size?: string }) {
  return (
    <span className={`relative grid shrink-0 place-items-center rounded-full border border-ink/[.12] bg-paper-200 font-semibold text-ink ${size}`}>
      {initials(c)}
      {isLive(c) && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse-ring rounded-full border-2 border-paper-50 bg-brand" />}
    </span>
  );
}

function SectionCells({ c }: { c: Candidate }) {
  const best = bestBySection(c);
  const running = new Set(c.sessions.filter((s) => s.status === 'in_progress').map((s) => s.section));
  return (
    <div className="flex gap-1">
      {SECTIONS.map((s) => {
        const v = best[s.key];
        return (
          <span
            key={s.key}
            title={`${s.name}: ${v == null ? (running.has(s.key) ? 'in progress' : 'not taken') : `best ${v}%`}`}
            className={`grid h-8 w-9 place-items-center rounded-md border text-[.62rem] leading-none ${
              v == null
                ? running.has(s.key) ? 'border-signal-blue/40 text-signal-blue' : 'border-ink/[.09] text-ink/40'
                : 'border-ink/[.12] bg-white'
            }`}
          >
            <span className="sx-mono">
              <span className="block text-[.5rem] tracking-wider text-ink/55">{s.short}</span>
              <span className={`block pt-0.5 font-semibold ${tone(v)}`}>{v == null ? (running.has(s.key) ? '··' : '–') : v}</span>
            </span>
          </span>
        );
      })}
    </div>
  );
}

function Meter({ pct }: { pct: number | null }) {
  if (pct == null) return <span className="sx-mono text-ink/45">—</span>;
  return (
    <div className="flex items-center gap-2.5">
      <span className={`sx-mono w-10 text-right text-sm font-semibold ${tone(pct)}`}>{pct}%</span>
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-paper-100"><span className={`block h-full rounded-full ${fill(pct)}`} style={{ width: `${pct}%` }} /></span>
    </div>
  );
}

function Panel({ title, kicker, children, className = '' }: { title: string; kicker?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-[#e4e4ea] bg-white p-5 ${className}`}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-[.95rem] font-medium text-ink">{title}</h2>
        {kicker && <span className="sx-mono text-[.68rem] uppercase tracking-wider text-ink/55">{kicker}</span>}
      </div>
      {children}
    </section>
  );
}

/* ----------------------------------------------------------------- page */

type Tab = 'candidates' | 'placement' | 'code' | 'exams' | 'reviews' | 'mail' | 'audit' | 'integrations' | 'payments' | 'institution';
const NAV: Array<{ key: Tab; label: string; Icon: typeof Users; group: 'workspace' | 'admin' }> = [
  { key: 'candidates', label: 'Candidates', Icon: Users, group: 'workspace' },
  { key: 'exams', label: 'Scheduled exams', Icon: CalendarClock, group: 'workspace' },
  { key: 'placement', label: 'Placement', Icon: GraduationCap, group: 'workspace' },
  { key: 'code', label: 'Code checks', Icon: GitCompareArrows, group: 'workspace' },
  { key: 'reviews', label: 'Reviews', Icon: Scale, group: 'workspace' },
  { key: 'mail', label: 'Mail agent', Icon: Bot, group: 'admin' },
  { key: 'audit', label: 'Audit log', Icon: ScrollText, group: 'admin' },
  { key: 'integrations', label: 'Integrations', Icon: Plug, group: 'admin' },
  { key: 'institution', label: 'Institution', Icon: Building2, group: 'admin' },
  { key: 'payments', label: 'Payments', Icon: CreditCard, group: 'admin' },
];

const RecruiterPortal = ({ onBack }: { onBack: () => void }) => {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSession, setSelectedSession] = useState<SessionSummary | null>(null);
  const [report, setReport] = useState<ReportSummary['report'] | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CandFilter>('all');
  const [sort, setSort] = useState<CandSort>('active');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState('');
  const [, tick] = useState(0);
  const [tab, setTab] = useState<Tab>('candidates');
  const [menuOpen, setMenuOpen] = useState(false);
  // null until known; the platform owner sees payments and system health, an institution sees its own licence
  const [platform, setPlatform] = useState<boolean | null>(null);
  const [orgName, setOrgName] = useState('');
  useEffect(() => {
    billingApi.org().then((r) => { setPlatform(r.platform); setOrgName(r.org?.name ?? ''); if (r.org && !r.org.active) setTab('institution'); }).catch(() => setPlatform(false));
  }, []);

  const loadOverview = async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    } else setRefreshing(true);
    try {
      setOverview(await apiGet<Overview>('/api/admin/overview'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) { setTab('institution'); return; }
      if (!silent) setError(err instanceof Error ? err.message : 'Unable to load admin data.');
    } finally {
      if (!silent) setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadOverview();
    // keep live counts fresh without flashing the loader; re-render "x ago" labels too
    const t = window.setInterval(() => void loadOverview(true), 15_000);
    const t2 = window.setInterval(() => tick((n) => n + 1), 5_000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(t2);
    };
  }, []);

  const candidates = useMemo(() => overview?.candidates ?? [], [overview]);
  const selectedCandidate = candidates.find((c) => c.id === selectedId) ?? null;

  const filteredCandidates = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = candidates
      .filter((c) => matchesFilter(c, filter))
      .filter((c) => !query || [c.name, c.email, c.department, c.enrollmentNo].some((value) => (value ?? '').toLowerCase().includes(query)));
    return [...list].sort((x, y) =>
      sort === 'name' ? (x.name || x.email).localeCompare(y.name || y.email) :
      sort === 'score' ? (y.averagePercentage ?? -1) - (x.averagePercentage ?? -1) :
      sort === 'active' ? lastActivity(y) - lastActivity(x) :
      new Date(y.createdAt ?? 0).getTime() - new Date(x.createdAt ?? 0).getTime());
  }, [candidates, search, filter, sort]);

  const filterCounts = useMemo(() => Object.fromEntries(FILTERS.map(([k]) => [k, candidates.filter((c) => matchesFilter(c, k)).length])) as Record<CandFilter, number>, [candidates]);

  const sectionStats = useMemo(() => SECTIONS.map((s) => {
    const done = candidates.flatMap((c) => c.sessions.filter((x) => x.section === s.key && DONE.includes(x.status) && x.percentage != null));
    const avg = done.length ? Math.round(done.reduce((n, x) => n + (x.percentage ?? 0), 0) / done.length) : null;
    const pass = done.filter((x) => (x.percentage ?? 0) >= 60).length;
    return { ...s, n: done.length, avg, passRate: done.length ? Math.round((pass / done.length) * 100) : null };
  }), [candidates]);

  const distribution = useMemo(() => {
    const buckets = [0, 0, 0, 0, 0];
    for (const c of candidates) for (const x of c.sessions) if (DONE.includes(x.status) && x.percentage != null) buckets[Math.min(4, Math.floor(x.percentage / 20))] += 1;
    const max = Math.max(1, ...buckets);
    return ['0–19', '20–39', '40–59', '60–79', '80–100'].map((name, i) => ({ name, count: buckets[i], h: buckets[i] / max }));
  }, [candidates]);

  const activity = useMemo(() => candidates
    .flatMap((c) => c.sessions.map((s) => ({ c, s, at: new Date(s.endedAt ?? s.startedAt ?? 0).getTime() })))
    .sort((a, b) => b.at - a.at)
    .slice(0, 7), [candidates]);

  const openCandidate = (c: Candidate) => {
    setSelectedId(c.id);
    setSelectedSession(null);
    setReport(null);
  };

  const openReport = async (session: SessionSummary) => {
    if (selectedSession?.id === session.id) {
      setSelectedSession(null);
      setReport(null);
      return;
    }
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
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete report.');
    }
  };

  const approveFace = async (session: SessionSummary) => {
    if (!selectedCandidate || !window.confirm(`Open this exam for ${selectedCandidate.name || selectedCandidate.email}? Only continue if you have confirmed who they are.`)) return;
    try {
      await apiPost(`/api/admin/sessions/${session.id}/face-approve`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve this exam.');
    }
  };

  const resetFace = async () => {
    if (!selectedCandidate || !window.confirm(`Delete the stored face data for ${selectedCandidate.name || selectedCandidate.email}? Their account and reports are kept.`)) return;
    try {
      await apiDelete(`/api/admin/candidates/${selectedCandidate.id}/face`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset face data.');
    }
  };

  const deleteCandidate = async () => {
    if (!selectedCandidate || !window.confirm(`Delete ${selectedCandidate.name || selectedCandidate.email} and all assessment data? This cannot be undone.`)) return;
    try {
      await apiDelete(`/api/admin/candidates/${selectedCandidate.id}`);
      setSelectedId(null);
      setSelectedSession(null);
      setReport(null);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete candidate.');
    }
  };

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelectedId(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId]);

  const a = overview?.analytics;
  const kpis: Array<{ label: string; value: string | number; note?: string; accent?: string }> = a ? [
    { label: 'Registered', value: a.registeredCandidates, note: 'candidates' },
    { label: 'Live now', value: a.liveCandidates, note: 'online in the last 90 s', accent: a.liveCandidates ? 'text-brand' : undefined },
    { label: 'In progress', value: a.activeAssessments, note: 'open attempts', accent: a.activeAssessments ? 'text-signal-blue' : undefined },
    { label: 'Completed', value: a.completedAssessments, note: 'submitted sections' },
    { label: 'Average', value: a.completedAssessments ? `${a.averageScore}%` : '—', note: 'across sections', accent: a.completedAssessments ? tone(a.averageScore) : 'text-ink/45' },
    { label: 'Flagged', value: a.flaggedAssessments, note: 'attempts with integrity flags', accent: a.flaggedAssessments ? 'text-signal-red' : undefined },
  ] : [];

  const nav = NAV.filter((n) => (n.key !== 'payments' || platform) && (n.key !== 'integrations' || platform === false));
  const here = nav.find((n) => n.key === tab);
  const live = a?.liveCandidates ?? 0;
  const go = (k: Tab) => { setTab(k); setMenuOpen(false); };

  return (
    <div className="hirex-app-shell min-h-screen text-ink lg:pl-[252px]">
      {/* sidebar: the workspace, as drawn in the landing page's dashboard */}
      {menuOpen && <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} className="fixed inset-0 z-40 bg-ink/30 lg:hidden" />}
      <aside className={`fixed inset-y-0 left-0 z-50 w-[252px] flex-col border-r border-[#ececef] bg-[#fcfcfd] ${menuOpen ? 'flex' : 'hidden'} lg:flex`} aria-label="Console">
        <div className="flex h-16 items-center gap-2.5 px-5">
          <BrandMark className="h-8 w-8" />
          <Wordmark />
          <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu" className="ml-auto grid h-8 w-8 place-items-center rounded-md text-ink/60 hover:bg-ink/[.05] lg:hidden"><X className="h-4 w-4" /></button>
        </div>
        <div className="mx-4 rounded-lg border border-[#e7e7eb] bg-white px-3 py-2.5">
          <p className="truncate text-[.84rem] font-medium">{orgName || (platform ? 'Hirex platform' : 'Recruiter console')}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[.74rem] text-ink/55">
            <span className={`h-1.5 w-1.5 rounded-full ${live > 0 ? 'animate-pulse-ring bg-brand' : 'bg-ink/20'}`} />
            {live} {live === 1 ? 'candidate' : 'candidates'} live
          </p>
        </div>
        <nav className="mt-4 flex-1 overflow-y-auto px-3 pb-4" aria-label="Console sections">
          {(['workspace', 'admin'] as const).map((group) => (
            <div key={group} className="mb-4">
              <p className="px-2.5 pb-2 text-[.68rem] font-medium uppercase tracking-[.08em] text-ink/45">{group === 'workspace' ? 'Workspace' : 'Administration'}</p>
              {nav.filter((n) => n.group === group).map(({ key, label, Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => go(key)}
                  aria-current={tab === key ? 'page' : undefined}
                  className={`relative flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-[.88rem] transition-colors ${tab === key ? 'text-ink' : 'text-[#3f3f46] hover:bg-ink/[.035] hover:text-ink'}`}
                >
                  {tab === key && <motion.span layoutId="console-nav" className="absolute inset-0 rounded-md bg-[#eef0f6]" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                  <Icon className={`relative h-4 w-4 ${tab === key ? 'text-brand' : 'text-ink/55'}`} />
                  <span className="relative">{key === 'institution' && platform ? 'Institutions' : label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-[#ececef] p-3">
          <button type="button" onClick={onBack} className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-[.88rem] text-[#3f3f46] transition-colors hover:bg-ink/[.035] hover:text-ink">
            <LogOut className="h-4 w-4 text-ink/55" /> Sign out
          </button>
        </div>
      </aside>

      <AppHeader
        bare
        section="Recruiter"
        crumb={here ? (here.key === 'institution' && platform ? 'Institutions' : here.label) : undefined}
        leading={<button type="button" onClick={() => setMenuOpen(true)} aria-label="Open menu" className="grid h-9 w-9 place-items-center rounded-md border border-[#e4e4ea] bg-white lg:hidden"><Menu className="h-4 w-4" /></button>}
      >
        <span className="hidden items-center gap-2 rounded-full border border-[#e4e4ea] bg-white px-3.5 py-1.5 text-[.78rem] text-ink/75 sm:inline-flex">
          <span className={`h-2 w-2 rounded-full ${live > 0 ? 'animate-pulse-ring bg-brand' : 'bg-ink/20'}`} />
          {live} live
        </span>
        <HeaderButton onClick={onBack}>Sign out</HeaderButton>
      </AppHeader>

      <main className="mx-auto max-w-[1180px] space-y-6 px-4 pb-16 pt-8 sm:px-8">
        <DemoBanner />
        {/* title row */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mw-chip"><i><Activity /></i>Hirex operations</p>
            {tab === 'candidates' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]">Candidate <em>command center</em></h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">Enrollment, progress, AI-graded reports and integrity signals for every candidate, refreshed every 15 seconds.</p>
            </>}
            {tab === 'placement' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]">Placement <em>cell</em></h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">Import your student roster, filter by department, batch and CGPA, and compare departments by their Hirex results.</p>
            </>}
            {tab === 'code' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]">Code <em>checks</em></h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">Find coding answers that share their structure with another student's, compare them side by side, then confirm or clear each match.</p>
            </>}
            {tab === 'exams' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]">Scheduled <em>exams</em></h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">Upload a question paper, let the AI build the exam, schedule it and send it straight to registered candidates' portals.</p>
            </>}
            {tab === 'mail' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]">Mail <em>agent</em></h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">Schedule notices, 30-minute reminders and delivery status for every exam email.</p>
            </>}
            {tab === 'institution' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]">{platform ? <>All <em>institutions</em></> : <>Your <em>institution</em></>}</h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">{platform ? 'Every college on Hirex Enterprise, with its licence and seats.' : 'Licence, seats, the student join code and your recruiter team.'}</p>
            </>}
            {tab === 'reviews' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]">Human <em>review</em></h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">Candidates' review requests, and every AI-marked answer with its key points. Your score replaces the AI's; both stay on record.</p>
            </>}
            {tab === 'integrations' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]">Connected <em>tools</em></h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">API keys for your ATS and AI assistants, and signed webhooks when exams are completed or reviewed.</p>
            </>}
            {tab === 'audit' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]">Audit <em>log</em></h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">Who changed exams, audiences, scores and access, and when. Events cannot be edited or deleted.</p>
            </>}
            {tab === 'payments' && <>
              <h1 className="mt-4 text-[2.6rem] leading-none text-ink sm:text-[3.3rem]"><em>Payments</em></h1>
              <p className="mt-3 max-w-xl text-[.95rem] text-ink/65">Hirex Pro purchases through Razorpay, verified on the server before Pro is switched on.</p>
            </>}
          </div>
          <div className={`flex items-center gap-2 ${tab === 'candidates' ? '' : 'hidden'}`}>
            <span className="sx-mono hidden text-[.7rem] text-ink/55 sm:inline">updated {ago(overview?.generatedAt)}</span>
            <button onClick={() => void loadOverview(true)} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem]" aria-label="Refresh">
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button onClick={() => exportCsv(filteredCandidates)} disabled={!filteredCandidates.length} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </div>
        </div>

        {error && <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-signal-red/30 bg-[#fdecee] p-4 text-sm text-[#9b1226]">{error}<button onClick={() => setError('')} aria-label="Dismiss"><X className="h-4 w-4" /></button></div>}


        {tab === 'exams' && (
          <ExamScheduler
            candidates={candidates.map((c) => ({ id: c.id, name: c.name, email: c.email, department: c.department, enrollmentNo: c.enrollmentNo }))}
            ReportView={ReportView}
          />
        )}
        {tab === 'placement' && <PlacementPanel />}
        {tab === 'code' && <CodeChecksPanel />}
        {tab === 'mail' && <MailAgentPanel />}
        {tab === 'reviews' && <ReviewsPanel />}
        {tab === 'audit' && <AuditLogPanel />}
        {tab === 'integrations' && <IntegrationsPanel />}
        {tab === 'payments' && platform && <PaymentsPanel />}
        {tab === 'institution' && <InstitutionPanel />}

        {tab === 'candidates' && (loading ? (
          <div className="flex items-center justify-center py-28 text-ink/70"><Loader className="mr-3 h-5 w-5 animate-spin" />Loading candidate records…</div>
        ) : overview && (
          <>
            {/* KPI strip */}
            <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-[#e4e4ea] bg-white sm:grid-cols-3 lg:grid-cols-6">
              {kpis.map((k, i) => (
                <motion.div
                  key={k.label}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                  className="border-b border-r border-ink/[.08] p-5 last:border-r-0"
                >
                  <p className="text-[.74rem] font-medium text-ink/60">{k.label}</p>
                  <p className={`mt-3 font-display text-[2.6rem] leading-none tabular-nums ${k.accent ?? 'text-ink'}`}>{k.value}</p>
                  {k.note && <p className="mt-2 text-[.72rem] text-ink/55">{k.note}</p>}
                </motion.div>
              ))}
            </div>

            {platform && <SystemHealth />}

            {/* insights */}
            <div className="grid gap-4 lg:grid-cols-[1.25fr_.9fr_1fr]">
              <Panel title="Section performance" kicker="avg · pass ≥60%">
                <div className="space-y-3.5">
                  {sectionStats.map((s) => (
                    <div key={s.key} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3">
                      <span className="truncate text-[.8rem] text-ink/75">{s.name}</span>
                      <span className="relative h-2 overflow-hidden rounded-full bg-paper-100">
                        {s.avg != null && (
                          <motion.span initial={{ width: 0 }} animate={{ width: `${s.avg}%` }} transition={{ duration: 0.8, ease: [0.2, 0.8, 0.2, 1] }} className={`absolute inset-y-0 left-0 rounded-full ${fill(s.avg)}`} />
                        )}
                      </span>
                      <span className="sx-mono w-24 text-right text-[.72rem] text-ink/60">
                        {s.avg == null ? 'no attempts' : <><span className={`font-semibold ${tone(s.avg)}`}>{s.avg}%</span> · {s.n} · {s.passRate}%✓</>}
                      </span>
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel title="Score distribution" kicker="completed sections">
                {distribution.every((d) => d.count === 0) ? (
                  <p className="grid h-40 place-items-center rounded-xl border border-dashed border-ink/[.12] text-center text-[.8rem] text-ink/55">No completed sections yet.</p>
                ) : (
                <div className="flex h-40 items-end gap-2">
                  {distribution.map((d, i) => (
                    <div key={d.name} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                      <span className="sx-mono text-[.7rem] text-ink/65">{d.count}</span>
                      <motion.span
                        initial={{ height: 0 }}
                        animate={{ height: `${Math.max(3, d.h * 100)}%` }}
                        transition={{ duration: 0.7, delay: i * 0.05 }}
                        className={`w-full rounded-t-md ${i >= 3 ? 'bg-brand' : i === 2 ? 'bg-signal-amber-fill/80' : 'bg-signal-red/70'}`}
                      />
                      <span className="sx-mono text-[.62rem] text-ink/55">{d.name}</span>
                    </div>
                  ))}
                </div>
                )}
              </Panel>

              <Panel title="Recent activity" kicker={<span className="inline-flex items-center gap-1"><Activity className="h-3 w-3" /> live feed</span>}>
                <ul className="space-y-2.5">
                  {activity.length === 0 && <li className="text-sm text-ink/55">No attempts yet.</li>}
                  {activity.map(({ c, s }) => (
                    <li key={s.id}>
                      <button onClick={() => openCandidate(c)} className="group flex w-full items-center gap-3 rounded-lg px-1 py-0.5 text-left">
                        <Avatar c={c} size="h-7 w-7 text-[.6rem]" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[.8rem] text-ink group-hover:text-brand">{c.name || c.email}</span>
                          <span className="block truncate text-[.7rem] text-ink/55">{s.title ?? sectionName(s.section)} · {statusOf(s.status).label}</span>
                        </span>
                        <span className="text-right">
                          <span className={`sx-mono block text-[.75rem] font-semibold ${tone(s.percentage)}`}>{s.percentage == null ? '—' : `${s.percentage}%`}</span>
                          <span className="block text-[.62rem] text-ink/45">{ago(s.endedAt ?? s.startedAt)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>

            {/* candidates */}
            <section className="rounded-2xl border border-ink/10 bg-white">
              <div className="flex flex-wrap items-center gap-3 border-b border-ink/[.08] p-4">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/55" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search name, email, department, enrollment…"
                    className="h-10 w-full rounded-full border border-ink/[.12] bg-white pl-10 pr-4 text-sm text-ink outline-none placeholder:text-ink/45 focus:border-brand/50"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1 rounded-full border border-ink/[.12] bg-white p-1" role="tablist" aria-label="Filter candidates">
                  {FILTERS.map(([k, label]) => (
                    <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`relative rounded-full px-3.5 py-1.5 text-[.76rem] transition ${filter === k ? 'text-white' : 'text-ink/65 hover:text-ink'}`}>
                      {filter === k && <motion.span layoutId="cand-filter" className="absolute inset-0 rounded-full bg-brand" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                      <span className="relative z-10">{label} <span className="sx-mono opacity-60">{filterCounts[k] ?? 0}</span></span>
                    </button>
                  ))}
                </div>
                <select value={sort} onChange={(e) => setSort(e.target.value as CandSort)} aria-label="Sort candidates" className="h-10 rounded-full border border-ink/[.12] bg-white px-4 text-[.78rem] text-ink outline-none focus:border-brand/50">
                  <option value="active" className="bg-paper-50">Recently active</option>
                  <option value="newest" className="bg-paper-50">Newest first</option>
                  <option value="score" className="bg-paper-50">Highest average</option>
                  <option value="name" className="bg-paper-50">Name A–Z</option>
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead className="sx-mono text-[.62rem] uppercase tracking-[.14em] text-ink/55">
                    <tr className="border-b border-ink/[.08]">
                      <th className="px-4 py-3 font-normal">Candidate</th>
                      <th className="px-4 py-3 font-normal">Academic</th>
                      <th className="px-4 py-3 font-normal">Best score per section</th>
                      <th className="px-4 py-3 font-normal">Average</th>
                      <th className="px-4 py-3 font-normal">Flags</th>
                      <th className="px-4 py-3 font-normal">Last active</th>
                      <th className="px-2 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/[.07]">
                    {filteredCandidates.map((c) => {
                      const flags = flagsOf(c);
                      return (
                        <tr key={c.id} onClick={() => openCandidate(c)} className={`group cursor-pointer transition-colors hover:bg-ink/[.04] ${selectedId === c.id ? 'bg-brand/[.04]' : ''}`}>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <Avatar c={c} />
                              <div className="min-w-0">
                                <p className="truncate font-medium text-ink">{c.name || 'Unnamed candidate'}</p>
                                <p className="truncate text-xs text-ink/55">{c.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="text-[.82rem] text-ink/75">{c.department || '—'}</p>
                            <p className="sx-mono text-[.68rem] text-ink/55">{[c.year && `Y${c.year}`, c.enrollmentNo].filter(Boolean).join(' · ') || '—'}</p>
                          </td>
                          <td className="px-4 py-3.5"><SectionCells c={c} /></td>
                          <td className="px-4 py-3.5"><Meter pct={c.averagePercentage} /></td>
                          <td className="px-4 py-3.5">
                            {flags ? <span className="sx-mono inline-flex items-center gap-1 rounded-full border border-signal-red/30 bg-[#fdecee] px-2 py-0.5 text-[.7rem] text-signal-red"><ShieldAlert className="h-3 w-3" />{flags}</span> : <span className="sx-mono text-[.72rem] text-ink/45">0</span>}
                          </td>
                          <td className="px-4 py-3.5">
                            <p className={`text-[.78rem] ${isLive(c) ? 'text-brand' : 'text-ink/65'}`}>{isLive(c) ? 'Online now' : ago(lastActivity(c) || c.createdAt)}</p>
                            {isLive(c) && c.currentPage && <p className="truncate text-[.66rem] text-ink/55">{c.currentPage}</p>}
                          </td>
                          <td className="px-2 py-3.5 text-ink/40 group-hover:text-brand"><ChevronRight className="h-4 w-4" /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredCandidates.length === 0 && <p className="py-14 text-center text-sm text-ink/55">No candidates match these filters.</p>}
              </div>
              <div className="sx-mono flex items-center justify-between border-t border-ink/[.08] px-4 py-3 text-[.68rem] text-ink/55">
                <span>{filteredCandidates.length} of {candidates.length} candidates</span>
                <span className="hidden gap-3 sm:flex">
                  <span><span className="text-brand">■</span> ≥70</span><span><span className="text-signal-amber">■</span> 40–69</span><span><span className="text-signal-red">■</span> &lt;40</span><span><span className="text-signal-blue">··</span> running</span>
                </span>
              </div>
            </section>
          </>
        ))}
      </main>

      {/* candidate drawer */}
      <AnimatePresence>
        {selectedCandidate && (
          <motion.div className="fixed inset-0 z-50 flex justify-end bg-ink/40 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSelectedId(null)}>
            <motion.aside
              role="dialog"
              aria-label={`${selectedCandidate.name || selectedCandidate.email} profile`}
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 36 }}
              className="h-full w-full max-w-[640px] overflow-y-auto border-l border-[#e4e4ea] bg-white shadow-[-30px_0_80px_-40px_rgba(11,11,15,.35)]"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-ink/[.09] bg-white/90 px-6 py-4 backdrop-blur">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar c={selectedCandidate} size="h-11 w-11 text-sm" />
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-medium text-ink">{selectedCandidate.name || 'Unnamed candidate'}</h2>
                    <p className="truncate text-xs text-ink/60">{selectedCandidate.email} · {isLive(selectedCandidate) ? <span className="text-brand">online now</span> : `active ${ago(lastActivity(selectedCandidate) || selectedCandidate.createdAt)}`}</p>
                  </div>
                </div>
                <button onClick={() => setSelectedId(null)} className="grid h-9 w-9 place-items-center rounded-full text-ink/70 hover:bg-ink/[.04] hover:text-ink" aria-label="Close"><X className="h-4 w-4" /></button>
              </div>

              <div className="space-y-7 p-6">
                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink/[.09] bg-paper-100 sm:grid-cols-4">
                  {([
                    ['Department', selectedCandidate.department || '—'],
                    ['Year', selectedCandidate.year || '—'],
                    ['Enrollment', selectedCandidate.enrollmentNo || '—'],
                    ['Joined', selectedCandidate.createdAt ? new Date(selectedCandidate.createdAt).toLocaleDateString() : '—'],
                  ] as Array<[string, string]>).map(([k, v]) => (
                    <div key={k} className="bg-paper-50 p-3.5"><p className="sx-eyebrow text-[.58rem] text-ink/55">{k}</p><p className="mt-1.5 truncate text-[.85rem] text-ink">{v}</p></div>
                  ))}
                </div>

                <div>
                  <div className="mb-3 flex items-baseline justify-between"><h3 className="text-[.95rem] font-medium text-ink">Sections</h3><Meter pct={selectedCandidate.averagePercentage} /></div>
                  <SectionCells c={selectedCandidate} />
                </div>

                <div>
                  <h3 className="mb-3 text-[.95rem] font-medium text-ink">Attempts <span className="sx-mono text-xs text-ink/55">{selectedCandidate.sessions.length}</span></h3>
                  {selectedCandidate.sessions.length === 0 && <p className="rounded-xl border border-dashed border-ink/[.12] p-6 text-center text-sm text-ink/55">No assessment sessions yet.</p>}
                  <ol className="relative space-y-2.5 border-l border-ink/10 pl-5">
                    {selectedCandidate.sessions.map((session) => {
                      const st = statusOf(session.status);
                      const open = selectedSession?.id === session.id;
                      return (
                        <li key={session.id} className="relative">
                          <span className={`absolute -left-[1.62rem] top-4 h-2.5 w-2.5 rounded-full border-2 border-white ${DONE.includes(session.status) ? 'bg-brand' : session.status === 'in_progress' ? 'bg-signal-blue' : 'bg-ink/15'}`} />
                          <div className={`rounded-xl border p-4 transition-colors ${open ? 'border-brand/30 bg-brand/[.03]' : 'border-ink/10 bg-white'}`}>
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="font-medium text-ink">{session.title ?? sectionName(session.section)}</p>
                                <p className="sx-mono text-[.68rem] text-ink/55">{dateLabel(session.startedAt)}</p>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className={`rounded-full border px-2.5 py-0.5 text-[.68rem] ${st.cls}`}>{st.label}</span>
                                <span className={`sx-mono w-12 text-right text-sm font-semibold ${tone(session.percentage)}`}>{session.percentage == null ? '—' : `${session.percentage}%`}</span>
                              </div>
                            </div>
                            <div className="mt-3 flex items-center justify-between gap-2">
                              <span className={`text-[.72rem] ${session.violations ? 'text-signal-red' : 'text-ink/55'}`}>
                                {session.violations ? `${session.violations} integrity flag${session.violations === 1 ? '' : 's'}` : 'No flags'}
                                {session.integrityScore != null && <span className="text-ink/55"> · integrity {session.integrityScore}</span>}
                              </span>
                              <div className="flex gap-1.5">
                                {session.status === 'pending_manual_review' && (
                                  <button onClick={() => void approveFace(session)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-brand/40 px-3 text-[.74rem] text-brand transition hover:bg-brand/10">
                                    <UserCheck className="h-3.5 w-3.5" />Approve identity
                                  </button>
                                )}
                                <button onClick={() => void openReport(session)} className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[.74rem] transition ${open ? 'border-brand/40 text-brand' : 'border-ink/[.16] text-ink/80 hover:border-ink/30 hover:text-ink'}`}>
                                  <FileText className="h-3.5 w-3.5" />{open ? 'Hide report' : 'Report'}
                                </button>
                                <button onClick={() => void deleteReport(session)} aria-label={`Delete ${sectionName(session.section)} report`} className="grid h-8 w-8 place-items-center rounded-full border border-ink/[.12] text-ink/55 transition hover:border-signal-red/40 hover:text-signal-red"><Trash2 className="h-3.5 w-3.5" /></button>
                              </div>
                            </div>

                            {open && (
                              <div className="mt-4 border-t border-ink/[.09] pt-4">
                                {reportLoading && <p className="flex items-center gap-2 text-sm text-ink/65"><Loader className="h-4 w-4 animate-spin" /> Loading report…</p>}
                                {report && <ReportView report={report} sessionId={session.id} />}
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>

                {selectedCandidate.enrollmentStatus === 'completed' && (
                  <div className="rounded-xl border border-ink/10 p-4">
                    <p className="text-[.85rem] text-ink">Face data</p>
                    <p className="mt-1 text-[.75rem] text-ink/60">A face template is stored for this candidate. Resetting deletes it and keeps their account and reports.</p>
                    <button onClick={() => void resetFace()} className="mt-3 inline-flex h-9 items-center gap-2 rounded-full border border-ink/[.16] px-4 text-[.78rem] text-ink/80 transition hover:border-ink/30 hover:text-ink"><RefreshCw className="h-3.5 w-3.5" />Reset face data</button>
                  </div>
                )}

                <div className="rounded-xl border border-signal-red/20 p-4">
                  <p className="text-[.85rem] text-ink">Danger zone</p>
                  <p className="mt-1 text-[.75rem] text-ink/60">Deletes this candidate, their face enrollment and every attempt, recording and report. This cannot be undone.</p>
                  <button onClick={() => void deleteCandidate()} className="mt-3 inline-flex h-9 items-center gap-2 rounded-full border border-signal-red/40 px-4 text-[.78rem] text-signal-red transition hover:bg-[#fdecee]"><Trash2 className="h-3.5 w-3.5" />Delete candidate</button>
                </div>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

function ReportView({ report, sessionId }: { report: ReportSummary['report']; sessionId: string }) {
  const [showAll, setShowAll] = useState(false);
  const [flags, setFlags] = useState(report.violations);
  const counting = flags.filter((f) => f.review?.status !== 'dismissed').length;
  const questions = report.questions ?? [];
  const interview = questions.filter((q) => q.transcript);
  const others = questions.filter((q) => !q.transcript);
  const shown = showAll ? others : others.slice(0, 8);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-2">
        {([
          ['Score', `${report.percentage}%`, tone(report.percentage)],
          ['Raw', `${report.score}/${report.maxScore}`, 'text-ink'],
          ['Answered', report.answeredCount, 'text-ink'],
          ['Flags', counting, counting ? 'text-signal-red' : 'text-brand'],
        ] as Array<[string, string | number, string]>).map(([k, v, cls]) => (
          <div key={k} className="rounded-lg border border-ink/[.09] bg-white p-3">
            <p className="sx-eyebrow text-[.56rem] text-ink/55">{k}</p>
            <p className={`sx-mono mt-1 text-lg font-semibold ${cls}`}>{v}</p>
          </div>
        ))}
      </div>

      {flags.length > 0 && <FlagList flags={flags} sessionId={sessionId} mode="recruiter" compact onChange={setFlags} />}

      {report.cv && (
        <div className="rounded-lg border border-brand/20 bg-brand/[.03] p-4">
          <p className="sx-eyebrow text-[.6rem] text-brand">CV · {report.cv.aiGenerated ? 'parsed by gpt-oss-120b' : 'keyword parse'}</p>
          {report.cv.profile?.name && <p className="mt-2 font-medium text-ink">{report.cv.profile.name}{typeof report.cv.profile.yearsExperience === 'number' && <span className="text-ink/60"> · {report.cv.profile.yearsExperience} yrs</span>}</p>}
          {report.cv.profile?.headline && <p className="text-[.8rem] text-ink/65">{report.cv.profile.headline}</p>}
          {report.cv.skills.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{report.cv.skills.slice(0, 18).map((skill) => <span key={skill} className="rounded-full border border-ink/[.14] px-2.5 py-0.5 text-[.68rem] text-ink/75">{skill}</span>)}</div>}
        </div>
      )}

      {interview.length > 0 && (
        <div className="space-y-2.5">
          <p className="sx-eyebrow text-[.6rem] text-ink/60">Interview answers</p>
          {interview.map((q, i) => (
            <div key={q.id} className="rounded-lg border border-ink/[.09] bg-white p-3.5 text-[.8rem]">
              <div className="flex items-start justify-between gap-3">
                <p className="text-ink"><span className="sx-mono mr-2 text-[.68rem] text-ink/45">{String(i + 1).padStart(2, '0')}</span>{q.prompt}</p>
                {typeof q.aiScore === 'number' && <span className={`sx-mono shrink-0 rounded-full border border-ink/[.12] px-2 py-0.5 text-[.68rem] font-semibold ${tone(q.aiScore * 10)}`}>{q.aiScore}/10</span>}
              </div>
              <p className="mt-2 text-ink/70">“{q.transcript}”</p>
              {q.aiFeedback && <p className="mt-1.5 text-[.72rem] text-ink/60">{q.aiFeedback}</p>}
            </div>
          ))}
        </div>
      )}

      {others.length > 0 && (
        <div>
          <p className="sx-eyebrow mb-2 text-[.6rem] text-ink/60">Question breakdown</p>
          <ul className="divide-y divide-ink/[.07] rounded-lg border border-ink/[.09]">
            {shown.map((q, i) => {
              const pct = q.maxScore ? Math.round((q.score / q.maxScore) * 100) : 0;
              return (
                <li key={q.id} className="flex items-center gap-3 px-3 py-2 text-[.75rem]">
                  <span className="sx-mono w-5 text-ink/45">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-ink/75" title={q.prompt}>{q.prompt}</span>
                  {!q.answer?.trim() && <span className="text-[.65rem] text-ink/45">skipped</span>}
                  <span className={`sx-mono w-14 text-right font-semibold ${q.answer?.trim() ? tone(pct) : 'text-ink/45'}`}>{Math.round(q.score * 10) / 10}/{q.maxScore}</span>
                </li>
              );
            })}
          </ul>
          {others.length > 8 && (
            <button onClick={() => setShowAll((v) => !v)} className="mt-2 inline-flex items-center gap-1 text-[.72rem] text-ink/65 hover:text-brand">
              {showAll ? 'Show fewer' : `Show all ${others.length}`} <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default RecruiterPortal;
