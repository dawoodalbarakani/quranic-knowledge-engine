import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { importQuranDatasets } from '@/lib/qke-quran-importer';

export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per file (full Uthmani JSON is ~10-14 MB)

export async function GET(request: Request) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!reviewer.permissions.includes('qke.quran.import')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  try {
    const db = getDb();
    const [batches, verseCount, wordCount] = await Promise.all([
      db.query<{
        id: string;
        source_filename: string | null;
        source_sha256: string | null;
        importer_version: string | null;
        status: string;
        report: string | null;
        created_at: string | null;
        completed_at: string | null;
      }>(
        `SELECT id, source_filename, source_sha256, importer_version, status, report, created_at, completed_at
         FROM import_batches
         ORDER BY COALESCE(completed_at, created_at, '') DESC
         LIMIT 50`
      ),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_search_verse_documents'),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_search_word_documents')
    ]);

    const parsed = batches.rows.map((row) => {
      let report: Record<string, unknown> | null = null;
      if (row.report) {
        try {
          report = JSON.parse(row.report) as Record<string, unknown>;
        } catch {
          report = null;
        }
      }
      return {
        ...row,
        report
      };
    });

    return NextResponse.json(
      {
        batches: parsed,
        totals: {
          verses: Number(verseCount.rows[0]?.c ?? 0),
          words: Number(wordCount.rows[0]?.c ?? 0)
        }
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load import batches.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!reviewer.permissions.includes('qke.quran.import')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  let versesRaw: Buffer;
  let wordsRaw: Buffer;
  let versesFilename = 'verses.json';
  let wordsFilename = 'words.json';
  let sourceTitle: string | undefined;
  let expectedVersesSha256: string | null = null;
  let expectedWordsSha256: string | null = null;
  let dryRun = false;

  const contentType = request.headers.get('content-type') ?? '';
  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const versesFile = form.get('verses');
      const wordsFile = form.get('words');
      if (!(versesFile instanceof File) || !(wordsFile instanceof File)) {
        return NextResponse.json({ error: 'Both verses and words JSON files are required.' }, { status: 400 });
      }
      if (versesFile.size === 0 || wordsFile.size === 0) {
        return NextResponse.json({ error: 'Uploaded files must not be empty.' }, { status: 400 });
      }
      if (versesFile.size > MAX_UPLOAD_BYTES || wordsFile.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: 'Each JSON file must be 25 MB or smaller.' }, { status: 413 });
      }
      versesFilename = versesFile.name || 'verses.json';
      wordsFilename = wordsFile.name || 'words.json';
      versesRaw = Buffer.from(await versesFile.arrayBuffer());
      wordsRaw = Buffer.from(await wordsFile.arrayBuffer());
      const titleField = form.get('sourceTitle');
      if (typeof titleField === 'string' && titleField.trim()) sourceTitle = titleField.trim();
      const ev = form.get('expectedVersesSha256');
      if (typeof ev === 'string' && ev.trim()) expectedVersesSha256 = ev.trim();
      const ew = form.get('expectedWordsSha256');
      if (typeof ew === 'string' && ew.trim()) expectedWordsSha256 = ew.trim();
      dryRun = String(form.get('dryRun') ?? '') === 'true';
    } else {
      const body = (await request.json()) as Record<string, unknown>;
      if (typeof body.versesJson !== 'string' || typeof body.wordsJson !== 'string') {
        return NextResponse.json({ error: 'versesJson and wordsJson strings are required.' }, { status: 400 });
      }
      versesRaw = Buffer.from(body.versesJson, 'utf8');
      wordsRaw = Buffer.from(body.wordsJson, 'utf8');
      if (versesRaw.byteLength > MAX_UPLOAD_BYTES || wordsRaw.byteLength > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: 'Each JSON payload must be 25 MB or smaller.' }, { status: 413 });
      }
      if (typeof body.versesFilename === 'string' && body.versesFilename.trim()) versesFilename = body.versesFilename.trim();
      if (typeof body.wordsFilename === 'string' && body.wordsFilename.trim()) wordsFilename = body.wordsFilename.trim();
      if (typeof body.sourceTitle === 'string' && body.sourceTitle.trim()) sourceTitle = body.sourceTitle.trim();
      if (typeof body.expectedVersesSha256 === 'string' && body.expectedVersesSha256.trim()) {
        expectedVersesSha256 = body.expectedVersesSha256.trim();
      }
      if (typeof body.expectedWordsSha256 === 'string' && body.expectedWordsSha256.trim()) {
        expectedWordsSha256 = body.expectedWordsSha256.trim();
      }
      dryRun = body.dryRun === true;
    }
  } catch {
    return NextResponse.json({ error: 'Could not read upload payload.' }, { status: 400 });
  }

  try {
    const result = await importQuranDatasets({
      versesRaw,
      wordsRaw,
      versesFilename,
      wordsFilename,
      sourceTitle,
      expectedVersesSha256,
      expectedWordsSha256,
      dryRun
    });
    const status = result.ok ? (result.dryRun || result.idempotentReplay ? 200 : 201) : 400;
    return NextResponse.json(result, { status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Quran dataset import failed.' }, { status: 500 });
  }
}
