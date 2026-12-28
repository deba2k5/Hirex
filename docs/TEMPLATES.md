# Assessment templates and the question bank

Recruiters can reuse an exam's questions, timing and scoring without retyping them. Scheduled exams stay
reproducible: they never change because a template or question changed later.

## Templates

- **Create:** from any exam (**Save as template** on the exam page, or `POST /api/admin/templates` with
  `fromExamId`), or with inline `questions`. A template holds a name, description, duration, late-entry
  window, shuffle, notes, time zone, and an ordered list of question keys.
- **Edit:** rename, change settings, or reorder, remove or add questions (`PATCH /api/admin/templates/:id`).
  Every change raises the template's `version`. Edits are made against the version you loaded, so a
  concurrent change gets `409` instead of being overwritten.
- **Clone:** makes an independent template with its **own copies** of the questions (`POST …/:id/clone`).
  Editing either one never changes the other.
- **Archive and restore:** archived templates are hidden from the list and cannot be scheduled until restored.
- **Preview** (`GET …/:id`), before anything is scheduled:
  - duration and minutes per question;
  - question counts by type;
  - questions and marks per section (sections act as the exam's rounds);
  - total marks;
  - warnings, such as multiple-choice questions without a key or archived questions.
- **Use:** `POST …/:id/schedule` with a title, start time and time zone creates a **draft** exam. The recruiter
  reviews it, chooses candidates and publishes as usual.

## Versioned question bank

Each bank question has a stable `key` and numbered versions. `PUT /api/admin/templates/questions/:key` saves
an edit as a **new version**: the old versions stay, and `GET …/questions/:key/versions` lists them. A
template always uses the latest version of each key the next time it is scheduled.

## Snapshots: why scheduled exams never change

Scheduling copies the latest version of every question, in order, with its key and points, into the exam's
own paper (`questionBank` rows with the exam's `paperId`). This is the same storage an uploaded paper uses.
The exam also records `fromTemplate: { id, version, questions: [{ key, version }] }`, so it is clear exactly
what it was built from. Editing the template, a bank question or a clone afterwards changes none of this.

## Scope

Templates and bank questions belong to the recruiter's organization (the platform admin has its own). Another
organization's template, question key or source exam is a `404`.
