// Start the frontend, then run STUDY_URL=http://127.0.0.1:3000/study node tests/study-playhead-layout.mjs.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_EXECUTABLE || (existsSync(macChrome) ? macChrome : undefined),
});

const viewports = [
  { width: 1024, height: 600 },
  { width: 821, height: 600 },
  { width: 821, height: 720 },
  { width: 821, height: 800 },
  { width: 820, height: 800 },
  { width: 390, height: 600 },
  { width: 1440, height: 1000 },
];

try {
  const results = await Promise.all(viewports.map(async viewport => {
    const page = await browser.newPage({ viewport });
    try {
      await page.goto(process.env.STUDY_URL || 'http://127.0.0.1:3000/study');
      await page.getByRole('heading', { name: 'After Hours', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Roll view' }).click();
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('button', { name: 'Play', exact: true }).click();

      const samples = await page.evaluate(async () => {
        const seek = document.querySelector('[aria-label="Seek through song"]');
        const roll = document.querySelector('[data-study-part="roll"]');
        const keyboard = document.querySelector('[data-study-part="keyboard"]');
        const harmony = document.querySelector('[aria-label="Harmony"]');
        const y = element => element.getBoundingClientRect().top + window.scrollY;
        const geometry = [];
        const deadline = performance.now() + 10_000;
        while (Number(seek.value) < 4 && performance.now() < deadline) {
          await new Promise(requestAnimationFrame);
          geometry.push({
            time: Number(seek.value),
            count: keyboard.querySelectorAll('[data-activity="pressed"], [data-activity="held"]').length,
            roll: y(roll),
            keyboard: y(keyboard),
            chord: y(harmony.querySelector('h2')),
          });
        }
        return geometry;
      });

      assert.ok(samples.at(-1).time > 3.9, 'Playback advances on the shared clock');
      for (const check of [n => n === 0, n => n === 1, n => n >= 6]) {
        assert.ok(samples.some(({ count }) => check(count)), 'Playback visits empty, sparse, and dense passages');
      }
      const spread = Object.fromEntries(['roll', 'keyboard', 'chord'].map(key => {
        const values = samples.map(sample => sample[key]);
        return [key, Math.max(...values) - Math.min(...values)];
      }));
      if (viewport.width === 821 && viewport.height === 600) {
        await page.getByRole('button', { name: 'Pause', exact: true }).click();
        await page.getByRole('slider', { name: 'Seek through song' }).fill('1.83');
        const soundingNotes = page.getByRole('region', { name: 'Notes at playhead' });
        assert.equal(await soundingNotes.getByRole('listitem').count(), 6);
        assert.ok(await soundingNotes.evaluate(element => element.scrollHeight > element.clientHeight));
        await soundingNotes.press('End');
        await page.waitForFunction(() => {
          const scroller = document.querySelector('[aria-labelledby="study-sounding-notes"]');
          const lastNote = scroller.querySelector('li:last-child');
          return scroller.scrollTop > 0 &&
            lastNote.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().bottom + 1;
        });
      }
      return { ...viewport, ...spread };
    } finally {
      await page.close();
    }
  }));
  console.table(results);
  for (const { width, height, roll, keyboard, chord } of results) {
    assert.ok(Math.max(roll, keyboard, chord) < 1, `Playback must keep geometry steady at ${width}×${height}`);
  }
} finally {
  await browser.close();
}
