# Code checks

The **Code checks** tab in the recruiter portal shows coding answers that share most of their structure with another student's, and replays how any answer was written. A recruiter compares each pair side by side and decides. Hirex never flags a student automatically.

## What is compared

- For each coding question (Coding I and II), the **latest** submission of every student in your institution. Choose a department to compare only those students.
- Only pairs in the **same language**, from **different students**.
- Programs too short to judge (fewer than 12 fingerprints) are skipped and counted separately.

## How the score works

1. Each program is turned into tokens. Comments, whitespace and layout are dropped. Names become `V`, strings become `S` and numbers become `N`. Renaming variables or rewriting comments therefore does not hide a copy.
2. Runs of 6 tokens are hashed, and winnowing (window 4) keeps a small set of fingerprints, each with the lines it came from.
3. Fingerprints that come from the question's starter code are ignored. In a batch of 6 or more, fingerprints found in more than half of the submissions are also ignored, because they are usually the standard way to read input or print output.
4. For a pair, `aPct` is the share of A's fingerprints also found in B, and `bPct` is the same for B. The score is the larger of the two, so copying part of a longer program still shows.

| Score | Shown as |
|---|---|
| 40–54% | Low (listed only) |
| 55–74% | Medium |
| 75% and up | High |

A high score on a short, standard problem can be innocent. The score tells you where to look, not who copied.

## Decisions

- **Confirm match** adds a high-severity `CODE_SIMILARITY` integrity flag to both attempts. Each candidate sees it in their report and can explain it, like any other flag. Confirming again does not add more flags.
- **Clear match** needs a note. It dismisses the flags this pair added, and the note is kept with them.
- Every decision is written to the audit log (`code.similarity_confirmed` or `code.similarity_cleared`).

## Code replay

While a coding attempt is open, the editor records every change and sends it every 10 seconds, before each
submission, and when the page closes. Each change is stored as `[ms, from, to, text, kind]`. The kind is
typed, pasted, dropped in, deleted, undo/redo, or set by the app (a reset, a language switch, or text restored
after a reload). A set replaces the whole document. Chunks are capped (2,000 edits and 200,000 characters each,
400 per question and language), and a retried chunk is stored once. Nothing is accepted after the attempt closes.

In **Code checks**, open a question and choose **All submissions**. Each student's latest submission is listed
with time spent writing (pauses over 30 seconds are left out), characters typed and pasted, and pastes of 40
or more characters. The list is sorted by how much was pasted. **Replay** (also on each side of a compared pair)
plays the edits back at 1×, 4× or 16× speed, with long pauses shortened. Pastes are marked on the timeline and
listed so you can jump to them. The replay stops at the moment the code was submitted. If it does not end with the
submitted code (for example, edits made while offline were never sent), it says so.

A paste is not proof of anything. Candidates move their own code around, and the starter template counts too.
Replay is evidence for a recruiter's decision. It never flags anyone.

## API

All routes need a recruiter token and only cover the recruiter's own institution.

- `GET /api/admin/code-checks/questions?branch=` lists coding questions with submissions.
- `GET /api/admin/code-checks/questions/:id?branch=` lists the pairs that score 40% or more (up to 200).
- `GET /api/admin/code-checks/questions/:id/pair?a=&b=` returns both programs and the lines that match.
- `POST /api/admin/code-checks/questions/:id/pair/decision` with `{ a, b, decision: "confirmed" | "cleared", note, score }`.
- `GET /api/admin/code-checks/questions/:id/submissions?branch=` lists every latest submission with its recording totals.
- `GET /api/admin/code-checks/questions/:id/replay?submission=` returns the edits behind one submission and a summary.
- `POST /api/code/replay` (candidate, own open attempt only) stores one chunk: `{ sessionId, questionId, language, start, seq, events }`.
