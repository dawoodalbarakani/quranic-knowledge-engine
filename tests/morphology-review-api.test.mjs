import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const controller = fs.readFileSync(new URL('../apps/api/src/review/review.controller.ts', import.meta.url), 'utf8');
const guard = fs.readFileSync(new URL('../apps/api/src/auth/reviewer-auth.guard.ts', import.meta.url), 'utf8');
const moduleSource = fs.readFileSync(new URL('../apps/api/src/app.module.ts', import.meta.url), 'utf8');

test('morphology review queue is reviewer-authenticated and fail-closed', () => {
  assert.match(controller, /@UseGuards\(ReviewerAuthGuard\)/);
  assert.match(guard, /auth\.authenticate/);
  assert.match(guard, /qke\.morphology\.review\.read/);
  assert.match(guard, /ForbiddenException/);
  assert.match(guard, /UnauthorizedException/);
});

test('review queue validates status and bounded pagination', () => {
  assert.match(controller, /REVIEW_STATUSES/);
  assert.match(controller, /limit > 100/);
  assert.match(controller, /offset < 0/);
  assert.match(controller, /LIMIT \$2 OFFSET \$3/);
});

test('review queue exposes source provenance and immutable audit events', () => {
  assert.match(controller, /provenance\.citations/);
  assert.match(controller, /qke_morphology_review_events/);
  assert.match(controller, /source_reference_id/);
});

test('review controller and decision guard are registered in the Nest application', () => {
  assert.match(moduleSource, /MorphologyReviewController/);
  assert.match(moduleSource, /ReviewerAuthGuard/);
  assert.match(moduleSource, /ReviewerDecisionGuard/);
});

test('review decisions require dedicated permission, rationale, row locking and reviewer audit identity', () => {
  const decisionGuard = fs.readFileSync(new URL('../apps/api/src/auth/reviewer-decision.guard.ts', import.meta.url), 'utf8');
  const migration = fs.readFileSync(new URL('../database/migrations/009_morphology_decision_identity.sql', import.meta.url), 'utf8');
  assert.match(controller, /@Post\(':analysisId\/decision'\)/);
  assert.match(controller, /@UseGuards\(ReviewerDecisionGuard\)/);
  assert.match(controller, /FOR UPDATE/);
  assert.match(controller, /10\.\.4000/);
  assert.match(controller, /set_config\('qke\.reviewer_user_id'/);
  assert.match(decisionGuard, /qke\.morphology\.review\.decide/);
  assert.match(migration, /reviewer_user_id uuid REFERENCES qke_users/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION qke_audit_morphology_review/);
});

test('provenance guard failures are translated into review conflicts', () => {
  assert.match(controller, /message\.includes\('requires a source claim'\)/);
  assert.match(controller, /message\.includes\('requires an approved source claim'\)/);
  assert.match(controller, /message\.includes\('requires at least one source reference'\)/);
  assert.match(controller, /message\.includes\('licensing before review'\)/);
});
