# Audit trail and human review

## Audit trail

Every organization has an append-only record of who changed exams, assignments, scores and access, and when.
It is written by `recordAudit` (`server/lib/audit.js`) **after** an action has succeeded, so a refused or
failed request leaves no event.

| Action | When |
|---|---|
| `exam.create`, `exam.update`, `exam.audience_change`, `exam.publish`, `exam.unpublish`, `exam.cancel`, `exam.delete`, `exam.mail_send` | scheduled exam changes |
| `recruiter.add`, `recruiter.remove`, `org.join_code_rotate` | the recruiter team and the student join code |
| `candidate.delete`, `candidate.face_reset`, `session.delete`, `session.face_approve` | deletion requests and face-gate decisions |
| `score.override`, `review.resolve` | human review (below) |

Each event stores the organization, time, action, actor (id, role, email), target (type, id, label), the
request id (it matches the `reqId` in the API logs), a short note, and safe before/after summaries.

**What an event never holds:** secrets, password hashes, tokens, join codes, answer keys, questions, candidate
answers, transcripts, recordings, snapshots or face data. `safeSummary` drops these keys at any depth, cuts long
strings, and caps lists. An exam event records its schedule and how many candidates it is assigned to, never
who they are. A candidate deletion names the account by id only.

**Reading:** `GET /api/admin/audit` (paged with `?before=`, filters `action`, `from`, `to`, `targetId`,
`actorId`) and `GET /api/admin/audit/export.csv` (at most 10,000 events). An institution's recruiter always
gets their own organization's events: an `orgId` filter cannot widen that scope. The platform admin can read
all events, or narrow to one with `?orgId=`. In the console this is the **Audit log** tab.

**Append-only:** the API has no route that updates or deletes an audit event. To protect the collection from
database-level edits as well, run the API with a MongoDB user whose role grants only `find` and `insert` on
`auditEvents`, and keep a separate admin user for maintenance. The events are included in normal backups (see
`BACKUP_RESTORE.md`).

## Human review of AI-marked answers

Written and short answers are marked by the AI, or by text similarity when the AI is unavailable.
Multiple-choice answers are marked exactly and are not reviewed.

- **Reviewers:** the recruiters of the candidate's organization (the platform admin for candidates outside
  one). Another organization's recruiters get `404` for every review route.
- **What a reviewer sees** (*Reviews* tab, `GET /api/admin/reviews/sessions/:id`): each answer with the
  question's key points, the automatic mark, the AI feedback, and any override.
- **Override** (`POST /api/admin/reviews/sessions/:id/override` with `{ questionId, score, reason }`): only
  once the attempt is submitted and its exam window has closed. The score must be 0 to the question's points,
  in half marks, and needs a reason. The AI's mark stays in `examResponses.score`. The override goes into
  `examResponses.review`, with every change also kept in `reviewHistory`. The session total is recalculated
  from the effective scores, and a `score.override` audit event records the before and after scores.
- **Reports** show both marks. Each question has `autoScore` (the automatic mark), `reviewedScore` (the
  override, or null) and `score` (the one that counts). The candidate sees "Reviewed by an examiner: x
  (automatic mark y)" with the reviewer's reason.

### Candidate requests

- Once a result is final and visible, a candidate can ask for a review of an answer from their report
  (`POST /api/reviews`). For a scheduled exam, that is after the window has closed for everyone.
- There can be one open request per answer, and at most 20 requests per attempt.
- The institution's recruiters get an email and see the request in the *Reviews* tab.
- **A request never changes a score.** A reviewer resolves it as *kept* or *changed*, with a note the
  candidate sees. *Changed* is accepted only after an override has actually been saved since the request was
  made.
- The candidate follows the status in their report (`GET /api/reviews?sessionId=`).
