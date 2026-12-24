# QKE API

NestJS + TypeScript modular monolith. PostgreSQL is the only supported database; data access uses `pg` and parameterized SQL behind the `@qke/database` infrastructure adapter. No ORM is used.

Run `pnpm --filter @qke/api dev` after setting `DATABASE_URL` and applying `database/migrations`. Routes: `GET /health`, `GET /v1/search`, `GET /v1/search/words`, `GET /v1/collections`, `GET /v1/collections/:id/verses`, `GET /v1/verses/:surah/:ayah/words`, `GET /v1/words/:occurrenceId/analyses`, and `GET /v1/roots/:rootId/occurrences`.
