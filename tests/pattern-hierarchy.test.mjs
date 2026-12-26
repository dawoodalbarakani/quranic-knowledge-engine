import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPatternHierarchy } from '../scripts/generate-pattern-collections.mjs';

test('pattern groups form a recursive prefix tree with one-token roots', () => {
  const rows = [
    { search_text: 'يايها الذين امنوا', display_text: 'يَا أَيُّهَا الَّذِينَ آمَنُوا' },
    { search_text: 'يايها الذين امنوا', display_text: 'يَا أَيُّهَا الَّذِينَ آمَنُوا' },
    { search_text: 'يايها الناس', display_text: 'يَا أَيُّهَا النَّاسُ' },
    { search_text: 'يايها الناس', display_text: 'يَا أَيُّهَا النَّاسُ' }
  ];
  const groups = buildPatternHierarchy(rows, { maxTokens: 3, minOccurrences: 2 });
  const opening = groups.filter((g) => g.kind === 'verse_opening');
  const root = opening.find((g) => g.pattern === 'يايها');
  const those = opening.find((g) => g.pattern === 'يايها الذين');
  const believers = opening.find((g) => g.pattern === 'يايها الذين امنوا');
  const people = opening.find((g) => g.pattern === 'يايها الناس');
  assert.ok(root);
  assert.equal(root.tokenCount, 1);
  assert.equal(root.parentKey, null);
  assert.equal(those.parentKey, root.key);
  assert.equal(believers.parentKey, those.key);
  assert.equal(people.parentKey, root.key);
  assert.equal(believers.originalPattern, 'يَا أَيُّهَا الَّذِينَ آمَنُوا');
  assert.equal(believers.rows.length, 2);
});

test('pattern groups are generated for both openings and endings', () => {
  const rows = [
    { search_text: 'الحمد لله رب العالمين', display_text: 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ' },
    { search_text: 'الحمد لله رب العالمين', display_text: 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ' }
  ];
  const groups = buildPatternHierarchy(rows, { maxTokens: 2, minOccurrences: 2 });
  assert.ok(groups.some((g) => g.kind === 'verse_opening' && g.tokenCount === 1));
  assert.ok(groups.some((g) => g.kind === 'verse_ending' && g.tokenCount === 1));
});
