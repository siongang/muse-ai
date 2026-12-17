// Musopen public domain performance by Frank Lévy, Chopin Ballade No. 1, Op. 23.
// https://commons.wikimedia.org/wiki/File:Chopin_-_Ballade_No._1_in_G_minor,_Op._23_(Frank_Levy).flac
// Import a mono 44.1 kHz WAV from 03:15–06:07 of the Commons MP3 via Transkun.
// Bars 68–99 begin at the low B-flat and end before the F-sharp octave of bar 100.
// The times below include a short lead-in before each attack in this performance.
// Score reference: https://github.com/ksnortum/chopin-opus-23/blob/main/ballade-op23-parts.ily
//
// Use an isolated render build. In its copy of piano-views.tsx set span = 8 and
// windowStart = Math.max(0, position - 4) so the roll follows a centered cursor.
// From frontend, run with that build's URL for the imported revision:
// node scripts/render-study-preview.mjs "<local Study revision URL>" /path/to/ballade.wav
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const origin = new URL(process.argv[2]);
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname));
const dir = await mkdtemp(join(tmpdir(), "muse-preview-"));
const browser = await chromium.launch();
const fps = 24;
const start = 4.97;
const frames = Math.round((97.82 - start) * fps);
const duration = frames / fps;

try {
  await Promise.all([0, 1, 2].map(async worker => {
    const screens = await Promise.all([["roll", 1280, 800], ["stage", 1024, 768]].map(async ([view, width, height]) => {
      const page = await browser.newPage({ viewport: {width, height}, reducedMotion: "reduce" });
      origin.searchParams.set("view", view);
      await page.goto(origin.href);
      await page.getByRole("heading", { name: /Ballade/ }).waitFor();
      await page.getByRole("button", { name: "Original", exact: true }).waitFor();

      await page.mouse.move(0, 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
        // Use the work title in place of the sanitized upload filename.
        document.querySelector("h1").textContent = "Ballade No. 1";
        document.querySelector('[aria-label="Play"] path').setAttribute("d", "M6 5h3v10H6zm5 0h3v10h-3z");
        document.querySelector('[aria-label="Timeline zoom"] span').textContent = "8s";
      });
      return { page, view };
    }));
    for (let frame = worker; frame < frames; frame += 3) {
      const time = (start + frame / fps).toFixed(2);
      const pitches = await Promise.all(screens.map(async ({page, view}) => {
        const keys = await page.evaluate(async time => {
          const seek = document.querySelector('[aria-label="Seek through song"]');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(seek, time);
          seek.dispatchEvent(new Event("input", {bubbles: true}));
          await new Promise(requestAnimationFrame);
          const ruler = document.querySelector('[aria-label="Seek within visible piano roll"]');
          if (Math.abs(Number(ruler.min) + 4 - Number(time)) > .01) {
            throw new Error("Use the centered eight-second render build.");
          }
          const active = '[data-activity="pressed"],[data-activity="held"]';
          return Array.from(document.querySelector('[data-study-part="keyboard"]').querySelectorAll(active),
            key => key.getAttribute("aria-label") + key.dataset.activity).sort();
        }, time);
        const image = await page.screenshot({ path: join(dir, view + frame + ".png") });
        if (frame === 192) await writeFile("public/study/" + view + ".png", image);
        return keys;
      }));
      if (frame % 120 === 0) console.log(frame, "/", frames);
      assert.deepEqual(pitches[0], pitches[1], "Keys diverged at " + time);
    }
    await Promise.all(screens.map(({page}) => page.close()));
  }));
  execFileSync("ffmpeg", ["-loglevel", "error", "-y",
    ...["roll","stage"].flatMap(view => ["-framerate", String(fps), "-i", join(dir, view + "%d.png")]),
    "-ss", String(start), "-t", String(duration), "-i", process.argv[3],
    "-map", "2:a", "-c:a", "aac", "-b:a", "128k", "-af", `afade=t=in:d=0.06,afade=t=out:st=${duration - .18}:d=0.18`,
    "-filter_complex", "[1:v]pad=1024:800:0:0[right];[0:v][right]hstack,scale=1728:600:flags=lanczos",
    "-c:v", "libx264", "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    "public/study/ballade-68-99.mp4"]);
} finally {
  await browser.close();
  await rm(dir, {recursive:true, force:true});
}
