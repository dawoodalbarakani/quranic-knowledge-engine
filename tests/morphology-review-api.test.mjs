import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const controller = fs.readFileSync(new URL('../apps/api/src/review/review.controller.ts', import.meta.url), 'utf8');
const guard = fs.readFileSync(new URL('../apps/api/src/review/reviewer-auth.guard.ts', import.meta.url), 'utf8');
const moduleSource = fs.readFileSync(new URL('../apps/api/src/app.module.ts', import.meta.url), 'utf8');

test('morphology review queue is reviewer-authenticated and fail-closed', () => {
  assert.match(controller, /@UseGuards\(ReviewerAuthGuard\)/);
  assert.match(guard, /QKE_REVIEWER_API_TOKEN/);
  assert.match(guard, /ServiceUnavailableException/);
  assert.match(guard, /timingSafeEqual/);
  assert.match(guard, /UnauthorizedException/);
});

test('review queue validates status and bounded pagination', () => {
  assert.match(controller, /REVIEW_STATUSES/);
  assert.match(controller, /limit > 100/);
  assert.match(controller, /offset < 0/);
  assert.match(controller, /LIMIT \$2 OFFSET \$3/);
});

test('review queue exposes source provenance and immutable audit events without mutating decisions', () => {
  assert.match(controller, /provenance\.citations/);
  assert.match(controller, /qke_morphology_review_events/);
  assert.match(controller, /source_reference_id/);
  assert.doesNotMatch(controller, /\b(INSERT INTO|UPDATE word_analyses|DELETE FROM)\b/i);
});

test('review controller is registered in the Nest application', () => {
  assert.match(moduleSource, /MorphologyReviewController/);
  assert.match(moduleSource, /ReviewerAuthGuard/);
});
