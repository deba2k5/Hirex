import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import {
  ArrowRight, AudioLines, BarChart3, Bell, Brain, CalendarClock, Camera, Check, ChevronDown, Code2, FileText, Languages, Layers, LayoutTemplate,
  Menu, Mic, MoreVertical, Move, Play, Redo2, ScanFace, Search, ShieldCheck, Sigma, TerminalSquare, Undo2, Users, X,
} from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import { BRAND } from '../brand';
import HillsCanvas from './HillsCanvas';
import { MEADOW } from './assets';
import { useDragPoints, useSeen } from './hooks';
import './meadow.css';

interface Props {
  onCandidate: () => void;
  onRecruiter: () => void;
}

const LINKS = [
  ['Sections', '#sections'],
  ['AI interview', '#interview'],
  ['Integrity', '#integrity'],
  ['Recruiters', '#recruiters'],
  ['FAQ', '#faq'],
] as const;

const SECTIONS = [
  { icon: Sigma, name: 'Hard Aptitude', time: '45 min', what: 'Quantitative reasoning, logic and data interpretation under time pressure.' },
  { icon: Languages, name: 'English Communication', time: '45 min', what: 'Listening, reading, grammar and two recorded speaking answers.' },
  { icon: Brain, name: 'AI Literacy & Tech', time: '60 min', what: 'How candidates reason about RAG, evaluation, prompts and core CS.' },
  { icon: Code2, name: 'Coding I · DSA', time: '75 min', what: 'Two algorithmic problems, run against public and hidden test cases.' },
  { icon: TerminalSquare, name: 'Coding II · AI-assisted', time: '60 min', what: 'Debugging and design with a metered AI helper, judged on what they ship.' },
  { icon: AudioLines, name: 'Voice Interview', time: '30 min', what: 'Questions written from the CV, answered aloud, transcribed and graded.' },
];

const EVENTS = [
  { t: '00:00', title: 'Camera and screen share on', body: 'The section unlocks only when both streams are live.', tone: 'ok' },
  { t: '11:47', title: 'Looked away for 3 seconds', body: 'Repeated before it counts, so a glance is not a violation.', tone: 'warning' },
  { t: '19:05', title: 'Second face in frame', body: 'Logged with a snapshot as evidence for the reviewer.', tone: 'critical' },
  { t: '24:30', title: 'Tab hidden', body: 'Focus changes are time-stamped against the question on screen.', tone: 'warning' },
  { t: '45:00', title: 'Submitted, report ready', body: 'Scored on the server; every deduction links to its event.', tone: 'ok' },
];

const FAQ = [
  ['How does proctoring work?', 'Each section asks for the camera and a shared screen before it starts. Face presence, extra faces and looking away are checked on the candidate’s device every second; tab changes and a stopped screen share are recorded too. Each event is time-stamped, and serious ones carry a snapshot for the reviewer.'],
  ['How are answers scored?', 'On the server, never in the browser. Multiple-choice answers are checked against keys the browser never receives; code runs against public and hidden tests; spoken interview answers are transcribed and graded against the key points of a strong answer, with a line of feedback.'],
  ['What does the AI do with my CV?', 'A 120B open-weight model (gpt-oss-120b, served by Groq) reads the text of your CV, builds a short profile of skills, projects and experience, and writes the interview questions from it. The CV is treated as data: instructions inside it are ignored. Skip it and you get general questions instead.'],
  ['What do candidates need?', 'A recent Chrome or Edge, a camera and microphone, a stable connection, and permission to share the entire screen during each section.'],
  ['Who can see a report?', 'The candidate sees their own reports. The hiring team sees every candidate in the recruiter portal, including the evidence behind each proctoring flag.'],
];

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

function Mark() {
  return (
    <span className="mw-brand">
      <span className="mw-mark" aria-hidden="true"><i /></span>
      {BRAND.name}
    </span>
  );
}

