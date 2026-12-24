import 'reflect-metadata';
import { PostgresDatabase } from '@qke/database';
import { hashPassword } from './auth.service.js';

const connectionString=process.env.DATABASE_URL;
const email=process.env.QKE_REVIEWER_EMAIL?.trim().toLowerCase();
const displayName=process.env.QKE_REVIEWER_NAME?.trim();
const password=process.env.QKE_REVIEWER_PASSWORD;
const role=process.env.QKE_REVIEWER_ROLE ?? 'morphology_reviewer';
const allowedRoles=new Set(['morphology_reviewer','senior_morphology_reviewer','qke_administrator']);
if (!connectionString || !email || !displayName || !password || !allowedRoles.has(role)) {
  process.stderr.write('Set DATABASE_URL, QKE_REVIEWER_EMAIL, QKE_REVIEWER_NAME, QKE_REVIEWER_PASSWORD and a valid QKE_REVIEWER_ROLE.\n');
  process.exit(2);
}
const database=new PostgresDatabase({connectionString});
try {
  const passwordHash=await hashPassword(password);
  const client=await database.pool.connect();
  try {
    await client.query('BEGIN');
    const user=await client.query<{id:string}>(
      `INSERT INTO qke_users(email,display_name,password_hash) VALUES ($1,$2,$3)
       ON CONFLICT(email) DO UPDATE SET display_name=EXCLUDED.display_name,password_hash=EXCLUDED.password_hash,
       password_changed_at=now(),updated_at=now(),status='active' RETURNING id`,[email,displayName,passwordHash]
    );
    const roleResult=await client.query<{id:string}>('SELECT id FROM qke_roles WHERE role_key=$1',[role]);
    if (!roleResult.rowCount) throw new Error(`Role ${role} is not seeded; apply migration 007 first.`);
    await client.query('DELETE FROM qke_user_roles WHERE user_id=$1',[user.rows[0]!.id]);
    await client.query('INSERT INTO qke_user_roles(user_id,role_id) VALUES ($1,$2)',[user.rows[0]!.id,roleResult.rows[0]!.id]);
    await client.query('UPDATE qke_auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[user.rows[0]!.id]);
    await client.query('COMMIT');
    process.stdout.write(`Reviewer account provisioned: ${email} (${role}).\n`);
  } catch(error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
} finally { await database.close(); }
