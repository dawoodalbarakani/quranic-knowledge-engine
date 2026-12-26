# Midad Web Application (`apps/web`)

Next.js 16 App Router + TypeScript + next-intl + shadcn/ui + Tailwind CSS v4, built with Microsoft Fluent 2 mobile-first design principles.

## Core Features
- **Bilingual Interface**: Arabic (`/ar`) and English (`/en`) routes with automatic RTL/LTR root document direction.
- **Fluent 2 Mobile-First UI**: Touch-friendly hit targets (`44px+`), single-elevation cards, acrylic frosted headers, and smooth responsive layout adaptation.
- **Admin & Governance Workbenches**:
  - MCP Server Workbench & Interactive Terminal Test Sandbox (`/admin/mcp`)
  - Database Management Console (`/admin/database`)
  - Morphology Review Queue & Source License Management (`/review/morphology`, `/admin/morphology/licenses`)
  - User Role Management (`/admin/users`)
- **Immutable Quran corpus**: Repository-managed Uthmani verse and word resources are seeded into PostgreSQL during deployment; there is no runtime JSON upload console.
- **OAuth 2.1 Authorization & Consent**: Interactive consent page with scope selector and DCR security warnings (`/oauth/consent`).

## Development & Build
```bash
npm run dev
npm run build
```
