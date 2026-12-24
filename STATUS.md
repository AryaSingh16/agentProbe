# Hardening Status (`harden` branch)

## Baseline (before fixes)
- **Branch**: `harden` (created from `main`)
- **Backend tests** (`cd backend && PYTHONPATH=. ../.venv/Scripts/python.exe -m pytest -v`): `56 passed, 15 warnings in 13.92s`
- **Frontend tests** (`npm.cmd --prefix frontend test`): `4 passed test files, 12 passed tests in 11.88s`
- **Frontend build** (`npm.cmd --prefix frontend run build`): `dist/assets/index-Bdu_c8qN.js  694.62 kB │ gzip: 192.35 kB` (`5.90s`)
- **npm audit (prod `--omit=dev`)**: `2 vulnerabilities (1 moderate, 1 high)` — `react-router`, `react-router-dom`
- **npm audit (full)**: `13 vulnerabilities (6 moderate, 4 high, 3 critical)`

## Fixed
- **1.1 Admin token enforcement (backend)**: Added `backend/app/auth.py` (`X-Admin-Token`, `hmac.compare_digest`), enforced on `DELETE /api/history`, `POST /api/matrix`, `POST /api/runs` (`llm-live`), and `POST /api/shrink/{run_id}` when the stored run is `llm-live` (fails closed with `503` in production if unset; `401` if set and missing/wrong; replay & deterministic runs stay public). Added empty `ADMIN_TOKEN=` to `.env.example`. Verified: 61/61 backend tests passed, 12/12 frontend tests passed.
- **1.2 Admin token UI prompt (frontend)**: Added pure in-memory `AdminTokenContext` modal and `ApiError` with status handling; `401` prompts for `X-Admin-Token` and retries clear history, matrix jobs, live LLM runs, and shrinking live LLM runs. Verified zero `VITE_ADMIN_TOKEN` references in frontend source. Verified: 61/61 backend tests, 14/14 frontend tests, build passed.
- **1.3 Rate limiting & input caps**: Added bounded thread-safe per-IP sliding-window limiter (`backend/app/rate_limit.py`) on all 9 POST/DELETE routes (`RATE_LIMIT_POST_PER_MIN=60`, `RATE_LIMIT_SENSITIVE_PER_MIN=15` for matrix/delete/live-LLM). Added autouse `conftest.py` reset fixture so tests don't hit 429. Capped list sizes, seed ranges/counts, fault schedule length, and string lengths across `schemas.py` and `api.py`. Verified: 63/63 backend tests, 14/14 frontend tests, build passed.
- **1.4 Error sanitization**: Removed `detail=str(e)` in `api.py`, added global FastAPI unhandled exception handler in `main.py`, and sanitized exception strings in `llm.py`, `runner.py`, and `agents.py` while logging details server-side. Verified: 64/64 backend tests, 14/14 frontend tests, build passed.
- **1.5 Production npm audit (`react-router-dom` v7)**: Upgraded `react-router-dom` to `^7.18.8`. `npm audit --omit=dev` now reports **0 vulnerabilities**. Verified: 64/64 backend tests, 14/14 frontend tests, build passed.
- **1.6 Non-breaking dev npm audit fix**: Ran `npm audit fix` (no `--force`), resolving `postcss-selector-parser`, `semver`, and `ws` (total advisories reduced `13 -> 8`; prod remains `0`). Verified: 14/14 frontend tests, build passed.
- **1.7 Nginx CSP & headers, internal port 8000, prod `/docs` disabled**: Added CSP (`script-src 'self'`, `style-src 'self' 'unsafe-inline'` for Recharts/progress bars), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `server_tokens off`, `client_max_body_size 1m`, and `proxy_read_timeout 60s` in `frontend/nginx.conf`. Replaced `ports` with `expose: ["8000"]` in `docker-compose.yml` and passed `ADMIN_TOKEN`/rate-limit env vars. Set `ENV ENVIRONMENT=production` in `backend/Dockerfile`. Disabled `/docs`, `/redoc`, `/openapi.json` in production (`main.py`). Updated `scripts/verify_docker.py` to test through the nginx proxy. Verified: 65/65 backend tests, `docker compose config --quiet` exit 0, 14/14 frontend tests, build passed.
- **2.1 Fail stale matrix jobs on startup**: Added `db_manager.fail_stale_matrix_jobs()` and invoked it during FastAPI `lifespan` startup. Verified: 66/66 backend tests, 14/14 frontend tests, build passed.
- **2.2 Race-safe single active matrix job & legacy duplicate cleanup**: `_init_db()` calls `fail_stale_matrix_jobs()` BEFORE creating partial unique index `uq_single_active_matrix_job`. Added `try_create_matrix_job()` using a thread lock + `BEGIN IMMEDIATE` + `IntegrityError` handling, and wired `POST /api/matrix` to it. Tested migrating a DB with duplicate active rows and 8 concurrent threads. Verified: 68/68 backend tests, 14/14 frontend tests, build passed.
- **2.3 Bounded `_metrics_cache` and `_recent_inserts`**: Converted both to thread-safe `OrderedDict`s (`MAX_METRICS_CACHE_SIZE=64` LRU, `MAX_RECENT_INSERTS_SIZE=1024` with expired-entry pruning). Verified: 69/69 backend tests, 14/14 frontend tests, build passed.
- **2.4 SQLite WAL and busy timeout**: Extracted `_create_engine()` in `backend/app/db.py` (used by both init and corrupt-DB recovery) with `timeout=5.0` and a SQLAlchemy `connect` listener setting `PRAGMA journal_mode=WAL` and `PRAGMA busy_timeout=5000`. Verified: 70/70 backend tests, 14/14 frontend tests, build passed.
- **2.5 Error boundary + loading & error states**: Added `ErrorBoundary` wrapping app root and routes (`App.tsx`). Added loading/error states with Retry controls across `Overview`, `RunLab`, `TraceDiagnosis` (including fixed diagnosis error state and shrink/harden mutation errors), and `InsightsExport` (including risk estimator, report, and purge mutation errors). Verified: 70/70 backend tests, 19/19 frontend tests, build passed.
- **3.1 GitHub Actions CI workflow**: Added `.github/workflows/ci.yml` with `backend` (pytest), `frontend` (`npm ci`, `npm test`, `npm run build`), and `docker` (`docker compose build`) jobs. YAML parsed OK; remote CI execution is **NOT VERIFIED** locally.
- **3.2 `npm ci` in Dockerfile, README clone URL & env vars**: Updated `frontend/Dockerfile` to `COPY package.json package-lock.json ./` + `RUN npm ci`. Fixed clone URL to `https://github.com/AryaSingh16/agentProbe.git`, documented all env vars (`ENVIRONMENT`, `PORT_WEB`, `PORT_API`, `DATABASE_URL`, `CORS_ORIGINS`, `ADMIN_TOKEN`, `RATE_LIMIT_POST_PER_MIN`, `RATE_LIMIT_SENSITIVE_PER_MIN`, `LLM_*`), internal port `8000`, and disabled prod `/docs`. Verified: `test_claims_audit.py` + `test_secret_scanner.py` passed (5/5).
- **3.3 Lazy-loaded pages (bundle split)**: Used `React.lazy` + `Suspense` in `App.tsx` for all 4 pages. Entry JS chunk dropped from `694.62 kB` (gzip `192.35 kB`, peak `720.94 kB`) to **`242.30 kB` (gzip `77.10 kB`)** with zero Vite >500 kB warnings (`BarChart`: `366.39 kB`, `Overview`: `31.10 kB`, `InsightsExport`: `27.45 kB`, `TraceDiagnosis`: `24.65 kB`, `RunLab`: `22.06 kB`). Verified: 19/19 frontend tests, build passed.
- **Live LLM proxy timeout fix**: Raised nginx `proxy_read_timeout` and `proxy_send_timeout` from `60s` to `180s` on `/api` (`frontend/nginx.conf`) so multi-step / 4-RPM live LLM runs and live shrinks don't get cut off with `504` before FastAPI finishes. Updated `readErrorMessage` (`frontend/src/api.ts`) to surface a clear timeout message on non-JSON `504` responses. Verified with `src/__tests__/apiErrors.test.tsx`.
- **P0-2 & P0-3 Overview filters & `NOT COMPLETED` verdict badge**: Replaced nonexistent `schema_drift` with all 5 real scenarios in Overview's Recent Runs filter, added `BLOCKED` and `NOT_COMPLETED` result filter options, and added explicit `NOT_COMPLETED` badge styling on Overview and Trace & Diagnosis (instead of falling through to red `FAILED`). Deferred live LLM bugs logged in `LIVE_LLM_NOTES.md`. Verified: 24/24 frontend tests, build passed.
- **P0-1 Trace Compare Run view**: Rendered side-by-side **Run comparison** table (verdict, scenario, policy, seed, failure category, actions, errors, faults recovered, highlighted policy diffs, duration) with loading/error states when a compare run is selected in `TraceDiagnosis.tsx`. Verified: 25/25 frontend tests, build passed.
- **P0-4 Diagnosis false recovery claim**: Fixed `DiagnosisEngine` (`backend/app/diagnosis.py`) so `tool_result` events with `details.is_fault` or error payloads/strings are never treated as recovering a prior fault. Verified: 71/71 backend tests passed.
- **P0-6 Report agent comparison count mismatch**: Excluded `NOT_COMPLETED` runs from `agent_comparison` in `backend/app/report.py` so row sums match `aggs.total_runs`. Verified: 72/72 backend tests, 25/25 frontend tests, build passed.
- **P1 Fixes (stale updates, guards, pagination, 404)**:
  - `InsightsExport.tsx`: Added `keepPreviousData` + subtle opacity transition on **What-if Risk Estimator** (no abrupt chart unmount/flicker), relabeled button to **Refresh estimate** with auto-update note, and completed `clearHistory` query invalidations.
  - `Overview.tsx`: Fixed premature `"No runs yet"` flash during runs load, synced `recent-runs-initial` (`staleTime: 0, refetchInterval: 5000`), and added `Load more` pagination (up to 500 rows).
  - `RunLab.tsx`: Disabled **Run Faulted Experiment** when fault is `none`, and added **Seeds per cell** (`1..20`) input with live run count preview.
  - `TraceDiagnosis.tsx`: Disabled **Auto-harden policy and verify** on already-`PASSED` runs, added clickable re-run link to `/trace?runId=...`, and completed `hardenRun` query invalidations.
  - `App.tsx`: Added catch-all `*` 404 route with **Back to Overview** link.
  - *(Live LLM items remain untouched in `LIVE_LLM_NOTES.md`.)*
  - Verified: 30/30 frontend tests, build passed.
