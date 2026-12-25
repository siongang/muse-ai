import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiClient } from '../../src/api-client/client';
import { getProjectTree, listProjects, putProjectTree } from '../../src/api-client/endpoints/projects';
import { pollJobUntilComplete, separateStemsAndWait } from '../../src/api-client/endpoints/jobs';
import {
  downloadProjectAudio,
  getProjectAudio,
  getProjectAudioWaveform,
  listProjectAudio,
  projectAudioDownloadUrl,
  uploadProjectAudio,
} from '../../src/api-client/endpoints/audio';
import { ApiError, JobStatus } from '../../src/api-client/types';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('project listing serializes pagination including zero', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => json([]));
  assert.deepEqual(await listProjects({ limit: 0, offset: 0 }), []);
  assert.ok(String(fetch.mock.calls[0].arguments[0]).endsWith('/projects?limit=0&offset=0'));
});

test('tree GET normalizes a missing snapshot and PUT sends the actual snapshot', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => json({}));
  assert.deepEqual(await getProjectTree('project-1'), { objects: {}, root_id: null });
  const snapshot = { objects: { audio: { id: 'audio', type: 'audio' } }, root_id: 'audio' };
  fetch.mock.mockImplementation(async () => json(snapshot));
  assert.deepEqual(await putProjectTree('project-1', snapshot), snapshot);
  const options = fetch.mock.calls[1].arguments[1] as RequestInit;
  assert.equal(options.method, 'PUT');
  assert.deepEqual(JSON.parse(String(options.body)), snapshot);
});

test('HTTP errors retain status and backend detail', async t => {
  t.mock.method(globalThis, 'fetch', async () => json({ detail: 'Project not found' }, 404));
  await assert.rejects(new ApiClient('http://api.test').get('/missing'), error => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 404);
    assert.equal(error.message, 'Project not found');
    return true;
  });
});

test('network errors become explicit API errors', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('connection refused'); });
  await assert.rejects(new ApiClient('http://api.test').get('/projects'), error => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 0);
    return true;
  });
});

test('multipart upload keeps the File and lets the browser set content type', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => json({ artifact_id: 'source-1' }));
  const file = new File(['audio'], 'song.wav', { type: 'audio/wav' });
  const result = await new ApiClient('http://api.test').uploadFile('/upload', file);
  assert.deepEqual(result, { artifact_id: 'source-1' });
  const options = fetch.mock.calls[0].arguments[1] as RequestInit;
  assert.ok(options.body instanceof FormData);
  assert.equal((options.body.get('file') as File).name, 'song.wav');
  assert.equal(new Headers(options.headers).has('content-type'), false);
});

test('job polling follows queued to succeeded and reports each state', async t => {
  let polls = 0;
  t.mock.method(globalThis, 'fetch', async () => json({
    job_id: 'job-1', status: polls++ === 0 ? JobStatus.Queued : JobStatus.Succeeded,
  }));
  const states: JobStatus[] = [];
  const result = await pollJobUntilComplete('project-1', 'job-1', {
    interval: 1, maxAttempts: 3, onProgress: job => states.push(job.status),
  });
  assert.equal(result.status, JobStatus.Succeeded);
  assert.deepEqual(states, [JobStatus.Queued, JobStatus.Succeeded]);
});

test('failed and cancelled job polling stop with a useful error', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => json({
    status: JobStatus.Failed, error_message: 'Provider unavailable',
  }));
  await assert.rejects(pollJobUntilComplete('p', 'j'), /Provider unavailable/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(pollJobUntilComplete('p', 'j', { signal: controller.signal }), /Polling cancelled/);
  assert.equal(fetch.mock.callCount(), 1);
});

const artifact = {
  id: 'source-1',
  project_id: 'project-1',
  type: 'audio_file',
  created_at: '2024-01-15T10:00:00Z',
  metadata: { duration_seconds: 2.25, sample_rate: 44100, channels: 2, extra: { filename: 'Song.mp3', original_format: 'mp3' } },
};

