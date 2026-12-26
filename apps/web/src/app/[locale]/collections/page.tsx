import {
  CollectionsExplorer,
  type PublicCollection
} from '@/components/collections/collections-explorer';
import { StatusAlert } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { canManageCollections } from '@/lib/qke-patterns';

export const dynamic = 'force-dynamic';

export default async function CollectionsPage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ar = locale === 'ar';
  const currentUser = await getCurrentUser();
  const canManage = canManageCollections(currentUser?.permissions);

  let collections: PublicCollection[] | null = null;
  try {
    const db = getDb();
    const res = await db.query(
      `WITH verse_links AS (
         SELECT collection_id FROM qke_pattern_collection_verses
         UNION ALL SELECT collection_id FROM qke_pattern_collection_qul_verses
       ), verse_counts AS (
         SELECT collection_id,COUNT(*) AS verse_count FROM verse_links GROUP BY collection_id
       ), child_counts AS (
         SELECT parent_collection_id,COUNT(*) AS children_count
         FROM qke_pattern_collections WHERE parent_collection_id IS NOT NULL AND review_status IN ('approved','published') GROUP BY parent_collection_id
       )
       SELECT pc.id,pc.slug,pc.title_ar,pc.title_en,pc.description,
              pc.collection_kind,pc.matching_strategy,pc.pattern_original,
              pc.pattern_normalized,pc.token_count,pc.parent_collection_id,
              COALESCE(vc.verse_count,0) AS verse_count,
              COALESCE(cc.children_count,0) AS children_count
       FROM qke_pattern_collections pc
       LEFT JOIN verse_counts vc ON vc.collection_id=pc.id
       LEFT JOIN child_counts cc ON cc.parent_collection_id=pc.id
       WHERE pc.review_status IN ('approved','published') AND pc.parent_collection_id IS NULL
       GROUP BY pc.id,vc.verse_count,cc.children_count
       ORDER BY verse_count DESC,pc.title_ar`
    );
    collections = res.rows.map((r) => ({
      ...(r as unknown as PublicCollection),
      verse_count: Number((r as { verse_count?: number | string }).verse_count ?? 0),
      children_count: Number((r as { children_count?: number | string }).children_count ?? 0)
    }));
  } catch {
    collections = null;
  }

  if (collections === null) {
    return (
      <main className="container-shell py-12">
        <StatusAlert tone="error">
          {ar ? 'تعذر الاتصال بخدمة مجموعات الأنماط.' : 'Could not connect to the collections service.'}
        </StatusAlert>
      </main>
    );
  }

  return (
    <CollectionsExplorer
      locale={locale}
      collections={collections}
      canManage={canManage}
    />
  );
}
