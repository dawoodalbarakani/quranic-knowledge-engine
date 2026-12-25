import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

test('reviewer login keeps the bearer token in an iframe-safe HTTP-only cookie with same-origin guard', () => {
  const route = read('../apps/web/src/app/api/reviewer/login/route.ts');
  const cookieHelper = read('../apps/web/src/lib/qke-session-cookie.ts');
  assert.match(route, /verifySameOriginMutation/);
  assert.match(route, /setSessionCookie/);
  assert.match(route, /reviewer: data\.reviewer/);
  assert.doesNotMatch(route, /accessToken: data\.accessToken/);
  assert.match(cookieHelper, /'HttpOnly'/);
  assert.match(cookieHelper, /'Secure', 'SameSite=None', 'Partitioned'/);
  assert.match(cookieHelper, /SESSION_MAX_AGE = 8 \* 60 \* 60/);
  assert.match(cookieHelper, /verifySameOriginMutation/);
});

test('reviewer API proxy reads the server cookie and forwards bearer auth', () => {
  const queue = read('../apps/web/src/app/api/reviewer/queue/route.ts');
  const decision = read('../apps/web/src/app/api/reviewer/analyses/[analysisId]/decision/route.ts');
  assert.match(queue, /cookies\(\)/);
  assert.match(queue, /Authorization/);
  assert.match(queue, /Bearer/);
  assert.match(decision, /Authorization/);
  assert.match(decision, /Bearer/);
  assert.match(decision, /method: 'POST'/);
});

test('reviewer workbench exposes bilingual decision actions and required rationale', () => {
  const workbench = read('../apps/web/src/components/review/morphology-workbench.tsx');
  assert.match(workbench, /Approve analysis/);
  assert.match(workbench, /اعتماد التحليل/);
  assert.match(workbench, /Reject analysis/);
  assert.match(workbench, /رفض التحليل/);
  assert.match(workbench, /minLength=\{10\}/);
  assert.match(workbench, /aria-pressed/);
  assert.match(workbench, /Review history/);
});

test('reviewer workbench page redirects anonymous sessions to sign-in', () => {
  const page = read('../apps/web/src/app/[locale]/review/morphology/page.tsx');
  assert.match(page, /qke_reviewer_session/);
  assert.match(page, /v1\/auth\/me/);
  assert.match(page, /qke\.morphology\.review\.decide/);
  assert.match(page, /canDecide=\{canDecide\}/);
  assert.match(page, /morphology\/login/);
  const workbench = read('../apps/web/src/components/review/morphology-workbench.tsx');
  assert.match(workbench, /canDecide && \(status === 'unreviewed'/);
});