- **P2 Fixes (modals, mobile header, labels, singularization)**:
  - `App.tsx`: Mobile-wrapping header (`min-h-16 py-2 flex-wrap`, nav wraps cleanly below brand on narrow screens); About modal `role="dialog" aria-modal="true"`, `Escape` & backdrop dismiss, single `X` close button (removed duplicate bottom `Close`).
  - `TraceDiagnosis.tsx`: Event Detail modal `role="dialog" aria-modal="true"`, `Escape` & backdrop dismiss, single `X` close button (removed duplicate bottom `Close`).
  - `AdminTokenContext.tsx`: `role="dialog" aria-modal="true"`, `Escape` & backdrop dismiss, removed duplicate `X` button (keeps `Cancel` + `Submit token`).
  - `InsightsExport.tsx`: Confirm History Purge modal `role="dialog" aria-modal="true"`, `Escape` & backdrop dismiss.
  - `backend/app/schemas.py`: Updated `metrics_note` `"Naive and Robust"` -> `"Basic and Resilient"`.
  - `backend/app/report.py`: Singularized `"Runs analyzed"` (`"1 run"` vs `"N runs"`).
  - *(Live LLM items remain untouched in `LIVE_LLM_NOTES.md`.)*
  - Verified: 73/73 backend tests, 31/31 frontend tests, build passed (`index-CEbdcgDy.js` `243.17 kB`).
