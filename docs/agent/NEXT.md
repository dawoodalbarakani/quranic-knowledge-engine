# Next Tasks

1. Finish license workbench validation.
   - Re-run the web production build after the stale/concurrent Next.js build lock is cleared.
   - Run the full root test suite including license-web regression tests.
   - Verify the authenticated HTTP flow in a disposable Development test environment without creating a real reviewer identity.
2. Add automated HTTP-level coverage for the license endpoints: missing/invalid session (401), authenticated non-admin (403), admin list/events, and decision validation/audit.
3. Update operational security and API documentation for license governance, evidence snapshots, RBAC and the immutable event log.
4. Review deployment/runtime configuration for the admin workbench; keep API internal URL and reviewer session cookie server-side.
5. Resume licensed source intake only after the actual source file, exact schema, checksum and rights are confirmed by a human reviewer.

Do not import synthetic morphology records, approve sources automatically, or infer roots/lemmas. Development only; never deploy Production without fresh explicit approval.
