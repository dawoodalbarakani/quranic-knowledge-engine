import { handleMcpHttpRequest, type McpDb } from '@qke/mcp';
import { getDb } from '@/lib/qke-db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function asMcpDb(): McpDb {
  return getDb() as unknown as McpDb;
}

export async function GET(request: Request) {
  return handleMcpHttpRequest(asMcpDb(), request);
}

export async function POST(request: Request) {
  return handleMcpHttpRequest(asMcpDb(), request);
}

export async function DELETE(request: Request) {
  return handleMcpHttpRequest(asMcpDb(), request);
}

export async function OPTIONS(request: Request) {
  return handleMcpHttpRequest(asMcpDb(), request);
}
