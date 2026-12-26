import type { McpPromptDefinition, McpResourceDefinition } from './types.js';

export interface SkillDoc {
  id: string;
  name: string;
  titleAr: string;
  titleEn: string;
  description: string;
  markdown: string;
}

export const MIDAD_SKILLS: SkillDoc[] = [
  {
    id: 'quran-research',
    name: 'quran-research',
    titleAr: 'مهارة البحث القرآني الموثق',
    titleEn: 'Verified Quran Research',
    description: 'Search, retrieve, and cite exact Uthmani Quran text and verified word analyses without fabrication.',
    markdown: `---
name: quran-research
description: Query Midad Quranic Knowledge Engine faithfully for exact Uthmani verses, word positions, and verified morphology.
---

# Verified Quran Research

1. Always verify verses using \`quran_get_ayah\`, \`search_verses\`, or \`search_words\` before quoting any Quranic text.
2. Never paraphrase or invent Arabic diacritics; copy \`text_original\` verbatim and cite exact \`surah:ayah\` coordinates.
3. For word morphology, call \`quran_get_word_analysis\`. If no reviewed analysis exists in the database, state honestly that no verified analysis is indexed yet—never fabricate roots or lemmas.
4. When answering thematic or lexical questions, cross-check exact totals returned by \`search_verses\` or \`search_words\` and report pagination bounds clearly.
`
  },
  {
    id: 'pattern-analysis',
    name: 'pattern-analysis',
    titleAr: 'مهارة اكتشاف وتحليل الأنماط القرآنية',
    titleEn: 'Quranic Pattern Discovery & Analysis',
    description: 'Scan imported verses deterministically for openings/endings, draft collections, and curate metadata.',
    markdown: `---
name: pattern-analysis
description: Discover, analyze, draft, and enhance Quranic pattern collections deterministically using Midad MCP tools.
---

# Pattern Discovery & Analysis

1. Use \`collections_analyze_candidates\` first to preview real n-gram occurrences (\`verse_opening\`, \`verse_ending\`, \`surah_ending\`) with zero database mutation.
2. Persist approved candidate scans as drafts via \`collections_generate_drafts\` (existing published collections are never overwritten).
3. Create custom phrase collections via \`collections_create\`; zero-match patterns are rejected automatically.
4. Enhance titles and scholarly descriptions with \`collections_update\`, then request publication via \`collections_set_status\`.
5. Remember that publishing, rejecting, retiring, or deleting a collection requires explicit confirmation (\`confirmationToken\` or human approval in \`/admin/mcp\`).
`
  },
  {
    id: 'morphology-governance',
    name: 'morphology-governance',
    titleAr: 'مهارة حوكمة الصرف والتراخيص',
    titleEn: 'Morphology Review & License Governance',
    description: 'Collaborate on morphology review queues, provenance checks, and dataset license eligibility decisions.',
    markdown: `---
name: morphology-governance
description: Inspect morphology review queues, provenance trails, and dataset licensing before approving scholarly analyses.
---

# Morphology Review & License Governance

1. Inspect pending items with \`morphology_review_queue\` and review prior events with \`morphology_analysis_history\`.
2. Before approving an analysis, verify its source dataset license via \`licenses_list\`.
3. Every \`morphology_submit_decision\` and \`licenses_submit_decision\` call requires a concise, evidence-based \`rationale\` and triggers a two-step confirmation preview.
4. Summarize before/after status clearly to the reviewer before completing confirmation.
`
  },
  {
    id: 'mcp-admin-ops',
    name: 'mcp-admin-ops',
    titleAr: 'مهارة الإدارة الآمنة لخادم MCP',
    titleEn: 'Safe MCP Administration & Operations',
    description: 'Operate users, roles, API keys, OAuth 2.1 clients, tool policies, confirmations, and immutable audit logs.',
    markdown: `---
name: mcp-admin-ops
description: Administer Midad MCP credentials, OAuth clients, tool policies, user accounts, and audit logs with two-step confirmation.
---

# Safe MCP Administration & Operations

1. Start diagnostics with \`mcp_status\`, \`quran_corpus_stats\`, and \`mcp_list_tools_policy\`.
2. Follow least privilege: issue API keys, Bearer PATs, and OAuth 2.1 clients with only the scopes needed for the task.
3. All destructive or privileged tools (\`users_update_status_or_roles\`, \`mcp_update_tool_policy\`, \`mcp_manage_credential\`, \`imports_reindex_search\`, etc.) first return a dry-run preview and \`confirmationToken\`. Present the preview clearly before re-invoking with confirmation.
4. Audit changes and anomalies using \`audit_query_logs\`—sensitive tokens and passwords are always redacted.
`
  },
  {
    id: 'db-admin-ops',
    name: 'db-admin-ops',
    titleAr: 'مهارة إدارة وصيانة قاعدة البيانات',
    titleEn: 'Database Administration & Safe SQL',
    description: 'Inspect schema health, browse tables, run read-only diagnostics, and execute guarded maintenance.',
    markdown: `---
name: db-admin-ops
description: Inspect Midad SQLite/PostgreSQL schema health, analyze tables, run read-only queries, and request confirmed maintenance.
---

# Database Administration & Safe SQL

1. Begin with \`db_overview\` and \`db_list_tables\` to understand the active driver, storage metrics, migrations, and row counts.
2. Inspect schemas, foreign keys, and redacted sample rows with \`db_inspect_table\` before writing any SQL.
3. Prefer \`db_query_readonly\` (\`SELECT\` / \`WITH\` / \`EXPLAIN\`) for diagnostics; secret hashes are always redacted.
4. \`db_execute_write\` and \`db_maintenance\` require \`db:admin\` and return a two-step \`confirmationToken\`; DDL and immutable audit log edits are strictly blocked.
`
  }
];

