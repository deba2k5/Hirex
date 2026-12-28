# Hirex

[![CI](https://github.com/deba2k5/Hirex/actions/workflows/ci.yml/badge.svg)](https://github.com/deba2k5/Hirex/actions/workflows/ci.yml)
[![License: MIT](https://badgen.net/badge/license/MIT/c8ff2e)](LICENSE)

[![Latest release](https://badgen.net/github/release/deba2k5/Hirex?color=c8ff2e)](https://github.com/deba2k5/Hirex/releases/latest)
[![Downloads](https://badgen.net/github/assets-dl/deba2k5/Hirex?label=downloads&color=c8ff2e)](https://github.com/deba2k5/Hirex/releases)
[![Stars](https://badgen.net/github/stars/deba2k5/Hirex?color=c8ff2e)](https://github.com/deba2k5/Hirex/stargazers)
[![Forks](https://badgen.net/github/forks/deba2k5/Hirex?color=c8ff2e)](https://github.com/deba2k5/Hirex/forks)
[![Contributors](https://badgen.net/github/contributors/deba2k5/Hirex?color=c8ff2e)](https://github.com/deba2k5/Hirex/graphs/contributors)
[![Open issues](https://badgen.net/github/open-issues/deba2k5/Hirex?color=c8ff2e)](https://github.com/deba2k5/Hirex/issues)
[![README views](https://hits.sh/github.com/deba2k5/Hirex.svg?label=views&color=c8ff2e)](https://hits.sh/github.com/deba2k5/Hirex/)
![Clones, 13 to 26 December 2026](https://badgen.net/badge/clones%2C%2013-26%20Dec%202026/434/c8ff2e)

Hirex is a web application for practice assessments, scheduled exams, coding questions, and recruiter review. It includes candidate and recruiter portals, exam scheduling, reporting, proctoring signals, and optional AI and payment integrations.

> **Project status:** community/beta software. Do not use it to make hiring, admission, or certification decisions without independent validation, human review, and appropriate candidate consent. The project handles sensitive candidate and biometric data; deployment operators are responsible for security, privacy, retention, and applicable requirements.

**[Live demo](https://hirex-navy.vercel.app)** · [Run it locally](#run-locally) · [Pick an issue](https://github.com/deba2k5/Hirex/issues) · [Contributing guide](CONTRIBUTING.md)

![Hirex landing page: Hire on evidence, not instinct](docs/screenshots/landing.webp)

| Integrity timeline | Candidate sign-in |
| --- | --- |
| ![Landing page section showing a sample proctoring timeline](docs/screenshots/integrity.webp) | ![Candidate sign-in and account creation screen](docs/screenshots/sign-in.webp) |

The scores and events in these screenshots are sample data.

## Features

- Candidate registration, login (email and password, or Auth0), practice sessions, and reports.
- Practice assessments in English, aptitude, technical, coding, and interview sections.
- Recruiter portal for candidate progress, reports, and integrity events.
- Scheduled exams with uploaded question papers, candidate assignment, reminders, and results.
- Face check for scheduled exams: candidates register their face once, then a recruiter approves each attempt before the paper opens.
- Coding editor and remote code execution through Judge0.
- Optional Groq-powered question parsing, interview assistance, and transcription.
- Optional Razorpay checkout for Pro and Enterprise plans.
- MongoDB-backed API, health endpoints, Prometheus metrics, and Docker deployment files.

## Architecture

| Part | Implementation |
| --- | --- |
| Web app | React 18, TypeScript, Vite, Tailwind CSS, Radix UI |
| API | Node.js and Express (`server/`, exposed under `/api`) |
| Database | MongoDB; GridFS stores exam recordings and snapshots |
| AI | Optional Groq API integration |
| Code execution | Judge0 CE by default; self-hosting is supported |
| Payments | Optional Razorpay integration |
| Monitoring | Prometheus metrics and Docker Compose monitoring configuration |

The repository also contains `exam_proctor.py`, a standalone Python/OpenCV face-monitoring utility. It is separate from the web API's exam flow.

The diagram below shows how these parts work together, with a screenshot of each: sign-in, the API, MongoDB, Docker, the AI interview and the face mesh that runs in the browser. [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md) walks through it section by section, and the editable source is an [Excalidraw scene](docs/diagrams/hirex-system-design.excalidraw).

![Hirex system design: request path, auth, backend, MongoDB, AI interview, face mesh, Docker, code rounds and recruiter operations](docs/diagrams/hirex-system-design.webp)

## Requirements

- Node.js 24 (the version used by CI) and npm.
- A MongoDB instance, local or hosted.
- Optional: Groq, SMTP/Resend, Razorpay, and a Judge0 service, depending on enabled features.

## Run locally

You need Node.js 24 and Docker (only to run MongoDB). No API keys are needed to start.

1. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/deba2k5/Hirex.git
   cd Hirex
   npm ci
   ```

2. Start MongoDB. Skip this if you already have an instance:

   ```bash
   docker run -d --name hirex-mongo -p 27017:27017 mongo:7.0
   ```

3. Create a file named `.env` in the project root with your own values:

   ```dotenv
   MONGODB_URI=mongodb://localhost:27017
   JWT_SECRET=replace-with-a-long-random-string
   ADMIN_EMAIL=admin@example.com
   ADMIN_PASSWORD=replace-with-a-strong-password
   ```

   `ADMIN_EMAIL` and `ADMIN_PASSWORD` are your recruiter login. `.env` is git-ignored; keep it private. See `.env.example` for the other settings.

4. Add the sample companies and question bank:

   ```bash
   npm run seed
   ```

5. Start the API and web app together:

   ```bash
   npm run dev:all
   ```

Open <http://localhost:8080>. Choose **Take an assessment** to create a candidate account, or **Recruiter login** to use the credentials from step 3. The API listens on port `8787`. `npm run server` and `npm run dev` can also be run in separate terminals.

AI features stay off until you set `GROQ_API_KEY`. Code runs on the public Judge0 service unless you set `JUDGE0_URL`.

The API requires MongoDB for most routes. `GET /api/health` is a liveness check; `GET /api/ready` checks database readiness.

## Environment variables

See `.env.example` for local development and `.env.docker.example` for Docker. Common settings:

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Signs API access tokens; use a long random value |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | For platform recruiter login | Explicit platform recruiter credentials; there are no built-in defaults |
| `GROQ_API_KEY` | Optional | AI question parsing, interview, and transcription features |
| `JUDGE0_URL` | Optional | Override the default Judge0 CE service URL |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Optional | Enable Razorpay checkout |
| `VITE_API_BASE_URL` | Optional | API origin when web and API are hosted separately |
| `APP_URL` | Optional | Portal URL included in scheduled-exam email |
| `SMTP_*` or `RESEND_API_KEY` | Optional | Scheduled-exam email delivery |
| `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET` | Optional | Candidate sign-in with Auth0; see `docs/AUTH0.md` |
| `FACE_GATE_SCHEDULED` | Optional | `off` lets scheduled exams open without the face check (default `on`) |

Configure production values in the deployment provider's secret store. Never commit real API keys, database credentials, payment secrets, or candidate data.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run dev:all` | Start the local API and Vite app |
| `npm run server` | Start only the API |
| `npm run dev` | Start only the Vite app |
| `npm run seed` | Seed sample companies and questions |
| `npm test` | Run the server tests; set `TEST_MONGODB_URI` to a test instance to include the billing tests |
| `npm run lint` | Run ESLint |
| `npx tsc --noEmit -p tsconfig.app.json` | Type-check the frontend |
| `npm run build` | Build the production web app |
| `npm run smoke` | Run the API smoke flow against a running server |
| `npm run loadtest` | Run the candidate load-test script |

GitHub Actions runs lint, type-checking, server syntax checks, a production build, API health/metrics checks, load checks, infrastructure validation, and a container build. Server tests live in `server/test/`. Wider server and frontend regression suites are planned in [issue #11](https://github.com/deba2k5/Hirex/issues/11) and [issue #12](https://github.com/deba2k5/Hirex/issues/12).

## Deployment

- `vercel.json` configures the Vercel API functions and scheduled mail agent.
- `Dockerfile` and `docker-compose.yml` support container deployments.
- `docs/DEVOPS.md` covers monitoring and infrastructure.
- `docs/SCHEDULED_EXAMS.md` covers exam mail and scheduling configuration.
- `docs/PLACEMENT.md` covers the placement cell dashboard and roster import.
- `docs/CODE_CHECKS.md` explains how code similarity is scored and how matches are confirmed or cleared.
- `docs/PAYMENTS.md` covers Razorpay setup.

Set strong secrets, restrict access to `/metrics`, configure a private database, and decide how long recordings, snapshots, and reports should be retained before deploying with real candidates.

## Contributing

Issues and pull requests are welcome, and Hirex is in beta, so bug reports help as much as code. Some places to start:

| Issue | Area |
| --- | --- |
| [#7](https://github.com/deba2k5/Hirex/issues/7) Interview timeout submits a stale score | Bug, frontend |
| [#8](https://github.com/deba2k5/Hirex/issues/8) Recordings upload before question IDs are checked | Bug, API |
| [#12](https://github.com/deba2k5/Hirex/issues/12) Component and flow tests | Tests, frontend |
| [#21](https://github.com/deba2k5/Hirex/issues/21) Calendar invites for scheduled exams | Feature, API |

Comment on an issue before you start so two people don't work on the same thing. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, checks and pull requests. Report security problems privately, as described in [SECURITY.md](SECURITY.md).

Before opening a pull request, include the user-visible behavior or bug being addressed and steps to reproduce or review it. Run the relevant lint, type-check, build, and smoke commands where possible.

## License

Original project code and documentation are licensed under the [MIT License](LICENSE). Third-party dependencies, models, and assets remain subject to their own licenses and terms.
