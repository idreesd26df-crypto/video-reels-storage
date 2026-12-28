---
description: Run every check before calling a change done
---
Run, from the repo root, and report each result (pass count or the failing test with its error):
1. `npm test`
2. `npm run typecheck -w apps/extension`
3. If anything under `supabase/migrations` or `supabase/tests` changed: `./scripts/test-db.sh` (skip and say so if PostgreSQL 16 is not installed).
4. `npm run build`
Do not skip, weaken or delete tests to get a pass. If something fails, find the cause and fix the code, then run the failing step again.
