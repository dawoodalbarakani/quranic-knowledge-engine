import pg from '../packages/database/node_modules/pg/lib/index.js';
import { readFile } from 'node:fs/promises';
const connectionString=process.env.DATABASE_URL;
if(!connectionString) throw new Error('DATABASE_URL is required; target the intended environment explicitly.');
const pool=new pg.Pool({connectionString});
try {
 const migrations=await pool.query('SELECT version FROM qke_schema_migrations ORDER BY version');
 if(migrations.rows.some(row=>row.version==='010_morphology_license_governance')) { console.log('Migration 010 already applied; no action.'); }
 else {
  const sql=await readFile(new URL('../database/migrations/010_morphology_license_governance.sql',import.meta.url),'utf8');
  await pool.query(sql);
  console.log('Applied 010_morphology_license_governance.');
 }
 const check=await pool.query("SELECT version FROM qke_schema_migrations WHERE version='010_morphology_license_governance'");
 console.log('MIGRATION_010',check.rowCount===1?'verified':'missing');
 const perms=await pool.query("SELECT r.role_key,p.permission_key FROM qke_role_permissions rp JOIN qke_roles r ON r.id=rp.role_id JOIN qke_permissions p ON p.id=rp.permission_id WHERE p.permission_key='qke.morphology.license.review'");
 console.log('LICENSE_PERMISSION_ROLES',perms.rows.map(row=>row.role_key).join(','));
} finally { await pool.end(); }
