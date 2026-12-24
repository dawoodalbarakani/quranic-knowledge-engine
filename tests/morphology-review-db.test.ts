import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PostgresDatabase } from '../packages/database/src/index.js';

test('PostgreSQL morphology review persists reviewer identity and protects audit/provenance', { skip: !process.env.DATABASE_URL }, async () => {
  const db = new PostgresDatabase({ connectionString: process.env.DATABASE_URL! });
  const c = await db.pool.connect();
  const key = randomUUID();
  try {
    await c.query('BEGIN');
    await c.query("INSERT INTO quran_surahs(surah_number,name_ar,name_en,verse_count) VALUES (114,'temporary test','temporary test',1)");
    const verse = await c.query("INSERT INTO quran_verses(surah_number,ayah_number) VALUES (114,1) RETURNING id");
    const source = await c.query("INSERT INTO sources(title,source_type) VALUES ($1,'integration_test') RETURNING id", ['review-' + key]);
    const edition = await c.query("INSERT INTO quran_text_editions(source_id,edition_key,script_type) VALUES ($1,$2,'test') RETURNING id", [source.rows[0].id, key]);
    const batch = await c.query("INSERT INTO import_batches(source_id,source_filename,source_sha256,importer_version,status) VALUES ($1,$2,$3,'test','validated') RETURNING id", [source.rows[0].id, key + '.json', key.replaceAll('-', '').padEnd(64, '0')]);
    const occurrence = await c.query("INSERT INTO quran_word_occurrences(verse_id,edition_id,position,source_record_key,source_text,import_batch_id) VALUES ($1,$2,1,$3,'TEMPORARY_TOKEN',$4) RETURNING id", [verse.rows[0].id, edition.rows[0].id, key, batch.rows[0].id]);
    const reviewer = await c.query("INSERT INTO qke_users(email,display_name,password_hash) VALUES ($1,'Temporary test reviewer','not-a-login-credential') RETURNING id", ['review-' + key + '@example.invalid']);
    const ref = await c.query("INSERT INTO source_references(source_id,locator) VALUES ($1,'temporary test fixture') RETURNING id", [source.rows[0].id]);
    const claim = await c.query("INSERT INTO knowledge_claims(subject_type,predicate,object_value,claim_kind,review_status) VALUES ('word_occurrence','temporary_test','{\"test\":true}'::jsonb,'integration_test','approved') RETURNING id");
    await c.query("INSERT INTO claim_sources(claim_id,source_reference_id,support_type) VALUES ($1,$2,'supports')", [claim.rows[0].id, ref.rows[0].id]);
    const root = await c.query("INSERT INTO roots(root_text,root_length,source_claim_id) VALUES ($1,3,$2) RETURNING id", ['Q' + key.slice(0, 5), claim.rows[0].id]);
    const approved = await c.query("INSERT INTO word_analyses(word_occurrence_id,root_id,source_claim_id,review_status) VALUES ($1,$2,$3,'unreviewed') RETURNING id", [occurrence.rows[0].id, root.rows[0].id, claim.rows[0].id]);
    const rejected = await c.query("INSERT INTO word_analyses(word_occurrence_id,review_status) VALUES ($1,'suggested') RETURNING id", [occurrence.rows[0].id]);
    const unsupported = await c.query("INSERT INTO word_analyses(word_occurrence_id,review_status) VALUES ($1,'unreviewed') RETURNING id", [occurrence.rows[0].id]);
    const pendingDataset = await c.query("INSERT INTO qke_morphology_source_datasets(source_id,dataset_key,dataset_version) VALUES ($1,$2,'test-1') RETURNING id", [source.rows[0].id, 'pending-' + key]);
    const unlicensed = await c.query("INSERT INTO word_analyses(word_occurrence_id,source_claim_id,source_dataset_id,review_status) VALUES ($1,$2,$3,'unreviewed') RETURNING id", [occurrence.rows[0].id, claim.rows[0].id, pendingDataset.rows[0].id]);

    await c.query("SELECT set_config('qke.reviewer_user_id',$1,true)", [reviewer.rows[0].id]);
    await c.query("UPDATE word_analyses SET review_status='reviewed',reviewed_at=now(),reviewed_by='integration reviewer',review_rationale='Verified against the temporary source reference.' WHERE id=$1", [approved.rows[0].id]);
    await c.query("UPDATE word_analyses SET review_status='rejected',reviewed_at=now(),reviewed_by='integration reviewer',review_rationale='Rejected temporary unsupported candidate.' WHERE id=$1", [rejected.rows[0].id]);

    const events = await c.query("SELECT analysis_id,previous_status,new_status,reviewer_user_id FROM qke_morphology_review_events WHERE analysis_id=ANY($1::uuid[])", [[approved.rows[0].id, rejected.rows[0].id]]);
    assert.equal(events.rowCount, 3, 'the initial suggested state and both final decisions must be audited');
    assert.ok(events.rows.filter((event: { new_status: string }) => event.new_status !== 'suggested').every((event: { reviewer_user_id: string }) => event.reviewer_user_id === reviewer.rows[0].id));
    assert.ok(events.rows.some((event: { analysis_id: string; previous_status: string | null; new_status: string; reviewer_user_id: string | null }) => event.analysis_id === rejected.rows[0].id && event.previous_status === null && event.new_status === 'suggested' && event.reviewer_user_id === null));
    assert.ok(events.rows.some((event: { analysis_id: string; previous_status: string; new_status: string }) => event.analysis_id === approved.rows[0].id && event.previous_status === 'unreviewed' && event.new_status === 'reviewed'));
    assert.ok(events.rows.some((event: { analysis_id: string; previous_status: string; new_status: string }) => event.analysis_id === rejected.rows[0].id && event.previous_status === 'suggested' && event.new_status === 'rejected'));

    const publicRow = await c.query("SELECT analysis_id FROM qke_reviewed_root_occurrences WHERE analysis_id=$1", [approved.rows[0].id]);
    assert.equal(publicRow.rowCount, 1);
    const rejectedPublicRow = await c.query("SELECT analysis_id FROM qke_reviewed_root_occurrences WHERE analysis_id=$1", [rejected.rows[0].id]);
    assert.equal(rejectedPublicRow.rowCount, 0);

    await c.query('SAVEPOINT immutable_event');
    await assert.rejects(() => c.query("UPDATE qke_morphology_review_events SET rationale='tampered' WHERE analysis_id=$1", [approved.rows[0].id]), /immutable/);
    await c.query('ROLLBACK TO SAVEPOINT immutable_event');

    await c.query('SAVEPOINT provenance_guard');
    await assert.rejects(() => c.query("UPDATE word_analyses SET review_status='reviewed',reviewed_at=now(),reviewed_by='test',review_rationale='Must have approved provenance.' WHERE id=$1", [unsupported.rows[0].id]), /requires a source claim/);
    await c.query('ROLLBACK TO SAVEPOINT provenance_guard');

    await c.query('SAVEPOINT license_guard');
    await assert.rejects(() => c.query("UPDATE word_analyses SET review_status='reviewed',reviewed_at=now(),reviewed_by='test',review_rationale='Dataset rights are still pending.' WHERE id=$1", [unlicensed.rows[0].id]), /licensing before review/);
    await c.query('ROLLBACK TO SAVEPOINT license_guard');
    await c.query('ROLLBACK');
  } catch (error) {
    try { await c.query('ROLLBACK'); } catch { /* transaction already closed */ }
    throw error;
  } finally {
    c.release();
    await db.close();
  }
});
