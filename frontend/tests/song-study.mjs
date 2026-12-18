// Start the frontend, then run STUDY_URL=http://localhost:3000/study node tests/song-study.mjs.
// Set STUDY_AUDIO to a local solo-piano file to also exercise the running API and worker.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { basename, parse } from 'node:path';
import { chromium } from 'playwright-core';

const url = process.env.STUDY_URL || 'http://localhost:3000/study';
const audioPath = process.env.STUDY_AUDIO;
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || (existsSync(macChrome) ? macChrome : undefined),
});

function makeMidi() {
  const track = Buffer.from([
    0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20,
    0, 0xff, 0x58, 4, 4, 2, 24, 8,
    0, 0x90, 60, 87,
    0, 0x90, 64, 86,
    0, 0x90, 67, 85,
    0x87, 0x40, 0x80, 60, 0,
    0, 0x80, 64, 0,
    0, 0x80, 67, 0,
    0, 0x90, 72, 83,
    0x83, 0x60, 0x80, 72, 0,
    0x83, 0x60, 0x90, 53, 87,
    0, 0x90, 61, 86,
    0, 0x90, 68, 85,
    0, 0x90, 75, 85,
    0x87, 0x40, 0x80, 53, 0,
    0, 0x80, 61, 0,
    0, 0x80, 68, 0,
    0, 0x80, 75, 0,
    0, 0xff, 0x2f, 0,
  ]);
  const header = Buffer.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 224]);
  const trackHeader = Buffer.alloc(8);
  trackHeader.write('MTrk');
  trackHeader.writeUInt32BE(track.length, 4);
  return Buffer.concat([header, trackHeader, track]);
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15_000);
  const browserErrors = [];
  const apiRequests = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url());
  });

  const midi = makeMidi();
  const directMidi = 'https://study-fixtures.invalid/download';
  const invalidLink = 'https://study-fixtures.invalid/page';
  await page.route(directMidi, route => route.fulfill({
    status: 200,
    contentType: 'audio/midi',
    headers: {
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'Content-Disposition',
      'content-disposition': "attachment; filename*=UTF-8''From%20Link.mid",
    },
    body: midi,
  }));
  await page.route(invalidLink, route => route.fulfill({
    status: 200,
    contentType: 'text/html',
    headers: { 'access-control-allow-origin': '*' },
    body: '<title>Not a MIDI file</title>',
  }));

  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const songHeading = name => page.getByRole('heading', { name, level: 1, exact: true });
  const dialog = page.getByRole('dialog', { name: 'Import song' });
  const seek = page.getByRole('slider', { name: 'Seek through song' });
  const views = page.getByRole('group', { name: 'Study view' });
  const chordTrack = page.getByRole('group', { name: 'Chords along the piano roll' });

  async function switchView(name) {
    const view = views.getByRole('button', { name, exact: true });
    await view.click();
    assert.equal(await view.getAttribute('aria-pressed'), 'true');
  }

  async function waitForPlaybackPast(position) {
    await page.waitForFunction(time => {
      const slider = document.querySelector('input[aria-label="Seek through song"]');
      return Number(slider?.value) > time;
    }, position);
  }

  async function chooseFile(file) {
    await button('Import song').click();
    await dialog.waitFor();
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      dialog.getByRole('button', { name: /Choose a file/ }).click(),
    ]);
    await picker.setFiles(file);
  }

  async function openLink(link) {
    await button('Import song').click();
    await dialog.getByRole('textbox', { name: 'YouTube or direct file link' }).fill(link);
    await dialog.getByRole('button', { name: 'Import from link' }).click();
  }

  async function checkChordLayout(view) {
    await switchView(view);
    const panel = page.getByRole('region', { name: 'Harmony' });
    const notes = panel.getByRole('list', { name: 'Notes at playhead' });
    const listen = panel.getByRole('button', { name: 'Listen' });
    const landmarks = [
      panel,
      panel.getByRole('heading', { name: 'Chord estimate' }),
      panel.getByText('Position', { exact: true }),
      panel.getByText('Root', { exact: true }),
      panel.getByText('Notes', { exact: true }),
      panel.getByText('Intervals', { exact: true }),
      panel.getByRole('group', { name: 'Navigate chords' }),
      panel.getByRole('heading', { name: 'Notes at playhead' }),
      notes,
    ];
    const measure = () => Promise.all(landmarks.map(landmark => landmark.evaluate(element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x + window.scrollX, y + window.scrollY, width, height];
    })));
    await seek.fill('0.1');
    await listen.waitFor();
    const chord = await measure();

    for (const [time, status, note] of [['1.25', 'No clear chord', 'C5'], ['1.75', 'Silence', 'No notes sounding']]) {
      await seek.fill(time);
      await panel.getByText(status, { exact: true }).waitFor();
      assert.deepEqual(await notes.getByRole('listitem').allTextContents(), [note]);
      assert.equal(await listen.count(), 0, 'Audition is available only for a displayed chord');
      assert.equal(await panel.getByText('—', { exact: true }).count(), 4);
      const gap = await measure();
      assert.deepEqual(gap, chord, `${view} at ${time}s keeps the panel, fields, navigation and notes in place`);
    }
    await seek.fill('2.1');
    const longSymbol = panel.getByLabel('D♭add9/F', { exact: true });
    await longSymbol.waitFor();
    for (const label of ['Notes', 'Intervals']) {
      const detail = panel.locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
      assert.equal(await detail.getAttribute('title'), await detail.textContent(), label + ' exposes its full value');
      assert.equal(await detail.evaluate(element => getComputedStyle(element).overflowX), 'auto');
    }
    assert.ok(await longSymbol.evaluate(element =>
      element.getBoundingClientRect().right <= element.parentElement.getBoundingClientRect().right
    ), `${view} fits the entire inversion symbol inside its slot`);
    assert.deepEqual(await measure(), chord, `${view} keeps its geometry when a new chord begins`);
    await seek.fill('0.1');
  }

  await page.goto(url);
  await songHeading('After Hours').waitFor();
  await switchView('Stage view');
  await page.getByRole('heading', { name: 'Chord estimate' }).waitFor();
  await page.getByRole('group', { name: 'Estimated keys' }).getByRole('button', { name: /C major/ }).click();
  assert.equal(Number(await seek.inputValue()), 4, 'The estimated key seeks its supported passage');
  await button('Return to start').click();
  await seek.fill('0.15');
  assert.equal(await button('Play F2').getAttribute('data-activity'), 'pressed');
  const secondChord = button(/^Seek to Em7 at /).first();
  await secondChord.click();
  assert.equal(await secondChord.getAttribute('aria-current'), 'true');
  const chordStart = Number(await seek.inputValue());
  assert.ok(chordStart > 1, 'Chord selection seeks the shared playhead');
  await seek.fill((chordStart + 0.15).toFixed(2));
  assert.equal(await button('Play G3').getAttribute('data-activity'), 'pressed');

  await button('Return to start').click();
  assert.equal(Number(await seek.inputValue()), 0);
  const zoom = page.getByRole('group', { name: 'Timeline zoom' });
  const initialZoom = await zoom.textContent();
  await button('Zoom in').click();
  const selectedZoom = await zoom.textContent();
  assert.notEqual(selectedZoom, initialZoom);
  await button('Zoom out').click();
  assert.equal(await zoom.textContent(), initialZoom);
  await button('Zoom in').click();
  await songHeading('After Hours').waitFor();
  assert.equal(Number(await seek.inputValue()), 0, 'Zoom does not seek the transport');

  const roll = page.getByRole('group', { name: /^MIDI notes/ });
  const firstNote = roll.getByRole('button', { name: /^F2, starts / }).first();
  await firstNote.press('Enter');
  assert.equal(await firstNote.getAttribute('aria-pressed'), 'true');
  assert.equal(await button('Play F2').getAttribute('data-selected'), 'true');
  await page.getByText('Note inspector', { exact: true }).waitFor();

  await seek.fill('0.5');
  await switchView('Roll view');
  assert.equal(Number(await seek.inputValue()), 0.5, 'View switch keeps the paused position');
  assert.equal(await zoom.textContent(), selectedZoom);
  assert.equal(await firstNote.getAttribute('aria-pressed'), 'true');
  await songHeading('After Hours').waitFor();
  const rollChord = chordTrack.getByRole('button', { name: /^Seek to Em7 at / }).first();
  await rollChord.click();
  assert.equal(await rollChord.getAttribute('aria-current'), 'true');
  assert.ok(Math.abs(Number(await seek.inputValue()) - chordStart) < 0.1, 'Roll chord seeks the shared transport');

  const keyboard = page.getByRole('group', { name: /^Audition piano notes/ });
  await button('Focus').click();
  assert.ok(await keyboard.getByRole('button').count() < 88);
  await button('88 keys').click();
  assert.equal(await keyboard.getByRole('button').count(), 88);
  await button('Loop').click();
  assert.equal(await button('Loop').getAttribute('aria-pressed'), 'true');
  await button('Loop').click();

  await seek.press('End');
  assert.equal(Number(await seek.inputValue()), Number(await seek.getAttribute('max')));
  await button('Return to start').click();
  await button('Play').click();
  await button('Pause').waitFor();
  await waitForPlaybackPast(0.15);
  const beforeViewSwitch = Number(await seek.inputValue());
  await switchView('Stage view');
  await button('Pause').waitFor();
  assert.ok(Number(await seek.inputValue()) >= beforeViewSwitch - 0.02, 'View switch keeps the playing position');
  await waitForPlaybackPast(beforeViewSwitch + 0.05);
  await button('Pause').click();
  await button('Play').waitFor();
  assert.equal(await zoom.textContent(), selectedZoom);
  assert.equal(await firstNote.getAttribute('aria-pressed'), 'true');

  await chooseFile({ name: 'Local Song.mid', mimeType: 'audio/midi', buffer: midi });
  await songHeading('Local Song').waitFor();
  await seek.fill('0.1');
  assert.equal(await button('Play C4').getAttribute('data-activity'), 'pressed');
  await openLink(directMidi);
  await songHeading('From Link').waitFor();
  await seek.fill('0.1');
  assert.equal(await button('Play E4').getAttribute('data-activity'), 'pressed');
  assert.deepEqual(apiRequests, [], 'MIDI import and the example stay in the browser');
  for (const view of ['Stage view', 'Roll view']) await checkChordLayout(view);

  await openLink(invalidLink);
  await dialog.getByRole('alert').waitFor();
  assert.match(await dialog.getByRole('alert').textContent(), /direct HTTP or HTTPS link/);
  await dialog.getByRole('button', { name: 'Close import' }).click();
  await songHeading('From Link').waitFor();

  for (const width of [320, 823]) {
    await page.setViewportSize({ width, height: 910 });
    for (const view of ['Stage view', 'Roll view']) await checkChordLayout(view);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button('88 keys').click();
  for (const view of ['Stage view', 'Roll view']) {
    await switchView(view);
    assert.equal(await keyboard.getByRole('button').count(), 88);
    const size = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }));
    assert.ok(size.document <= size.viewport + 1, `${view} stays within the narrow page`);
    await songHeading('From Link').waitFor();
    assert.equal(Number(await seek.inputValue()), 0.1, 'Switching narrow layouts keeps the imported song position');
    await checkChordLayout(view);
  }
  await button('Import song').click();
  await dialog.waitFor();
  await dialog.getByRole('button', { name: 'Close import' }).click();
  console.log('Passed Stage and Roll controls, chord panel geometry, playback continuity, local and direct MIDI, import recovery, and both narrow layouts.');

  if (audioPath) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await chooseFile(audioPath);
    const audioTitle = parse(basename(audioPath)).name.trim();
    const loaded = songHeading(audioTitle);
    const failure = dialog.getByRole('alert');
    await loaded.or(failure).waitFor({ timeout: 330_000 });
    if (await failure.isVisible()) throw new Error(await failure.textContent());
    await page.getByRole('link', { name: 'Download MIDI' }).waitFor();
    assert.equal((await page.getByRole('heading', { name: 'Piano roll' }).textContent()).trim(), 'Piano roll');
    const sources = page.getByRole('group', { name: 'Playback source' });
    const original = sources.getByRole('button', { name: 'Original' });
    const transcribed = sources.getByRole('button', { name: 'MIDI' });
    await switchView('Stage view');
    assert.equal(await original.getAttribute('aria-pressed'), 'true');
    await seek.fill('0.25');
    await button('Play').click();
    await button('Pause').waitFor();
    for (const source of [transcribed, original]) {
      const previousPosition = Number(await seek.inputValue());
      await source.click();
      assert.equal(await source.getAttribute('aria-pressed'), 'true');
      await button('Pause').waitFor();
      assert.ok(Number(await seek.inputValue()) >= previousPosition - 0.02, 'Source switch keeps playback position');
      await waitForPlaybackPast(previousPosition + 0.05);
      const beforeSwitch = Number(await seek.inputValue());
      await switchView(source === transcribed ? 'Roll view' : 'Stage view');
      await button('Pause').waitFor();
      assert.equal(await source.getAttribute('aria-pressed'), 'true', 'Layout switch keeps the audio source');
      assert.ok(Number(await seek.inputValue()) >= beforeSwitch - 0.02, 'Layout switch keeps the recording playhead');
      await loaded.waitFor();
    }
    await button('Pause').click();
    const download = page.getByRole('link', { name: 'Download MIDI' });
    const midiUrl = await download.getAttribute('href');
    const revision = new URL(page.url());
    for (const id of ['projectId', 'jobId', 'sourceId', 'midiId', 'noteEventsId']) {
      assert.ok(revision.searchParams.get(id), 'The selected result includes ' + id);
    }
    const submissions = [];
    page.on('request', request => { if (request.method() === 'POST') submissions.push(request.url()); });
    await page.reload();
    await download.waitFor();
    assert.equal(await download.getAttribute('href'), midiUrl);
    assert.equal(page.url(), revision.href);
    await button('Play').click();
    await waitForPlaybackPast(0.1);
    await button('Pause').click();
    const projectId = revision.searchParams.get('projectId');
    const jobId = revision.searchParams.get('jobId');
    await page.goto(new URL(`/piano/${projectId}/${jobId}`, url).href);
    await download.waitFor();
    assert.equal(await download.getAttribute('href'), midiUrl);
    assert.deepEqual(submissions, [], 'Reopening a result never submits a job');
    console.log('Passed recording import, playback, source switching and exact result recovery.', revision.href);
    await chooseFile({ name: 'Replace.mid', mimeType: 'audio/midi', buffer: midi });
    await songHeading('Replace').waitFor();
    assert.equal(new URL(page.url()).searchParams.has('jobId'), false, 'A local song clears saved result identity');
  }

  assert.deepEqual(browserErrors, [], 'The workspace should have no uncaught browser errors');
} finally {
  await browser.close();
}
