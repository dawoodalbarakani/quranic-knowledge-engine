# QKE API

Run `pnpm api:start` after setting `DATABASE_URL` and applying migrations. Endpoints: `GET /health`, `GET /v1/search`, `GET /v1/search/words`, `GET /v1/collections`, `GET /v1/collections/:id/verses`, and `GET /v1/verses/:surah/:ayah/words`, `GET /v1/words/:occurrenceId/analyses`, and `GET /v1/roots/:rootId/occurrences`. Root exploration returns only morphology analyses with `review_status=reviewed`.
