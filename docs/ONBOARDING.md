# First run, setup checks and the demo workspace

## Setup checklist (platform admin)

The **Institutions** tab of the platform admin's console starts with a checklist from `GET /api/admin/setup`.
It reports whether each item is configured, and **never shows a value**:

| Item | Required | Configured when |
|---|---|---|
| Database | yes | MongoDB answers a ping |
| Session signing secret | yes | `JWT_SECRET` has 32+ characters and is not the example value |
| Platform admin credentials | yes | `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of 10+ characters |
| Assessment content | yes | `npm run seed` has run (the general company and question pools exist) |
| Public app address | yes | `APP_URL` is an `https://` address (email links use it) |
| Email, AI, payments, payment webhook, own Judge0, first institution | no | the matching settings exist |

## Demo workspace

**Open the demo workspace** is available from the checklist, and from the *Scheduled exams* tab whenever an
institution has no exams yet. It signs the recruiter into a separate, disposable workspace containing:

- a demo organization named "Demo College (sample data)";
- eight clearly fake candidates with `@demo.hirex.invalid` addresses;
- a finished sample exam with six submitted attempts, a range of scores and one integrity flag;
- an upcoming sample exam.

So a new recruiter can open a full results view and reports without uploading any real candidate data. A
banner shows the whole time, with **Reset demo** and **Leave demo**.

Each institution (and the platform admin) gets its own demo workspace. The data is kept apart from real data
in these ways:

- **Separate:** everything sits in its own demo organization, and every record is marked `demo: true`. An
  institution's real views are scoped to its own organization, so they never include demo data.
- **Kept out of platform views:** the platform admin's candidate overview, exam list and counts leave demo
  data out (`studentScope` / `examScope`).
- **Never emailed:** addresses ending in `.invalid` are dropped before any exam email is queued. Demo exams
  have announcements and reminders turned off.
- **Safe to reset:** **Reset demo** deletes only the demo organization and its records, including anything a
  visitor created inside it, then builds a fresh one. Every delete is pinned to that demo organization. Real
  organizations, candidates and exams are never matched.
- **Short sessions:** demo sessions last 8 hours. Leaving the demo restores the session the recruiter came
  from.

## First exam walkthrough

An institution with no exams sees a five-step guide in *Scheduled exams*: upload a paper, review the
questions, schedule and choose candidates, publish, and watch the results. The demo button sits next to it.
