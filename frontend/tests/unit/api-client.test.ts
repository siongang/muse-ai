import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiClient } from '../../src/api-client/client';
import { getProjectTree, listProjects, putProjectTree } from '../../src/api-client/endpoints/projects';
import { pollJobUntilComplete } from '../../src/api-client/endpoints/jobs';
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
