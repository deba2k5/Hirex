# System design

This diagram shows how Hirex fits together: the path a request takes, sign-in, the API, MongoDB, Docker, the AI interview, the face mesh that runs in the browser, code rounds and the recruiter tools. Each part sits next to a screenshot of the screen it drives.

![Hirex system design: request path, auth, backend, MongoDB, AI interview, face mesh, Docker, code rounds and recruiter operations](diagrams/hirex-system-design.webp)

Open the [full-size image](diagrams/hirex-system-design.webp) to read the details. It was drawn from `main` at commit `ff1220a` (28 December 2026).

## The ten sections

| # | Section | What it shows | More detail |
|---|---|---|---|
| 1 | The big picture | Browser → React app → Vercel's CDN (or nginx in Docker) → Express API → MongoDB, the outside services, and one request followed step by step | [DEVOPS.md](DEVOPS.md) |
| 2 | Auth | Password sign-in with scrypt hashes, Auth0 for candidates, OpenID Connect single sign-on for institution recruiters, the Hirex JWT, then `requireAuth` → `requireRole` → organisation checks | [AUTH0.md](AUTH0.md), [SSO.md](SSO.md) |
| 3 | Backend | The middleware chain in `server/app.js`, the route groups, the shared libraries, the two ways the app runs (one Vercel function, or `server/local.js` in Docker) and the background jobs | [SCHEDULED_EXAMS.md](SCHEDULED_EXAMS.md) |
| 4 | Database | Collections grouped by purpose, GridFS for media, and which collections a candidate's attempts are read from and written to | [BACKUP_RESTORE.md](BACKUP_RESTORE.md) |
| 5 | AI interview | CV in → stage plan → Ava asks out loud → the answer is recorded → Whisper transcribes it → one Groq call grades it and writes the next question | |
| 6 | Face mesh and proctoring | Camera → MediaPipe FaceLandmarker in WebAssembly → face count, head pose and blinks → violation rules → the API, plus the face check before a scheduled exam | [PRIVACY.md](PRIVACY.md) |
| 7 | Docker | The four Dockerfile stages and the Compose stack: nginx, 4 API replicas, Prometheus, Loki, Alloy and Grafana, with optional MongoDB and Judge0 profiles | [DEVOPS.md](DEVOPS.md) |
| 8 | Code rounds | The editor, Judge0 runs and submissions, the AI assistant in Coding II, and similarity checks with edit replay | [CODE_CHECKS.md](CODE_CHECKS.md) |
| 9 | Recruiter operations | Scheduled exams, the mail agent, Razorpay billing, integrations (API keys, webhooks, MCP), reviews and privacy | [SCHEDULED_EXAMS.md](SCHEDULED_EXAMS.md), [INTEGRATIONS.md](INTEGRATIONS.md), [PAYMENTS.md](PAYMENTS.md), [AUDIT_AND_REVIEW.md](AUDIT_AND_REVIEW.md) |
| 10 | Legend and notes | The colour key, the two arrow styles, and where each part lives in the repo | |

## About the screenshots

- They come from a local build with seeded sample data. No real candidates appear.
- The camera feed is a still image of the interviewer avatar, not a person. Panel 09 ran the app's own `src/lib/faceMesh.ts` on that feed and drew the 478 landmarks so you can see them. The app itself never draws the mesh.

## Editing the diagram

The source is [diagrams/hirex-system-design.excalidraw](diagrams/hirex-system-design.excalidraw), an Excalidraw scene with the screenshots embedded.

1. Open it at [excalidraw.com](https://excalidraw.com) (menu → Open) or with the Excalidraw extension for VS Code.
2. Make your change. Keep each section's colour so the legend still matches.
3. Export a PNG, convert it to WebP (for example `cwebp -q 85 hirex-system-design.png -o hirex-system-design.webp`) and replace `diagrams/hirex-system-design.webp`.
4. Commit the updated `.excalidraw` file and the new image together.

When a change makes the diagram wrong, such as a new route group, collection or Compose service, update the diagram in the same pull request.
