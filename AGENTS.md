# AGENTS.md — Hardening Rules

Reread this file before each phase.

## Rules
- Harden this repo for deployment. No new features, redesigns or unrelated refactors.
- Work on branch `harden`. First run all tests and the build, and record the baseline.
  Backend tests need: `cd backend && PYTHONPATH=. pytest`
- One issue at a time: failing test, smallest fix, full tests + build, commit.
- Never delete, skip or weaken a test. If a fix fails twice, revert it, log it in
  `STATUS.md` and move on.
- Keep API shapes and UI behavior unchanged unless a task requires it.
- Reset rate-limit state between tests so existing tests don't get 429.
- Where a failing test makes no sense (CI, docs, config), verify by command instead.
- Update `STATUS.md` after every commit.
- Don't merge or push to `main`.
- If Docker or CI can't be run, write `NOT VERIFIED`, never `passed`.
- Never return `str(e)` to clients; log it and return a generic message.
- Avoid banned overclaim phrases checked by `test_claims_audit.py`: `fine-tuned`, `LLM-tested`, `production-ready`, `proves`.
- Keep visible UI text clean per `cleanText.test.tsx`: no `snake_case`, `/api/`, `localhost`, `:8000`, `Wilson`, `scikit`.
- Leave existing untracked files untouched (`main.tex`, `readmelocal.md`, `references.bib`).

## Approved Decisions
1. Admin token header: `X-Admin-Token` (compared with `hmac.compare_digest`), stored in memory only in React. Open outside production if `ADMIN_TOKEN` is unset; fail closed with HTTP `503` in production if unset; HTTP `401` if set and missing/wrong.
2. Require the admin token on `DELETE /api/history`, `POST /api/matrix`, and EVERY path that can call the live LLM provider (not only `agent_type="llm-live"`). Replay and deterministic runs stay public.
3. Non-breaking `npm audit fix` only for dev deps; log remaining dev advisories in `STATUS.md`. Upgrade `react-router-dom` to v7 in its own commit.
4. Use `expose: ["8000"]` in `docker-compose.yml` (no public port 8000).
5. Set `ENV ENVIRONMENT=production` in `backend/Dockerfile`.
6. Fail stale matrix jobs and clean duplicate active rows BEFORE creating the unique index on `matrix_jobs`.