export function buildPluginManifest(baseUrl: string) {
  const clean = baseUrl.replace(/\/+$/, '');
  return {
    $schema: 'https://openai.com/schemas/agent-plugin/v1/plugin.json',
    name: 'midad-quranic-knowledge-engine',
    displayName: 'Midad — Quranic Knowledge Engine',
    description: 'Evidence-first Quranic research, Arabic pattern discovery, morphology review, and full administrative MCP platform.',
    version: '1.0.0',
    author: { name: 'Midad QKE' },
    homepage: `${clean}/ar`,
    mcpServers: './mcp.json',
    skills: MIDAD_SKILLS.map((s) => `./skills/${s.id}/SKILL.md`),
    extensions: {
      'com.openai.interface': {
        category: 'Research & Knowledge',
        capabilities: ['Interactive', 'Read', 'Write', 'Admin'],
        defaultPrompt: 'Search verified Uthmani verses and explore Quranic pattern collections using Midad.',
        locale: ['ar', 'en']
      }
    }
  };
}

export function buildMcpClientConfig(baseUrl: string) {
  const clean = baseUrl.replace(/\/+$/, '');
  return {
    mcpServers: {
      midad: {
        type: 'streamable-http',
        url: `${clean}/mcp`,
        auth: {
          type: 'oauth2',
          protectedResourceMetadata: `${clean}/.well-known/oauth-protected-resource`,
          authorizationServerMetadata: `${clean}/.well-known/oauth-authorization-server`
        }
      }
    }
  };
}

export const PLUGIN_RESOURCES: McpResourceDefinition[] = [
  {
    uri: 'plugin://midad/manifest',
    name: 'OpenAI / Codex Plugin Manifest',
    description: 'Agent Plugin JSON manifest connecting ChatGPT and Codex to Midad MCP.',
    mimeType: 'application/json'
  },
  {
    uri: 'plugin://midad/mcp.json',
    name: 'Midad MCP Connection Config',
    description: 'Streamable HTTP + OAuth 2.1 discovery configuration for MCP clients.',
    mimeType: 'application/json'
  },
  ...MIDAD_SKILLS.map((s) => ({
    uri: `skill://midad/${s.id}`,
    name: `Skill: ${s.titleEn}`,
    description: s.description,
    mimeType: 'text/markdown'
  }))
];

