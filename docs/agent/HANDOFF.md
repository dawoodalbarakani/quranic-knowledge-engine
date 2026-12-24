# Handoff

Resume in `/root/qke-work` on `main`. Inspect `git status`, latest commit and these agent notes first.

Latest work adds a read-only protected morphology review API:
- `apps/api/src/review/reviewer-auth.guard.ts`
- `apps/api/src/review/review.controller.ts`
- `tests/morphology-review-api.test.mjs`
- `apps/api/src/app.module.ts`
- `.env.example`

The API routes are `GET /v1/review/morphology?status=unreviewed&limit=50&offset=0` and `GET /v1/review/morphology/:analysisId/events`. Both require `Authorization: Bearer <QKE_REVIEWER_API_TOKEN>`. Missing server token fails closed with 503; invalid/missing credentials return 401. The queue is read-only and bounded to 100 rows per request.

Last checks: 32/32 tests, workspace typecheck, lint, API build and `git diff --check` all passed. Re-run after any edits. No production deployment. Next priority is real reviewer identity/RBAC before adding any mutation or reviewer UI.
