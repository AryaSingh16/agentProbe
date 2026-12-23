# Live LLM Issues (Deferred — Do Not Touch Yet)

These findings are logged separately per user request and are intentionally left untouched until live LLM work is scheduled.

## API Sanity Check
- Direct 1-call ping from inside `agentprobe-api` returned HTTP **`200`** (key and configured `LLM_MODEL` work).

## Deferred Bugs & Rough Edges
1. **Grader misclassifies upstream LLM errors as test failures** (`backend/app/grader.py:183-197`)
   - Only `RATE_LIMIT`, `HTTP_429`, `NO_API_KEY`, and `CALL_BUDGET` mark a run as `NOT_COMPLETED`.
   - `LLM_ERROR: upstream_request_failed` (e.g., Gemini `503` + read timeouts) gets graded as `FAILED` / `GOAL_NOT_ACHIEVED`, skewing failure metrics.
2. **Diagnosis misattributes live LLM / rate-limit errors** (`backend/app/diagnosis.py`)
   - Runs ending with `LLM_ERROR: upstream_request_failed` (`RUN-5960EA709C`) or `RATE_LIMIT_EXCEEDED` (`RUN-E5DF266C89`) show `"Insufficient evidence to determine root cause"` and recommend gathering telemetry (`get_health` / `get_errors`) instead of reporting an upstream API or rate-limit failure.
3. **Shrink / Auto-harden buttons enabled on `0 faults` `llm-live` runs** (`frontend/src/pages/TraceDiagnosis.tsx`)
   - Both buttons stay clickable on failed `llm-live` runs with 0 faults (and shrinking an `llm-live` run calls the live provider again).
4. **Slow multi-step runs & 5 RPM free-tier limits** (`backend/app/llm.py`)
   - Free-tier quota is ~5 RPM per model; AgentProbe throttles to 4 RPM (`max_per_minute=4`).
   - Each step has a `25s` timeout and up to 4 attempts with backoff. Nginx `/api` timeout was already raised to `180s` (`f11f48a`), so single runs no longer get cut off at `60s`, though moving live runs to a background job (like matrix jobs) would improve UX.
5. **Raw labels on `llm-live` runs** (`frontend/src/pages/TraceDiagnosis.tsx`)
   - Run selector dropdown shows raw `NOT_COMPLETED`, `AGENT ERROR`, and error details like `HTTP_429_after_retries`.
6. **Model usage dashboard note**
   - `models/gemini-3.8-flash` only appears as a default field on `CassetteMetadata` (`backend/app/llm.py:100`) and is never sent in live calls; live calls send `LLM_MODEL` from `.env`.
   - No automatic model rotation is implemented.
