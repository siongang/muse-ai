import { build } from 'esbuild';
import { chromium, webkit } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('./acoustic-piano.fixture.ts', import.meta.url))],
  bundle: true, write: false, format: 'iife', globalName: 'AcousticPiano', platform: 'browser',
});
const bank = readFileSync(new URL('../public/instruments/ms-basic-grand-v1.flac', import.meta.url));
const server = createServer((request, response) => {
  if (request.url === '/instruments/ms-basic-grand-v1.flac') {
    response.writeHead(200, { 'Content-Type': 'audio/flac', 'Content-Length': bank.length });
    response.end(bank);
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end('<!doctype html><title>Acoustic piano render test</title>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  for (const browserType of [chromium, webkit]) {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const report = await page.evaluate('AcousticPiano.run()');
      console.log(JSON.stringify({ browser: browserType.name(), version: browser.version(), bankBytes: bank.length, ...report }));
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
