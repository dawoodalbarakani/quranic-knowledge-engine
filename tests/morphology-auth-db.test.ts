import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { PostgresDatabase } from '../packages/database/src/index.js';
import { AuthService, hashPassword } from '../apps/api/src/auth/auth.service.js';

const connectionString=process.env.DATABASE_URL;
test('PostgreSQL reviewer login resolves RBAC permissions and revokes sessions', {skip:!connectionString}, async()=>{
 const database=new PostgresDatabase({connectionString:connectionString!});
 const email=`qke-auth-test-${randomUUID()}@example.invalid`;
 let userId:string|undefined;
 try {
  const passwordHash=await hashPassword('integration test password 2026');
  const created=await database.query<{id:string}>(
   'INSERT INTO qke_users(email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id',
   [email,'Temporary integration reviewer',passwordHash]
  );
  userId=created.rows[0]!.id;
  await database.query(`INSERT INTO qke_user_roles(user_id,role_id)
   SELECT $1,id FROM qke_roles WHERE role_key='morphology_reviewer'`,[userId]);
  const auth=new AuthService(database);
  await assert.rejects(()=>auth.login(email,'incorrect integration password'));
  const emailHash=createHash('sha256').update(email).digest('hex');
  const failed=await database.query<{count:string}>('SELECT count(*)::text AS count FROM qke_auth_login_attempts WHERE email_hash=$1',[emailHash]);
  assert.equal(failed.rows[0]!.count,'1');
  const login=await auth.login(email,'integration test password 2026');
  assert.equal(login.reviewer.email,email);
  const reviewer=await auth.authenticate(login.accessToken);
  assert.ok(reviewer);
  assert.ok(reviewer.permissions.includes('qke.morphology.review.read'));
  assert.ok(!reviewer.permissions.includes('qke.morphology.review.decide'));
  await auth.revoke(reviewer.sessionId);
  assert.equal(await auth.authenticate(login.accessToken),null);
  const attempts=await database.query<{count:string}>('SELECT count(*)::text AS count FROM qke_auth_login_attempts WHERE email_hash=$1',[emailHash]);
  assert.equal(attempts.rows[0]!.count,'0');
  for(let index=0;index<10;index++) await assert.rejects(()=>auth.login(email,'incorrect integration password'));
  await assert.rejects(()=>auth.login(email,'integration test password 2026'),error=>
   typeof error==='object' && error!==null && 'getStatus' in error && (error as {getStatus:()=>number}).getStatus()===429
  );
 } finally {
  if(userId) {
   const emailHash=createHash('sha256').update(email).digest('hex');
   await database.query('DELETE FROM qke_auth_login_attempts WHERE email_hash=$1',[emailHash]);
   await database.query('DELETE FROM qke_users WHERE id=$1',[userId]);
  }
  await database.close();
 }
});
