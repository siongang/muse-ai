import assert from "node:assert/strict";
import test from "node:test";
import { parsePassageSelection, visiblePassageSelection } from "../../src/session/passage-selection";

test("keyboard and timeline selections preserve source seconds including the song end", () => {
  assert.deepEqual(parsePassageSelection(" 0 ", ".5", 0.5), { start: 0, end: 0.5 });
  assert.deepEqual(parsePassageSelection(7.0123, "9.125", 9.125), { start: 7.0123, end: 9.125 });
});

test("incomplete or malformed fields cannot silently select the start or end of the song", () => {
  for (const value of ["", " ", ".", "1.", "1.2s", "1:02", "1e1", "0x1", "-1", "Infinity", NaN, Infinity, -Infinity]) {
    assert.equal(parsePassageSelection(value, 12, 12), null);
    assert.equal(parsePassageSelection(0, value, 12), null);
  }
});

test("a selection must be ordered, within a known duration and at least 50 ms", () => {
  for (const duration of [0, -1, NaN, Infinity]) assert.equal(parsePassageSelection(0, 1, duration), null);
  assert.equal(parsePassageSelection(-1, 1, 10), null);
  assert.equal(parsePassageSelection(1, 10.001, 10), null);
  assert.equal(parsePassageSelection(1, 1, 10), null);
  assert.equal(parsePassageSelection(2, 1, 10), null);
  assert.equal(parsePassageSelection(1200, 1200.049999, 1800), null);
  assert.deepEqual(parsePassageSelection("2", "2.05", 3), { start: 2, end: 2.05 });
  assert.deepEqual(parsePassageSelection(1200, 1200.05, 1800), { start: 1200, end: 1200.05 });
});

test("visible passage proposals stop at the source boundary without extending short tails", () => {
  assert.deepEqual(visiblePassageSelection(2, 4, 10), { start: 2, end: 6 });
  assert.deepEqual(visiblePassageSelection(8, 4, 10), { start: 8, end: 10 });
  assert.equal(visiblePassageSelection(9.96, 4, 10), null);
  assert.equal(visiblePassageSelection(0, Infinity, 10), null);
  assert.equal(visiblePassageSelection(0, -1, 10), null);
});
