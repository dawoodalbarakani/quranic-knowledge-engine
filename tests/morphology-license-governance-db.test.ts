import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PostgresDatabase } from '../packages/database/src/index.js';

test('PostgreSQL morphology license governance enforces administrator rights and immutable audit', { skip: !process.env.DATABASE_URL }, async () => {
 const db=new PostgresDatabase({connectionString:process.env.DATABASE_URL!});
 const client=await db.pool.connect(); const key=randomUUID();
 try {
  await client.query('BEGIN');
  const source=await client.query("INSERT INTO sources(title,source_type) VALUES ($1,'license_test') RETURNING id",['license-'+key]);
  const user=await client.query("INSERT INTO qke_users(email,display_name,password_hash) VALUES ($1,'License administrator','not-a-login-credential') RETURNING id",['license-'+key+'@example.invalid']);
  const dataset=await client.query("INSERT INTO qke_morphology_source_datasets(source_id,dataset_key,dataset_version) VALUES ($1,$2,'test-1') RETURNING id",[source.rows[0].id,'dataset-'+key]);
  const roles=await client.query("SELECT r.role_key FROM qke_role_permissions rp JOIN qke_roles r ON r.id=rp.role_id JOIN qke_permissions p ON p.id=rp.permission_id WHERE p.permission_key='qke.morphology.license.review'");
  assert.deepEqual(roles.rows.map((row:{role_key:string})=>row.role_key),['qke_administrator']);

  await client.query('SAVEPOINT rights_gate');
  await client.query("SELECT set_config('qke.license_reviewer_user_id',$1,true),set_config('qke.license_reviewer_label','Test administrator',true)",[user.rows[0].id]);
  await assert.rejects(()=>client.query(`UPDATE qke_morphology_source_datasets SET license_status='approved',commercial_use_allowed=false,redistribution_allowed=true,terms_url='https://example.invalid/terms',terms_snapshot='Verified terms snapshot with sufficient length.',license_reviewed_at=now(),license_reviewed_by='Test administrator',license_reviewed_by_user_id=$2,license_review_rationale='Rights are not both granted.' WHERE id=$1`,[dataset.rows[0].id,user.rows[0].id]),/check constraint/i);
  await client.query('ROLLBACK TO SAVEPOINT rights_gate');
  await client.query("SELECT set_config('qke.license_reviewer_user_id',$1,true),set_config('qke.license_reviewer_label','Test administrator',true)",[user.rows[0].id]);

  const evidenceUrl='https://example.invalid/license';
  const evidence='Verified license text snapshot for this integration test.';
  await client.query(`UPDATE qke_morphology_source_datasets SET license_status='approved',commercial_use_allowed=true,redistribution_allowed=true,terms_url=$2,terms_snapshot=$3,license_reviewed_at=now(),license_reviewed_by='Test administrator',license_reviewed_by_user_id=$4,license_review_rationale='The published terms explicitly grant both required rights.' WHERE id=$1`,[dataset.rows[0].id,evidenceUrl,evidence,user.rows[0].id]);
  let events=await client.query('SELECT previous_status,new_status,reviewer_user_id,rationale FROM qke_morphology_license_events WHERE dataset_id=$1',[dataset.rows[0].id]);
  assert.equal(events.rowCount,1);
  assert.equal(events.rows[0].previous_status,'pending');
  assert.equal(events.rows[0].new_status,'approved');
  assert.equal(events.rows[0].reviewer_user_id,user.rows[0].id);

  await client.query("UPDATE qke_morphology_source_datasets SET license_review_rationale='Rechecked the exact same published terms and confirmed the grants.' WHERE id=$1",[dataset.rows[0].id]);
  events=await client.query('SELECT id,previous_status,new_status FROM qke_morphology_license_events WHERE dataset_id=$1 ORDER BY created_at,id',[dataset.rows[0].id]);
  assert.equal(events.rowCount,2,'a repeat review must append a new event even when the decision and evidence are unchanged');

  await client.query('SAVEPOINT identity_gate');
  await client.query("SELECT set_config('qke.license_reviewer_user_id','',true),set_config('qke.license_reviewer_label','',true)");
  await assert.rejects(()=>client.query("UPDATE qke_morphology_source_datasets SET license_status='restricted' WHERE id=$1",[dataset.rows[0].id]),/authenticated reviewer identity/i);
  await client.query('ROLLBACK TO SAVEPOINT identity_gate');

  await client.query('SAVEPOINT immutable_license_event');
  await assert.rejects(()=>client.query("UPDATE qke_morphology_license_events SET rationale='tampered' WHERE dataset_id=$1",[dataset.rows[0].id]),/immutable/i);
  await client.query('ROLLBACK TO SAVEPOINT immutable_license_event');
  await client.query('ROLLBACK');
 } catch(error) { try{await client.query('ROLLBACK');}catch{/* transaction closed */} throw error; }
 finally {client.release();await db.close();}
});
