# QKE Production Deployment Design — Coolify

**Baseline:** main commit `74187e2b318faa61ad4559b98ed18f1a1164f980` (2026-12-26).

## Intent
Complete the existing Coolify deployment at https://midad.momken.com by extending the production stack already present in the repository. Preserve the local development Compose file and existing web/MCP image architecture.

## Main-branch findings
- `Dockerfile` already builds the Next.js standalone web app and MCP server on Node 22; runtime is non-root and includes a healthcheck.
- `docker-compose.coolify.yml` already defines `web`, `mcp`, `postgres`, and `redis`, named volumes, private database/cache services, and required secrets.
- `docker/entrypoint.sh` runs `scripts/run-migrations.mjs` at web container boot when `MIGRATE_ON_BOOT=true`.
- `scripts/run-migrations.mjs` exists and creates `qke_schema_migrations(version, applied_at)`, but it has no advisory lock or migration checksums.
- `apps/api` is a separate NestJS service, but it is missing from the production Compose stack. Several Next.js server routes proxy to it through `QKE_API_INTERNAL_URL`; that variable currently falls back to localhost and is not set in Compose.
- Browser-facing search and read routes under `apps/web/src/app/v1` are implemented in Next.js and use the web app's own database adapter; they should remain on the web service.
- `apps/api` listens on `PORT` (default 3000), has `GET /health`, and depends on the built `@qke/database` workspace package.
- The current production Compose Redis service has no password. Redis is not exposed with a host port, but authentication should still be enabled.
- `.env.example` contains duplicate PostgreSQL entries and stale/unused migration variables.
- The deployment workflow builds with npm while the separate CI workflow uses pnpm; the repo has `pnpm-lock.yaml` but no `pnpm-workspace.yaml` at this revision. This mismatch must be resolved or documented and tested.
- The current Coolify application points at `main` and `/docker-compose.yaml`; the repository's existing production file is `/docker-compose.coolify.yml`.

## Chosen architecture
Extend existing files rather than create a second production deployment stack:
- Keep `Dockerfile` as the web + MCP image.
- Add `Dockerfile.api` for NestJS API and the `@qke/database` workspace package.
- Extend `docker-compose.coolify.yml` with `api` and a one-shot `migrate` service.
- The one-shot migration service runs before `web`, `api`, and `mcp`; disable migration-on-boot for long-running services to avoid concurrent migration races.
- Web listens on 3000; API listens on 3001 on the private Compose network.
- Set `QKE_API_INTERNAL_URL=http://api:3001` for Next.js server-side proxy routes.
- Keep browser-facing Next.js `/v1/*` routes on the web container; do not expose the Nest API directly unless a separate public API requirement is explicitly approved.
- Route `https://midad.momken.com` to `web:3000` only.
- Keep PostgreSQL 17 and Redis 7 private with named persistent volumes. Require a URL-safe strong PostgreSQL password and Redis password supplied through Coolify secrets.
- Keep MCP private unless a separate public MCP route/domain is explicitly configured.
- Enhance the existing migration runner with a PostgreSQL advisory lock and SHA-256 checksums while maintaining compatibility with the existing migration ledger. Existing legacy rows without checksums require a documented one-time baseline policy; never rewrite historical SQL migrations.

## Security and operational boundaries
- Never commit production secrets or print them in logs.
- No public host ports for PostgreSQL, Redis, or NestJS API.
- Require `QKE_MCP_TOKEN_PEPPER`, `POSTGRES_PASSWORD`, and `REDIS_PASSWORD`; do not use development credentials.
- Keep administrator/reviewer bootstrap credentials optional and do not create an administrator implicitly.
- Do not apply migrations to the production database during implementation.
- Do not trigger deployment or change production runtime configuration until the final configuration and secret requirements are reviewed and separately approved.
- Do not change `main`; work only on `deploy/production-coolify`.

## Acceptance criteria
1. Existing web/MCP Docker image still builds and passes its healthcheck.
2. API Docker image builds from repository root and runs non-root on port 3001.
3. Compose includes web, api, mcp, migrate, postgres, redis; only web is routed publicly.
4. `web` can reach API through `http://api:3001`; API and web health checks correctly reflect database readiness.
5. Migrations run once before long-running app services; migration lock and checksum behavior are covered by tests.
6. PostgreSQL and Redis have persistent volumes and no public port mappings; Redis requires authentication.
7. Compose config validation succeeds with validation-only placeholder values.
8. Existing local `docker-compose.yml` remains unchanged.
9. npm/pnpm workflow mismatch is addressed without silently regenerating or dropping the committed lockfile.
10. No production deployment is triggered during implementation.
