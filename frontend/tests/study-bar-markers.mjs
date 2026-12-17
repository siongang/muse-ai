// With the frontend running, run STUDY_URL=http://localhost:3000/study node tests/study-bar-markers.mjs.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const url = process.env.STUDY_URL || 'http://localhost:3000/study';
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_EXECUTABLE || (existsSync(macChrome) ? macChrome : undefined),
});

function delta(ticks) {
  const bytes = [ticks & 0x7f];
  while (ticks >= 128) {
    ticks >>>= 7;
    bytes.unshift((ticks & 0x7f) | 0x80);
  }
  return bytes;
}

function makeMidi(withMeter) {
  const track = Buffer.from([
    0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, // 120 BPM
    ...(withMeter ? [0, 0xff, 0x58, 4, 4, 2, 24, 8] : []),
    0, 0x90, 60, 87,
    ...delta(480), 0x80, 60, 0,
    ...delta(480), 0xff, 0x51, 3, 0x0f, 0x42, 0x40, // 60 BPM
    ...(withMeter ? [...delta(960), 0xff, 0x58, 4, 3, 2, 24, 8] : []),
    ...delta(withMeter ? 120 : 1080), 0x90, 64, 86,
    ...delta(480), 0x80, 64, 0,
    ...delta(2280), 0xff, 0x2f, 0,
  ]);
  const header = Buffer.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 224]);
  const trackHeader = Buffer.alloc(8);
  trackHeader.write('MTrk');
  trackHeader.writeUInt32BE(track.length, 4);
  return Buffer.concat([header, trackHeader, track]);
}

