import test from 'node:test';
import assert from 'node:assert/strict';

function coordinates(key, count) {
  const parts = key.split(':');
  if (parts.length !== count || parts.some(x => !/^\d+$/.test(x))) return null;
  return parts.map(Number);
}

test('parses stable source coordinates', () => {
  assert.deepEqual(coordinates('114:6:3', 3), [114, 6, 3]);
  assert.deepEqual(coordinates('2:255', 2), [2, 255]);
});

test('rejects malformed source coordinates', () => {
  assert.equal(coordinates('1:0:x', 3), null);
  assert.equal(coordinates('1:2', 3), null);
});
