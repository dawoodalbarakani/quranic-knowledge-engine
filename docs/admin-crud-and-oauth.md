# Admin CRUD and OAuth consent

## Admin CRUD architecture

The admin database workbench uses the existing shadcn/ui component set and adapts the page composition, responsive sidebar/dashboard patterns, row actions, and dialog-driven CRUD flow from the MIT-licensed [`satnaing/shadcn-admin`](https://github.com/satnaing/shadcn-admin) template. Table behavior follows the shadcn data-table approach: schema-aware columns, search, server pagination, and explicit row actions. The template is a React/Vite application, so its router and application shell are not copied into this Next.js App Router project.

CRUD is schema-driven but restricted to an explicit 27-table allowlist mirrored in the API and MCP layers; the remaining 33 tables are inspect-only or managed through dedicated workflows. The allowlist currently covers source/provenance, claims, lexical/morphology content, topics, thematic collections, entities/relations, chronology, reports/assessments, pattern collections, and reading bookmarks. Every table outside that allowlist remains inspectable but read-only. Quran text/word seed tables, QUL import/search projections, OAuth credentials/tokens/codes, users/RBAC, audit events, review events, migration history, and import staging are intentionally not directly mutable.

### API

- `GET /v1/admin/database` returns the database/table overview.
- `GET /v1/admin/database?table=<table>&page=<n>&pageSize=<n>&search=<text>` returns schema, indexes, foreign keys, and paginated rows.
- `POST /v1/admin/database` creates a record (`{ table, values }`).
- `PATCH /v1/admin/database` updates a record (`{ table, primaryKey, values }`).
- `DELETE /v1/admin/database` deletes a record (`{ table, primaryKey }`).

All endpoints require an authenticated administrator with `qke.mcp.manage`. Identifiers are validated against the live PostgreSQL catalog, values are parameterized, generated/identity and primary-key columns are protected during updates, secret hash columns are never writable, and secret values are redacted in responses. Composite primary keys are supported. Foreign-key constraints remain authoritative.

### MCP

- `db_create_row`, `db_update_row`, and `db_delete_record` expose the same schema-driven CRUD operations.
- All writes require `db:admin` and the normal two-step confirmation workflow.
- Read-only, system, and seed tables are rejected by the same explicit allowlist. Existing read and inspection tools remain available.

## OAuth consent

The `/oauth/consent` page is a self-contained, no-script consent screen. It identifies the signed-in account, client ID and registration source, redirect host, PKCE context, and elevated/unverified-client warnings. Scope checkboxes let the user grant only selected scopes; deny remains a first-class action. The page remains responsive, Arabic RTL/English LTR, no-store, and constrained by the existing CSP and CSRF cookie flow.

## Template references

- Admin layout and CRUD interaction reference: https://github.com/satnaing/shadcn-admin (MIT).
- shadcn data-table patterns: https://ui.shadcn.com/docs/components/radix/data-table.
