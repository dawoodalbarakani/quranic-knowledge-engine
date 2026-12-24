# Security Baseline

- Keep secrets in environment variables or secret managers; never commit .env.
- Use a non-superuser database role for application runtime.
- Parameterize all SQL.
- Validate import file sizes and JSON structure before processing.
- Avoid logging full Quran text unnecessarily and never log secrets.
- Apply least privilege to CI and GitHub workflows.
- Production deployment is out of scope for P0/P1.

## Morphology reviewer API (development milestone)

- `GET /v1/review/morphology` and its audit-event subroute are protected by a fail-closed bearer-token guard.
- Configure `QKE_REVIEWER_API_TOKEN` with a high-entropy secret through the Development secret environment; never commit the value or expose it through `NEXT_PUBLIC_*` variables.
- The guard uses constant-time comparison after checking token length. If the variable is unset, reviewer routes return service unavailable rather than becoming public.
- This is a temporary single-secret access gate for read-only development review. It is not user identity or RBAC. Do not add review mutations, trust client-supplied reviewer labels, or expose this API publicly until identity, role permissions, session lifecycle and attributable audit policy are implemented.
