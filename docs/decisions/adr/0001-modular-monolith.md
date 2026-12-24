# ADR-0001: Modular Monolith

Status: Accepted

Decision: Implement QKE as a TypeScript modular monolith with explicit bounded contexts and ports/adapters.

Reasons: Strong transactional consistency across sourced claims, lower operational complexity, simpler local development and no evidence yet for independently deployed services.

Consequences: Enforce dependency boundaries in code and tests; extract services only when scale or team boundaries justify it.
