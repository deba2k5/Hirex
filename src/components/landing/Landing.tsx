import { SignalHero, SignalNav } from './signal/Hero';
import { CvToInterview, Faq, Finale, IntegrityTimeline, Numbers, Process, RecruiterPreview, SectionsRail, SignalFooter, SignalMarquee } from './signal/Story';

interface Props {
  onCandidate: () => void;
  onRecruiter: () => void;
}

/** The public Hirex landing page ("Signal" design). */
export default function Landing({ onCandidate, onRecruiter }: Props) {
  return (
    <div className="hirex-home lx-grain min-h-screen overflow-x-clip bg-ink-950 font-sans text-ivory">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-volt focus:px-4 focus:py-2 focus:text-ink-950">
        Skip to content
      </a>
      <SignalNav onCandidate={onCandidate} onRecruiter={onRecruiter} />
      <main id="main">
        <SignalHero onCandidate={onCandidate} onRecruiter={onRecruiter} />
        <SignalMarquee />
        <Numbers />
        <SectionsRail />
        <CvToInterview />
        <IntegrityTimeline />
        <RecruiterPreview onRecruiter={onRecruiter} />
        <Process />
        <Faq />
        <Finale onCandidate={onCandidate} onRecruiter={onRecruiter} />
      </main>
      <SignalFooter onCandidate={onCandidate} onRecruiter={onRecruiter} />
    </div>
  );
}
