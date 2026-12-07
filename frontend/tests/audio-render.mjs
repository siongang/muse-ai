import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('./audio-render.fixture.ts', import.meta.url))],
  bundle: true, write: false, format: 'iife', globalName: 'AudioRenderChecks', platform: 'browser',
});
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || (existsSync(macChrome) ? macChrome : undefined),
});
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const results = await page.evaluate('AudioRenderChecks.run()');
  const sharedTransport = await page.evaluate('AudioRenderChecks.runSharedTransportRenders()');
  const loops = await page.evaluate('AudioRenderChecks.runLoopRenders()');
  const countIn = await page.evaluate('AudioRenderChecks.runCountInRenders()');
  const evidence = {
    browser: await browser.version(), platform: process.platform, architecture: process.arch,
    mode: 'OfflineAudioContext; no hardware-output or live-timer latency measurement',
    toleranceFrames: 1, results, sharedTransport, loops, countIn,
  };
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(evidence, null, 2) + '\n');
  console.log(`Passed ${results.length} clock foundation and ${sharedTransport.length} shared transport and ${loops.length} loop and ${countIn.length} count-in browser audio renders at 44.1/48 kHz (within one sample frame).`);
} finally {
  await browser.close();
}
