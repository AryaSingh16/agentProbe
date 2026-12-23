# Hardening Status (`harden` branch)

## Baseline (before fixes)
- **Branch**: `harden` (created from `main`)
- **Backend tests** (`cd backend && PYTHONPATH=. ../.venv/Scripts/python.exe -m pytest -v`): `56 passed, 15 warnings in 13.92s`
- **Frontend tests** (`npm.cmd --prefix frontend test`): `4 passed test files, 12 passed tests in 11.88s`
- **Frontend build** (`npm.cmd --prefix frontend run build`): `dist/assets/index-Bdu_c8qN.js  694.62 kB │ gzip: 192.35 kB` (`5.90s`)
- **npm audit (prod `--omit=dev`)**: `2 vulnerabilities (1 moderate, 1 high)` — `react-router`, `react-router-dom`
- **npm audit (full)**: `13 vulnerabilities (6 moderate, 4 high, 3 critical)`

## Fixed
*(Updated after each commit)*

## Skipped / Reverted / Remaining Advisories
*(Updated as encountered)*

## Manual Verification Required
*(Finalized at end)*
