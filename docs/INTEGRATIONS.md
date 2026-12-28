# Integrations: API keys, ATS API, webhooks and the MCP server

All of this lives under **Integrations** in the recruiter console and belongs to one institution. The
organization always comes from the credentials (an API key, or the recruiter's own session), never from a
request parameter or a tool argument. A key cannot see another institution's data: such an id is answered
exactly like a missing one (`404`).

## API keys

- Created in the console. The key (`hx_<prefix>_<secret>`) is **shown once**; only a SHA-256 hash is stored.
- Least-privilege scopes:

| Scope | Allows |
|---|---|
| `exams:read` | list exams, schedule and progress counts |
| `results:read` | rosters with attempt status, score, percent and integrity-flag count |
| `drafts:write` | MCP draft tools (preview, then confirmed save of an **unpublished** draft) |

- Keys stop working when revoked, and while the institution's licence is expired. Creating and revoking keys
  is audited (`integration.key_create`, `integration.key_revoke`).
- Send the key as `Authorization: Bearer hx_…`.

## ATS API (`/api/v1`, versioned)

| Method | Path | Scope | Returns |
|---|---|---|---|
| GET | `/api/v1/exams?status=&from=&to=&limit=&before=` | `exams:read` | exams, newest first, with `counts` {assigned, started, submitted}; `nextBefore` pages |
| GET | `/api/v1/exams/:id` | `exams:read` | the exam, counts {assigned, notStarted, started, inProgress, submitted}, and scores {averagePct, minPct, maxPct} |
| GET | `/api/v1/exams/:id/candidates?status=&limit=&offset=` | `results:read` | roster rows: candidate id, name, email, department, enrollment, status, start/end, score, maxScore, pct, integrityFlags |
| GET | `/api/v1/candidates/:id` | `results:read` | one candidate's scheduled-exam statuses |

Responses never include answers, answer keys, hidden tests, recordings or face data. `limit` is at most 200.

## Webhooks

Add an `https://` endpoint and choose events. The signing secret is shown once. Private-network addresses
are refused; set `WEBHOOK_ALLOW_PRIVATE=on` only for local testing. Hostnames are not resolved, so put your
receiver on a public address.

| Event | When | `data` |
|---|---|---|
| `exam.completed` | a scheduled-exam attempt is submitted and marked | examId, examTitle, candidateId, sessionId, status, score, maxScore, pct, endedAt |
| `candidate.status_changed` | a candidate starts (`started`) or finishes (`submitted` / `auto_submitted`) a scheduled exam | examId, examTitle, candidateId, sessionId, status, startedAt or endedAt |
| `review.completed` | a reviewer resolves a review request | reviewRequestId, sessionId, candidateId, examId, decision, pct, resolvedAt |

Every delivery is `POST` with this body:

```json
{ "id": "exam.completed:<sessionId>", "type": "exam.completed", "createdAt": "…", "apiVersion": "v1", "data": { … } }
```

Headers:

- `Hirex-Event`: the event type
- `Hirex-Event-Id`: the **idempotency key**. It is the same for the same real-world event, including replays,
  so drop any id you have already processed.
- `Hirex-Delivery`: this delivery's id
- `Hirex-Signature`: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`

**Verifying (Node):**

```js
import crypto from 'node:crypto';
function verify(header, rawBody, secret, toleranceSec = 300) {
  const parts = header.split(',').map((p) => p.split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return parts.some(([k, v]) => k === 'v1' && v.length === expected.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(expected)));
}
```

- **Retries:** any non-2xx answer, or no answer within 10 seconds, is retried. There are up to 8 attempts,
  30 s apart and doubling each time (about an hour in total), driven by the scheduler tick. After that the
  delivery is `failed`.
- **Delivery log and replay:** the last 100 deliveries per endpoint show status, attempts and the last error.
  **Replay** sends the same event again with the same `Hirex-Event-Id`.
- **Test:** sends a `ping` event once, with no retries.
- **Rotation:** **Rotate secret** issues a new secret. For 24 hours every delivery carries two `v1`
  signatures, one per secret, so you can switch without losing events.
- **Revocation:** removing an endpoint stops its pending deliveries. Disabling it stops new ones.
- Creating, changing, rotating and removing endpoints is audited (`integration.webhook_*`).
- Duplicate deliveries are prevented on Hirex's side too: one delivery per endpoint and event id.

## MCP server (`POST /api/mcp`)

An MCP server speaking Streamable HTTP with JSON responses (protocol `2025-06-18`, also `2025-03-26` and
`2024-11-05`). Connect any MCP client with the URL `https://<api host>/api/mcp` and an API key as the Bearer
token. A recruiter's own session token also works: their role, licence and organization are checked on every
call, exactly as in the console.

### Read-only tools (#13)

| Tool | Scope | What it answers |
|---|---|---|
| `list_scheduled_exams` | `exams:read` | exams with schedule and assigned/started/submitted counts (filters: status, from, to, limit) |
| `get_exam_progress` | `exams:read` | assigned, not started, in progress and submitted counts, and score range |
| `list_exam_candidates` | `results:read` | the roster with status, score and flag count (filters: status, limit, offset) |

Example question: *"Which candidates have not started tomorrow's assessment, and how many have submitted?"*
The assistant calls `list_scheduled_exams` with `from`/`to`, then `list_exam_candidates` with
`status: "not_started"` and `get_exam_progress`.

No tool takes an organization argument; passing `orgId` is refused. Results are bounded to the fields above.

### Draft tools (#14)

- `preview_exam_draft` (`drafts:write`): builds a draft from `questionsText`, or from `fromExamId` (an exam in
  your institution), with a title and optional `startAt`, `durationMin` and `timezone`. **It saves nothing.**
  - It returns the preview (questions with type, prompt, options, points and whether a key exists, but never
    the key itself) and warnings that would block publishing.
  - It also returns a `confirmationToken`, valid for 10 minutes. Invalid input comes back as a tool error.
- `save_exam_draft` (`drafts:write`): needs that token **and** `confirm: true`. Only the same credentials and
  institution can use the token, and only once.
  - It saves an **unpublished draft**, audited as `exam.create` with the note "via MCP", and returns its id.

The MCP tools cannot publish, cancel or edit live exams, email candidates, change scores, or make hiring
decisions.
