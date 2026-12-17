// Run against a local Study build. Set STUDY_SCREENSHOTS to save review captures.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

const url = process.env.STUDY_URL || 'http://127.0.0.1:3000/study';
const screenshots = process.env.STUDY_SCREENSHOTS;
if (screenshots) mkdirSync(screenshots, { recursive: true });

for (const browserType of [chromium, webkit]) {
  const browser = await browserType.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
    const sound = page.getByRole('combobox', { name: 'MIDI piano sound' });
    const seek = page.getByRole('slider', { name: 'Seek through song' });
    const position = async () => Number(await seek.inputValue());
    const waitForPosition = threshold => page.waitForFunction(
      value => Number(document.querySelector('input[aria-label="Seek through song"]')?.value) > value, threshold,
    );
    const waitForSound = value => page.waitForFunction(
      expected => document.querySelector('select[aria-label="MIDI piano sound"]')?.value === expected, value,
    );

    await page.addInitScript(() => {
      window.studyContextCount = 0;
      window.AudioContext = class extends window.AudioContext {
        constructor(...args) {
          super(...args);
          window.studyContextCount++;
        }
      };
    });
    let rejectBank = true;
    let bankGate;
    await page.route('**/instruments/ms-basic-grand-v1.flac', async route => {
      await bankGate;
      if (rejectBank) await route.fulfill({ status: 503, body: '' });
      else await route.continue();
    });
    await page.goto(url);
    await page.getByRole('heading', { name: 'After Hours' }).waitFor();
    assert.equal(await sound.inputValue(), 'electric');
    await button('Loop').click();
    const chord = button(/^Seek to Em7 at /).first();
    await chord.click();
    const chordStart = await position();
    await button('Play').click();
    await button('Pause').waitFor();
    await waitForPosition(chordStart + .1);
    await sound.selectOption('acoustic');
    await page.getByText('Couldn’t load the piano sound. Try selecting it again.').waitFor();
    assert.equal(await sound.inputValue(), 'electric');
    assert.ok(await button('Pause').isVisible());

    rejectBank = false;
    const before = await position();
    await sound.selectOption('acoustic');
    await waitForSound('acoustic');
    await button('Pause').waitFor();
    assert.ok(await position() >= before - .06);
    assert.equal(await button('Loop').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => window.studyContextCount), 1);
    const end = Number(await seek.getAttribute('max'));
    await seek.fill(String(end - .25));
    await page.waitForFunction(() => Number(document.querySelector('input[aria-label="Seek through song"]')?.value) < .8);
    assert.ok(await button('Pause').isVisible());

    await button('Pause').click();
    await chord.click();
    await seek.fill(chordStart.toFixed(2));
    const paused = await position();
    const selected = await chord.getAttribute('aria-current');
    if (screenshots && browserType === chromium) await page.screenshot({ path: join(screenshots, 'study-acoustic-desktop.png') });
    await sound.selectOption('electric');
    await waitForSound('electric');
    assert.equal(await position(), paused);
    assert.equal(await chord.getAttribute('aria-current'), selected);
    assert.ok(await button('Play').isVisible());
    if (screenshots && browserType === chromium) await page.screenshot({ path: join(screenshots, 'study-electric-desktop.png') });

    await page.setViewportSize({ width: 390, height: 844 });
    if (screenshots && browserType === chromium) await page.screenshot({ path: join(screenshots, 'study-electric-phone.png') });
    await sound.selectOption('acoustic');
    await waitForSound('acoustic');
    if (screenshots && browserType === chromium) await page.screenshot({ path: join(screenshots, 'study-acoustic-phone.png') });
    await page.setViewportSize({ width: 1076, height: 1098 });
    await button('Roll view').click();
    const roll = page.locator('[data-study-part="roll"]');
    const transport = page.getByRole('banner');
    const rollTop = async () => (await roll.boundingBox()).y;
    const rollReady = await rollTop();
    let releaseBank;
    bankGate = new Promise(resolve => { releaseBank = resolve; });
    await page.reload();
    await transport.getByText('Loading piano sound…', { exact: true }).waitFor();
    assert.equal(await rollTop(), rollReady, 'a slow bank cannot move the Roll');
    assert.equal(await position(), 0);
    assert.equal(await sound.inputValue(), 'loading');
    releaseBank();
    await waitForSound('acoustic');
    assert.equal(await rollTop(), rollReady);
    assert.equal(await position(), 0);
    assert.equal(await page.evaluate(() => window.studyContextCount), 0);
    await button('Play').click();
    await button('Pause').waitFor();
    await waitForPosition(.1);
    assert.equal(await page.evaluate(() => window.studyContextCount), 1);
    await button('Pause').click();
    await page.setViewportSize({ width: 320, height: 740 });
    const control = await sound.boundingBox();
    assert.ok(control.x >= 0 && control.x + control.width <= 320);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    console.log(`${browserType.name()} ${browser.version()}: live loop, paused choice, recovery, saved preference, single playback context and narrow viewport passed.`);
  } finally {
    await browser.close();
  }
}
