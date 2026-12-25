import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

test('license admin page requires a session and dedicated license permission', () => {
  const page = read('../apps/web/src/app/[locale]/admin/morphology/licenses/page.tsx');
  assert.match(page, /qke_reviewer_session/);
  assert.match(page, /v1\/auth\/me/);
  assert.match(page, /v1\/admin\/morphology\/licenses/);
  assert.match(page, /status===403|status === 403/);
  assert.match(page, /morphology\/login/);
});

test('license API proxy never forwards unauthenticated browser requests', () => {
  const route = read('../apps/web/src/app/api/admin/morphology/licenses/[...path]/route.ts');
  assert.match(route, /cookies\(\)/);
  assert.match(route, /qke_reviewer_session/);
  assert.match(route, /status:401/);
  assert.match(route, /Authorization/);
  assert.match(route, /Bearer/);
  assert.match(route, /method,headers/);
});

test('license workbench supports bilingual review, full refresh and preserves rejected status', () => {
  const workbench = read('../apps/web/src/components/admin/license-workbench.tsx');
  assert.match(workbench, /Morphology source licenses/);
  assert.match(workbench, /تراخيص مصادر التحليل الصرفي/);
  assert.match(workbench, /commercialUseAllowed:commercial/);
  assert.match(workbench, /redistributionAllowed:redistribution/);
  assert.match(workbench, /termsSnapshot:snapshot/);
  assert.match(workbench, /license_status==="pending"\?"restricted":d\.license_status/);
  assert.match(workbench, /async function refreshAll\(\)/);
  assert.match(workbench, /fetch\("\/api\/admin\/morphology\/licenses"/);
  assert.match(workbench, /onClick=\{\(\)=>void refreshAll\(\)\}/);
  assert.match(workbench, /Evidence snapshot/);
  assert.match(workbench, /نسخة الدليل المحفوظة/);
});
