import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import {
  CollectionsWorkbench,
  type ManagedCollection
} from '@/components/admin/collections-workbench';
import { PatternHierarchyReview } from '@/components/admin/pattern-hierarchy-review';
import { AccessDeniedCard, StatusAlert } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { canManageCollections } from '@/lib/qke-patterns';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';

export default async function AdminCollectionsPage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ar = locale === 'ar';
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect(`/${locale}/review/morphology/login`);

  const currentUser = await getCurrentUser();
  if (!currentUser) redirect(`/${locale}/review/morphology/login`);

  if (!canManageCollections(currentUser.permissions)) {
    return (
      <AccessDeniedCard
        icon={<ShieldCheck className="size-6" />}
        title={ar ? 'صلاحية إدارة الأنماط مطلوبة' : 'Pattern curation permission required'}
        description={
          ar
            ? 'هذه الصفحة متاحة فقط للمديرين أو المراجعين الأقدم المخوّلين بتنظيم ونشر مجموعات الأنماط القرآنية.'
            : 'This workspace is restricted to administrators and senior reviewers authorized to curate pattern collections.'
        }
      />
    );
  }

  let collections: ManagedCollection[] = [];
  let hasImportedBatch = false;
  let indexedVerses = 0;

  try {
    const db = getDb();
    const [colRes, batchRes, versesRes] = await Promise.all([
      db.query(
        `WITH verse_links AS (
           SELECT collection_id FROM qke_pattern_collection_verses
           UNION ALL SELECT collection_id FROM qke_pattern_collection_qul_verses
         ), verse_counts AS (
           SELECT collection_id,COUNT(*) AS verse_count FROM verse_links GROUP BY collection_id
         )
         SELECT pc.id,pc.slug,pc.title_ar,pc.title_en,pc.description,
                pc.collection_kind,pc.matching_strategy,pc.pattern_original,
                pc.pattern_normalized,pc.token_count,pc.generation_method,pc.review_status,
                pc.parent_collection_id,parent.title_ar AS parent_title_ar,
                COALESCE(vc.verse_count,0) AS verse_count
         FROM qke_pattern_collections pc
         LEFT JOIN verse_counts vc ON vc.collection_id=pc.id
         LEFT JOIN qke_pattern_collections parent ON parent.id=pc.parent_collection_id
         ORDER BY pc.parent_collection_id NULLS FIRST,pc.token_count,pc.title_ar`
      ),
      db.query<{ id: string }>(
        "SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1"
      ),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_search_verse_documents')
    ]);

    collections = colRes.rows.map((r) => ({
      ...(r as unknown as ManagedCollection),
      verse_count: Number((r as { verse_count?: number | string }).verse_count ?? 0)
    }));
    hasImportedBatch = batchRes.rowCount > 0;
    indexedVerses = Number(versesRes.rows[0]?.c ?? 0);
  } catch {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر تحميل بيانات مجموعات الأنماط.' : 'Could not load pattern collections.'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }

  return (
    <>
      <div className="container-shell pt-8">
        <PatternHierarchyReview locale={locale} collections={collections} />
      </div>
      <CollectionsWorkbench
      locale={locale}
      initialCollections={collections}
      hasImportedBatch={hasImportedBatch}
      indexedVerses={indexedVerses}
    />
    </>
  );
}
