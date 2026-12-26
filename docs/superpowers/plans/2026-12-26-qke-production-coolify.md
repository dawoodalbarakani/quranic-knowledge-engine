# QKE Production Coolify Implementation Plan

> Execute tasks in order. The approved design is based on main commit `74187e2b318faa61ad4559b98ed18f1a1164f980`.

**Goal:** Complete the existing Coolify deployment for https://midad.momken.com by adding the missing NestJS API service and hardening the existing migration, secrets, and build workflows.

**Chosen implementation:** Preserve the existing `Dockerfile` (Next.js + MCP) and `docker-compose.coolify.yml`; add an API image and migration job; improve the existing migration runner; keep the local `docker-compose.yml` unchanged.

**Design:** docs/superpowers/specs/2026-12-26-qke-production-coolify-design.md

## Safety boundaries
- Work only on `deploy/production-coolify`; never write to `main`.
- Do not deploy or run migrations against production during implementation.
- Do not configure production secrets in GitHub or commit secret values.
- Keep API, PostgreSQL, Redis, and MCP private; only route web to midad.momken.com.
- Preserve existing migration history and application data. Never rewrite historical SQL migrations.
- No implicit administrator bootstrap.

---

### Task 1 — Reconcile workspace package management

**Inspect / modify:**
- `package.json`
- `pnpm-lock.yaml`
- `pnpm-workspace.yaml` (create if required)
- `apps/api/package.json`
- `apps/web/package.json`
- `apps/mcp/package.json`
- `packages/database/package.json`
- `.github/workflows/ci.yml`
- `.github/workflows/deploy-coolify.yml`

- [ ] Verify the committed pnpm lockfile matches all workspace package manifests; identify whether missing `pnpm-workspace.yaml` or stale importer specs prevent frozen installation.
- [ ] Standardize on the already-used pnpm 10.26.0 toolchain rather than mixing npm install and pnpm frozen-lockfile.
- [ ] Add/repair workspace configuration and workspace dependency declarations only as needed; regenerate the lockfile only from the repository's actual manifests.
- [ ] Update Docker build and both workflows to use the same pinned pnpm version and frozen lockfile.
- [ ] Add `deploy/**` to CI push branches so this feature branch receives validation; ensure the deploy workflow still deploys only from main.
- [ ] Run frozen install, tests, typecheck, lint, and build. Record any pre-existing failures separately from regressions.
- [ ] Commit package-manager alignment.

### Task 2 — Add isolated NestJS API image

**Files:**
- Create: `Dockerfile.api`
- Create: `tests/production-api-docker.test.mjs`

- [ ] Add tests asserting Node 22 build/runtime, API workspace build, database workspace build, port 3001, non-root runtime, and a working healthcheck.
- [ ] Build the database workspace before the API workspace so `@qke/database` exports resolve to compiled `dist`.
- [ ] Build a multi-stage image from repository root; copy only required API runtime files, workspace package output, and production dependencies.
- [ ] Set `NODE_ENV=production`, `PORT=3001`, and listen on 0.0.0.0; install a small HTTP healthcheck client.
- [ ] Run the API image locally against a disposable PostgreSQL service; verify `GET /health` returns healthy only when PostgreSQL is reachable.
- [ ] Run Docker build and static tests; commit.

### Task 3 — Make existing migration runner serialized and integrity checked

**Files:**
- Modify: `scripts/run-migrations.mjs`
- Create: `tests/production-migrations.test.mjs`

**Compatibility requirements:**
- Keep the existing `qke_schema_migrations(version, applied_at)` ledger compatible.
- Add a nullable checksum column without dropping or renaming existing columns.
- Existing legacy rows with NULL checksum cannot prove historical file integrity. Establish their current source-file hash as a one-time baseline, emit a clear warning, and thereafter reject checksum drift.
- New migration rows record SHA-256 checksum.
- Acquire a stable PostgreSQL advisory lock on a dedicated session for the full migration run; always release it in a finally block.
- Preserve lexical migration order and current SQL transaction behavior (including migrations containing explicit BEGIN/COMMIT).

