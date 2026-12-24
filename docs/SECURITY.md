# Security Baseline

- Keep secrets in environment variables or secret managers; never commit .env.
- Use a non-superuser database role for application runtime.
- Parameterize all SQL.
- Validate import file sizes and JSON structure before processing.
- Avoid logging full Quran text unnecessarily and never log secrets.
- Apply least privilege to CI and GitHub workflows.
- Production deployment is out of scope for P0/P1.
