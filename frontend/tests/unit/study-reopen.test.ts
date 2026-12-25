import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../../src/api-client/types";
import {
  FailedTranscriptionError, parseStudyRevision, reopenStudyRevision, retryStudyRevision,
  studyRevisionHref, submitInitialStudyRevision,
} from "../../src/features/study/study-reopen";

const ids = Array.from({ length: 7 }, (_, index) => `00000000-0000-4000-8000-00000000000${index}`);
const [projectId, sourceId, jobId, noteEventsId, midiId, nextJobId, foreignId] = ids;
const selected = { projectId, sourceId, jobId, noteEventsId, midiId };
const origin = "http://localhost";
const project = `/api/projects/${projectId}`;
const jobs = `${project}/jobs`;
const initialJobLookup = `${jobs}?limit=50`;
const artifacts = `${project}/artifacts`;
const sourcePath = `${artifacts}/${sourceId}`;
const signal = () => new AbortController().signal;
const job = {
  job_id: jobId, project_id: projectId, capability: "midi_transcription", provider_key: "transkun_v2",
  input: { input_artifact_id: sourceId }, status: "succeeded",
  output: { artifact_ids: [noteEventsId, midiId] },
};
const source = {
  id: sourceId, project_id: projectId, type: "audio_file", parent_artifact_id: null, producing_job_id: null,
  metadata: { duration_seconds: 10, extra: { filename: "Piano.mp3" } },
};
const resultArtifact = (id: string, type: string) => ({
  id, project_id: projectId, type, parent_artifact_id: sourceId, producing_job_id: jobId,
});

test("canonical links retain exact artifact IDs and legacy links retain exact job IDs", () => {
  assert.deepEqual(parseStudyRevision(new URL(studyRevisionHref(selected), origin)), selected);
  const workspace = new URL(studyRevisionHref(selected), origin);
  workspace.pathname = "/workspace";
  workspace.searchParams.set("view", "study");
  assert.deepEqual(parseStudyRevision(workspace), selected);
  const legacy = parseStudyRevision(new URL(`/piano/${projectId}/${jobId}`, origin));
  assert.equal(legacy?.jobId, jobId);
  assert.equal(legacy?.sourceId, undefined);
  assert.equal(parseStudyRevision(new URL("/study", origin)), null);
  assert.throws(() => parseStudyRevision(new URL(studyRevisionHref(selected), "https://foreign.example"), origin), /invalid/);
  for (const path of [
    "/study?projectId=bad",
    "/workspace?projectId=bad",
    `/study?projectId=${projectId}&jobId=${jobId}&jobId=${nextJobId}`,
    `/piano/${projectId}/%2f`,
    `/piano/${projectId}/${jobId}?sourceId=${foreignId}`,
  ]) assert.throws(() => parseStudyRevision(new URL(path, origin)), /invalid/);
});

test("reopen reads the selected job, preserves original and empty notes, and scopes MIDI", async t => {
  const calls: string[] = [];
  const responses: Record<string, unknown> = {
    [`${jobs}/${jobId}`]: job,
    [sourcePath]: source,
    [`${artifacts}/${noteEventsId}`]: resultArtifact(noteEventsId, "note_events"),
    [`${artifacts}/${midiId}`]: resultArtifact(midiId, "midi_file"),
    [`${artifacts}/${noteEventsId}/download`]: {
      schema_version: 1, notes: [], sustain: [], duration_seconds: 10, note_end_semantics: "key_release",
    },
  };
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    assert.equal(init.method, "GET");
    assert.ok(path in responses);
    calls.push(path);
    return Response.json(responses[path]);
  });
  const result = await reopenStudyRevision(selected, signal(), {
    onSource(song) { assert.equal(song.audioUrl, `${sourcePath}/download`); },
  });
  assert.equal(result.midiUrl, `${artifacts}/${midiId}/download`);
  assert.deepEqual(result.artifacts, selected);
  assert.deepEqual(result.notes, []);
  assert.equal(calls.length, 5);

  calls.length = 0;
  await assert.rejects(reopenStudyRevision({ ...selected, midiId: foreignId }, signal()), /missing/);
  assert.ok(!calls.some(path => path.endsWith("/download")));

  calls.length = 0;
  responses[`${artifacts}/${midiId}`] = { ...resultArtifact(midiId, "midi_file"), producing_job_id: nextJobId };
  await assert.rejects(reopenStudyRevision(selected, signal()), /different recording or job/);
  assert.ok(!calls.some(path => path.endsWith("/download")));
});

test("failed jobs still provide playback and explicit retry uses the verified source", async t => {
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    if (path === sourcePath) return Response.json(source);
    if (path === `${jobs}/${jobId}`) return Response.json({ ...job, status: "failed" });
    assert.equal(path, jobs);
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body as string).input, { input_artifact_id: sourceId });
    return Response.json({ ...job, job_id: nextJobId, output: null, status: "queued" });
  });
  let playable = false;
  await assert.rejects(reopenStudyRevision(selected, signal(), {
    onSource(song) { playable = song.audioUrl === `${sourcePath}/download`; },
  }), FailedTranscriptionError);
  assert.equal(playable, true);
  const next = await retryStudyRevision(selected, signal());
  assert.deepEqual(next, { projectId, jobId: nextJobId, sourceId });
  await assert.rejects(retryStudyRevision({ ...selected, sourceId: foreignId }, signal()), /belong/);
});

