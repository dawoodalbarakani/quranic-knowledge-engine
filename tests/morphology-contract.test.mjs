import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../database/migrations/006_morphology_provenance.sql', import.meta.url), 'utf8');
const controller = fs.readFileSync(new URL('../apps/api/src/morphology/morphology.controller.ts', import.meta.url), 'utf8');
const licensing = fs.readFileSync(new URL('../docs/research/MORPHOLOGY-SOURCE-LICENSING.md', import.meta.url), 'utf8');

test('morphology datasets default to pending license review', () => {
  assert.match(migration, /license_status text NOT NULL DEFAULT 'pending'/);
  assert.match(migration, /commercial_use_allowed boolean/);
  assert.match(migration, /redistribution_allowed boolean/);
  assert.match(migration, /commercial_use_allowed IS TRUE AND redistribution_allowed IS TRUE/);
});

test('reviewed analyses require approved claims, source references and licensed datasets', () => {
  assert.match(migration, /A reviewed morphology analysis requires an approved source claim/);
  assert.match(migration, /A reviewed morphology analysis requires at least one source reference/);
  assert.match(migration, /A morphology dataset must have approved licensing before review/);
  assert.match(migration, /review_rationale text/);
  assert.match(migration, /qke_morphology_review_events/);
  assert.match(migration, /Morphology review events are immutable/);
});

test('root occurrence view is gated by reviewed status and provenance', () => {
  assert.match(migration, /WHERE wa\.review_status='reviewed'/);
  assert.match(migration, /kc\.review_status='approved'/);
  assert.match(migration, /ds\.license_status='approved'/);
});

test('morphology API returns provenance rather than only root labels', () => {
  assert.match(controller, /source_analysis_key/);
  assert.match(controller, /source_version/);
  assert.match(controller, /provenance\.citations/);
  assert.match(controller, /canonical_occurrence_key/);
});

test('source licensing assessment blocks unapproved imports', () => {
  assert.match(licensing, /no external morphology dataset is imported/i);
  assert.match(licensing, /non-commercial/);
  assert.match(licensing, /commercial use/);
});
