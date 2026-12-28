# Scheduled exams and the mail agent

Admins turn a question paper into a timed, proctored exam for chosen registered candidates. The
mail agent emails the schedule and a reminder before the start.

## Admin flow (Recruiter console → Scheduled exams)

1. **Question paper**: upload a PDF, DOCX or TXT (text-based; scanned PDFs need OCR first) or paste the text.
   Groq reads it: questions, options, marks, the answer key (even when it is printed at the end) and the
   paper's title and time limit. Answers missing from the paper are worked out by the AI and flagged
   "AI answer" for checking. Without Groq, or if it fails, a rule-based reader handles the common
   `1. … / a) … / Answer: b` layouts.
2. **Review questions**: edit any text, switch types (multiple choice, short answer, written answer),
   set marks, click an option letter to mark the correct answer, reorder, add or delete.
3. **Schedule**: title, exam type, start date and time (the admin's own time zone), duration, an optional
   late-entry cutoff, shuffled order per candidate, and instructions.
4. **Candidates & mail**: all registered candidates, or chosen ones. The schedule email goes out on
   publish. The automatic reminder is sent 30 minutes before by default (configurable), either to the assigned
   candidates, to everyone registered, or to a chosen list with extra addresses.
5. **Publish** (or save a draft). The exam appears only in the assigned candidates' portals.

The exam page shows a live timeline (reminder → start → end), the roster with each candidate's status, score and
integrity flags, every report, the questions with the key, the mail log, and a results CSV (see
[Results export](#results-export)). Before anyone
starts, the time, questions and candidates can still change; a new time re-emails everyone and restarts the
reminder. A published exam can be unpublished (before anyone starts), cancelled (candidates get a
cancellation email), or deleted (only if nobody has attempted it).

## Candidate flow

The candidate home shows "Your exams" with a live countdown, corrected for the browser's clock drift against
the server. The Start button appears at the start time and stays until the end (or the late-entry cutoff).
The exam runs in the normal proctored runner (camera, screen share, violation log), with:

- one attempt per candidate; a double click cannot open two
- answers autosaved a few seconds after typing; leaving and rejoining restores them
- one shared end time: a late joiner gets the remaining time, and the timer submits at the bell
- multiple-choice questions marked instantly; short and written answers marked by the AI against the key
  when the candidate submits (text similarity if the AI is unavailable)
- attempts still open after the end (closed tab, lost power) are closed and marked automatically
- the question-by-question review and answer key unlock only when the window closes for everyone, so an
  early finisher cannot pass the key on

Each upcoming exam has an **Add to calendar** button. It downloads an `.ics` event built at that moment, so a
download after a reschedule carries the new time, and a download after a cancellation marks the event
cancelled. See [Calendar events](#calendar-events).

## Results export

`GET /api/admin/exams/:id/results.csv` is built on the server. The exam is looked up within the recruiter's
organization, so an exam id from another institution returns 404. The export:

- uses the portal's filters: `?q=` searches name, email, department and enrollment number, and `?status=`
  takes a comma-separated list of roster statuses (`not_started`, `in_progress`, `submitted`, `auto_submitted`, ...)
- has one row per assigned candidate: name, email, department, enrollment number, attempt status, score, max
  score, percent, integrity score, integrity flag count, start and submit times, and the export time (all UTC)
- never includes answers, answer keys, recordings, snapshots or face data
- neutralises spreadsheet formulas: a cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a
  leading `'`
- holds at most **20,000 rows**; a larger selection returns `413 too_many_rows`, so narrow it with a filter
- starts with a UTF-8 byte-order mark, so Excel reads accented names correctly

## Calendar events

Events use one UID per exam (`exam-<id>@hirex`) and write their times in UTC, so they land at the right moment
in any time zone and across daylight-saving changes. `SEQUENCE` rises with each reschedule and once more on
cancellation, so a calendar app updates the event it already has instead of adding a copy. The schedule,
reschedule and cancellation emails attach the same event. The only link inside is the plain portal URL: no
token or other credential.

## Mail agent

| Email | When | To |
|---|---|---|
| Exam scheduled (+ calendar invite `.ics`, Google Calendar link) | on publish | assigned candidates |
| Rescheduled | start or duration changed after publish | assigned candidates |
| Reminder | `minutesBefore` (default 30) before the start | assigned / everyone / chosen list |
| Cancelled (+ `.ics` marking the event cancelled) | exam cancelled | assigned candidates |
| Manual | "Email now" on the exam page | assigned / everyone / chosen list |

Every email is a row in `mailOutbox` with a unique dedupe key (exam, kind, schedule version, address), so a
candidate never gets the same message twice even with several API replicas. Sends run in parallel
(`MAIL_CONCURRENCY`, default 5) and failures retry with exponential back-off (up to 4 attempts). The
Mail agent tab shows delivery counts, upcoming reminders, the log, a test-send box and "Retry failed".

### Configure delivery

Without configuration, emails are logged as "logged only" and nothing is sent. Set one of:

```env
# Gmail: 2-step verification on, then an app password from myaccount.google.com/apppasswords (≈500/day)
MAIL_FROM="Hirex Exams <your.address@gmail.com>"
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=your.address@gmail.com
SMTP_PASS=<app password>

# or Resend (verified domain; better for thousands of candidates)
MAIL_FROM="Hirex Exams <exams@your-domain.com>"
RESEND_API_KEY=<key>
```

Any SMTP provider works (Brevo, Amazon SES, Mailgun, Postmark). `APP_URL` sets the portal link in the emails;
it defaults to the address the exam was created from.

### The clock

Reminders and the closing of overdue attempts are driven by `runDueJobs()` (`server/lib/scheduler.js`),
from three places:

- **Docker / self-hosted**: every API replica ticks every 30 s; a lease in `schedulerLocks` lets one work at a
  time. Reminders are on the minute.
- **Traffic**: candidate heartbeats (every 25 s while anyone is online), portal loads and the admin console
  each trigger a tick (at most one every ~30 s overall), so reminders are on time whenever people are online.
- **Vercel**: the private scheduled function `api/scheduler.js` (`schedules.mail-agent` in `vercel.json`) runs
  every 15 minutes. On the Hobby plan Vercel adds up to 15 minutes of jitter, so this run sends any reminder due
  before the next run could arrive (up to `SCHEDULE_LOOKAHEAD_MIN`, default 14, minutes early) and waits for the
  exact minute when a reminder is due within the next 4 minutes. On Pro, change the schedule to `* * * * *` and set
  `SCHEDULE_LOOKAHEAD_MIN=0` for exact timing.

`POST /api/admin/mail/run` (the "Run now" button) runs a tick on demand.

## API

| Method | Path | Who |
|---|---|---|
| POST | `/api/admin/exams/parse` | recruiter: `{fileName, fileBase64, contentType}` or `{text}` → parsed questions (not stored) |
| GET/POST | `/api/admin/exams` | recruiter: list / create (`publish: true` to publish at once) |
| GET/PUT/DELETE | `/api/admin/exams/:id` | recruiter |
| POST | `/api/admin/exams/:id/{publish,unpublish,cancel,send}` | recruiter |
| GET | `/api/admin/exams/:id/results.csv` | recruiter: results CSV (`?q=`, `?status=`), 20,000 rows at most |
| GET | `/api/admin/mail/status` · POST `/test` `/run` `/retry` | recruiter |
| GET | `/api/scheduled/mine` | candidate: assigned exams, phase, own attempt |
| POST | `/api/scheduled/:id/start` | candidate: start or rejoin (only inside the window) |
| GET | `/api/scheduled/:id/calendar.ics` | candidate: calendar event for an assigned exam (latest time, or cancelled) |
| GET | `/api/exam/sessions/:id/answers` | candidate: saved answers of own attempt |

Questions live in `questionBank` with `round: 'scheduled'` and `paperId`, so they never mix into practice
sections. The public question-bank endpoint and practice sessions refuse that round.
