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

## Skipped / Reverted / Remaining Advisories
*(Updated as encountered)*

## Manual Verification Required
*(Finalized at end)*
