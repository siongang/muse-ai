import assert from "node:assert/strict";
import test from "node:test";
import { prepareNotes } from "../../src/session/note-index";
import { keysAt, passageAt, zoomLevels } from "../../src/session/passage";
import type { Note, Song } from "../../src/session/song";

test("passage navigation covers short, partial, exact and final windows", () => {
  assert.deepEqual(passageAt(0.4, 0.4, 4), { start: 0, seconds: 0.4, previous: undefined, next: undefined });
  assert.deepEqual(passageAt(9.5, 8, 4), { start: 5.5, seconds: 4, previous: 4, next: undefined });
  assert.deepEqual(passageAt(12, 12, 4), { start: 8, seconds: 4, previous: 4, next: undefined });
  for (const zoom of zoomLevels) {
    for (const duration of [3.2, 8, 32, 121.36]) {
      let page = passageAt(duration, 0, zoom);
      while (page.next !== undefined) {
        const next = passageAt(duration, page.next, zoom);
        assert.ok(next.start > page.start && next.start <= page.start + page.seconds);
        assert.equal(next.previous, page.start);
        page = next;
      }
      assert.equal(page.start + page.seconds, duration);
    }
  }
});

test("the guide and staff see pedal tails across pages and a new attack wins over sustain", () => {
  const base: Note = { id: "base", pitch: 60, velocity: 80, start: 1, end: 2, soundEnd: 6 };
  const attack = { ...base, id: "attack", start: 4.5, end: 5 };
  const song: Song = { id: "test", title: "Test", kind: "midi", duration: 8, notes: [attack, base] };
  const timeline = prepareNotes(song);
  const page = timeline.between(4, 8);
  assert.deepEqual(page, [base, attack]);
  assert.equal(timeline.lastIndexAt(4.5), 1);
  assert.deepEqual(keysAt(page, 4), { pressed: [], held: [60] });
  assert.deepEqual(keysAt(page, 4.5), { pressed: [60], held: [] });
  assert.deepEqual(keysAt(page, 5), { pressed: [], held: [60] });
  assert.deepEqual(keysAt(page, 6), { pressed: [], held: [] });
  assert.deepEqual(keysAt([], 1), { pressed: [], held: [] });
});