test("initial submission uses the POST receipt and skips the lookup after a definitive rejection", async t => {
  const rejection = new ApiError(422, "Unprocessable Content", "Rejected source");
  const submit = t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    assert.equal(path, jobs);
    assert.equal(init.method, "POST");
    if (submit.mock.callCount() === 0) return Response.json(job);
    throw rejection;
  });
  assert.deepEqual(await submitInitialStudyRevision(projectId, sourceId, signal()), { projectId, sourceId, jobId });
  await assert.rejects(submitInitialStudyRevision(projectId, sourceId, signal()), error => error === rejection);
  assert.equal(submit.mock.callCount(), 2);
});

test("initial submission recovers the unique scoped receipt after a lost POST response", async t => {
  for (const status of [0, 408, 502]) {
    await t.test(`POST error ${status}`, async t => {
      const calls: string[] = [];
      t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
        calls.push(`${init.method} ${path}`);
        if (init.method === "POST") {
          assert.deepEqual(JSON.parse(init.body as string), {
            capability: "midi_transcription", input: { input_artifact_id: sourceId },
            params: { provider_key: "transkun_v2" },
          });
          if (!status) throw new TypeError("Lost network response");
          return Response.json({ detail: "Lost submission receipt" }, { status });
        }
        return Response.json([
          { ...job, job_id: nextJobId, project_id: foreignId },
          { ...job, job_id: nextJobId, input: { input_artifact_id: foreignId } },
          { ...job, job_id: nextJobId, provider_key: "basic_pitch_v2" },
          { ...job, job_id: nextJobId, capability: "other" },
          { ...job, status: "failed", output: null },
        ]);
      });
      assert.deepEqual(await submitInitialStudyRevision(projectId, sourceId, signal()), { projectId, sourceId, jobId });
      assert.deepEqual(calls, [`POST ${jobs}`, `GET ${initialJobLookup}`]);
    });
  }
});

test("initial submission preserves the POST error when its receipt cannot be confirmed", async t => {
  const rejection = new ApiError(503, "Service Unavailable", "Lost submission receipt");
  const responses = [
    ["no matches", []],
    ["multiple matches", [job, { ...job, job_id: nextJobId }]],
    ["malformed job ID", [{ ...job, job_id: null }]],
    ["full page", [job, ...Array.from({ length: 49 }, () => ({ ...job, project_id: foreignId }))]],
    ["failed lookup", undefined],
  ] as const;
  for (const [name, results] of responses) {
    await t.test(name, async t => {
      const calls: string[] = [];
      t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
        calls.push(`${init.method} ${path}`);
        if (init.method === "POST") throw rejection;
        return results ? Response.json(results) : new Response(null, { status: 504 });
      });
      await assert.rejects(submitInitialStudyRevision(projectId, sourceId, signal()), error => error === rejection);
      assert.deepEqual(calls, [`POST ${jobs}`, `GET ${initialJobLookup}`]);
    });
  }
});

test("canceling the initial POST skips the receipt lookup", async t => {
  const controller = new AbortController();
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    calls.push(`${init.method} ${path}`);
    controller.abort();
    throw controller.signal.reason;
  });
  await assert.rejects(submitInitialStudyRevision(projectId, sourceId, controller.signal), { status: 408 });
  assert.deepEqual(calls, [`POST ${jobs}`]);
});

test("a timed out receipt lookup cannot publish a recovered job", async t => {
  const deadline = new AbortController();
  t.mock.method(AbortSignal, "timeout", (milliseconds: number) => {
    assert.equal(milliseconds, 5000);
    return deadline.signal;
  });
  const rejection = new ApiError(408, "Request Timeout", "Lost submission receipt");
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    calls.push(`${init.method} ${path}`);
    if (init.method === "POST") throw rejection;
    deadline.abort();
    assert.equal(init.signal?.aborted, true);
    return Response.json([job]);
  });
  await assert.rejects(submitInitialStudyRevision(projectId, sourceId, signal()), error => error === rejection);
  assert.deepEqual(calls, [`POST ${jobs}`, `GET ${initialJobLookup}`]);
});

test("canceling during a source request prevents stale source publication", async t => {
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    if (path === `${jobs}/${jobId}`) return Response.json(job);
    assert.equal(path, sourcePath);
    controller.abort();
    assert.equal(init.signal?.aborted, true);
    return Response.json(source);
  });
  const onSource = t.mock.fn();
  await assert.rejects(reopenStudyRevision(selected, controller.signal, { onSource }), { name: "AbortError" });
  assert.equal(onSource.mock.callCount(), 0);
});
