// Run against a production build with WORKSPACE_URL=http://localhost:3000/workspace.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const url = process.env.WORKSPACE_URL || "http://localhost:3000/workspace";
const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_EXECUTABLE || (existsSync(mac) ? mac : undefined),
});
const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
page.setDefaultTimeout(8000);
const errors = [];
page.on("pageerror", error => errors.push(error.message));

const role = (type, name) => page.getByRole(type, { name, exact: true });
const button = name => role("button", name);
const cursor = role("slider", "Seek through song");
const volume = role("slider", "Volume");
const timeline = role("region", "Timeline");
const ruler = role("group", "Time ruler");
const windowSlider = role("slider", "Seek in timeline");
const chords = role("group", "Chord timeline");
const notes = role("group", "Piano notes");
const position = async () => Number(await cursor.inputValue());
const loop = () => button("Loop").getAttribute("aria-pressed");
const viewport = () => windowSlider.evaluate(input => ({
  start: Number(input.min), seconds: Number(input.max) - Number(input.min),
}));

async function switchTo(view) {
  await page.getByRole("radio", { checked: true, name: /^(Practice|Study)$/ })
    .press(view === "Study" ? "ArrowRight" : "ArrowLeft");
  await page.getByRole("radio", { name: view, checked: true }).waitFor();
}

async function playbackAdvances(from) {
  await button("Pause").waitFor();
  assert.ok(await position() >= from, "Playback jumped back on a view change");
  await page.waitForFunction(({ slider, from }) => slider.valueAsNumber > from,
    { slider: await cursor.elementHandle(), from });
}

// Wait for a real wheel response, including the timeline's animated zoom tail.
async function wheel(dx, dy) {
  const before = await viewport();
  await ruler.hover();
  await page.mouse.wheel(dx, dy);
  const slider = await windowSlider.elementHandle();
  await page.waitForFunction(({ slider, before }) => Number(slider.min) !== before.start ||
    Number(slider.max) - Number(slider.min) !== before.seconds, { slider, before });
  await windowSlider.evaluate(async input => {
    let last;
    do {
      last = input.max;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    } while (input.max !== last);
  });
  return viewport();
}