- **Live LLM Fixes (free-tier safe)**:
  - `backend/app/grader.py`: Graded `LLM_ERROR` finish reasons/errors as `NOT_COMPLETED` / `AGENT_ERROR` so upstream timeouts/503s never skew pass/fail metrics.
  - `backend/app/diagnosis.py`: Handled `AGENT_ERROR` / `NOT_COMPLETED` clearly (distinguishing HTTP 429 rate limit, missing API key, call budget exhaustion, and upstream model failures).
  - `backend/app/llm.py`: Added thread lock on `_LIVE_REQUEST_TIMESTAMPS`, capped retries at 3 attempts total (`20s` timeout, `Retry-After` capped at `30s`), incremented `LIVE_CALLS_MADE` on outbound attempts to protect free-tier quota, and aligned `CassetteMetadata.model` default to `models/gemini-3.5-flash`.
  - `frontend/src/lib/labels.ts` & `frontend/src/pages/TraceDiagnosis.tsx`: Added `getVerdictLabel`, `AGENT_ERROR` label (`Live model error`), clean `formatFinishReason` messages, replaced raw `NOT_COMPLETED` in run selector dropdowns, and disabled **Find minimal fault set** on `NOT_COMPLETED` / `0 faults` runs and **Auto-harden policy and verify** on `NOT_COMPLETED` / `0 faults` `llm-live` runs.
  - Verified: 75/75 backend tests, 33/33 frontend tests, build passed (`index-Ba2W8Djb.js` `243.17 kB`).