test('studio source upload and reopen share one scoped artifact ID and metadata shape', async t => {
  const urls: string[] = [];
  const file = new File(['audio'], 'Song.mp3', { type: 'audio/mpeg' });
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, request?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const path = url.pathname;
    urls.push(path);
    if (path.endsWith('/source-audio')) {
      assert.equal(request?.method, 'POST');
      assert.ok(request.body instanceof FormData);
      assert.equal((request.body.get('file') as File).name, file.name);
      return json({ artifact_id: 'source-1', filename: file.name, duration: 2.25, sample_rate: 44100, channels: 2, format: 'mp3' });
    }
    if (path.endsWith('/artifacts')) {
      assert.equal(url.searchParams.get('artifact_type'), 'audio_file');
      assert.equal(url.searchParams.get('offset'), '0');
      return json([artifact]);
    }
    if (path.endsWith('/waveform')) {
      assert.equal(url.searchParams.get('level'), '1024');
      return json({ artifact_id: artifact.id, level: 1024, peaks: [{ min: -.1, max: .2 }] });
    }
    if (path.endsWith('/download')) return new Response('canonical WAV');
    return json(artifact);
  });

  const source = await uploadProjectAudio('project-1', file);
  assert.deepEqual(source, { artifactId: 'source-1', filename: 'Song.mp3', duration: 2.25, sampleRate: 44100, channels: 2, format: 'mp3' });
  const listed = await listProjectAudio('project-1', { offset: 0, limit: 10 });
  assert.deepEqual(listed, [{ ...source, createdAt: artifact.created_at }]);
  assert.deepEqual(await getProjectAudio('project-1', source.artifactId), listed[0]);
  assert.equal((await getProjectAudioWaveform('project-1', source.artifactId, 1024)).artifact_id, source.artifactId);
  assert.equal(await (await downloadProjectAudio('project-1', source.artifactId)).text(), 'canonical WAV');
  assert.equal(projectAudioDownloadUrl('project-1', source.artifactId), '/api/projects/project-1/artifacts/source-1/download');
  assert.deepEqual(urls, [
    '/api/projects/project-1/artifacts/source-audio',
    '/api/projects/project-1/artifacts',
    '/api/projects/project-1/artifacts/source-1',
    '/api/projects/project-1/artifacts/source-1/waveform',
    '/api/projects/project-1/artifacts/source-1/download',
  ]);
});

test('studio source listing loads every page when reopening', async t => {
  const offsets: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const offset = new URL(String(input), 'http://localhost').searchParams.get('offset');
    offsets.push(offset ?? '');
    return json(offset === '0'
      ? Array.from({ length: 100 }, (_, i) => ({ ...artifact, id: `source-${i}` }))
      : [{ ...artifact, id: 'source-100' }]);
  });

  const sources = await listProjectAudio('project-1');
  assert.deepEqual(offsets, ['0', '100']);
  assert.equal(sources.length, 101);
  assert.equal(sources.at(-1)?.artifactId, 'source-100');
});

test('a scoped waveform failure preserves the HTTP and artifact error', async t => {
  t.mock.method(globalThis, 'fetch', async () => json({ detail: 'Source artifact not found in project' }, 404));
  await assert.rejects(getProjectAudioWaveform('wrong-project', 'source-1'), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 404);
    assert.equal(error.message, 'Source artifact not found in project');
    return true;
  });
});

test('stem separation submits capability and input artifact ID', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, request?: RequestInit) =>
    json({ job_id: 'job-1', status: request?.method === 'POST' ? JobStatus.Queued : JobStatus.Succeeded }));
  const job = await separateStemsAndWait('project-1', 'source-1');
  assert.equal(job.status, JobStatus.Succeeded);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(new URL(String(url), 'http://localhost').pathname, '/api/projects/project-1/jobs');
  assert.deepEqual(JSON.parse(String(options?.body)), {
    capability: 'stem_separation', input: { input_artifact_id: 'source-1' },
  });
});
