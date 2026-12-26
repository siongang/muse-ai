import assert from "node:assert/strict";
import test from "node:test";
import { timelineMarks } from "../../src/features/timeline/timeline-marks";

test("a whole song keeps ruler marks through the final passage", () => {
  const marks = timelineMarks({ start: 0, seconds: 1800, bpm: 120 });
  assert.equal(marks[0].at, 0);
  assert.ok(marks.length <= 33);
  assert.ok(marks.at(-1)!.left > 94);
});

test("tempo changes preserve fractional beats before and within the viewport", () => {
  const tempoMap = [
    { time: 0, microsecondsPerQuarter: 500000 },
    { time: 1.25, microsecondsPerQuarter: 1000000 },
    { time: 3.25, microsecondsPerQuarter: 500000 },
  ];
  const marks = timelineMarks({ start: 1, seconds: 3, tempoMap });
  assert.deepEqual(marks.map(m => m.at), [1, 1.75, 2.75, 3.5]);
  assert.deepEqual(marks.map(m => m.label), [3, 4, 5, 6]);
  assert.deepEqual(timelineMarks({ start: 2, seconds: 2, tempoMap }).map(m => m.at), [1.75, 2.75, 3.5]);
});
