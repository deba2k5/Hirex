import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, BrainCircuit, Calculator, Check, Clock, Code2, FileText, Lock, Mic2, MessageSquareText, RotateCcw, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { useAuthProfile } from '@/hooks/useAuthProfile';
import AppHeader, { HeaderButton } from '@/components/shell/AppHeader';
import UpgradeDialog from '@/components/billing/UpgradeDialog';
import PrivacyDialog from '@/components/privacy/PrivacyDialog';
import { billingApi, type ProStatus, type TrialStatus } from '@/lib/billing';
import { ApiError } from '@/lib/api';
import { Reveal, SpotlightCard } from '@/components/landing/motion';
import BillingHistory from '@/components/billing/BillingHistory';
import ScheduledExamsStrip from './ScheduledExamsStrip';
import VerifyEmailBanner from '@/components/auth/VerifyEmailBanner';

interface CompanySelectProps {
  onSessionReady: (sessionId: string) => void;
  onBack: () => void;
  onReports: () => void;
  /** opens the pre-test camera, mic, screen-share and connection check */
  onSystemCheck?: () => void;
  onSkills?: () => void;
  onOpenReport?: (sessionId: string) => void;
}

type Section = 'english' | 'aptitude' | 'ai_technical' | 'coding1' | 'coding2' | 'technical_interview';

interface SectionDef {
  key: Section;
  title: string;
  blurb: string;
  note: string;
  icon: LucideIcon;
  /** which duration field on the company record applies */
  minutes: string;
  fallbackMinutes: number;
  photo: string;
  photoClass: string;
  /** optional per-card tuning of the artwork */
  art?: { opacity?: number; mask?: string; position?: string; transform?: string };
}

const SECTIONS: SectionDef[] = [
  {
    key: 'aptitude',
    title: 'Hard Aptitude',
    blurb: '30 advanced MCQs covering quantitative reasoning and problem solving.',
    note: 'Camera and screen sharing for proctoring',
    icon: Calculator,
    minutes: 'aptitudeDurationMin',
    fallbackMinutes: 45,
    photo: '/img/creation-hands.webp',
    photoClass: '-right-10 -bottom-6 h-[80%] w-auto opacity-30',
  },
  {
    key: 'english',
    title: 'English Communication',
    blurb: 'Listening, reading, speaking, grammar and sentence formation.',
    note: 'Camera and screen sharing for proctoring',
    icon: MessageSquareText,
    minutes: 'englishDurationMin',
    fallbackMinutes: 45,
    photo: '/img/pixel-hands.webp',
    photoClass: '-right-12 -bottom-10 h-[95%] w-auto opacity-30',
  },
  {
    key: 'ai_technical',
    title: 'AI Literacy & Technical Knowledge',
    blurb: '40 MCQs: GenAI, agentic AI, RAG, LLMs, DBMS, OOP, networking and web development.',
    note: '20 AI literacy + 20 technical questions',
    icon: BrainCircuit,
    minutes: 'aiTechnicalDurationMin',
    fallbackMinutes: 60,
    photo: '/img/vapor-grid.webp',
    photoClass: '-right-8 top-0 h-full w-[55%] object-cover opacity-35',
  },
  {
    key: 'coding1',
    title: 'Coding I',
    blurb: 'Two real-time DSA problems with constraints, sample tests and hidden evaluation cases.',
    note: 'C, C++, Java or Python',
    icon: Code2,
    minutes: 'coding1DurationMin',
    fallbackMinutes: 75,
    photo: '/img/wire-face.webp',
    photoClass: '-right-8 -bottom-8 h-[88%] w-auto opacity-35',
    art: { opacity: 0.95, mask: 'ellipse 40% 72% at 90% 54%', transform: 'translateX(24%) scale(.92)' },
  },
  {
    key: 'coding2',
    title: 'Coding II',
    blurb: 'An AI-assisted DSA case study and a debugging task, with a 2,000-token assistance budget.',
    note: 'Python, C, C++ or Java',
    icon: Code2,
    minutes: 'coding2DurationMin',
    fallbackMinutes: 60,
    photo: '/img/wire-hand.webp',
    photoClass: '-right-14 -bottom-12 h-[78%] w-auto opacity-35',
  },
  {
    key: 'technical_interview',
    title: 'Technical Interview',
    blurb: 'A voice-assisted interview built from your CV, with recorded answers.',
    note: 'Upload a readable CV and answer by voice',
    icon: Mic2,
    minutes: 'technicalInterviewDurationMin',
    fallbackMinutes: 30,
    photo: '/img/spotlight-desk.webp',
    photoClass: 'right-0 top-0 h-full w-[55%] object-cover opacity-35',
  },
];

interface ReportRow {
  sessionId: string;
  section: string | null;
  percentage: number | null;
  endedAt: string | null;
}

