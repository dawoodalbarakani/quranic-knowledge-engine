import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { canManageCollections } from '@/lib/qke-patterns';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await authenticateBearer(request);
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageCollections(user.permissions)) return NextResponse.json({ error: 'Collection management permission required.' }, { status: 403 });
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid collection id.' }, { status: 400 });
  const url = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 50) || 50));
  const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0);
  try {
    const db = getDb();
    const result = await db.query(
      `SELECT surah_number,ayah_number,match_excerpt,match_metadata,position
       FROM qke_pattern_collection_qul_verses
       WHERE collection_id=$1
       ORDER BY position LIMIT $2 OFFSET $3`, [id,limit,offset]
    );
    const total = await db.query(
      'SELECT COUNT(*) AS total FROM qke_pattern_collection_qul_verses WHERE collection_id=$1',[id]
    );
    return NextResponse.json({ verses: result.rows, total: Number(total.rows[0]?.total ?? 0), limit, offset },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load matched verses.' }, { status: 500 });
  }
}
