# Next Tasks

1. Add proper reviewer identity and RBAC/session authentication before any review mutation endpoint or public review UI.
   - Define reviewer roles/permissions and identity provenance.
   - Keep secrets out of browser bundles and logs.
   - Require a human reviewer identity for audit attribution; do not trust a client-supplied reviewer label.
2. Add integration tests against a disposable PostgreSQL database for review queue provenance and audit-history queries.
3. Implement review decision commands only after identity/RBAC is in place.
   - Require rationale and approved source claim/reference.
   - Respect dataset license gates and immutable audit events.
   - Test reviewed/rejected transitions and public approved-only visibility.
4. Build bilingual Arabic/English reviewer workbench against the protected API after the auth flow exists.
5. Resume licensed source intake only after the actual source file, exact schema, checksum and rights are confirmed.

Do not import synthetic morphology records or infer roots/lemmas.