function silentWav(duration) {
  const sampleRate = 8000;
  const bytes = duration * sampleRate * 2;
  const wave = Buffer.alloc(44 + bytes);
  wave.write('RIFF');
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(sampleRate, 24);
  wave.writeUInt32LE(sampleRate * 2, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(bytes, 40);
  return wave;
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15_000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const seek = page.getByRole('slider', { name: 'Seek through song' });
  const seekRoll = page.getByRole('slider', { name: 'Seek within visible piano roll' });
  const roll = page.locator('[data-study-part="roll"]');
  const phrase = roll.locator('summary');
  const selectedPhrase = async expected => assert.equal(await phrase.innerText(), `Phrase ${expected}`);
  const position = async () => Number(await seek.inputValue());

  async function chooseMidi(name, withMeter) {
    await button('Import song').click();
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: /Choose a file/ }).click(),
    ]);
    await picker.setFiles({ name: `${name}.mid`, mimeType: 'audio/midi', buffer: makeMidi(withMeter) });
    await page.getByRole('heading', { name, level: 1, exact: true }).waitFor();
  }

  await page.goto(url);
  await chooseMidi('Changing meter', true);
  await seek.fill('3.5');
  await phrase.click();
  await button('Select bar 2').click();
  await selectedPhrase('00:03.00–00:06.00');
  assert.equal(await position(), 3.5);
  await button('Zoom in').click();
  await selectedPhrase('00:03.00–00:06.00');
  assert.equal(await position(), 3.5);
  await seek.fill('6.25');
  await button('Extend through bar 3').click();
  await selectedPhrase('00:03.00–00:09.00');
  assert.equal(await position(), 6.25);

  await chooseMidi('Missing meter', false);
  assert.equal(await roll.getByText('SEC', { exact: true }).count(), 0);
  assert.equal(await roll.locator('[class*="rulerTick"]').count(), 0);
  await seekRoll.fill('3.5');
  assert.equal(await seekRoll.getAttribute('aria-valuetext'), '00:03.50');
  await seekRoll.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await position(), 3.51);
  await seek.fill('3.5');
  await phrase.click();
  await button('Start at playhead').click();
  await seek.fill('7');
  await button('End at playhead').click();
  await selectedPhrase('00:03.50–00:07.00');
  assert.equal(await button(/^Select (?:estimated )?bar /).count(), 0);

  const ids = Array.from({ length: 7 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`);
  const [projectId, sourceId, jobId, noteEventsId, midiId, duetJobId, barId] = ids;
  const project = `/api/projects/${projectId}`;
  const revision = new URL(url);
  for (const [key, value] of Object.entries({ projectId, sourceId, jobId, noteEventsId, midiId })) {
    revision.searchParams.set(key, value);
  }
  const notes = [53.4, 54.8, 55.13, 57.45, 58.33].map((start_time, index) => ({
    id: `${index}`, pitch: 60 + index, start_time, end_time: start_time + 0.125, velocity: 80,
  }));
  const measures = [
    { number: 0, start: 0.12, end: 0.85, meter: '4/4' },
    { number: 37, start: 53.4, end: 54.96, meter: '4/4' },
    { number: 38, start: 54.96, end: 57.1, meter: '4/4' },
    { number: 40, start: 58.2, end: 60, meter: '3/4' },
  ];
  const artifact = (id, type, parent_artifact_id, producing_job_id, metadata) => ({
    id, type, project_id: projectId, parent_artifact_id, producing_job_id, metadata,
  });
  const duetJob = {
    job_id: duetJobId, project_id: projectId, capability: 'bar_timing', provider_key: 'duet', status: 'succeeded',
    input: { input_artifact_id: midiId }, output: { artifact_ids: [barId] },
  };
  const fixtures = new Map([
    [`${project}/jobs/${jobId}`, {
      job_id: jobId, project_id: projectId, capability: 'midi_transcription', provider_key: 'transkun_v2', status: 'succeeded',
      input: { input_artifact_id: sourceId }, output: { artifact_ids: [noteEventsId, midiId] },
    }],
    [`${project}/artifacts/${sourceId}`, artifact(sourceId, 'audio_file', null, null,
      { duration_seconds: 70, extra: { filename: 'Rubato fixture.wav' } })],
    [`${project}/artifacts/${noteEventsId}`, artifact(noteEventsId, 'note_events', sourceId, jobId)],
    [`${project}/artifacts/${midiId}`, artifact(midiId, 'midi_file', sourceId, jobId)],
    [`${project}/artifacts/${noteEventsId}/download`, {
      schema_version: 1, notes, sustain: [], duration_seconds: 70, note_end_semantics: 'key_release',
    }],
    [`${project}/jobs`, [duetJob]],
    [`${project}/jobs/${duetJobId}`, duetJob],
    [`${project}/artifacts/${barId}`, artifact(barId, 'bar_map', midiId, duetJobId, { model_provider_key: 'duet' })],
    [`${project}/artifacts/${barId}/download`, { schema_version: 1, measures }],
  ]);
  let releaseBars;
  const barsReady = new Promise(resolve => { releaseBars = resolve; });
  const nonReadRequests = [];
  let timingReads = 0;
  await page.route('**/api/**', async route => {
    if (route.request().method() !== 'GET') nonReadRequests.push(route.request().method());
    const path = new URL(route.request().url()).pathname;
    if (path === `${project}/jobs` && ++timingReads === 1) {
      return route.fulfill({ status: 503, json: { detail: 'Worker restarting' } });
    }
    if (path === `${project}/artifacts/${barId}/download`) await barsReady;
    if (path === `${project}/artifacts/${sourceId}/download`) {
      await route.fulfill({ contentType: 'audio/wav', body: silentWav(70) });
    } else if (fixtures.has(path)) await route.fulfill({ json: fixtures.get(path) });
    else await route.fulfill({ status: 404 });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(revision.href);
  await page.getByRole('heading', { name: 'Rubato fixture', level: 1, exact: true }).waitFor();
  await page.getByRole('button', { name: 'Roll view', exact: true }).click();
  await seek.fill('54.8');
  await phrase.click();
  await button('Start at playhead').click();
  assert.equal(await button(/^Select estimated bar /).count(), 0);
  await selectedPhrase('00:54.80–01:10.00');

  releaseBars();
  await button('Select estimated bar 37').waitFor();
  assert.ok(timingReads > 1, 'Transient errors retry without requiring a reload');
  await selectedPhrase('00:54.80–01:10.00');
  assert.equal(await position(), 54.8);
  await button('Select estimated bar 37').click();
  await selectedPhrase('00:53.40–00:54.96');
  assert.equal(await position(), 54.8);
  assert.equal(await roll.locator('[data-estimated="true"]').count(), 1);
  const tick = roll.locator('[data-estimated="true"] > span', { hasText: '37' });
  assert.equal(await tick.count(), 1);
  assert.equal(await tick.evaluate(node => getComputedStyle(node, '::after').height), '4px');
  assert.equal(await roll.getByTitle('Estimated bars from DuET').count(), 1);

  await button('Zoom in').click();
  await selectedPhrase('00:53.40–00:54.96');
  assert.equal(await position(), 54.8);
  await seekRoll.fill('55.13');
  assert.equal(await position(), 55.13);
  await button('Extend through estimated bar 38').click();
  await selectedPhrase('00:53.40–00:57.10');
  await seek.fill('57.45');
  assert.equal(await button(/^Select estimated bar /).count(), 0, 'A gap does not extend the preceding measure');
  await button('End at playhead').click();
  await selectedPhrase('00:53.40–00:57.45');
  await seek.fill('58.33');
  await button('Select estimated bar 40').click();
  await selectedPhrase('00:58.20–01:00.00');
  assert.equal(await position(), 58.33);
  await button('MIDI').click();
  await button('Play phrase loop').click();
  await button('Pause').waitFor();
  await page.waitForFunction(() => Number(document.querySelector('input[aria-label="Seek through song"]')?.value) > 59.2);
  await page.waitForFunction(() => Number(document.querySelector('input[aria-label="Seek through song"]')?.value) < 58.75);
  await button('Pause').click();
  await seek.fill('0.33');
  await button('Select estimated pickup').click();
  await selectedPhrase('00:00.12–00:00.85');
  assert.equal(await position(), 0.33);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
  assert.deepEqual(nonReadRequests, []);
  assert.deepEqual(pageErrors, []);
  console.log('Passed authored and DuET bars, missing timing, late analysis, gaps, zoom, and narrow phrase selection.');
} finally {
  await browser.close();
}
