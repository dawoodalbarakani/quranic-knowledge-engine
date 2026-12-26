import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const url = new URL(request.url);
  const backendUrl = new URL('/v1/admin/mcp/bundle', url.origin);

  try {
    const res = await fetch(backendUrl.toString(), {
      method: 'GET',
      headers: {
        Cookie: `${SESSION_COOKIE}=${token}`
      },
      cache: 'no-store'
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({ error: 'Bundle download failed' }));
      return NextResponse.json(errJson, { status: res.status });
    }

    const zipBuffer = await res.arrayBuffer();
    return new NextResponse(zipBuffer, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="midad-openai-plugin-bundle.zip"',
        'Cache-Control': 'no-store'
      }
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Bundle download proxy failed' },
      { status: 500 }
    );
  }
}