try {
  await page.goto(url);
  await role("heading", "After Hours").waitFor();
  const opening = await viewport();
  await button("Zoom in").click();
  assert.equal((await viewport()).seconds, opening.seconds / 2);
  await button("Zoom out").click();
  assert.deepEqual(await viewport(), opening);
  await button("Fit whole song").click();
  assert.deepEqual(await viewport(), { start: 0, seconds: Number(await cursor.getAttribute("max")) });
  assert.equal(await button("Zoom out").isDisabled(), true);
  assert.equal(await position(), 0);
  await button("Zoom in").click();
  await button("Zoom in").click();
  assert.deepEqual(await viewport(), opening);
  const initialVolume = await volume.inputValue();
  assert.ok(Number(initialVolume) > 0);
  await button("Mute piano").click();
  assert.equal(await volume.inputValue(), "0");
  await notes.getByRole("button", { name: "A4 at 00:00.75" }).click();
  assert.equal(await position(), 0, "Selecting a note moved playback");
  const selectedNote = notes.getByRole("button", { pressed: true });
  const label = await selectedNote.getAttribute("aria-label");
  assert.ok(label);
  await switchTo("Study");
  assert.equal(await selectedNote.getAttribute("aria-label"), label);
  assert.equal(await chords.getByRole("button").first().innerText(), "Fmaj7");
  assert.match(await chords.getByRole("button").nth(3).innerText(), /Dm7\s+ii7/);
  const roll = await notes.boundingBox();
  await page.mouse.click(roll.x + roll.width * .43, roll.y + 5);
  assert.equal(await position(), 0, "Clicking the piano roll moved playback");
  await switchTo("Practice");
  assert.equal(await selectedNote.getAttribute("aria-label"), label);
  assert.equal(await loop(), "false");
  // Only the end of the opening loop is visible after a quarter-window pan.
  await timeline.press("ArrowRight");
  assert.equal((await viewport()).start, 2);
  await button("Loop").click();
  assert.equal(await position(), 0);
  assert.equal((await viewport()).start, 0, "Arming left the loop start offscreen");
  await button("Loop").click();
  const marker = role("group", "Loop range");
  const edge = name => role("slider", "Loop " + name);
  const time = async name => Number(await edge(name).getAttribute("aria-valuenow"));
  async function adjustLoop(name, delta, cancel = false) {
    const handle = await edge(name).boundingBox();
    const rulerBox = await ruler.boundingBox();
    const { seconds } = await viewport();
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + delta / seconds * rulerBox.width, y, { steps: 5 });
    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
  }
  assert.equal(await marker.getAttribute("data-active"), "false");
  await adjustLoop("start", 1);
  await adjustLoop("end", -2);
  await adjustLoop("start", 2, true);
  assert.equal(await time("start"), 1);
  assert.equal(await time("end"), 2);
  assert.equal(await position(), 0, "Setting a loop moved the paused cursor");
  assert.equal(await loop(), "false");
  await button("Loop").click();
  assert.equal(await marker.getAttribute("data-active"), "true");
  assert.equal(await position(), 1);
  await switchTo("Study");
  assert.equal(await time("start"), 1);
  assert.equal(await time("end"), 2);
  await adjustLoop("end", -.25);
  assert.equal(await time("end"), 1.75);
  await cursor.fill("1.6");
  await button("Play").click();
  await button("Pause").waitFor();
  await page.waitForFunction(input => input.valueAsNumber >= 1 && input.valueAsNumber < 1.35, await cursor.elementHandle());
  await button("Pause").click();
  await button("Loop").click();
  assert.equal(await marker.getAttribute("data-active"), "false");
  assert.equal(await time("end"), 1.75);
  await adjustLoop("start", -1);
  await adjustLoop("end", 2.25);
  await switchTo("Practice");
  console.log("Passed loop marker drag, cancellation, view switch, playback wrap and range retention.");
  await button("Loop").click();
  await chords.getByRole("button").nth(1).click();
  const atChord = await position();
  assert.ok(atChord > 0);
  await cursor.press("ArrowRight");
  assert.ok(await position() > atChord);
  assert.equal(await loop(), "true");

  const mutedAt = await position();
  await page.keyboard.press("Space");
  await playbackAdvances(mutedAt);
  await notes.getByRole("button").first().click();
  await playbackAdvances(mutedAt);
  const beforeStudy = await position();
  await switchTo("Study");
  await playbackAdvances(beforeStudy);
  assert.equal(await volume.inputValue(), "0");
  await notes.getByRole("button").first().waitFor();
  assert.equal(await loop(), "true");
  const beforePractice = await position();
  await switchTo("Practice");
  await playbackAdvances(beforePractice);
  await page.keyboard.press("Space");
  await button("Play").waitFor();
  assert.equal(await loop(), "true");
  assert.equal(await button("Mute piano").getAttribute("aria-pressed"), "true");
  await button("Mute piano").click();
  assert.equal(await volume.inputValue(), initialVolume);
  console.log("Passed note selection, chord and keyboard seek, muted playback and loop across views.");

  await button("Chords").click();
  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await button("Pause").waitFor();
  assert.equal(await button("Chords").getAttribute("aria-pressed"), "false");
  await page.keyboard.press("Space");
  await button("Play").waitFor();
  assert.equal(await page.locator("footer").count(), 0);
  assert.equal(await page.getByText("Keys down").count(), 0);
  await button("View").click();
  await role("combobox", "Staff").selectOption("off");
  await role("checkbox", "Keyboard").uncheck();
  await page.keyboard.press("Escape");
  await role("region", "Practice guide").waitFor({ state: "hidden" });
  await chords.waitFor({ state: "hidden" });
  const hiddenAt = await position();
  await button("Play").click();
  await playbackAdvances(hiddenAt);
  await button("Pause").click();
  assert.equal(await volume.inputValue(), initialVolume);
  await switchTo("Study");
  await chords.waitFor();
  await switchTo("Practice");
  await chords.waitFor({ state: "hidden" });
  assert.equal(await volume.inputValue(), initialVolume);
  console.log("Passed hidden Practice guide with playback and independent Study cues.");

  async function clickRuler(fraction) {
    const box = await ruler.boundingBox();
    const { start, seconds } = await viewport();
    const x = Math.round(box.x + fraction * box.width);
    await page.mouse.click(x, box.y + box.height / 2);
    const expected = start + (x - box.x) / box.width * seconds;
    assert.ok(Math.abs(await position() - expected) < .011, "Ruler snapped to a tick");
  }
  await clickRuler(.473);
  let paused = await position();
  const initial = await viewport();
  const zoomed = await wheel(0, -180);
  assert.ok(zoomed.seconds < initial.seconds);
  const practice = await wheel(120, 0);
  assert.ok(practice.start > zoomed.start);
  assert.equal(await position(), paused);
  await clickRuler(.538);
  assert.deepEqual(await viewport(), practice, "Clicking the ruler shifted the viewport");
  paused = await position();
  await switchTo("Study");
  assert.equal((await viewport()).seconds, initial.seconds, "Practice zoom leaked into Study");
  const study = await wheel(0, -100);
  assert.ok(study.seconds < initial.seconds);
  await switchTo("Practice");
  assert.deepEqual(await viewport(), practice, "Practice viewport was lost");
  await switchTo("Study");
  assert.deepEqual(await viewport(), study, "Study viewport was lost");
  assert.equal(await position(), paused);

  await timeline.press("ArrowRight");
  const panned = await viewport();
  assert.ok(panned.start > study.start);
  await clickRuler(.999);
  await clickRuler(.367);
  assert.deepEqual(await viewport(), panned, "Study ruler moved the panned window");
  paused = await position();
  await timeline.press("ArrowLeft");
  assert.ok((await viewport()).start < panned.start);
  await timeline.press("+");
  const closer = await viewport();
  assert.ok(closer.seconds < study.seconds);
  await timeline.press("-");
  assert.ok((await viewport()).seconds > closer.seconds);
  // Move beyond the playhead so a no-op Home cannot pass.
  for (let n = 0; n < 4; n++) await timeline.press("ArrowRight");
  assert.ok((await viewport()).start > paused);
  await timeline.press("Home");
  const followed = await viewport();
  assert.ok(followed.start <= paused && paused < followed.start + followed.seconds);
  assert.equal(await position(), paused);
  assert.equal(await loop(), "true");
  // Start a zoom and seek while there are still animation frames left.
  await windowSlider.evaluate(async input => {
    const button = document.querySelector('button[aria-label="Return to start"]');
    const ruler = document.querySelector('[aria-label="Time ruler"]');
    const rect = ruler.getBoundingClientRect();
    const before = input.max;
    ruler.dispatchEvent(new WheelEvent("wheel", {
      bubbles: true, cancelable: true, deltaY: -370, clientX: rect.left + rect.width / 2,
    }));
    for (let i = 0; i < 10 && input.max === before; i++) await new Promise(requestAnimationFrame);
    if (input.max === before) throw new Error("Zoom never began");
    button.click();
    for (let i = 0; i < 25; i++) await new Promise(requestAnimationFrame);
  });
  assert.equal(await position(), 0);
  assert.equal((await viewport()).start, 0, "Wheel motion displaced the playhead after seek");
  await button("View").click();
  await role("combobox", "Staff").selectOption("passage");
  await page.keyboard.press("Escape");
  await role("group", "Grand staff with MIDI pitches in performance time").waitFor();
  const duration = Number(await cursor.getAttribute("max"));
  for (let step = 0; step < 12; step++) await timeline.press("-");
  assert.deepEqual(await viewport(), { start: 0, seconds: duration });
  await timeline.press("+");
  assert.equal((await viewport()).seconds, duration / 2);
  assert.deepEqual(await wheel(0, 600), { start: 0, seconds: duration });
  await cursor.fill("2");
  const track = await ruler.boundingBox();
  assert.equal(await ruler.evaluate(el => getComputedStyle(el).cursor), "ew-resize");
  const head = page.getByTitle("Drag playhead");
  const box = await head.boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - (track.x + track.width * 2 / duration)) < 1);
  const grip = await edge("end").boundingBox();
  assert.equal(track.height, 32);
  assert.ok(box.y >= track.y && box.y + 12 <= grip.y, "Playhead cap overlaps the loop handle");
  assert.ok(grip.y + grip.height <= track.y + track.height, "Loop handle overlaps the track");
  assert.equal(await head.evaluate(el => getComputedStyle(el).pointerEvents), "none");
  await page.mouse.move(box.x + box.width / 2, track.y + track.height + 5);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * .8, track.y + track.height + 5, { steps: 4 });
  await page.mouse.up();
  assert.equal(await position(), 2, "Dragging the line inside the track moved playback");
  await page.mouse.move(track.x + track.width * .22, track.y + 7);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * .5, track.y + 7, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await position(), 2, "Escape did not cancel ruler drag");
  await page.mouse.move(box.x + box.width / 2, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * .6, track.y + 20, { steps: 5 });
  assert.equal(await position(), 2, "A drag preview should not restart audio");
  assert.ok(Math.abs(Number(await windowSlider.inputValue()) - duration * .6) < .05);
  await page.mouse.up();
  assert.ok(Math.abs(await position() - duration * .6) < .05);
  assert.equal(await loop(), "true");
  await page.keyboard.press("Space");
  await button("Pause").waitFor();
  await page.keyboard.press("Space");
  await button("Play").waitFor();
  console.log("Passed Space after control focus, whole-song zoom and playhead drag.");
  assert.deepEqual(errors, []);
  console.log("Passed separate viewports, keyboard pan, zoom and follow without moving playback.");
} finally {
  await browser.close();
}