- [ ] Refactor the runner to export a testable migration function while preserving its CLI behavior and database readiness retry.
- [ ] Write tests for order, new migration apply, repeat invocation, legacy baseline, checksum mismatch rejection, lock serialization, and lock release after failure.
- [ ] Implement migration ledger upgrade and advisory locking with a dedicated PostgreSQL client.
- [ ] Verify all 12 current SQL migrations remain byte-for-byte unchanged.
- [ ] Run migration tests and the full test suite; commit.

### Task 4 — Extend the existing Coolify Compose stack

**Files:**
- Modify: `docker-compose.coolify.yml`
- Modify: `.env.example`
- Create: `tests/production-compose.test.mjs`

**Required service topology:**
- `postgres`: PostgreSQL 17, persistent volume, healthcheck, no published ports.
- `redis`: Redis 7, persistent volume, mandatory password, healthcheck using `REDISCLI_AUTH`, no published ports.
- `migrate`: one-shot container using the existing application image and migration script; wait for PostgreSQL health; complete successfully before application services start.
- `api`: build `Dockerfile.api`; private port 3001; `DATABASE_URL`; `CORS_ORIGINS=https://midad.momken.com`; healthcheck `GET /health`; depends on successful migration.
- `web`: retain existing `Dockerfile`; private exposed port 3000; set `QKE_API_INTERNAL_URL=http://api:3001`; set `MIGRATE_ON_BOOT=false`; depends on successful migration and API health.
- `mcp`: retain existing MCP image and private port 3100; set `MIGRATE_ON_BOOT=false`; wait for required dependencies.
- Only `web` receives Coolify domain mapping `https://midad.momken.com`.

- [ ] Add regression tests for service graph, healthchecks, required secrets, private-only services, one-shot migration dependency, web-to-API service URL, and web-only public routing.
- [ ] Add API and migrate services while preserving existing web/MCP behavior.
- [ ] Require `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, and `QKE_MCP_TOKEN_PEPPER`; document URL-safe random values. Keep reviewer bootstrap optional.
- [ ] Clean duplicate and stale variables in `.env.example`; retain only variables consumed by Compose or application configuration.
- [ ] Run `docker compose -f docker-compose.coolify.yml config` with disposable placeholder values and verify no host port is published for API, MCP, PostgreSQL, or Redis.
- [ ] Run Compose tests and local integration smoke tests; commit.

### Task 5 — CI and deployment documentation

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `.github/workflows/deploy-coolify.yml`
- Modify: `README.md` and/or create `docs/deployment/COOLIFY-PRODUCTION.md`

- [ ] CI validates frozen workspace install, tests, typecheck, lint, web/MCP build, API build, and production Compose configuration.
- [ ] Deployment workflow remains gated to main; do not add feature/deploy branches to its deployment job.
- [ ] Document Coolify source branch, Compose path `/docker-compose.coolify.yml`, web service domain mapping, required environment variables, backups, migration behavior, rollback, and DNS/TLS verification.
- [ ] State that `NEXT_PUBLIC_QKE_API_URL` remains same-origin/empty for the web app's own `/v1/*` Next.js routes; server-side NestJS proxy routes use `QKE_API_INTERNAL_URL`.
- [ ] Run all CI-equivalent commands locally and commit.

### Task 6 — Pre-deployment verification only

- [ ] Confirm branch head is based on the latest main and contains no unrelated changes.
- [ ] Build both images; run tests, typecheck, lint, and Compose validation.
- [ ] Verify only web maps to `https://midad.momken.com`; API, MCP, DB, and Redis remain private.
- [ ] Inspect Coolify application `tzfgkoxlooqrzq1cxbvxasrs` and prepare the exact update: branch `deploy/production-coolify`, Compose path `/docker-compose.coolify.yml`, and domain `web=https://midad.momken.com`.
- [ ] Do not apply the Coolify update, inject secrets, run production migrations, or trigger deployment until the user separately approves that exact production change.
