import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function read(path) {
  return fs.readFileSync(path, 'utf8');
}

test('morphology review and license /v1 routes enforce RBAC, HTTPS URLs, and explicit rights', () => {
  const licenseRoute = read('apps/web/src/app/v1/admin/morphology/licenses/route.ts');
  const licenseDecisionRoute = read('apps/web/src/app/v1/admin/morphology/licenses/[datasetId]/decision/route.ts');
  const licenseEventsRoute = read('apps/web/src/app/v1/admin/morphology/licenses/[datasetId]/events/route.ts');
  const reviewQueueRoute = read('apps/web/src/app/v1/review/morphology/route.ts');
  const reviewDecisionRoute = read('apps/web/src/app/v1/review/morphology/[analysisId]/decision/route.ts');
  const setupProxy = read('apps/web/src/app/api/reviewer/setup/route.ts');

  for (const src of [licenseRoute, licenseDecisionRoute, licenseEventsRoute]) {
    assert.match(src, /qke\.morphology\.license\.review/);
    assert.match(src, /status:\s*401/);
    assert.match(src, /status:\s*403/);
  }
  assert.match(licenseRoute, /'pending'/);
  assert.match(licenseDecisionRoute, /parseHttpsUrl/);
  assert.match(licenseDecisionRoute, /typeof body\.commercialUseAllowed !== 'boolean'/);
  assert.match(licenseDecisionRoute, /typeof body\.redistributionAllowed !== 'boolean'/);
  assert.match(licenseDecisionRoute, /decision === 'approved' && \(!body\.commercialUseAllowed \|\| !body\.redistributionAllowed\)/);
  assert.match(licenseDecisionRoute, /withTransaction/);
  assert.match(licenseDecisionRoute, /INSERT INTO qke_morphology_license_events/);

  assert.match(reviewQueueRoute, /qke\.morphology\.review\.read/);
  assert.match(reviewDecisionRoute, /qke\.morphology\.review\.decide/);
  assert.match(reviewDecisionRoute, /license_status !== 'approved'/);
  assert.match(reviewDecisionRoute, /INSERT INTO qke_morphology_review_events/);

  assert.match(setupProxy, /setSessionCookie/);
  assert.match(setupProxy, /verifySameOriginMutation/);
  assert.doesNotMatch(setupProxy, /accessToken:\s*data\.accessToken/);
});

test('live HTTP endpoints enforce auth and expose healthy dual-driver status when server is running', async (t) => {
  const base = process.env.QKE_TEST_API_URL ?? 'http://127.0.0.1:3000';
  let healthRes;
  try {
    healthRes = await fetch(`${base}/v1/health`, { signal: AbortSignal.timeout(2000) });
  } catch {
    t.skip(`API server not reachable at ${base}`);
    return;
  }
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.ok(health.driver === 'sqlite' || health.driver === 'postgres');

  const unauthLicenses = await fetch(`${base}/v1/admin/morphology/licenses`);
  assert.equal(unauthLicenses.status, 401);

  const unauthQueue = await fetch(`${base}/v1/review/morphology`);
  assert.equal(unauthQueue.status, 401);

  const unauthLicenseDecision = await fetch(
    `${base}/v1/admin/morphology/licenses/00000000-0000-4000-8000-000000000000/decision`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) }
  );
  assert.equal(unauthLicenseDecision.status, 401);

  const collectionsRes = await fetch(`${base}/v1/collections`);
  assert.equal(collectionsRes.status, 200);
  const collections = await collectionsRes.json();
  assert.ok(Array.isArray(collections.collections));

  const searchRes = await fetch(`${base}/v1/search?q=test&normalize=true`);
  assert.equal(searchRes.status, 200);
  const search = await searchRes.json();
  assert.ok(Array.isArray(search.results));
});