type Filter = 'all' | 'todo' | 'done';

function Ring({ value, size = 132 }: { value: number; size?: number }) {
  const r = (size - 14) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#ececf0" strokeWidth="8" />
      <motion.circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#ringBlue)" strokeWidth="8" strokeLinecap="round"
        strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - value) }} transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
      />
      <defs><linearGradient id="ringBlue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4d72f0" /><stop offset="1" stopColor="#12319e" /></linearGradient></defs>
    </svg>
  );
}

/** The candidate's home: pick a section to begin. Each section has its own questions and timer. */
const CompanySelect = ({ onSessionReady, onBack, onReports, onOpenReport, onSystemCheck, onSkills }: CompanySelectProps) => {
  const { profile } = useAuthProfile();
  const [billingOpen, setBillingOpen] = useState(false);
  const [starting, setStarting] = useState<Section | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [error, setError] = useState('');
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [filter, setFilter] = useState<Filter>('all');

  // Section lengths come from the seeded company record; fall back to the defaults if it is unavailable.
  useEffect(() => {
    apiGet<{ companies: Array<Record<string, unknown> & { slug: string }> }>('/api/companies')
      .then(({ companies }) => {
        const c = companies.find((x) => x.slug === 'general') ?? companies[0];
        if (!c) return;
        const out: Record<string, number> = {};
        for (const s of SECTIONS) {
          const v = c[s.minutes];
          if (typeof v === 'number') out[s.key] = v;
        }
        setDurations(out);
      })
      .catch(() => {});
  }, []);

  // the candidate's finished sections (best score per section)
  useEffect(() => {
    apiGet<{ reports: ReportRow[] }>('/api/exam/reports').then((d) => setReports(d.reports ?? [])).catch(() => {});
  }, []);

  const best = useMemo(() => {
    const m: Record<string, { pct: number | null; sessionId: string; attempts: number }> = {};
    for (const r of reports) {
      if (!r.section) continue;
      const cur = m[r.section];
      const pct = r.percentage;
      if (!cur) m[r.section] = { pct, sessionId: r.sessionId, attempts: 1 };
      else {
        cur.attempts += 1;
        if ((pct ?? -1) > (cur.pct ?? -1)) { cur.pct = pct; cur.sessionId = r.sessionId; }
      }
    }
    return m;
  }, [reports]);

  const doneCount = SECTIONS.filter((x) => best[x.key]).length;
  const scored = SECTIONS.map((x) => best[x.key]?.pct).filter((v): v is number => typeof v === 'number');
  const average = scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null;
  const nextUp = SECTIONS.find((x) => !best[x.key]);
  const visible = SECTIONS.filter((x) => filter === 'all' || (filter === 'done' ? !!best[x.key] : !best[x.key]));

  const [pro, setPro] = useState<ProStatus | null>(null);
  const [upgrade, setUpgrade] = useState<{ open: boolean; reason?: string }>({ open: false });
  const [payEnabled, setPayEnabled] = useState(false);
  const [trial, setTrial] = useState<TrialStatus | null>(null);
  const loadBilling = () => billingApi.me().then((r) => { setPro(r.pro); setTrial(r.trial); }).catch(() => {});
  // free trial: one attempt per section for new accounts, unless they have Pro
  const onTrial = !!trial && !pro?.active;
  const trialUsed = (key: string) => onTrial && trial!.usedSections.includes(key);
  const trialLeft = onTrial ? SECTIONS.filter((x) => !trial!.usedSections.includes(x.key)).length : 0;
  useEffect(() => {
    void loadBilling();
    billingApi.plans().then((r) => setPayEnabled(r.enabled)).catch(() => {});
  }, []);

  const startRound = async (section: Section) => {
    if (trialUsed(section)) { setUpgrade({ open: true, reason: 'Your free trial attempt for this section is used. Upgrade to Hirex Pro to retake it as often as you like.' }); return; }
    setStarting(section);
    setError('');
    try {
      const { sessionId } = await apiPost<{ sessionId: string }>('/api/exam/sessions', { section });
      onSessionReady(sessionId);
    } catch (err) {
      setStarting(null);
      if (err instanceof ApiError && err.status === 402) { setUpgrade({ open: true, reason: err.message }); void loadBilling(); return; }
      setError(err instanceof Error ? err.message : 'Could not start this section.');
    }
  };

  const first = (profile?.displayName || '').trim().split(/\s+/)[0];

  return (
    <div className="hirex-app-shell min-h-screen pb-24">
      <BillingHistory open={billingOpen} onClose={() => setBillingOpen(false)} />
      <AppHeader section="Assessments" user={{ name: profile?.displayName, email: profile?.email }}>
        {pro?.active
          ? <HeaderButton onClick={() => setUpgrade({ open: true })}><span className="text-brand">Pro</span></HeaderButton>
          : payEnabled && <HeaderButton onClick={() => setUpgrade({ open: true })}><span className="text-brand">Go Pro</span></HeaderButton>}
        <HeaderButton onClick={() => setBillingOpen(true)}>Payments</HeaderButton>
        <HeaderButton onClick={onReports}>My reports</HeaderButton>
        {onSkills && <HeaderButton onClick={onSkills}>Skill gaps</HeaderButton>}
        {onSystemCheck && <HeaderButton onClick={onSystemCheck}>System check</HeaderButton>}
        <HeaderButton onClick={() => setPrivacyOpen(true)}>Your data</HeaderButton>
        <HeaderButton onClick={onBack}>Log out</HeaderButton>
      </AppHeader>
      <PrivacyDialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} onDeleted={onBack} />
      <UpgradeDialog open={upgrade.open} reason={upgrade.reason} pro={pro} onClose={() => setUpgrade({ open: false })} onUpgraded={(p) => { setPro(p); void loadBilling(); }} />
      {profile && profile.emailVerified === false && <VerifyEmailBanner email={profile.email} />}

      <main className="mx-auto max-w-[1120px] px-5 pt-16 sm:px-8 lg:pt-24">
        <Reveal>
          <p className="mb-5 inline-flex items-center gap-3 text-[.72rem] font-semibold uppercase tracking-[.28em] text-brand">
            <span className="h-px w-8 bg-brand/60" /> Your assessments
          </p>
          <h1 className="font-display text-[3.2rem] leading-[.98] tracking-tight text-ink sm:text-[5rem]">
            {first ? <>Welcome, <em className="lx-text-gold">{first}.</em></> : <>Choose a <em className="lx-text-gold">section.</em></>}
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-ink/65">
            Six sections, each with its own questions and timer. Begin whichever you like — you can return for the others any time.
          </p>
        </Reveal>

        {error && (
          <div role="alert" className="mt-8 rounded-2xl border border-red-600/25 bg-red-500/10 px-5 py-4 text-sm text-red-800">
            {error}
          </div>
        )}

        {onTrial && (
          <div className="mt-8 flex flex-col gap-4 rounded-2xl border border-brand/25 bg-brand/[.04] px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[.7rem] font-semibold uppercase tracking-[.18em] text-brand">Free trial</p>
              <p className="mt-1 text-[.95rem] text-ink">One attempt at each of the {SECTIONS.length} sections. {trialLeft === 0 ? 'You have used them all.' : `${trialLeft} of ${SECTIONS.length} left.`}</p>
              <p className="mt-0.5 text-[.82rem] text-ink/65">Go Pro to retake any section as often as you like.</p>
            </div>
            <button onClick={() => setUpgrade({ open: true })} className="lx-btn-gold inline-flex h-11 flex-none items-center justify-center gap-2 rounded-full px-6 text-[.85rem]">Go Pro <ArrowRight className="h-4 w-4" /></button>
          </div>
        )}

        <ScheduledExamsStrip onSessionReady={onSessionReady} onOpenReport={onOpenReport} />

        {/* ------------------------------------------------ progress */}
        <Reveal delay={0.1}>
          <div className="hirex-card mt-12 grid items-center gap-8 p-7 sm:grid-cols-[auto_1fr_auto] sm:p-9">
            <div className="relative mx-auto grid place-items-center">
              <Ring value={doneCount / SECTIONS.length} />
              <div className="absolute text-center">
                <p className="font-display text-4xl leading-none text-ink">{doneCount}<span className="text-xl text-ink/55">/{SECTIONS.length}</span></p>
                <p className="mt-1 text-[.6rem] font-semibold uppercase tracking-[.2em] text-ink/55">completed</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4 text-center sm:text-left">
              <div><p className="font-display text-4xl text-ink">{average === null ? '—' : `${average}%`}</p><p className="mt-1 text-[.65rem] font-semibold uppercase tracking-[.18em] text-ink/55">Average score</p></div>
              <div><p className="font-display text-4xl text-ink">{reports.length}</p><p className="mt-1 text-[.65rem] font-semibold uppercase tracking-[.18em] text-ink/55">Attempts</p></div>
              <div><p className="font-display text-4xl text-ink">{SECTIONS.length - doneCount}</p><p className="mt-1 text-[.65rem] font-semibold uppercase tracking-[.18em] text-ink/55">Remaining</p></div>
            </div>
            <div className="text-center sm:text-right">
              {nextUp ? (
                <>
                  <p className="text-[.65rem] font-semibold uppercase tracking-[.18em] text-brand">Next up</p>
                  <p className="mt-1 font-display text-2xl text-ink">{nextUp.title}</p>
                  <button onClick={() => startRound(nextUp.key)} disabled={starting !== null} className="lx-btn-gold mt-4 inline-flex h-11 items-center gap-2 rounded-full px-6 text-[.85rem] disabled:opacity-50">
                    Start now <ArrowRight className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <p className="inline-flex items-center gap-2 text-[.65rem] font-semibold uppercase tracking-[.18em] text-emerald-700"><Sparkles className="h-3.5 w-3.5" /> All done</p>
                  <p className="mt-1 font-display text-2xl text-ink">Every section completed</p>
                  <button onClick={onReports} className="lx-btn-glass mt-4 inline-flex h-11 items-center gap-2 rounded-full px-6 text-[.85rem]">View my reports <FileText className="h-4 w-4" /></button>
                </>
              )}
            </div>
          </div>
        </Reveal>

        {/* ------------------------------------------------ filters */}
        <div className="mt-10 flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter sections">
          {([['all', 'All sections', SECTIONS.length], ['todo', 'To do', SECTIONS.length - doneCount], ['done', 'Completed', doneCount]] as const).map(([k, label, n]) => (
            <button
              key={k}
              role="tab"
              aria-selected={filter === k}
              onClick={() => setFilter(k)}
              className={`relative rounded-full border px-5 py-2 text-[.82rem] transition ${filter === k ? 'border-brand/50 text-white' : 'border-ink/[.12] text-ink/70 hover:text-ink'}`}
            >
              {filter === k && <motion.span layoutId="dash-filter" className="absolute inset-0 -z-0 rounded-full bg-gradient-to-b from-brand-deep to-brand" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
              <span className="relative z-10">{label} <span className="opacity-60">{n}</span></span>
            </button>
          ))}
        </div>

        <motion.div layout className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence mode="popLayout">
          {visible.map((s, i) => {
            const Icon = s.icon;
            const busy = starting === s.key;
            const mins = durations[s.key] ?? s.fallbackMinutes;
            const b = best[s.key];
            const locked = trialUsed(s.key);
            return (
              <motion.div key={s.key} layout initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.4, delay: (i % 3) * 0.06 }}>
                <SpotlightCard className="h-full min-h-[22rem]">
                  <div className="flex h-full flex-col p-7">
                    <div className="flex items-start justify-between">
                      <span className="grid h-11 w-11 place-items-center rounded-full bg-brand text-white">
                        <Icon className="h-5 w-5" />
                      </span>
                      {b ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/25 bg-emerald-600/10 px-3 py-1 text-[.7rem] font-semibold text-emerald-700"><Check className="h-3 w-3" /> {b.pct !== null ? `${b.pct}%` : 'Done'}</span>
                      ) : (
                        <span className="font-display text-5xl leading-none text-ink/20">0{SECTIONS.indexOf(s) + 1}</span>
                      )}
                    </div>

                    <h2 className="mt-7 font-display text-[1.9rem] leading-[1.05] text-ink">{s.title}</h2>
                    <p className="mt-3 text-[.93rem] leading-6 text-ink/70">{s.blurb}</p>

                    {b && b.pct !== null && (
                      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-ink/[.06]"><motion.div className="h-full rounded-full bg-gradient-to-r from-brand to-brand-deep" initial={{ width: 0 }} animate={{ width: `${Math.max(3, b.pct)}%` }} transition={{ duration: 0.9, delay: 0.2 }} /></div>
                    )}
                    <ul className="mt-5 space-y-2 text-[.8rem] text-ink/65">
                      <li className="flex items-center gap-2"><Clock className="h-3.5 w-3.5 text-brand" /> {mins} minutes</li>
                      <li className="flex items-center gap-2"><ShieldCheck className="h-3.5 w-3.5 text-brand" /> {s.note}</li>
                    </ul>

                    <div className="mt-auto pt-7">
                    <button
                      onClick={() => startRound(s.key)}
                      disabled={starting !== null}
                      className={`${locked ? 'border border-brand/40 text-brand hover:bg-brand/10' : 'lx-btn-gold'} group inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-[.9rem] disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      {busy ? 'Starting…' : locked ? 'Retake with Pro' : b ? 'Retake section' : 'Begin section'}
                      {!busy && (locked ? <Lock className="h-4 w-4" /> : b ? <RotateCcw className="h-4 w-4" /> : <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />)}
                    </button>
                    </div>
                  </div>
                </SpotlightCard>
              </motion.div>
            );
          })}
          </AnimatePresence>
        </motion.div>
        {visible.length === 0 && <p className="mt-10 text-center text-ink/55">{filter === 'done' ? 'You have not completed any section yet.' : 'Nothing left to do — great work.'}</p>}

        <p className="mt-10 flex items-center gap-2 text-sm text-ink/55">
          <ShieldCheck className="h-4 w-4 text-brand/70" />
          You will be asked to allow camera and screen sharing when a proctored section begins.
        </p>
      </main>
    </div>
  );
};

export default CompanySelect;
