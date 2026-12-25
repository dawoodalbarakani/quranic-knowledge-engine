import { handleOAuthIntrospectRequest, type McpDb } from '@qke/mcp';
import { getDb } from '@/lib/qke-db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  return handleOAuthIntrospectRequest(getDb() as unknown as McpDb, request);
}

export async function OPTIONS(request: Request) {
  return handleOAuthIntrospectRequest(getDb() as unknown as McpDb, request);
}
