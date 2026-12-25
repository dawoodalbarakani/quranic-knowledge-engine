# Handoff

Resume in `/root/qke-work` on `main`. Inspect `git status`, latest commit and these agent notes first.

## Current implementation
- Reviewer identity, sessions and RBAC protect morphology review and license governance.
- License governance commit: `3f2f9d5`.
- License API:
  - `GET /v1/admin/morphology/licenses`
  - `GET /v1/admin/morphology/licenses/:datasetId/events`
  - `POST /v1/admin/morphology/licenses/:datasetId/decision`
- All license endpoints require `qke.morphology.license.review`; the permission is assigned only to `qke_administrator`.
- License approvals require both commercial-use and redistribution rights, an HTTPS terms URL, a saved terms snapshot, reviewer identity and rationale.
- Database trigger writes immutable `qke_morphology_license_events`.
- Bilingual admin page: `/[locale]/admin/morphology/licenses`; Next.js proxy forwards the HTTP-only session cookie as a server-side bearer token.
- Migration 010 is applied in Development. No external morphology dataset has been imported or approved.

## Current uncommitted follow-up
- `apps/web/src/components/admin/license-workbench.tsx`: refresh reloads the dataset list and preserves an existing rejected status rather than defaulting it to restricted.
- `tests/morphology-license-web.test.mjs`: 3 focused regression tests cover page access, proxy authentication and workbench refresh/status behavior.
- `docs/agent/STATUS.md`, `docs/agent/NEXT.md`, and this handoff were updated.
- Full root tests: 48/48 passed. Workspace typecheck and ESLint passed.
- Re-run the Next.js production build after resolving the stale/concurrent build lock. Do not remove another process's lock or terminate an unknown build.

## Verified database checks
- License governance PostgreSQL integration test passed.
- Authentication PostgreSQL integration test passed.
- Morphology review PostgreSQL integration test passed.

## Constraints
- Development only. Never touch Production or deploy it without fresh explicit approval.
- Do not create a real reviewer account or assign a real person's identity without explicit account-owner confirmation.
- Do not import synthetic morphology records, infer roots/lemmas, or approve external sources automatically.