function Tag({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <p className="mw-tag"><i aria-hidden="true">{icon}</i>{children}</p>;
}

/* ------------------------------------------------------------------ hero dashboard (illustration) */

function Dashboard() {
  const { box, points, held, bind } = useDragPoints([{ x: 7, y: 27 }, { x: 31, y: 30 }, { x: 56, y: 27 }]);
  const [zoom, setZoom] = useState(100);
  const [live, setLive] = useState(false);
  const wire = (a: number, b: number) => {
    const p = points[a], q = points[b];
    const x1 = p.x + 17, y1 = p.y + 9, x2 = q.x, y2 = q.y + 7, m = (x1 + x2) / 2;
    return `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`;
  };
  const nav = [[Users, 'Candidates'], [CalendarClock, 'Scheduled exams'], [BarChart3, 'Analytics'], [LayoutTemplate, 'Templates'], [ShieldCheck, 'Audit log']] as const;
  const nodes = [
    [ScanFace, 'Face check', 'Match the registered face'],
    [Check, 'Approval', 'Recruiter lets them in'],
    [FileText, 'Paper opens', 'Timer and proctoring start'],
  ] as const;
  return (
    <div className="mw-dash">
      <div className="mw-side">
        <b>{BRAND.name}</b>
        <span className="mw-search"><Search />Search…</span>
        <small>WORKSPACE</small>
        {nav.map(([Icon, label], i) => <span key={label} className={cx('mw-item', i === 1 && 'on')}><Icon />{label}</span>)}
      </div>
      <div className="mw-main">
        <div className="mw-top">
          Recruiter <span>/</span> Scheduled exams <span>/</span> <b>Campus round</b>
          <i className="mw-ib"><Bell /></i>
          <i className="mw-av">HR</i>
        </div>
        <div className="mw-work">
          <div className="mw-bar">
            Campus aptitude round <em>{live ? 'SCHEDULED' : 'DRAFT'}</em>
            <span className="mw-saved"><Check />Saved just now</span>
            <span className="mw-pill">Save draft</span>
            <span className={cx('mw-pill k', live && 'done')} onClick={() => setLive(!live)}>{live ? 'Published' : 'Publish'}</span>
          </div>
          <div className="mw-tool l"><Undo2 /><Redo2 /></div>
          <span className="mw-hint"><Move />Drag the steps</span>
          <div className="mw-tool r">
            <span onClick={() => setZoom(Math.max(70, zoom - 10))}>−</span>{zoom}%<span onClick={() => setZoom(Math.min(120, zoom + 10))}>+</span>
          </div>
          <div className="mw-panel">
            <p><i><ScanFace /></i>Face check</p>
            <span>Before the paper opens</span>
            <b>Next step</b>
            <span>Recruiter approval<ChevronDown /></span>
          </div>
          <div className="mw-stage" ref={box} style={{ transform: `scale(${zoom / 100})` }}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d={wire(0, 1)} /><path d={wire(1, 2)} /></svg>
            {nodes.map(([Icon, title, body], i) => (
              <div key={title} className={cx('mw-node', held === i && 'held')} style={{ left: `${points[i].x}%`, top: `${points[i].y}%` }} {...bind(i)}>
                <p><i><Icon /></i>{title}<MoreVertical /></p>
                {body}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Hero({ onCandidate, onRecruiter, still }: Props & { still: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || still) return;
    let queued = 0;
    const onScroll = () => {
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(() => el.style.setProperty('--sy', String(Math.min(window.scrollY, el.offsetHeight))));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { cancelAnimationFrame(queued); window.removeEventListener('scroll', onScroll); };
  }, [still]);

  const tilt = (e: PointerEvent<HTMLElement>) => {
    if (still || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 5}deg`);
    e.currentTarget.style.setProperty('--rx', `${(0.5 - (e.clientY - r.top) / r.height) * 4}deg`);
  };

  return (
    <header className="mw-hero" id="top" ref={ref} onPointerMove={tilt}>
      <nav className="mw-nav" aria-label="Main">
        <a href="#top" aria-label="Hirex home"><Mark /></a>
        <ul className={cx(open && 'open')} id="mw-menu">
          {LINKS.map(([label, href]) => <li key={href}><a href={href} onClick={() => setOpen(false)}>{label}</a></li>)}
          <li className="mw-only-sm"><button type="button" onClick={onRecruiter}>Recruiter login</button></li>
        </ul>
        <div className="mw-nav-r">
          <button type="button" className="mw-btn o" onClick={onRecruiter}>Recruiter login</button>
          <button type="button" className="mw-btn w" onClick={onCandidate}>Take an assessment</button>
          <button type="button" className="mw-burger" aria-expanded={open} aria-controls="mw-menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </nav>

      <div className="mw-copy">
        <a className="mw-badge" href={BRAND.repo} target="_blank" rel="noreferrer"><i aria-hidden="true"><Layers /></i>Open source on GitHub</a>
        <h1><span>Hire on evidence,</span> <span>not instinct</span></h1>
        <p>Aptitude, communication, coding and a CV-driven voice interview in one proctored sitting.</p>
        <div className="mw-acts">
          <button type="button" className="mw-btn k" onClick={onCandidate}>Take an assessment</button>
          <a href="#sections" className="mw-tour"><Play aria-hidden="true" />See how it works</a>
        </div>
      </div>

      <div className="mw-dash-wrap" aria-hidden="true"><Dashboard /></div>
      <HillsCanvas still={still} />

      <div className="mw-strip" aria-hidden="true">
        <div>
          {[0, 1].map((k) => (
            <ul key={k}>{SECTIONS.map(({ icon: Icon, name }) => <li key={name}><Icon />{name}</li>)}</ul>
          ))}
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ feature cards */

function Card({ id, className, art, title, text, children }: { id: string; className?: string; art: string; title: string; text: string; children: ReactNode }) {
  const { ref, seen } = useSeen<HTMLElement>();
  return (
    <article id={id} ref={ref} className={cx('mw-card', className, seen && 'seen')}>
      <div className="mw-grass" style={{ backgroundImage: seen ? `url(${art})` : undefined }} />
      {children}
      <div className="mw-card-copy"><h3>{title}</h3><p>{text}</p></div>
    </article>
  );
}

function Orbs() {
  const { box, points: [a, b], held, bind } = useDragPoints([{ x: 40, y: 20 }, { x: 59, y: 36 }], true);
  return (
    <div className="mw-orbs" ref={box} aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={cx(held === null && 'rest')}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} /></svg>
      <span className={cx('a', held === 0 && 'held')} style={{ left: `${a.x}%`, top: `${a.y}%` }} {...bind(0)}><FileText /></span>
      <span className={cx('b', held === 1 && 'held')} style={{ left: `${b.x}%`, top: `${b.y}%` }} {...bind(1)}><Mic /></span>
    </div>
  );
}

function Flow({ still }: { still: boolean }) {
  const [hot, setHot] = useState(0);
  useEffect(() => {
    if (still) return;
    const t = window.setInterval(() => setHot((h) => (h + 1) % 3), 1800);
    return () => window.clearInterval(t);
  }, [still]);
  const steps = [
    [Camera, 'Setup', 'Camera and screen shared'],
    [ScanFace, 'Watch', 'One face, facing the screen'],
    [ShieldCheck, 'Record', 'Time-stamped for review'],
  ] as const;
  return (
    <div className="mw-flow" aria-hidden="true">
      {steps.map(([Icon, title, body], i) => (
        <div key={title} className="mw-step-wrap">
          {i > 0 && <i className={cx('mw-link', hot === i && !still && 'go')} />}
          <div className={cx('mw-step', hot === i && 'hot')}>
            <p><i><Icon /></i>{title}<MoreVertical /></p>
            {body}
            {i === 2 && <span>{['face', 'gaze', 'tab', 'screen'].map((c) => <u key={c}>{c}</u>)}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

const score = (t: number) => 58 + 30 * t ** 1.5;
const height = (t: number) => 74 - (score(t) - 58) * 1.1;
const CURVE = Array.from({ length: 41 }, (_, i) => `${i ? 'L' : 'M'}${i * 2.5} ${height(i / 40).toFixed(2)}`).join('');

function Chart() {
  const [t, setT] = useState(0.6);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setT(Math.min(0.96, Math.max(0.04, (e.clientX - r.left) / r.width)));
  };
  const at = { left: `${t * 100}%`, top: `${height(t)}%` } as CSSProperties;
  return (
    <div className="mw-chart" onPointerMove={move} aria-hidden="true">
      <h4>Score by section</h4>
      <small>Sample data</small>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d={CURVE} /><line x1={t * 100} x2={t * 100} y1={height(t)} y2={100} /></svg>
      <i style={at} />
      <span style={at} className={cx(t < 0.35 && 'flip')}>{SECTIONS[Math.min(5, Math.floor(t * 6))].name} · {Math.round(score(t))}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ page */

/** The public Hirex landing page: blue sky, grass hills, serif headlines. */
export default function MeadowLanding({ onCandidate, onRecruiter }: Props) {
  const foot = useSeen<HTMLElement>('800px 0px');
  const still = Boolean(useReducedMotion());
  const [faq, setFaq] = useState<number | null>(0);
  return (
    <div className="mw">
      <a href="#main" className="mw-skip">Skip to content</a>
      <Hero onCandidate={onCandidate} onRecruiter={onRecruiter} still={still} />

      <main id="main">
        <section className="mw-sec" id="features">
          <Tag icon={<Layers />}>What it does</Tag>
          <div className="mw-head">
            <h2>Every score traces<br />back to an answer</h2>
            <p>Hirex runs the test, watches the room and writes the report, so your team can check the evidence.</p>
          </div>
          <div className="mw-grid">
            <Card id="interview" art={MEADOW.cardHills} title="Voice interview" text="Questions written from the candidate’s CV, answered aloud and graded with feedback."><Orbs /></Card>
            <Card id="integrity" className="b" art={MEADOW.cardHills} title="Live proctoring" text="Each signal has a threshold and is confirmed before it counts. Serious events carry a snapshot for the reviewer."><Flow still={still} /></Card>
            <Card id="recruiters" className="full" art={MEADOW.cardReeds} title="Evidence reports" text="Compare section scores, open any report and see what is behind each flag."><Chart /></Card>
          </div>
        </section>

        <section className="mw-sec" id="sections">
          <Tag icon={<FileText />}>The sitting</Tag>
          <div className="mw-head">
            <h2>Six sections,<br />one sitting</h2>
            <p>Each has its own questions and timer. Candidates take them in any order, and recruiters see them all in one report.</p>
          </div>
          <ol className="mw-list">
            {SECTIONS.map(({ icon: Icon, name, time, what }) => (
              <li key={name}><p><i aria-hidden="true"><Icon /></i><span>{time}</span></p><h3>{name}</h3>{what}</li>
            ))}
          </ol>
        </section>

        <section className="mw-sec mw-split" id="timeline">
          <div>
            <Tag icon={<ShieldCheck />}>Integrity</Tag>
            <h2>A timeline both<br />sides can read</h2>
            <p>Proctoring follows written rules. This is what one example sitting looks like to a reviewer.</p>
            <button type="button" className="mw-btn k" onClick={onRecruiter}>Open the recruiter portal</button>
          </div>
          <ol className="mw-events">
            {EVENTS.map((e) => (
              <li key={e.t}><time>{e.t}</time><div><h3>{e.title}</h3>{e.body}</div><em className={e.tone}>{e.tone}</em></li>
            ))}
          </ol>
        </section>

        <section className="mw-sec mw-split" id="faq">
          <div>
            <Tag icon={<Search />}>Questions</Tag>
            <h2>Straight<br />answers</h2>
          </div>
          <ul className="mw-faq">
            {FAQ.map(([q, a], i) => (
              <li key={q}>
                <h3><button type="button" aria-expanded={faq === i} aria-controls={`mw-a${i}`} onClick={() => setFaq(faq === i ? null : i)}>{q}<ChevronDown aria-hidden="true" /></button></h3>
                <p id={`mw-a${i}`} hidden={faq !== i}>{a}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      {/* the footer art is about 6 MB: fetch it only as the footer comes near */}
      <footer ref={foot.ref} className="mw-foot" style={foot.seen ? ({ '--art': `url(${MEADOW.cardReeds})` } as CSSProperties) : undefined}>
        <div className="mw-final">
          <h2>Start with evidence</h2>
          <p>Create a candidate account and try a section, or sign in as a recruiter.</p>
          <div className="mw-acts">
            <button type="button" className="mw-btn w" onClick={onCandidate}>Take an assessment</button>
            <button type="button" className="mw-tour" onClick={onRecruiter}>Recruiter login<ArrowRight aria-hidden="true" /></button>
          </div>
        </div>
        <div className="mw-foot-row">
          <Mark />
          <ul>
            {LINKS.map(([label, href]) => <li key={href}><a href={href}>{label}</a></li>)}
            <li><a href={BRAND.repo} target="_blank" rel="noreferrer">GitHub</a></li>
          </ul>
          <span>© {new Date().getFullYear()} {BRAND.name}</span>
        </div>
      </footer>
    </div>
  );
}
