import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { generatePatternCollections } from '../scripts/generate-pattern-collections.mjs';

test('QUL pattern generation persists a recursive hierarchy and verse links', {
  skip: !process.env.DATABASE_URL
}, async () => {
  const result = await generatePatternCollections({
    databaseUrl: process.env.DATABASE_URL,
    maxTokens: 3,
    minOccurrences: 2
  });
  assert.ok(result.verses >= 6236);
  assert.ok(result.collections > 0);
  assert.ok(result.collectionItems > 0);

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const hierarchy = await pool.query(\`SELECT
        COUNT(*) FILTER (WHERE parent_collection_id IS NULL)::int AS roots,
        COUNT(*) FILTER (WHERE parent_collection_id IS NOT NULL)::int AS descendants
      FROM qke_pattern_collections
      WHERE generation_method='qul_prefix_suffix_hierarchy'\`);
    const links = await pool.query(\`SELECT COUNT(*)::int AS count
      FROM qke_pattern_collection_qul_verses\`);
    assert.ok(hierarchy.rows[0].roots > 0);
    assert.ok(hierarchy.rows[0].descendants > 0);
    assert.ok(links.rows[0].count > 0);
  } finally {
    await pool.end();
  }
});
