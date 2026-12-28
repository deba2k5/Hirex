# Product analytics (pilot activation and retention)

Hirex records a few events to learn whether pilot institutions reach value: they set up, students join, a
first exam is published, attempts happen, and recruiters come back. These events are counts only.

## What is recorded

| Event | When | Properties |
|---|---|---|
| `org.created` | an institution's licence is first paid and the institution is created | none |
| `candidate.signed_up` | a candidate account is created | `via`: `self` or `institution_code` |
| `candidate.joined_org` | a candidate joins an institution with its code | none |
| `exam.scheduled` | a scheduled exam is published | `examType` |
| `exam.started` | a candidate opens a scheduled-exam attempt (once per attempt) | none |
| `exam.completed` | a scheduled-exam attempt is submitted and marked (once per attempt) | `status`: `submitted` or `auto_submitted` |
| `recruiter.active` | an institution recruiter uses the console (once per recruiter per day) | none |

Each event stores its name, the organization id, the time, a few properties, the traffic type, and an
**actor pseudonym**.

- **Properties:** only the names listed above, and only short codes. Anything else passed in is dropped.
- **Actor pseudonym:** an HMAC of the user id, keyed by `ANALYTICS_SALT` (or `JWT_SECRET`). It is not the id
  and not the email, and it is what makes "came back next week" countable.
- **Never recorded:** candidate answers, free-form text, names, emails, face embeddings, recordings and
  snapshots.

## Test and demo traffic

Every event is marked `real`, `test` or `demo`:

- `demo`: the demo workspace (#25), never counted.
- `test`: an organization with `test: true`, or an account whose email domain is in `ANALYTICS_TEST_DOMAINS`
  (default `example.com, example.org, example.test, test.com`) or ends in `.test` or `.invalid`.

Summaries show real traffic unless *Include test traffic* is ticked.

## Access

Only the platform admin can read the summary: **Institutions → Pilot activation**, or
`GET /api/admin/analytics`. It shows:

- the funnel: how many institutions reached each step;
- candidate sign-ups;
- recruiter return rates for weeks 1 to 4 after their first active week;
- a per-institution table: students joined, first exam date, exams, attempts started and completed, active
  recruiters and active days.

Institution recruiters cannot read analytics.

## Retention

Events expire after `ANALYTICS_RETENTION_DAYS` (default 400) through a TTL index.

## Opting out

- **One institution:** **Institution → Product analytics → Turn off and delete**
  (`PUT /api/analytics/opt-out`, audited). This stops new events for the institution and deletes the events
  already stored.
- **The whole deployment:** set `ANALYTICS=off`. Nothing is recorded.

Recording never throws and never makes a request wait, so turning analytics off (or a failure while
recording) does not affect sign-ups, exams or the console.
