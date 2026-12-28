# Candidate consent, data export, deletion and retention

These controls help candidates and institutions manage candidate, biometric, response and recording data.
**They do not, on their own, make a deployment compliant with any law** (GDPR, India's DPDP Act, FERPA or
others). Each institution remains responsible for its lawful basis, its notices, its contracts and how it
handles requests. Have the notices below reviewed before a pilot.

## Notices and consent

`server/lib/consent.js` holds four plain-language notices, each with a version:

| Notice | Shown before | The server refuses without it |
|---|---|---|
| `camera` | any proctored exam opens the camera or screen share | storing a proctoring snapshot (the flag itself is still recorded) |
| `microphone` | the same screen, for spoken answers | storing a voice answer (`428 consent_required`) |
| `recording` | the same screen | storing a spoken or video answer (`428 consent_required`) |
| `face_enrollment` | face enrollment | storing a face description (`428 consent_required`) |

- The candidate app shows the notices (`ConsentGate`) before the face check opens any camera, and before
  enrollment. Accepting and declining are both recorded in `consentRecords` with the notice, its version and
  the time.
- A choice counts only for the version of the text that was shown: a stale version gets `409 notice_changed`.
- **Changing a notice's text means bumping its version.** Everyone is asked again, and the server stops
  storing new data until they agree.
- Candidates can change their choices under **Your data**. Withdrawing stops new recordings, snapshots and
  face enrollment. Data already stored follows the retention period, or goes when the account is deleted.

### Code edit history

The coding editor records each edit (typed, pasted, deleted, undone) while the attempt is open, so a reviewer can
replay how a program was written (`docs/CODE_CHECKS.md`). It records only what happens in the editor: no
keystrokes elsewhere, no clipboard contents that are not pasted into the editor. It is part of the answer, like the
code itself, so it needs no separate consent; the editor says that edits are recorded. It is stored in
`codeReplays`, included in the export, and deleted with the attempt.

## Export

**Your data → Download my data (PDF)** (`GET /api/privacy/export.pdf`) gives the records below as a readable
PDF. Long code and chats are shortened there, and the face description and code edits are summarised.
**Complete data (JSON)** (`GET /api/privacy/export`) is the full, machine-readable copy, with:

- the account (without the password hash)
- consent records and the face description
- every attempt, with its answers, code submissions, code edit history and assistant chats
- CVs, proctoring flags, assistive-technology events, voice transcripts and face checks
- review requests and payments

Recordings and snapshots are listed with a download path (`GET /api/privacy/files/:bucket/:id`). That path
only serves a file belonging to one of the candidate's own attempts.

## Deletion

**Your data → Delete my account** (`POST /api/privacy/delete`) needs the password. It runs the same deletion as
a recruiter's (`server/lib/deletion.js`):

- **Removed:** the account, face description, attempts with every per-attempt record (answers, code,
  assistant chats, CVs, proctoring flags and snapshots, recordings, review requests, assistive-technology
  events), consent records, accommodations and queued email.

The reply is shown to the candidate as a completion report. It lists what was removed and what was kept, with
the reason:

- **Paid payment records:** kept for accounting.
- **Audit trail entries:** these name the account by id only.
- **Backups:** these expire on their own schedule (see `BACKUP_RESTORE.md`).

## Retention

- **Organization setting:** an organization sets how many days to keep recordings, snapshots and face
  templates after an attempt ends, under **Institution → Data retention** (`PUT /api/org/retention`, audited as
  `org.retention_change`).
- **Candidates outside an organization:** they follow `RETENTION_RECORDINGS_DAYS`,
  `RETENTION_SNAPSHOTS_DAYS` and `RETENTION_FACE_DAYS`.
- **Face templates:** the period counts from the candidate's last finished attempt, or from enrollment if they
  never sat one. A template is never removed while an attempt is open. Removing it sets the candidate back to
  `enrollmentStatus: 'pending'`, so they enroll again before their next exam.
- **No setting:** files are kept until the account is deleted.
- **When it runs:** the scheduler tick runs the purge at most once an hour across all replicas
  (`schedulerLocks` id `retention`).
- **What it removes:** the GridFS files, after which the rows keep `fileId: null` and a `mediaPurgedAt` or
  `snapshotPurgedAt` time, and the face template documents. Scores, answers and reports stay.
- **Repeat runs are safe:** a purged row has nothing left to remove, so running it again does nothing.
- **Tenant-scoped:** each organization is purged by its own setting, and its own candidates only.
- **Audited:** every run that removes something writes a `retention.purge` event for that organization, with
  the counts and the periods used.
