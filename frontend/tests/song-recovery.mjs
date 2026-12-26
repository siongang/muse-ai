// Start the frontend, then run STUDY_URL=http://localhost:3000/study node tests/song-recovery.mjs.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const url = process.env.STUDY_URL || 'http://localhost:3000/study';
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const duration = 45;
const title = 'Recovery fixture';
const id = index => '00000000-0000-4000-8000-' + String(index).padStart(12, '0');
const projectId = id(1);
const sourceId = id(2);
const failedId = id(3);
const lostId = id(4);
const retryId = id(5);
const newerId = id(6);
const emptyId = id(7);
const projectPath = '/api/projects/' + projectId;
const artifactPath = artifactId => projectPath + '/artifacts/' + artifactId;
const downloadPath = artifactId => artifactPath(artifactId) + '/download';
const results = new Map([
  [retryId, { noteEventsId: id(8), midiId: id(9), pitch: 60 }],
  [newerId, { noteEventsId: id(10), midiId: id(11), pitch: 64 }],
  [emptyId, { noteEventsId: id(12), midiId: id(13) }],
]);

function studyUrl(jobId) {
  const link = new URL(url);
  link.search = new URLSearchParams({ projectId, jobId });
  return link.href;
}

function recordingWav() {
  const sampleRate = 8_000;
  const samples = duration * sampleRate;
  const wav = Buffer.alloc(44 + 2 * samples);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // Mono
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(2 * sampleRate, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(2 * samples, 40);
  for (let i = 0; i < samples; i += 1) {
    wav.writeInt16LE(Math.round(2_000 * Math.sin(2 * Math.PI * 261.6 * i / sampleRate)), 44 + 2 * i);
  }
  return wav;
}

function midiFile(pitch) {
  const notes = pitch === undefined ? [] : [0, 0x90, pitch, 90, 0x83, 0x60, 0x80, pitch, 0];
  const track = Buffer.from([...notes, 0, 0xff, 0x2f, 0]);
  const header = Buffer.from('4d546864000000060000000101e04d54726b00000000', 'hex');
  header.writeUInt32BE(track.length, 18);
  return Buffer.concat([header, track]);
}

function job(jobId, status) {
  const result = results.get(jobId);
  return {
    job_id: jobId,
    project_id: projectId,
    status,
    capability: 'midi_transcription',
    provider_key: 'transkun_v2',
    input: { input_artifact_id: sourceId },
    output: status === 'succeeded' ? { artifact_ids: [result.noteEventsId, result.midiId] } : null,
  };
}

function artifact(artifactId, type, jobId = null) {
  return {
    id: artifactId,
    project_id: projectId,
    type,
    parent_artifact_id: jobId ? sourceId : null,
    producing_job_id: jobId,
  };
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || (existsSync(macChrome) ? macChrome : undefined),
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(15_000);
  const browserErrors = [];
  const submissions = [];
  const unexpected = [];
  const jobsRead = [];
  const youtubeDownloads = [];
  const youtubeRequests = [];
  let projectCreations = 0;
  let recordingUploads = 0;
  let recordingReads = 0;
  const jobStatuses = new Map([[retryId, 'queued']]);
  let submittedJobId = retryId;
  let loseSubmissionResponse = false;
  let holdUpload;
  let holdSubmission;
  let uploadError;
  let holdYouTubeDownload;
  let youtubeDownloadError;
  const wav = recordingWav();
  const fixtures = new Map([
    [artifactPath(sourceId), {
      ...artifact(sourceId, 'audio_file'),
      metadata: { duration_seconds: duration, extra: { filename: title + '.wav' } },
    }],
  ]);
  const timingMidi = results.get(retryId).midiId;
  fixtures.set(artifactPath(id(51)), {
    ...artifact(id(51), 'bar_map', id(50)), parent_artifact_id: timingMidi, metadata: { model_provider_key: 'duet' },
  });
  fixtures.set(downloadPath(id(51)), {
    schema_version: 1, measures: [{ number: 1, start: 0, end: 2, meter: '4/4' }],
  });
  const midiDownloads = new Map();
  for (const [jobId, { noteEventsId, midiId, pitch }] of results) {
    fixtures.set(artifactPath(noteEventsId), artifact(noteEventsId, 'note_events', jobId));
    fixtures.set(artifactPath(midiId), artifact(midiId, 'midi_file', jobId));
    midiDownloads.set(downloadPath(midiId), midiFile(pitch));
    fixtures.set(downloadPath(noteEventsId), {
      schema_version: 1,
      duration_seconds: duration,
      note_end_semantics: 'key_release',
      notes: pitch === undefined ? [] : [{ id: 'note', pitch, velocity: 90, start_time: 0, end_time: 1 }],
      sustain: [],
    });
  }

  page.on('pageerror', error => browserErrors.push(error.message));
  page.on('request', request => {
    const host = new URL(request.url()).hostname;
    if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')) {
      youtubeRequests.push(request.url());
    }
  });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && path === '/api/recordings/source-audio') {
      assert.ok(request.headers()['idempotency-key']);
      projectCreations += 1;
      recordingUploads += 1;
      if (holdUpload) await holdUpload;
      if (uploadError) return route.fulfill(uploadError);
      return route.fulfill({ json: { project_id: projectId, artifact_id: sourceId, duration } }).catch(() => {});
    }
    if (request.method() === 'POST' && path === '/api/recordings/youtube-audio') {
      projectCreations += 1;
      youtubeDownloads.push(request.postDataJSON());
      const downloadError = youtubeDownloadError;
      if (holdYouTubeDownload) await holdYouTubeDownload;
      if (downloadError) return route.fulfill(downloadError);
      return route.fulfill({
        json: { project_id: projectId, artifact_id: sourceId, duration, filename: 'Evening_Prelude.wav' },
      }).catch(() => {});
    }
    if (request.method() === 'POST' && path === projectPath + '/jobs') {
      submissions.push(request.postDataJSON());
      if (holdSubmission) await holdSubmission;
      if (loseSubmissionResponse) return route.abort('connectionreset');
      return route.fulfill({ json: job(submittedJobId, 'queued') });
    }
    if (request.method() === 'GET') {
      if (path === '/api/projects') return route.fulfill({ json: [] });
      if (path === '/api/recordings') return route.fulfill({
        json: [{ project_id: projectId, artifact_id: sourceId, title, filename: title + '.wav' }],
      });
      if (path === projectPath + '/jobs') return route.fulfill({ json: [{
        project_id: projectId, job_id: id(50), status: 'succeeded', capability: 'bar_timing', provider_key: 'duet',
        input: { input_artifact_id: timingMidi }, output: { artifact_ids: [id(51)] },
      }] });
      if (path === downloadPath(sourceId)) {
        recordingReads += 1;
        return route.fulfill({ contentType: 'audio/wav', body: wav });
      }
      if (midiDownloads.has(path)) return route.fulfill({ contentType: 'audio/midi', body: midiDownloads.get(path) });
      if (fixtures.has(path)) return route.fulfill({ json: fixtures.get(path) });
      if (path.startsWith(projectPath + '/jobs/')) {
        const jobId = path.split('/').at(-1);
        jobsRead.push(jobId);
        if (jobId === failedId || jobId === lostId) return route.fulfill({ json: job(jobId, 'failed') });
        if (results.has(jobId)) return route.fulfill({ json: job(jobId, jobStatuses.get(jobId) || 'succeeded') });
      }
    }
    unexpected.push(request.method() + ' ' + path);
    return route.fulfill({ status: 404, json: { detail: 'Unexpected fixture request' } });
  });

  const button = name => page.getByRole('button', { name, exact: true });
  const heading = page.getByRole('heading', { name: title, level: 1, exact: true });
  const seek = page.getByRole('slider', { name: 'Seek through song' });
  const download = page.getByRole('link', { name: 'Download MIDI', exact: true });
  const retry = button('Retry transcription');
  const openNotes = button('Open notes');
  const study = page.getByRole('radio', { name: 'Study', exact: true });
  const practice = page.getByRole('radio', { name: 'Practice', exact: true });
  async function assertPracticeOnly() {
    assert.ok(await study.isDisabled(), 'Study needs piano notes');
    assert.ok(await practice.isChecked(), 'Recordings without notes stay in Practice');
  }
  const selectedJobId = () => new URL(page.url()).searchParams.get('jobId');

  async function waitForPlaybackPast(position) {
    await page.waitForFunction(time => {
      const slider = document.querySelector('input[aria-label="Seek through song"]');
      return Number(slider?.value) > time;
    }, position);
    await button('Pause').waitFor();
  }

  async function assertUninterrupted(position) {
    await button('Pause').waitFor();
    assert.ok(Number(await seek.inputValue()) >= position, 'Original playback does not rewind');
    await waitForPlaybackPast(position + 0.1);
  }

  async function playOriginal(from = 0) {
    await seek.fill(String(from));
    await button('Play').click();
    await waitForPlaybackPast(from + 0.1);
  }

  async function readMidiDownload() {
    const bytes = await download.evaluate(async link => {
      const response = await fetch(link.href);
      return [...new Uint8Array(await response.arrayBuffer())];
    });
    return Buffer.from(bytes);
  }

  async function assertResult(jobId, noteName) {
    const { noteEventsId, midiId } = results.get(jobId);
    await page.getByRole('radio', { name: 'Study', exact: true }).check();
    await page.getByRole('group', { name: 'Piano notes' })
      .getByRole('button', { name: noteName + ' at 00:00.00', exact: true }).waitFor();
    assert.equal(await download.getAttribute('href'), downloadPath(midiId));
    const tempo = page.getByText('4/4 · ♩ ≈ 120', { exact: true });
    if (jobId === retryId) await tempo.waitFor();
    else assert.equal(await tempo.count(), 0, 'Timing belongs to the selected MIDI revision');
    const query = new URL(page.url()).searchParams;
    for (const [key, value] of Object.entries({ projectId, jobId, sourceId, noteEventsId, midiId })) {
      assert.equal(query.get(key), value, key + ' identifies the selected result');
    }
  }

  await page.goto(studyUrl(failedId));
  await heading.waitFor();
  await retry.waitFor();
  await assertPracticeOnly();
  assert.equal(selectedJobId(), failedId);
  assert.equal(submissions.length, 0, 'Opening a failed revision does not submit a job');
  await playOriginal(5);
  assert.equal(recordingReads, 1, 'Failed revision plays the original audio artifact');

  const recentKey = 'musicai:study:recent-revisions:v1';
  assert.equal(await page.evaluate(key => localStorage.getItem(key), recentKey), null, 'A shared link is not added to the library');
  const beforeRetry = Number(await seek.inputValue());
  await retry.click();
  await page.getByText('Waiting for transcription…', { exact: true }).waitFor();
  await assertPracticeOnly();
  await assertUninterrupted(beforeRetry);
  assert.equal(await retry.count(), 0);
  assert.deepEqual(submissions, [{
    capability: 'midi_transcription',
    input: { input_artifact_id: sourceId },
    params: { provider_key: 'transkun_v2' },
  }]);

  const beforeCompletion = Number(await seek.inputValue());
  jobStatuses.set(retryId, 'succeeded');
  await openNotes.waitFor();
  assert.equal(await download.count(), 0, 'Pending notes need an explicit selection');
  await assertUninterrupted(beforeCompletion);
  assert.equal(recordingReads, 1, 'The same recording plays while notes are processed');
  await openNotes.click();
  await assertResult(retryId, 'C4');
  assert.ok(await button('Play').isVisible(), 'Opening notes shows the new player paused');
  assert.equal(Number(await seek.inputValue()), 0, 'The new player starts at the beginning');
  await playOriginal(2);
  await button('Pause').click();
  assert.ok(await button('Play').isVisible(), 'The new player can pause');
  await seek.fill('3');
  assert.equal(Number(await seek.inputValue()), 3, 'The new player can seek while paused');

  const firstRevision = page.url();
  jobsRead.length = 0;
  await page.reload();
  await assertResult(retryId, 'C4');
  assert.equal(page.url(), firstRevision);
  assert.deepEqual(new Set(jobsRead), new Set([retryId]), 'Reload fetches the selected job while a newer revision exists');
  assert.equal(await download.getAttribute('download'), '');
  assert.deepEqual(await readMidiDownload(), midiFile(60), 'The MIDI download still resolves after reload');

  await page.goto(new URL('/piano/' + projectId + '/' + newerId, url).href);
  await assertResult(newerId, 'E4');
  await page.goBack();
  await assertResult(retryId, 'C4');
  await page.goForward();
  await assertResult(newerId, 'E4');
  assert.equal(submissions.length, 1, 'Reopening saved revisions does not submit anything');

  submittedJobId = newerId;
  await page.goto(studyUrl(failedId));
  await retry.waitFor();
  await playOriginal(5);
  const beforeFastRetry = Number(await seek.inputValue());
  await retry.click();
  await openNotes.waitFor();
  assert.equal(await download.count(), 0, 'A retry that finishes before the first poll still needs explicit selection');
  await assertUninterrupted(beforeFastRetry);
  assert.ok(await study.isEnabled());
  assert.ok(await practice.isChecked(), 'Completion should not switch views during playback');
  await button('Dismiss recording notice').click();
  await study.check();
  await page.getByRole('group', { name: 'Piano notes' }).waitFor();
  await assertResult(newerId, 'E4');

  submittedJobId = emptyId;
  jobStatuses.set(emptyId, 'queued');
  await page.goto(studyUrl(failedId));
  await retry.waitFor();
  await playOriginal(5);
  const beforeEmptyRetry = Number(await seek.inputValue());
  await retry.click();
  await page.getByText('Waiting for transcription…', { exact: true }).waitFor();
  jobStatuses.set(emptyId, 'succeeded');
  const emptyNotice = page.getByText('No piano notes detected. You can still play the recording.', { exact: true });
  await emptyNotice.waitFor();
  await assertPracticeOnly();
  assert.equal(await openNotes.count(), 0, 'Empty results offer no notes to open');
  await assertUninterrupted(beforeEmptyRetry);

  const beforeEmptyPlay = recordingReads;
  await page.goto(studyUrl(emptyId));
  await emptyNotice.waitFor();
  await assertPracticeOnly();
  assert.equal(selectedJobId(), emptyId);
  assert.equal(await page.getByRole('group', { name: 'Playback source' }).count(), 0);
  await playOriginal();
  assert.equal(recordingReads, beforeEmptyPlay + 1, 'Empty results play the original audio artifact');

  loseSubmissionResponse = true;
  await page.goto(studyUrl(lostId));
  await heading.waitFor();
  await retry.waitFor();
  await playOriginal(5);
  const beforeResponseLoss = Number(await seek.inputValue());
  await retry.click();
  await page.getByText('Couldn’t confirm the retry.', { exact: false }).waitFor();
  assert.equal(selectedJobId(), lostId);
  assert.equal(await retry.count(), 0, 'An unconfirmed submission offers no duplicate retry');
  await assertUninterrupted(beforeResponseLoss);
  assert.equal(submissions.length, 4, 'Each explicit retry sends exactly one POST');

  loseSubmissionResponse = false;
  submittedJobId = newerId;
  jobStatuses.set(newerId, 'queued');
  await page.goto(url);
  const example = page.getByRole('heading', { name: 'After Hours', level: 1, exact: true });
  await example.waitFor();
  const dialog = page.getByRole('dialog', { name: 'Import song' });
  const dialogButton = name => dialog.getByRole('button', { name, exact: true });
  const file = (name, mimeType, buffer) => dialog.locator('input[type=file]').setInputFiles({ name, mimeType, buffer });
  const recording = () => file(title + '.wav', 'audio/wav', wav);
  const closeImport = () => dialogButton('Close import').click();
  const checkSubmitted = dialogButton('Check transcription');
  const submissionWarning = dialog.getByRole('alert').filter({ hasText: /Your last recording may still be processing/ });
  const storedReceipt = () => page.evaluate(() => sessionStorage.getItem('musicai:study:submitted-recording'));
  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  await file('Invalid.mid', 'audio/midi', Buffer.from('invalid'));
  await dialog.getByRole('alert').filter({ hasText: /MIDI file is incomplete or invalid/ }).waitFor();
  await file('Local Piano.mid', 'audio/midi', midiFile(60));
  await page.getByRole('heading', { name: 'Local Piano', level: 1, exact: true }).waitFor();
  assert.ok(await study.isEnabled(), 'Local MIDI already has notes');
  assert.equal(submissions.length, 4);

  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  uploadError = { status: 422, json: { detail: 'WebM uploads must contain only audio streams.' } };
  await recording();
  await dialog.getByRole('alert').filter({ hasText: /Export the audio by itself/ }).waitFor();
  uploadError = undefined;

  let finishUpload;
  holdUpload = new Promise(resolve => { finishUpload = resolve; });
  const uploadStarted = page.waitForRequest(request => request.url().endsWith('/source-audio'));
  await recording();
  await uploadStarted;
  await dialogButton('Cancel import').click();
  finishUpload();
  holdUpload = undefined;
  await dialog.getByText('Stopped waiting. Check Projects before importing again.', { exact: true }).waitFor();
  await closeImport();
  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  assert.equal(await checkSubmitted.count(), 0);
  assert.equal(submissions.length, 4, 'Cancelling before job submission does not start Transkun');

  await recording();
  await dialog.getByText('Waiting for transcription…', { exact: true }).waitFor();
  await dialogButton('Stop waiting').click();
  await closeImport();
  await page.getByRole('heading', { name: 'Local Piano', level: 1, exact: true }).waitFor();
  assert.equal(await storedReceipt(), `/study?projectId=${projectId}&jobId=${newerId}&sourceId=${sourceId}`);

  let finishSubmission;
  holdSubmission = new Promise(resolve => { finishSubmission = resolve; });
  loseSubmissionResponse = true;
  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  const submissionStarted = page.waitForRequest(request => request.url().endsWith('/jobs') && request.method() === 'POST');
  await recording();
  await submissionStarted;
  await dialogButton('Stop waiting').click();
  await closeImport();
  finishSubmission();
  holdSubmission = undefined;
  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  await submissionWarning.waitFor();
  await checkSubmitted.waitFor();
  assert.equal(await dialogButton('Retry').count(), 0);
  assert.equal(submissions.length, 6, 'An unconfirmed import does not issue another POST');
  assert.equal(await storedReceipt(), `/study?projectId=${projectId}&jobId=${newerId}&sourceId=${sourceId}`);

  await closeImport();
  const readsBeforeRefresh = jobsRead.length;
  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  await submissionWarning.waitFor();
  await page.reload();
  await example.waitFor();
  const currentUrl = page.url();
  await page.setViewportSize({ width: 375, height: 812 });
  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  await checkSubmitted.waitFor();
  assert.equal(await dialog.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= window.innerWidth && element.scrollWidth <= element.clientWidth + 1;
  }), true, 'The narrow import dialog fits its text and actions without horizontal overflow');
  assert.ok(await checkSubmitted.isVisible(), 'The recovery action is visible on a narrow screen');
  if (process.env.STUDY_RECOVERY_SCREENSHOT) await dialog.screenshot({ path: process.env.STUDY_RECOVERY_SCREENSHOT });
  assert.equal(jobsRead.length, readsBeforeRefresh, 'Refresh does not check the stored submission automatically');
  assert.equal(await dialogButton('Open recording').count(), 0);
  jobStatuses.set(newerId, 'succeeded');
  await checkSubmitted.click();
  const openRecording = dialogButton('Open recording');
  await openRecording.waitFor();
  assert.equal(page.url(), currentUrl, 'Checking a completed job does not select it');
  await openRecording.click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await assertResult(newerId, 'E4');
  assert.equal(submissions.length, 6, 'Recovery reads the submitted job without resubmitting');
  assert.equal(await storedReceipt(), null, 'Opening the confirmed result clears the tab receipt');

  const beforeFailedImport = submissions.length;
  const beforeFailedPlay = recordingReads;
  loseSubmissionResponse = false;
  submittedJobId = failedId;
  await page.goto(url);
  await example.waitFor();
  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  await recording();
  const transcriptionFailed = dialog.getByRole('alert').filter({ hasText: 'Transcription failed.' });
  await transcriptionFailed.waitFor();
  await openRecording.waitFor();
  assert.equal(selectedJobId(), null, 'A failed import leaves the current song selected');
  const failedReceipt = `/study?projectId=${projectId}&jobId=${failedId}&sourceId=${sourceId}`;
  assert.equal(await storedReceipt(), failedReceipt, 'A failed import keeps its confirmed receipt');
  assert.equal(submissions.length, beforeFailedImport + 1, 'A failed job is never retried automatically');
  await closeImport();
  await example.waitFor();

  await page.reload();
  await example.waitFor();
  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  await checkSubmitted.click();
  await transcriptionFailed.waitFor();
  await openRecording.waitFor();
  assert.equal(selectedJobId(), null, 'Checking a failed job does not select the recording');
  assert.equal(await storedReceipt(), failedReceipt, 'Checking a failed job keeps its receipt until opened');
  assert.equal(submissions.length, beforeFailedImport + 1, 'Checking a failed job does not submit it again');
  await openRecording.click();
  await heading.waitFor();
  await retry.waitFor();
  await assertPracticeOnly();
  assert.equal(selectedJobId(), failedId);
  assert.equal(submissions.length, beforeFailedImport + 1, 'Opening the original recording does not submit a job');
  await playOriginal();
  assert.equal(recordingReads, beforeFailedPlay + 1, 'The restored failed import plays its original audio');
  submittedJobId = retryId;
  await retry.click();
  await openNotes.waitFor();
  assert.equal(submissions.length, beforeFailedImport + 2, 'Only an explicit retry submits a new job for the same source');
  assert.deepEqual(submissions.at(-1), submissions.at(-2));

  const openSavedRecordings = async () => {
    const home = page.getByRole('link', { name: 'Back to projects' });
    await home.waitFor();
    assert.equal(await page.getByRole('link', { name: 'Songs', exact: true }).count(), 0);
    await home.click();
    await page.getByRole('link', { name: 'Saved recordings and transcriptions' }).click();
  };
  const savedRow = jobId => page.locator('a[href*="jobId=' + jobId + '"]');
  await openSavedRecordings();
  await savedRow(retryId).waitFor();
  await page.reload();
  await savedRow(retryId).waitFor();
  assert.match(await savedRow(failedId).innerText(), /failed/i);
  assert.match(await savedRow(retryId).innerText(), /ready/i);
  assert.equal(await savedRow(retryId).count(), 1, 'Repeated updates leave a single receipt for this revision');
  await savedRow(retryId).click();
  await assertResult(retryId, 'C4');
  assert.equal(submissions.length, beforeFailedImport + 2, 'A library link reopens the exact revision without resubmitting');
  await openSavedRecordings();
  await page.getByRole('link', { name: 'New song' }).click();
  await dialog.waitFor();
  await closeImport();
  assert.equal(new URL(page.url()).searchParams.has('import'), false);

  const beforeOriginal = submissions.length;
  await button('Import song').click();
  await recording();
  await button('Transcribe piano').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('original'), sourceId);
  await page.reload();
  await button('Transcribe piano').waitFor();
  await openSavedRecordings();
  await page.locator('a[href*="original=' + sourceId + '"]').click();
  await button('Transcribe piano').waitFor();
  await assertPracticeOnly();
  const waveform = page.getByRole('img', { name: 'Recording waveform', exact: true });
  await waveform.waitFor();
  assert.equal((await waveform.boundingBox()).height, 96);
  await button('C4').click();
  await page.keyboard.press('Space');
  await waitForPlaybackPast(.1);
  await page.keyboard.press('Space');
  await button('Play').waitFor();
  const timeline = page.getByRole('region', { name: 'Timeline' });
  const windowSlider = page.getByRole('slider', { name: 'Seek in timeline' });
  for (let step = 0; step < 5; step++) await timeline.press('-');
  assert.equal(Number(await windowSlider.getAttribute('max')), duration);
  assert.equal(Number(await windowSlider.getAttribute('min')), 0);
  await seek.fill('4');
  const head = await page.getByTitle('Drag playhead').boundingBox();
  const track = await waveform.boundingBox();
  await page.mouse.click(track.x + track.width / 3, track.y + track.height / 2);
  assert.equal(Number(await seek.inputValue()), 4, 'Clicking the waveform must not seek');
  await page.mouse.move(head.x + head.width / 2, head.y + 6);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2, { steps: 4 });
  await page.mouse.up();
  assert.ok(Math.abs(Number(await seek.inputValue()) - duration / 2) < .05);
  const startHandle = page.getByRole('slider', { name: 'Loop start' });
  const endHandle = page.getByRole('slider', { name: 'Loop end' });
  await startHandle.press('Shift+ArrowRight');
  await endHandle.press('Shift+ArrowLeft');
  assert.equal(await startHandle.getAttribute('aria-valuenow'), '0.5');
  assert.equal(await endHandle.getAttribute('aria-valuenow'), '3.5');
  await button('Loop').click();
  assert.equal(Number(await seek.inputValue()), .5, 'An armed recording loop cues the start');
  await seek.fill('3.3');
  await button('Play').click();
  await button('Pause').waitFor();
  await page.waitForFunction(input => input.valueAsNumber >= .5 && input.valueAsNumber < 1, await seek.elementHandle());
  await button('Pause').click();
  await button('Loop').click();
  assert.equal(await endHandle.getAttribute('aria-valuenow'), '3.5');
  assert.equal(submissions.length, beforeOriginal, 'Opening an original does not submit transcription');

  console.log('Passed revision recovery, import cancellation, explicit reopening, upload validation and local MIDI.');

  const initialProjectCreations = projectCreations;
  const initialRecordingUploads = recordingUploads;
  const initialJobSubmissions = submissions.length;
  const videoId = 'M7lc1UVf-VE';
  const screenshots = process.env.STUDY_YOUTUBE_SCREENSHOTS;
  const linkInput = dialog.getByRole('textbox', { name: 'YouTube or direct file link' });
  const importLink = async link => {
    await linkInput.fill(link);
    await dialogButton('Import from link').click();
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await example.waitFor();
  await button('Import song').click();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('checkbox').press('Space');
  assert.equal(await dialog.getByRole('checkbox').isChecked(), false, 'Space stays inside import controls');
  await dialog.getByRole('checkbox').check();
  await importLink('https://www.youtube.com/playlist?list=PL123');
  await dialog.getByRole('alert').filter({ hasText: /single video/ }).waitFor();
  assert.equal(projectCreations, initialProjectCreations, 'Invalid YouTube links do not create a project');

  let finishYouTubeDownload;
  holdYouTubeDownload = new Promise(resolve => { finishYouTubeDownload = resolve; });
  const youtubeDownloadStarted = page.waitForRequest(request => request.url().endsWith('/recordings/youtube-audio'));
  await importLink(`https://youtu.be/${videoId}?si=fixture`);
  await youtubeDownloadStarted;
  await dialog.getByText('Downloading YouTube audio…', { exact: true }).waitFor();
  if (screenshots) await page.screenshot({ path: join(screenshots, 'youtube-downloading-mobile.png') });
  await dialogButton('Stop waiting').click();
  await dialog.getByText('Stopped waiting for the YouTube download.', { exact: true }).waitFor();
  finishYouTubeDownload();
  holdYouTubeDownload = undefined;
  assert.equal(submissions.length, initialJobSubmissions, 'Stopping the download does not start a transcription');

  youtubeDownloadError = { status: 422, json: { detail: 'Video unavailable' } };
  await importLink(`https://m.youtube.com/watch?v=${videoId}`);
  await dialog.getByRole('alert').filter({ hasText: /Couldn’t download audio from this YouTube video/ }).waitFor();
  if (screenshots) await page.screenshot({ path: join(screenshots, 'youtube-download-error-mobile.png') });
  assert.equal(submissions.length, initialJobSubmissions, 'A failed download does not start a transcription');
  assert.equal(youtubeDownloads.length, 2, 'The browser does not repeat a failed download automatically');

  youtubeDownloadError = undefined;
  submittedJobId = newerId;
  jobStatuses.set(newerId, 'queued');
  fixtures.set(artifactPath(sourceId), {
    ...artifact(sourceId, 'audio_file'),
    metadata: { duration_seconds: duration, extra: { filename: 'Evening_Prelude.wav', youtube_title: 'Evening Prelude' } },
  });
  const readsBeforeYouTubePlayback = recordingReads;
  await importLink(`https://www.youtube.com/shorts/${videoId}`);
  await dialog.getByText('Waiting for transcription…', { exact: true }).waitFor();
  const videoReceipt = () => page.evaluate(({ key, job }) => {
    const receipts = JSON.parse(localStorage.getItem(key) || '[]');
    return receipts.find(entry => new URL(entry.href, location.origin).searchParams.get('jobId') === job);
  }, { key: recentKey, job: newerId });
  assert.equal((await videoReceipt()).title, 'Evening Prelude', 'Show the video title during transcription');
  assert.equal((await videoReceipt()).status, 'processing');
  jobStatuses.set(newerId, 'succeeded');
  const youtubeHeading = page.getByRole('heading', { name: 'Evening Prelude', level: 1, exact: true });
  await youtubeHeading.waitFor();
  await assertResult(newerId, 'E4');
  assert.equal((await videoReceipt()).title, 'Evening Prelude');
  assert.equal((await videoReceipt()).status, 'ready');
  assert.equal(projectCreations, initialProjectCreations + 3, 'Each requested attempt creates one project');
  assert.equal(recordingUploads, initialRecordingUploads, 'YouTube imports never upload a local file');
  assert.deepEqual(youtubeDownloads, Array.from({ length: 3 }, () => ({ video_id: videoId })));
  assert.equal(submissions.length, initialJobSubmissions + 1, 'Only the successful download submits a transcription job');

  await playOriginal(.15);
  assert.equal(recordingReads, readsBeforeYouTubePlayback + 1, 'YouTube recording plays from the saved source artifact');
  await button('Pause').click();
  if (screenshots) await page.screenshot({ path: join(screenshots, 'youtube-transcribed-mobile.png') });
  assert.deepEqual(await readMidiDownload(), midiFile(64), 'The download URL returns the scoped MIDI bytes');
  await page.reload();
  await youtubeHeading.waitFor();
  await assertResult(newerId, 'E4');
  assert.equal(submissions.length, initialJobSubmissions + 1, 'Reopening the imported video reads the existing result');
  assert.deepEqual(youtubeRequests, [], 'The browser does not fetch YouTube directly');

  const longTitle = 'Piano practice recording · A long evening session with four versions of the same prelude and extended pedal notes';
  const longDuration = 715;
  const youtubeNotes = downloadPath(results.get(newerId).noteEventsId);
  fixtures.set(youtubeNotes, { ...fixtures.get(youtubeNotes), duration_seconds: longDuration });
  fixtures.set(artifactPath(sourceId), {
    ...artifact(sourceId, 'audio_file'),
    metadata: { duration_seconds: longDuration, extra: { youtube_title: longTitle } },
  });
  await page.reload();
  await page.getByRole('heading', { name: longTitle, exact: true }).waitFor();
  await seek.fill('714.9');
  const banner = page.locator('header').first();
  const widths = [320, 349, 350, 351, 375, 520, 521, 820, 821, 940, 1000, 1050, 1051, 1100, 1101, 1110, 1140, 1199, 1200, 1201, 1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await banner.evaluate(element => {
      const viewport = document.documentElement.clientWidth;
      return document.documentElement.scrollWidth <= viewport + 1 &&
        [...element.querySelectorAll('a, button, select, input')].every(control => {
          const bounds = control.getBoundingClientRect();
          return bounds.left >= 0 && bounds.right <= viewport + 1;
        });
    }), true, `The long recording header fits at ${width}px`);
  }

  assert.deepEqual(unexpected, [], 'All API traffic was handled by fixtures');
  assert.deepEqual(browserErrors, [], 'Study has no uncaught browser errors');

  console.log('Passed YouTube download cancellation, error recovery, scoped Transkun, playback and MIDI download.');
} finally {
  await browser.close();
}
