import assert from "node:assert/strict";
import test from "node:test";
import { activateView, initialViewports, panViewport, visiblePassage, zoomViewport } from "../../src/session/viewports";

test("Practice and Study remember independent zoom and pan while playback continues", () => {
  const initial = initialViewports(8, "practice", true);
  const practice = panViewport(initial.practice, 60, 12, 2);
  const entered = activateView({ ...initial, practice }, "study", true, 60, 12);
  assert.equal(entered.study.pan, undefined);
  const study = zoomViewport(entered.study, 60, 12, -400 * Math.log(2), 0.5);
  assert.deepEqual(study, { zoom: 4, pan: 10 });
  const back = activateView({ ...entered, study }, "practice", true, 60, 13);
  assert.deepEqual(back.practice, { zoom: 8, pan: 10 });
  assert.deepEqual(back.study, study);
  assert.equal(activateView(back, "practice", true, 60, 23), back, "manual pan stays put during playback");
  const moved = activateView(back, "study", true, 60, 23);
  assert.deepEqual(moved.study, { zoom: 4, pan: 21 });
  assert.equal(moved.practice, back.practice);
});

test("entry reveals the playhead at the right boundary, at song end and after a loop wrap", () => {
  const initial = initialViewports(4, "practice", false);
  const state = { ...initial, study: { zoom: 4, pan: 8 } };
  assert.equal(activateView(state, "study", false, 20, 12).study.pan, 10);
  assert.equal(activateView(state, "study", false, 20, 20).study.pan, 16);
  assert.equal(activateView(state, "study", false, 20, 0).study.pan, 0);
  assert.equal(activateView(state, "study", false, 9.5, 9).study.pan, 5.5);
});

test("starting playback resumes follow only in the active view and retains its zoom", () => {
  const initial = initialViewports(8, "study", false);
  const state = { ...initial, practice: { zoom: 2, pan: 5 }, study: { zoom: 4, pan: 10 } };
  const playing = activateView(state, "study", true, 30, 3);
  assert.deepEqual(playing.study, { zoom: 4 });
  assert.equal(playing.practice, state.practice);
  assert.equal(visiblePassage(playing.study, 30, 5).start, 4);
  assert.equal(visiblePassage(playing.study, 30, 9).start, 8);
});

test("pan and anchored zoom stay bounded, with no spurious detachment on short songs", () => {
  const view = { zoom: 8 };
  assert.equal(panViewport(view, 0.5, 0, 100), view);
  assert.equal(zoomViewport(view, 0.5, 0, -120, 0.5), view);
  assert.equal(panViewport(view, 40, 0, -10), view);
  assert.equal(panViewport(view, 40, 0, 100).pan, 32);
  assert.equal(zoomViewport(view, 40, 0, NaN, 0), view);
  assert.equal(zoomViewport(view, 40, 0, 20, NaN), view);
  assert.equal(panViewport(view, 40, 0, NaN), view);
  assert.deepEqual(zoomViewport(view, 40, 40, 1000, 0), { zoom: 16, pan: 24 });
  assert.deepEqual(zoomViewport(view, 40, 0, -1000, 1), { zoom: 1, pan: 7 });
});
