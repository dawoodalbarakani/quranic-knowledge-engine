import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../apps/api/src/auth/auth.service.ts';

test('password hashing uses salted scrypt and verifies only the original password', async () => {
  const encoded=await hashPassword('a sufficiently long test password');
  assert.match(encoded,/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
  assert.equal(await verifyPassword('a sufficiently long test password',encoded),true);
  assert.equal(await verifyPassword('a different password',encoded),false);
});

test('password hashing rejects weak and excessive password lengths', async () => {
  await assert.rejects(()=>hashPassword('too-short'));
  await assert.rejects(()=>hashPassword('x'.repeat(1025)));
});
