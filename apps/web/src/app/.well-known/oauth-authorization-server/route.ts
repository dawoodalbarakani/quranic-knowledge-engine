import { NextResponse } from 'next/server';
import { getAuthorizationServerMetadata, getPublicBaseUrl } from '@qke/mcp';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const baseUrl = getPublicBaseUrl(request.url);
  return NextResponse.json(getAuthorizationServerMetadata(baseUrl), {
    headers: { 'Cache-Control': 'no-store' }
  });
}
