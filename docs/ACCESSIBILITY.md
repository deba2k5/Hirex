# Accessibility and accommodations

## Accommodations

A recruiter can give one candidate an accommodation for one scheduled exam, from the exam's results list
(**Adjust**). It can include:

- **Extra time** and **break time**, in minutes. Both are added to that candidate's own end time. Break time
  is an allowance the candidate may use; the timer does not pause.
- **Approved assistive technology.** For that candidate, `TAB_HIDDEN` and `LOOKING_AWAY` events are written to
  `assistiveEvents` instead of being proctoring flags. They do not count toward automatic submission. Other
  checks, such as a second face or an identity mismatch, still apply.
- **A note** for the candidate.

How it behaves:

- **Shown before the start:** the candidate sees the accommodation and their own end time on the exam card.
- **Affects only that attempt:** an accommodation changes only that candidate's attempt. An exam with no
  accommodations behaves exactly as before.
- **Answer keys stay closed longer:** keys and per-question reviews open only after the latest accommodated
  end time, so nobody can pass the key to someone still writing.
- **Changes during an attempt:** setting or removing an accommodation updates an attempt already under way,
  unless it has been submitted.
- **Audited:** every change is recorded (`accommodation.set` and `accommodation.remove`, with the
  before/after values).

## Accessible candidate exam screens

What the candidate flow provides:

- A visible focus ring on every focusable element (`:focus-visible` in `src/index.css`).
- Keyboard-operable controls throughout. Questions, options, the navigator and submit are native buttons,
  radios and textareas.
- The question navigator is a labelled landmark. Each button says its number and whether it is answered, and
  the current question has `aria-current`.
- Answer fields and option groups are labelled by their question text.
- The timer has `role="timer"`, and the 5-minute and 1-minute warnings are announced. The autosave status is a
  polite live region.
- Notices, accommodation details and review status are plain text, not just colour.
- Secondary text in these screens is at least `text-white/55` on the dark background (about 5:1 contrast).

## Checks

### Automated (run in CI)

- `server/test/api.privacy-accommodations.test.js`:
  - an accommodation changes only the intended candidate's attempt and is shown before the start
  - default behaviour is unchanged without an accommodation
  - assistive-technology exemption
  - answer keys stay closed until the accommodated end time
  - audit events are written
- The frontend suite (`npm run test:web`, added in #44) queries these screens by role and accessible name, so a
  lost label fails a test. Adding `jest-axe` checks to the same suite is the planned next step.

### Manual (before each release that changes candidate screens)

Use Chrome or Edge with NVDA on Windows, or VoiceOver on macOS:

- [ ] Keyboard only: reach the exam card, start, answer every question type, move with the navigator, and
      submit. There are no traps, and focus is always visible.
- [ ] The screen reader reads each question before its answer field or options, and the navigator states
      answered/unanswered.
- [ ] The 5-minute and 1-minute warnings are spoken. Autosave status is announced without interrupting.
- [ ] The consent notices, the accommodation box and the review request form read in order, with working
      buttons.
- [ ] 200% browser zoom: nothing is cut off or overlaps.
- [ ] With an approved assistive-technology accommodation, switching to the assistive app does not add
      proctoring flags or end the exam.

Record the date, browser, screen reader and result of each manual pass in the release notes.
