import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright-core';

const [bankPath, libraryPath, browserName = 'chromium', reportPath] = process.argv.slice(2);
if (!bankPath || !libraryPath || !['chromium', 'webkit'].includes(browserName)) {
  throw new Error('Usage: node tests/soundfont/run.mjs bank.sf2 node_modules [chromium|webkit] [report.json]');
}
const modules = resolve(libraryPath);
const bank = await readFile(bankPath);
const worklet = await readFile(resolve(modules, 'spessasynth_lib/dist/spessasynth_processor.min.js'));
const packageVersion = async name => JSON.parse(
  await readFile(resolve(modules, name, 'package.json'), 'utf8'),
).version;
const libVersion = await packageVersion('spessasynth_lib');
const coreVersion = await packageVersion('spessasynth_core');
const recorder = await readFile(new URL('./measure.worklet.js', import.meta.url));
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('./fixture.mjs', import.meta.url))],
  nodePaths: [modules], bundle: true, write: false, format: 'esm', platform: 'browser',
});
const routes = new Map([
  ['/', ['text/html', '<!doctype html><button id="start">Start</button><script type="module" src="/fixture.js"></script>']],
  ['/fixture.js', ['text/javascript', bundle.outputFiles[0].text]],
  ['/synth.js', ['text/javascript', worklet]],
  ['/measure.js', ['text/javascript', recorder]],
  ['/bank.sf2', ['application/octet-stream', bank]],
]);
const server = createServer((request, response) => {
  const asset = routes.get(request.url);
  if (!asset) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': asset[0] }).end(asset[1]);
});
await new Promise(resolveListening => server.listen(0, '127.0.0.1', resolveListening));

let browser;
try {
  browser = await { chromium, webkit }[browserName].launch({
    headless: true,
    executablePath: process.env.SOUNDFONT_BROWSER_EXECUTABLE,
  });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.locator('#start').click();
  await page.waitForFunction(() => window.soundfontEvidence, undefined, { timeout: 30000 });
  const result = await page.evaluate(() => window.soundfontEvidence);
  assert.equal(result.error, undefined);
  const report = {
    browser: browserName,
    version: await browser.version(),
    spessaSynthLibVersion: libVersion,
    spessaSynthCoreVersion: coreVersion,
    workletSha256: createHash('sha256').update(worklet).digest('hex'),
    bankBytes: bank.byteLength,
    bankSha256: createHash('sha256').update(bank).digest('hex'),
    ...result,
  };
  const json = JSON.stringify(report, null, 2);
  if (reportPath) await writeFile(reportPath, json + '\n');
  console.log(json);
  assert.ok(result.renders.every(render => render.clickFrame >= 0 && render.sampleFrame >= 0));
  assert.ok(result.renders.every(render => render.pianoOnsetFrames >= 0 && render.secondPartOnsetFrames >= 0));
  for (const render of result.renders) {
    assert.ok(render.sustainedPeak > 1e-4 && render.sustainedPeak > render.noPedalAfterReleasePeak,
      'Pedal-down audio must exceed the matched natural release tail');
    assert.ok(render.pedalUpTailPeak < render.sustainedPeak,
      'The sustained note must decay after pedal lift');
    assert.ok(render.stopAllFuturePeak > 1e-4,
      'Cancellation comparison is inconclusive without an audible ungated queued note');
    assert.equal(render.gatedFuturePeak, 0);
  }
  const { wraps, resetPosition, wrapMeasurements, afterSeek } = result.transport;
  assert.equal(wraps, 100);
  assert.equal(resetPosition, 0.065);
  assert.equal(wrapMeasurements.length, wraps + 1);
  for (const [index, measurement] of wrapMeasurements.entries()) {
    assert.equal(measurement.occurrence, index);
    assert.ok(measurement.onsetOffsetFrames !== null, `Missing attack at occurrence ${index}`);
    assert.ok(measurement.sustainPeak > 1e-4, `Missing sustain at occurrence ${index}`);
    assert.equal(measurement.resetPeak, 0, `Residual audio at occurrence ${index}`);
  }
  assert.ok(afterSeek.retrigger.peak > 1e-4);
  assert.equal(afterSeek.retriggerReset.peak, 0);
  assert.ok(afterSeek.staleControl.peak > 1e-4);
  assert.equal(afterSeek.staleGated.peak, 0);
} finally {
  await browser?.close();
  await new Promise(resolveClosed => server.close(resolveClosed));
}
