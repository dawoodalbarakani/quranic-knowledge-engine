# Security Baseline

- Keep secrets in environment variables or secret managers; never commit .env.
- Use a non-superuser database role for application runtime.
- Parameterize all SQL.
- Validate import file sizes and JSON structure before processing.
- Avoid logging full Quran text unnecessarily and never log secrets.
- Apply least privilege to CI and GitHub workflows.
- Production deployment is out of scope for P0/P1.

## Reviewer identity and authentication

- Reviewer accounts are individual PostgreSQL records. Passwords use salted scrypt hashes; plaintext passwords are never stored.
- Session bearer values are random, returned once at login, and only SHA-256 digests are persisted. Sessions expire after eight hours and can be revoked.
- Login attempts are throttled by hashed email and IP identifiers over a rolling 15-minute window (10 per email, 30 per IP). Failed attempts use a generic response to reduce account enumeration.
- Reviewer login: `POST /v1/auth/login`; current session: `POST /v1/auth/me`; logout: `POST /v1/auth/logout`. Protected routes require an `Authorization: Bearer <token>` header.
- The bilingual reviewer console is available at `/[locale]/review/morphology`; the web tier stores the API bearer value only in an HTTP-only, same-site cookie and proxies authenticated requests server-side.
- Provision accounts from a trusted Development shell using environment variables and `pnpm --filter @qke/api reviewer:create`. Never pass credentials as command-line arguments or commit them.
- The provisioning command assigns exactly one selected role and revokes all existing sessions when resetting an account password.
- No reviewer account is created automatically. Assign a real reviewer identity only after the account owner and role are confirmed.

## Morphology review and decisions

- `GET /v1/review/morphology` and `GET /v1/review/morphology/:analysisId/events` require `qke.morphology.review.read`.
- `POST /v1/review/morphology/:analysisId/decision` requires the separate `qke.morphology.review.decide` permission. The body accepts only `decision: "reviewed" | "rejected"` and a rationale of 10–4000 characters.
- Decisions lock the analysis row in a PostgreSQL transaction. Only `unreviewed` and `suggested` analyses can receive a final decision; duplicate or concurrent final decisions are rejected.
- Approving an analysis is additionally gated by database constraints: its source claim must be approved, at least one source reference must exist, and any linked dataset must have approved licensing. Rejection does not publish the analysis.
- Review events are immutable. Each decision stores the authenticated reviewer UUID, reviewer email label, rationale, prior/new state, timestamp, and the claim's source reference when available.
- Public root occurrence queries remain limited to reviewed analyses with approved claim provenance and approved dataset rights. Reviewer access does not make unapproved analyses public.
