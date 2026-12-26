import { NextResponse } from 'next/server';
import JSZip from 'jszip';
import {
  MIDAD_SKILLS,
  buildPluginManifest,
  buildMcpClientConfig,
  getPublicBaseUrl
} from '@qke/mcp';
import { authenticateBearer } from '@/lib/qke-auth';
import { canManageMcp } from '@/lib/qke-mcp-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageMcp(reviewer.permissions)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });

  const baseUrl = getPublicBaseUrl(request.url);
  const zip = new JSZip();

  // 1. OpenAI Plugin Manifest
  zip.file('manifest.json', JSON.stringify(buildPluginManifest(baseUrl), null, 2));

  // 2. MCP Client Configuration
  zip.file('mcp.json', JSON.stringify(buildMcpClientConfig(baseUrl), null, 2));

  // 3. Agent Skills (SKILL.md)
  for (const skill of MIDAD_SKILLS) {
    zip.file(`skills/${skill.name}/SKILL.md`, skill.markdown);
  }

  // 4. Developer README
  const readmeContent = `# Midad — OpenAI & Codex Plugin Bundle

This ZIP archive contains the complete OpenAI Agent Plugin and Model Context Protocol (MCP) configuration bundle for the Midad Quranic Knowledge Engine.

## Contents
- \`manifest.json\`: OpenAI Agent Plugin JSON manifest pointing to \`mcp.json\` and skill definitions.
- \`mcp.json\`: Streamable HTTP MCP server connection config with OAuth 2.1 discovery endpoints.
- \`skills/\`: Complete set of Markdown agent skills for Quran research, pattern analysis, morphology governance, MCP administration, and database operations.

## Integration Guide (OpenAI / ChatGPT / Codex / Claude / Gemini)
1. Mount the MCP server endpoint at \`${baseUrl}/mcp\`.
2. Configure authentication using Bearer tokens, API keys, or OAuth 2.1 (Dynamic Client Registration RFC 7591, PKCE S256).
3. Import the skill files into your LLM agent workspace to guide tool invocation and evidence citation.
`;

  zip.file('README.md', readmeContent);

  const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });

  return new NextResponse(zipBytes.buffer as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="midad-openai-plugin-bundle.zip"',
      'Cache-Control': 'no-store'
    }
  });
}
