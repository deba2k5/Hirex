# Hirex

Hirex is a web application for practice assessments, scheduled exams, coding questions, and recruiter review. It includes candidate and recruiter portals, exam scheduling, reporting, proctoring signals, and optional AI and payment integrations.

> **Project status:** community/beta software. Do not use it to make hiring, admission, or certification decisions without independent validation, human review, and appropriate candidate consent. The project handles sensitive candidate and biometric data; deployment operators are responsible for security, privacy, retention, and applicable requirements.

## Features

- Candidate registration, login, face enrollment, practice sessions, and reports.
- Practice assessments in English, aptitude, technical, coding, and interview sections.
- Recruiter portal for candidate progress, reports, and integrity events.
- Scheduled exams with uploaded question papers, candidate assignment, reminders, and results.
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

## Requirements

- Node.js 24 (the version used by CI) and npm.
- A MongoDB instance, local or hosted.
- Optional: Groq, SMTP/Resend, Razorpay, and a Judge0 service, depending on enabled features.

## Run locally

1. Install dependencies:

   ```bash
   npm ci
   ```

2. Copy `.env.example` to `.env` and set at least `MONGODB_URI`, `JWT_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`. Use a unique random JWT secret and a strong recruiter password. Keep `.env` private; it is git-ignored.

   ```bash
   cp .env.example .env
   ```

   In PowerShell, use `Copy-Item .env.example .env`.

3. Seed the database with the sample companies and question bank:

   ```bash
   npm run seed
   ```

4. Start the API and web app together:

   ```bash
   npm run dev:all
   ```

   Open <http://localhost:8080>. The API listens on port `8787` by default. `npm run server` and `npm run dev` can also be run in separate terminals.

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

Configure production values in the deployment provider's secret store. Never commit real API keys, database credentials, payment secrets, or candidate data.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run dev:all` | Start the local API and Vite app |
| `npm run server` | Start only the API |
| `npm run dev` | Start only the Vite app |
| `npm run seed` | Seed sample companies and questions |
| `npm run lint` | Run ESLint |
| `npx tsc --noEmit -p tsconfig.app.json` | Type-check the frontend |
| `npm run build` | Build the production web app |
| `npm run smoke` | Run the API smoke flow against a running server |
| `npm run loadtest` | Run the candidate load-test script |

GitHub Actions runs lint, type-checking, server syntax checks, a production build, API health/metrics checks, load checks, infrastructure validation, and a container build. Focused server and frontend regression suites are planned in [issue #11](https://github.com/deba2k5/Hirex/issues/11) and [issue #12](https://github.com/deba2k5/Hirex/issues/12).

## Deployment

- `vercel.json` configures the Vercel API functions and scheduled mail agent.
- `Dockerfile` and `docker-compose.yml` support container deployments.
- `docs/DEVOPS.md` covers monitoring and infrastructure.
- `docs/SCHEDULED_EXAMS.md` covers exam mail and scheduling configuration.
- `docs/PAYMENTS.md` covers Razorpay setup.

Set strong secrets, restrict access to `/metrics`, configure a private database, and decide how long recordings, snapshots, and reports should be retained before deploying with real candidates.

## Contributing

Issues and pull requests are welcome. Before opening a pull request, include the user-visible behavior or bug being addressed and steps to reproduce or review it. Run the relevant lint, type-check, build, and smoke commands where possible.

## License

Original project code and documentation are licensed under the [MIT License](LICENSE). Third-party dependencies, models, and assets remain subject to their own licenses and terms.
