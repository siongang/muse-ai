import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const frontend = fileURLToPath(new URL('../', import.meta.url));
const snapshot = '82800c35523b99ec45ddc3a9df82e3e66113b40d';
const prototypePath = 'frontend/src/features/piano';
const outputPath = process.argv[2];
const scratch = mkdtempSync(join(tmpdir(), 'musicai-player-baseline-'));
const run = (command, args, cwd = frontend) => execFileSync(command, args, { cwd, encoding: 'utf8' });
const readSnapshot = path => run('git', ['show', `${snapshot}:${path}`]);
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

try {
  // Read only the two engine modules from the immutable recovery commit.
  for (const name of ['performance.ts', 'transport.ts']) {
    writeFileSync(join(scratch, name), readSnapshot(`${prototypePath}/${name}`));
  }
  const lock = JSON.parse(readSnapshot('frontend/package-lock.json'));
  const dependencies = ['@tonejs/midi', 'array-flatten', 'midi-file'];
  run('npm', ['install', '--prefix', scratch, '--no-save', '--no-package-lock', '--ignore-scripts',
    '--no-audit', '--no-fund', ...dependencies.map(name => `${name}@${lock.packages[`node_modules/${name}`].version}`)]);

  const bundle = async (options, globalName) => (await build({
    ...options, write: false, bundle: true, platform: 'browser', format: 'iife', globalName,
  })).outputFiles[0].text;
  const [legacy, fixture] = await Promise.all([
    bundle({
      stdin: {
        contents: 'export { PianoTransport } from "./transport"; export { parseMidi, demoMidi } from "./performance";',
        resolveDir: scratch,
      },
    }, 'LegacyPiano'),
    bundle({ entryPoints: [fileURLToPath(new URL('./player-characterization.fixture.ts', import.meta.url))] },
      'Characterization'),
  ]);
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_EXECUTABLE || (existsSync(macChrome) ? macChrome : undefined),
  });
  try {
    const page = await browser.newPage();
    await page.route('https://musicai-fixture.test/', route => route.fulfill({
      contentType: 'text/html', body: '<button>Run player baseline</button>',
    }));
    await page.goto('https://musicai-fixture.test/');
    await page.addScriptTag({ content: legacy });
    await page.addScriptTag({ content: fixture });
    await page.evaluate(`document.querySelector('button').onclick = () => {
      window.baseline = Characterization.run(LegacyPiano);
    }`);
    await page.getByRole('button').click();
    const observations = await page.evaluate('window.baseline');
    const evidence = {
      browser: await browser.version(), platform: process.platform, architecture: process.arch,
      studioCommit: run('git', ['rev-parse', 'HEAD']).trim(), pianoSnapshot: snapshot,
      ...observations,
    };
    if (outputPath) writeFileSync(outputPath, JSON.stringify(evidence, null, 2) + '\n');
    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    await browser.close();
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
