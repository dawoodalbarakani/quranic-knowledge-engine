# Deploying Midad (QKE) with Docker Compose & Coolify

This repository ships with a multi-stage `Dockerfile`, idempotent PostgreSQL migration runner (`scripts/run-migrations.mjs`), `docker-compose.coolify.yml`, and automatic GitHub Push deployment (`.github/workflows/deploy-coolify.yml`).

## 1. Coolify Resource Setup

1. Create a new **Docker Compose** resource in Coolify connected to this GitHub repository (`main` branch).
2. Set the Compose file path to:
   ```text
   docker-compose.coolify.yml
   ```
3. Assign your public domain (e.g. `https://midad.example.com`) to the `web` service (`port 3000`). Optionally expose the standalone `mcp` service (`port 3100`) on a subdomain or use the built-in `/mcp` route on `web`.

## 2. Required Coolify Environment Variables

Configure these secrets in Coolify's **Environment Variables** panel (never commit values to git):

- `POSTGRES_DB` (e.g., `qke`)
- `POSTGRES_USER` (e.g., `qke`)
- `POSTGRES_PASSWORD` (strong random secret)
- `QKE_MCP_TOKEN_PEPPER` (64+ character random hex/base64 secret)
- `APP_URL` (e.g., `https://midad.example.com`)
- `QKE_MCP_PUBLIC_URL` (same as `APP_URL` unless exposing standalone MCP subdomain)
- Optional initial admin bootstrap: `QKE_REVIEWER_EMAIL`, `QKE_REVIEWER_PASSWORD`, `QKE_REVIEWER_NAME`

## 3. Automatic Deployment on `git push` to `main`

1. In Coolify, open your resource **Webhooks** tab and copy the **Deploy Webhook URL** and create a **Deploy API Token**.
2. In GitHub **Settings -> Secrets and variables -> Actions**, add:
   - `COOLIFY_WEBHOOK_URL`
   - `COOLIFY_API_TOKEN`
3. Every push to `main` automatically runs tests, lint, and the production build in `.github/workflows/deploy-coolify.yml` and triggers Coolify to rebuild and roll out the stack with automatic PostgreSQL migrations on startup.
