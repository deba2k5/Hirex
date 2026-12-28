# Code checks

The **Code checks** tab in the recruiter portal shows coding answers that share most of their structure with another student's. A recruiter compares each pair side by side and decides. Hirex never flags a student automatically.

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

## API

All routes need a recruiter token and only cover the recruiter's own institution.

- `GET /api/admin/code-checks/questions?branch=` lists coding questions with submissions.
- `GET /api/admin/code-checks/questions/:id?branch=` lists the pairs that score 40% or more (up to 200).
- `GET /api/admin/code-checks/questions/:id/pair?a=&b=` returns both programs and the lines that match.
- `POST /api/admin/code-checks/questions/:id/pair/decision` with `{ a, b, decision: "confirmed" | "cleared", note, score }`.