- **Final Verification**:
  - Backend tests: `70 passed, 15 warnings in 17.76s` (`cd backend && PYTHONPATH=. ../.venv/Scripts/python.exe -m pytest -q`)
  - Frontend tests: `6 passed test files, 19 passed tests` (`npm.cmd --prefix frontend test`)
  - Frontend build: `dist/assets/index-vV_QOKpB.js  242.30 kB │ gzip: 77.10 kB`
  - `npm audit --omit=dev`: `found 0 vulnerabilities`
  - `npm audit` (full): `8 vulnerabilities (3 moderate, 2 high, 3 critical)` (all dev-only breaking major bumps, listed below)
  - `docker compose build` + `docker compose up -d --wait`: **Both `agentprobe-api` (`8000/tcp`, internal only) and `agentprobe-web` (`0.0.0.0:3000->80/tcp`) healthy.**
  - `scripts/verify_docker.py`: **All checks passed** (security headers present, health/run/shrink/harden verified through nginx proxy), then brought down cleanly with `docker compose down`.
  - GitHub Actions CI run: **NOT VERIFIED** locally (workflow YAML validated with PyYAML; remote run triggers on push/PR).

## Skipped / Reverted / Remaining Advisories
- **Remaining dev-only npm advisories (8 total, breaking major bumps skipped per decision #2)**:
  - `vitest` / `@vitest/mocker` / `tinypool` (critical/moderate — requires `vitest@5.1.2` breaking upgrade)
  - `vite` / `vite-node` / `esbuild` (moderate — requires `vite@8.4.5` breaking upgrade)
  - `jsdom` / `parse5` (high — requires `jsdom@29.1.1` breaking upgrade)
  - Production bundle (`npm audit --omit=dev`) has **0 vulnerabilities**.
- **GitHub Actions CI**: **NOT VERIFIED** remotely until pushed to GitHub.
- **Optional `frontend/.dockerignore`**: Not added (out of scope); Docker build still succeeds cleanly.

## Manual Verification Required
1. **Set `ADMIN_TOKEN` in `.env`** before deploying; confirm `Clear All Run History`, `Run Full Matrix`, live LLM runs, and shrinking live LLM runs prompt for the token, reject wrong tokens (`401`), and succeed with the right token. Confirm `503` when `ADMIN_TOKEN` is unset in `ENVIRONMENT=production`.
2. **Browser CSP check**: Open `http://localhost:3000`, visit all 4 tabs (including Recharts bar charts and matrix progress bar), and confirm zero CSP violations in DevTools Console.
3. **Host port isolation**: Confirm `http://localhost:8000/docs` and `http://localhost:8000/api/health` are unreachable from the host when running under Compose, and `/docs` returns `404` inside `api` with `ENVIRONMENT=production`.
4. **GitHub Actions CI**: Push branch `harden` and verify all 3 jobs (`backend`, `frontend`, `docker`) go green on GitHub before merging.
5. **TLS / HTTPS & public reverse proxy**: Terminate TLS in front of nginx (e.g. Caddy/Traefik/cloud LB) before exposing publicly.
6. **Live LLM testing** (if used): Set `LLM_API_KEY` only in `.env` (never in frontend env vars) and verify rate limits/costs.
7. **Untracked local files**: `main.tex`, `readmelocal.md`, `references.bib` were left untouched.
