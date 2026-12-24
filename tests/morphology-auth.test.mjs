import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration=fs.readFileSync(new URL('../database/migrations/007_reviewer_identity_rbac.sql',import.meta.url),'utf8');
const service=fs.readFileSync(new URL('../apps/api/src/auth/auth.service.ts',import.meta.url),'utf8');
const guard=fs.readFileSync(new URL('../apps/api/src/auth/reviewer-auth.guard.ts',import.meta.url),'utf8');
const controller=fs.readFileSync(new URL('../apps/api/src/auth/auth.controller.ts',import.meta.url),'utf8');
const provision=fs.readFileSync(new URL('../apps/api/src/auth/create-reviewer.ts',import.meta.url),'utf8');

test('reviewer identity and normalized email uniqueness are persisted in PostgreSQL',()=>{
 assert.match(migration,/CREATE TABLE IF NOT EXISTS qke_users/);
 assert.match(migration,/uq_qke_users_email/);
 assert.match(migration,/password_hash text NOT NULL/);
 assert.match(migration,/status IN \('active','disabled'\)/);
});

test('RBAC roles grant read and decision permissions separately',()=>{
 assert.match(migration,/qke\.morphology\.review\.read/);
 assert.match(migration,/qke\.morphology\.review\.decide/);
 assert.match(migration,/morphology_reviewer/);
 assert.match(migration,/senior_morphology_reviewer/);
});

test('sessions store only token digests and support expiry and revocation',()=>{
 assert.match(migration,/token_sha256 char\(64\) NOT NULL UNIQUE/);
 assert.match(migration,/expires_at timestamptz NOT NULL/);
 assert.match(migration,/revoked_at timestamptz/);
 assert.match(service,/createHash\('sha256'\)/);
 assert.match(service,/revoked_at IS NULL AND s\.expires_at>now\(\)/);
});

test('authentication hashes passwords with scrypt and rate-limits repeated failures',()=>{
 assert.match(service,/scrypt\(/);
 assert.match(service,/timingSafeEqual/);
 assert.match(service,/qke_auth_login_attempts/);
 assert.match(service,/email_attempts/);
 assert.match(service,/ip_attempts/);
 assert.match(service,/HttpStatus\.TOO_MANY_REQUESTS/);
});

test('reviewer guard requires an authenticated identity and explicit RBAC permission',()=>{
 assert.match(guard,/auth\.authenticate/);
 assert.match(guard,/qke\.morphology\.review\.read/);
 assert.match(guard,/ForbiddenException/);
});

test('login and logout endpoints use server-issued sessions',()=>{
 assert.match(controller,/@Post\('login'\)/);
 assert.match(controller,/@Post\('logout'\)/);
 assert.match(controller,/auth\.revoke/);
 assert.doesNotMatch(controller,/reviewerLabel/);
});

test('reviewer provisioning reads credentials from environment and limits role choices',()=>{
 assert.match(provision,/QKE_REVIEWER_PASSWORD/);
 assert.match(provision,/allowedRoles/);
 assert.match(provision,/hashPassword/);
});
