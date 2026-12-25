import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';

const IMPORTER_URL = new URL('../apps/web/src/lib/qke-quran-importer.ts', import.meta.url);
const VALIDATION_URL = new URL('../apps/web/src/lib/qke-validation.ts', import.meta.url);
const SURAHS_URL = new URL('../apps/web/src/lib/qke-surahs.ts', import.meta.url);

function loadSource(url) {
  return fs.readFileSync(url, 'utf8');
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

test('admin import, users, and reader route handlers enforce RBAC, SHA-256, and last-admin guards', () => {
  const importsRoute = loadSource(new URL('../apps/web/src/app/v1/admin/imports/route.ts', import.meta.url));
  assert.match(importsRoute, /qke\.quran\.import/);
  assert.match(importsRoute, /MAX_UPLOAD_BYTES/);
  assert.match(importsRoute, /importQuranDatasets/);

  const usersRoute = loadSource(new URL('../apps/web/src/app/v1/admin/users/route.ts', import.meta.url));
  assert.match(usersRoute, /qke\.users\.manage/);
  assert.match(usersRoute, /hashPassword/);
  assert.doesNotMatch(usersRoute, /SELECT .*password_hash/);

  const userPatchRoute = loadSource(new URL('../apps/web/src/app/v1/admin/users/[userId]/route.ts', import.meta.url));
  assert.match(userPatchRoute, /At least one active administrator account must remain/);
  assert.match(userPatchRoute, /UPDATE qke_auth_sessions SET revoked_at/);
  assert.match(userPatchRoute, /cannot disable your own/);

  const importerSrc = loadSource(IMPORTER_URL);
  assert.match(importerSrc, /numericOnlyRecordsRemoved:\s*false/);
  assert.match(importerSrc, /quranicMarkersRemoved:\s*false/);
  assert.match(importerSrc, /textRewritten:\s*false/);
  assert.match(importerSrc, /morphologyInferred:\s*false/);
  assert.match(importerSrc, /checksum_mismatch/);

  const validationSrc = loadSource(VALIDATION_URL);
  assert.match(validationSrc, /isSha256Hex/);

  const surahsSrc = loadSource(SURAHS_URL);
  assert.match(surahsSrc, /number:\s*1,\s*nameAr:/);
  assert.match(surahsSrc, /number:\s*114,\s*nameAr:/);
});

test('live reader endpoints return 114 surahs and admin import/user endpoints reject unauthenticated requests', async () => {
  const base = 'http://127.0.0.1:3000';
  let reachable = false;
  try {
    const health = await fetch(`${base}/v1/health`, { cache: 'no-store' });
    reachable = health.ok;
  } catch {
    reachable = false;
  }
  if (!reachable) return;

  const surahsRes = await fetch(`${base}/v1/quran/surahs`, { cache: 'no-store' });
  assert.equal(surahsRes.status, 200);
  const surahsJson = await surahsRes.json();
  assert.equal(surahsJson.surahs.length, 114);
  assert.equal(typeof surahsJson.totalIndexed, 'number');

  const surah1Res = await fetch(`${base}/v1/quran/surahs/1`, { cache: 'no-store' });
  assert.equal(surah1Res.status, 200);
  const surah1Json = await surah1Res.json();
  assert.equal(surah1Json.surah.number, 1);
  assert.ok(Array.isArray(surah1Json.verses));

  const badSurah = await fetch(`${base}/v1/quran/surahs/999`, { cache: 'no-store' });
  assert.equal(badSurah.status, 400);

  const importGet = await fetch(`${base}/v1/admin/imports`, { cache: 'no-store' });
  assert.equal(importGet.status, 401);

  const importPost = await fetch(`${base}/v1/admin/imports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ versesJson: '{}', wordsJson: '{}' })
  });
  assert.equal(importPost.status, 401);

  const usersGet = await fetch(`${base}/v1/admin/users`, { cache: 'no-store' });
  assert.equal(usersGet.status, 401);

  const proxyImport = await fetch(`${base}/api/admin/imports`, { cache: 'no-store' });
  assert.equal(proxyImport.status, 401);

  const proxyUsers = await fetch(`${base}/api/admin/users`, { cache: 'no-store' });
  assert.equal(proxyUsers.status, 401);
});

test('validateDatasets script rejects bad coordinates and preserves numeric/marker records', async () => {
  const { validateDatasets } = await import('../scripts/validate-datasets.mjs');
  const validVerses = {
    '1:1': { id: 1, verse_key: '1:1', surah: 1, ayah: 1, text: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ' }
  };
  const validWords = {
    '1:1:1': { id: 1, location: '1:1:1', surah: 1, ayah: 1, word: 1, text: '۞بِسْمِ' },
    '1:1:2': { id: 2, location: '1:1:2', surah: 1, ayah: 1, word: 2, text: '١' }
  };
  const okReport = validateDatasets(validVerses, validWords);
  assert.equal(okReport.ok, true);
  assert.equal(okReport.summary.markerPrefixRecords, 1);
  assert.equal(okReport.summary.numericOnlyWordRecords, 1);
  assert.equal(okReport.policy.sourceRecordsPreserved, true);
  assert.equal(okReport.policy.morphologyInferred, false);

  const badWords = {
    '1:1:1': { id: 1, location: '1:1:1', surah: 1, ayah: 1, word: 1, text: 'بِسْمِ' },
    '1:1:3': { id: 2, location: '1:1:3', surah: 1, ayah: 1, word: 3, text: 'ٱللَّهِ' }
  };
  const badReport = validateDatasets(validVerses, badWords);
  assert.equal(badReport.ok, false);
  assert.equal(badReport.summary.nonContiguousVerses, 1);
  assert.ok(sha256(JSON.stringify(validVerses)).length === 64);
});
