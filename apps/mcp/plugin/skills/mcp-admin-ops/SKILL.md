---
name: mcp-admin-ops
description: Administer Midad MCP credentials, OAuth clients, tool policies, user accounts, and audit logs with two-step confirmation.
---

# Safe MCP Administration & Operations

1. Run `mcp_status`, `quran_corpus_stats`, and `mcp_list_tools_policy` first for diagnostics.
2. Enforce least privilege when issuing API keys, Bearer PATs, or OAuth 2.1 clients.
3. Review every dry-run preview returned by sensitive tools before confirming via `confirmationToken` or `mcp_resolve_confirmation`.
4. Audit operations via `audit_query_logs` (sensitive values are always redacted).
