# Hirex operations runbook

## What runs where

| Piece | Purpose |
|---|---|
| `api` (×4 by default) | Express API + built web app, one Node process per container |
| `nginx` | Load balancer (least-connections), rate limits, gzip, static cache, `/grafana/` proxy |
| `prometheus` | Scrapes every API replica (`/metrics`), nginx, Loki, Alloy; evaluates `deploy/prometheus/alerts.yml` |
| `grafana` | Dashboard **Hirex · Platform overview** (metrics + logs), at `http://<host>/grafana/` |
| `loki` + `alloy` | Every container's JSON stdout logs, searchable in Grafana |
| `mongo` (profile `local-db`) | Self-hosted MongoDB, if you are not using Atlas |
| `judge0*` (profile `judge0`) | Self-hosted code runner, instead of the shared public one |

## Start

```bash
cp .env.docker.example .env      # fill in the secrets
docker compose up -d --build
docker compose ps                # api replicas should be "healthy"
```

Scale: `docker compose up -d --scale api=8` (keep `replicas × MONGO_MAX_POOL` under the database connection limit).

Deploy a new version with no downtime: `docker compose build api && docker compose up -d --no-deps api`.
Replicas fail their readiness check first, drain in-flight requests (up to 25 s), then exit; nginx retries idempotent
requests on a healthy replica in the meantime.

## Backups

Back up the whole database, including the `snapshots` and `recordings` GridFS buckets, and practise restores
every month. Cadence, encryption, the restore steps and the staging checklist are in
[BACKUP_RESTORE.md](BACKUP_RESTORE.md). `npm run verify:restore` checks a restored copy.

## Capacity for 1,000 concurrent candidates

Measured with `loadtest/candidates.mjs` (1,000 virtual candidates, 60 s, realistic think time):

* The API returned **0 errors** at 1,000 concurrent candidates, with one replica.
* Latency was limited entirely by the database: the current Atlas cluster sustains about 100-130 operations/second
  (shared tier throughput cap). Requests queued for 5-20 s at peak.

What 1,000 simultaneous candidates need:

1. **Database:** a dedicated MongoDB (Atlas M10 or larger, or `--profile local-db` on an SSD host). This is the one
   hard requirement. Watch the "Mongo connections in use / pool wait" panel.
2. **API:** 4 replicas × 1 vCPU is ample. Watch "Event loop lag p99" (alert above 250 ms) before adding more.
3. **Code runner:** the public `ce.judge0.com` is shared and rate-limited. For a coding drive, run
   `--profile judge0` on a Linux host and set `JUDGE0_URL` / `JUDGE0_AUTH_TOKEN`.
4. **AI (Groq):** the free tier allows 8,000 tokens/minute for the whole organisation. The interview, CV parsing and
   fresh question writing share it. For a large drive use a paid Groq tier, and fill the question pools beforehand,
   then set `QUESTION_GENERATION=off` during the drive so attempts are served from the pool instantly.

## Load testing

```bash
# against a local API or the compose stack (http://localhost)
node --env-file=.env loadtest/candidates.mjs --base http://localhost --vus 1000 --duration 120
# k6 (CI workflow "Load test (manual)", or locally)
k6 run -e BASE_URL=http://localhost -e VUS=1000 loadtest/k6-exam.js
```

Test accounts are named "Load Test" (`@example.test`); `candidates.mjs` deletes them at the end.
Do not load-test the production database during a live drive.

## Monitoring

* **Recruiter console → System health:** throughput, error rate, p95, replicas, Groq / Judge0 health, running
  attempts per section and firing alerts. Cluster-wide when Prometheus is configured, otherwise this instance.
* **Grafana:** traffic, latency per route, exams (attempts, events, proctoring flags), dependencies, runtime, nginx, logs.
* **Logs:** one JSON object per line with `reqId`, `route`, `status`, `ms`, `user`. Every response carries
  `X-Request-Id`; search it in Grafana → Explore → Loki: `{service="api"} |= "<request id>"`.

## Alerts (Prometheus)

| Alert | Meaning / first action |
|---|---|
| AllApiReplicasDown / ApiReplicaDown | `docker compose ps`, `docker compose logs api --tail 200` |
| HighErrorRate (>2% 5xx) | Logs panel "Errors and warnings"; usually the database or an upstream |
| SlowApi (p95 > 1.5 s) | Check "Mongo pool wait" first, then event loop lag |
| DatabasePoolSaturated / DatabaseErrors | Database tier too small or unreachable |
| GroqRateLimited / GroqFailing | AI tier limit reached: pause question generation, upgrade the tier |
| CodeRunnerFailing / CodeRunnerSlow | Switch to the self-hosted Judge0 profile |
| ViolationSpike / LoginFailureSpike | Integrity or security event: review in the recruiter console |

## Health endpoints

* `GET /api/health`: process is alive (container healthcheck)
* `GET /api/ready`: database reachable and not draining (compose healthcheck, load balancer)
* `GET /metrics`: Prometheus format, internal network only (nginx returns 404; `METRICS_TOKEN` adds a bearer check)

## CI/CD (`.github/workflows/ci.yml`)

1. `quality`: lint, type-check, server syntax, build
2. `api-load`: real MongoDB service, seed, boot the API, metrics smoke test, **500-candidate load test gate**
   (fails above 1% errors or 1.5 s p95)
3. `infra`: `docker compose config`, `promtool check` (config + rules), `nginx -t`, dashboard generated from source
4. `image`: build with cache, boot check, Trivy scan, push to `ghcr.io/<owner>/hirex` on main

The Vercel deployment is unchanged and keeps deploying from git; the container image is for self-hosting.