export function readPluginResource(uri: string, baseUrl: string): { text: string; mimeType: string } | null {
  if (uri === 'plugin://midad/manifest') {
    return { text: JSON.stringify(buildPluginManifest(baseUrl), null, 2), mimeType: 'application/json' };
  }
  if (uri === 'plugin://midad/mcp.json') {
    return { text: JSON.stringify(buildMcpClientConfig(baseUrl), null, 2), mimeType: 'application/json' };
  }
  if (uri.startsWith('skill://midad/')) {
    const id = uri.slice('skill://midad/'.length);
    const skill = MIDAD_SKILLS.find((s) => s.id === id);
    if (skill) return { text: skill.markdown, mimeType: 'text/markdown' };
  }
  return null;
}

export const MCP_PROMPTS: McpPromptDefinition[] = [
  {
    name: 'research_ayah',
    description: 'Retrieve an ayah verbatim with word-level context and verified morphology status.',
    arguments: [
      { name: 'surah', description: 'Surah number (1-114)', required: true },
      { name: 'ayah', description: 'Ayah number', required: true }
    ]
  },
  {
    name: 'analyze_pattern_collection',
    description: 'Inspect a Quranic pattern collection and summarize its recurring structure and citations.',
    arguments: [{ name: 'query', description: 'Collection ID, slug, or keyword', required: true }]
  },
  {
    name: 'review_morphology_entry',
    description: 'Prepare an evidence-backed review assessment for a pending morphology analysis entry.',
    arguments: [{ name: 'analysisId', description: 'Word analysis ID', required: false }]
  },
  {
    name: 'admin_governance_checklist',
    description: 'Run a full health, corpus, tool policy, and audit log diagnostic check.',
    arguments: []
  },
  {
    name: 'database_health_audit',
    description: 'Inspect active database driver, storage size, schema tables, and key row counts without mutations.',
    arguments: [{ name: 'domain', description: 'Optional domain filter (quran, morphology, collections, auth_rbac, mcp_ops)', required: false }]
  }
];

export function getPromptMessages(name: string, args: Record<string, string>) {
  switch (name) {
    case 'research_ayah':
      return [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Call quran_get_ayah for surah ${args.surah || '1'} ayah ${args.ayah || '1'}. Quote the exact Uthmani text verbatim, cite ${args.surah || '1'}:${args.ayah || '1'}, and note whether verified morphology analyses exist.`
          }
        }
      ];
    case 'analyze_pattern_collection':
      return [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Search collections with collections_list for "${args.query || ''}", inspect the top match with collections_get, and summarize recurring linguistic patterns with exact surah:ayah citations.`
          }
        }
      ];
    case 'review_morphology_entry':
      return [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Check licenses_list and morphology_review_queue${args.analysisId ? ` focusing on analysis ${args.analysisId}` : ''}. Do NOT submit a decision until presenting provenance and rationale for confirmation.`
          }
        }
      ];
    case 'admin_governance_checklist':
      return [
        {
          role: 'user',
          content: {
            type: 'text',
            text: 'Run mcp_status, quran_corpus_stats, mcp_list_tools_policy, mcp_list_confirmations, and audit_query_logs (limit 20) to produce a concise operational health report.'
          }
        }
      ];
    case 'database_health_audit':
      return [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Run db_overview and db_list_tables${args.domain ? ` filtered by domain "${args.domain}"` : ''}, then summarize storage health, applied migrations, and any stale or abnormal table counts.`
          }
        }
      ];
    default:
      return null;
  }
}

export function buildDownloadablePluginBundle(baseUrl: string) {
  return {
    manifest: buildPluginManifest(baseUrl),
    mcpConfig: buildMcpClientConfig(baseUrl),
    skills: MIDAD_SKILLS.map((s) => ({
      path: `skills/${s.id}/SKILL.md`,
      titleAr: s.titleAr,
      titleEn: s.titleEn,
      description: s.description,
      content: s.markdown
    }))
  };
}
