---
name: morphology-governance
description: Inspect morphology review queues, provenance trails, and dataset licensing before approving scholarly analyses.
---

# Morphology Review & License Governance

1. Inspect pending items with `morphology_review_queue` and prior events with `morphology_analysis_history`.
2. Verify source dataset license eligibility with `licenses_list` prior to approvals.
3. Provide concise, evidence-based `rationale` for every `morphology_submit_decision` and `licenses_submit_decision` call and complete confirmation before mutating state.
