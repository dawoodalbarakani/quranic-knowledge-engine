# Quranic Knowledge Engine (Midad — QKE)

An evidence-first, multilingual Quranic knowledge engine for searching, studying, connecting, and reviewing Quranic text, morphology datasets, pattern collections, and LLM agent integrations.

**Status:** P0–P2 data/search foundation, NestJS API, and Next.js 16 bilingual application shell implemented. Fully integrated with MCP server (`apps/mcp`), OAuth 2.1 authentication (DCR + PKCE S256), full database management workbench, OpenAI plugins & skills, and Microsoft Fluent 2 mobile-first design system.

---

## Key Capabilities

1. **Quranic Knowledge & Search Engine**:
   - Evidence-first indexing of Uthmani text, surahs, ayahs, words, roots, and pattern collections.
   - Robust bilingual search (Arabic & English) with normalization and exact-match constraints.
2. **Full MCP Server (`apps/mcp`) & LLM Agent Integration**:
   - Supports ChatGPT, Claude, Gemini, and all MCP clients.
   - Authentication via Bearer tokens, API keys, and full OAuth 2.1 (Dynamic Client Registration RFC 7591, PKCE S256, token introspection RFC 7662).
   - Built-in MCP interactive terminal test sandbox & Skybridge widget preview (`window.openai`).
   - 5 Agent skills (`SKILL.md`) & 5 MCP prompt templates (`prompts/get`).
3. **Database Management & Admin Dashboard**:
   - Dual-driver database operations (`sqlite` + `postgres`) with read-only query guard, parameterized execution, schema inspection, and immutable table protection.
   - REST API (`/v1/admin/database`), BFF proxy (`/api/admin/database`), and Database Management Workbench UI (`/[locale]/admin/database`).
4. **Microsoft Fluent 2 Mobile-First Design System**:
   - Mobile-first design system applying Microsoft Fluent 2 principles: touch-friendly hit targets (`44px+`), single-elevation cards, acrylic/mica frosted headers, `tabular-nums`, and responsive layout adaptation.
5. **Deployment & DevOps**:
   - Docker containerization (`Dockerfile`), idempotent database migration runner (`scripts/run-migrations.mjs`), and Coolify automated Docker Compose deployment (`docker-compose.coolify.yml`).

---

## Tech Stack

- **Frontend**: Next.js 16 App Router, React 19, TypeScript, shadcn/ui, Tailwind CSS v4, next-intl (bilingual Arabic & English, RTL/LTR).
- **Backend & API**: NestJS 11, Node.js 22+, REST API routes, Server Actions, SQLite & PostgreSQL 17.
- **MCP & AI**: `@qke/mcp` protocol server, OpenAI plugin manifest, Skybridge widgets, and Agent skills.
- **DevOps**: Docker, Docker Compose, Coolify, GitHub Actions.

---

## Local Development

Requirements: Node.js 22+, pnpm 10+, Docker.

```bash
pnpm install
cp .env.example .env
docker compose up -d postgres redis
pnpm test
pnpm typecheck
pnpm lint
pnpm dev
```

The web application listens on `http://localhost:3000` (or `3001`), providing bilingual routes at `/ar` and `/en`.

---

## Testing & Verification

Run the comprehensive unit test suite:
```bash
node --test tests/*.test.mjs
```

Build the workspace and applications:
```bash
npm run mcp:build
npm run build --workspace=@qke/database
npm run build
```

---

## Documentation

- `docs/architecture/ARCHITECTURE.md`
- `docs/database/DATABASE-DESIGN.md`
- `docs/design-system/UI-UX-PRO-MAX.md`
- `docs/deployment/COOLIFY.md`
- `docs/SECURITY.md`
- `docs/ROADMAP.md`
