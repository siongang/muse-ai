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
  const initialVolume = await volume.inputValue();
  assert.ok(Number(initialVolume) > 0);
  await button("Mute piano").click();
  assert.equal(await volume.inputValue(), "0");
  await notes.getByRole("button").first().press("Enter");
  const selectedNote = notes.getByRole("button", { pressed: true });
  const label = await selectedNote.getAttribute("aria-label");
  assert.ok(label);
  await switchTo("Study");
  assert.equal(await selectedNote.getAttribute("aria-label"), label);
  await switchTo("Practice");
  assert.equal(await selectedNote.getAttribute("aria-label"), label);
  assert.equal(await loop(), "false");
  await button("Loop").click();
  await chords.getByRole("button").nth(1).click();
  const atChord = await position();
  assert.ok(atChord > 0);
  await cursor.press("ArrowRight");
  assert.ok(await position() > atChord);
  assert.equal(await loop(), "true");

  const mutedAt = await position();
  await button("Play").click();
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
  await button("Pause").click();
  assert.equal(await loop(), "true");
  assert.equal(await button("Mute piano").getAttribute("aria-pressed"), "true");
  await button("Mute piano").click();
  assert.equal(await volume.inputValue(), initialVolume);
  console.log("Passed note selection, chord and keyboard seek, muted playback and loop across views.");

  await button("Chords").click();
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

  await button("Seek to 00:04.00").click();
  const paused = await position();
  const initial = await viewport();
  const zoomed = await wheel(0, -180);
  assert.ok(zoomed.seconds < initial.seconds);
  const practice = await wheel(120, 0);
  assert.ok(practice.start > zoomed.start);
  assert.equal(await position(), paused);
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
  assert.deepEqual(errors, []);
  console.log("Passed separate viewports, keyboard pan, zoom and follow without moving playback.");
} finally {
  await browser.close();
}
