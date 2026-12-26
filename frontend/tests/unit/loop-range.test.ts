import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialLoopRange, MIN_LOOP_SECONDS } from '../../src/session/loop-range';

test('the loop marker follows two short authored bars and otherwise uses up to four seconds', () => {
  assert.deepEqual(initialLoopRange({ duration: 30, barStarts: [0, 2.1, 4.6, 7] }), { start: 0, end: 4.6 });
  assert.deepEqual(initialLoopRange({ duration: 30, barStarts: [0, 3, 6] }), { start: 0, end: 6 });
  assert.deepEqual(initialLoopRange({ duration: 30, barStarts: [0, 3, 6.1] }), { start: 0, end: 4 });
  assert.deepEqual(initialLoopRange({ duration: 5, barStarts: [0, 2.5] }), { start: 0, end: 5 });
  assert.deepEqual(initialLoopRange({ duration: 120 }), { start: 0, end: 4 });
  assert.deepEqual(initialLoopRange({ duration: 2.5 }), { start: 0, end: 2.5 });
  assert.deepEqual(initialLoopRange({ duration: MIN_LOOP_SECONDS }), { start: 0, end: MIN_LOOP_SECONDS });
  assert.equal(initialLoopRange({ duration: .04 }), null);
  assert.equal(initialLoopRange({ duration: NaN }), null);
});
