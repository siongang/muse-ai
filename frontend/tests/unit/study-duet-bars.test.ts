import assert from "node:assert/strict";
import test from "node:test";
import { decodeDuetBars, readDuetBars } from "../../src/features/study/use-duet-bars";

const [projectId, sourceId, jobId, noteEventsId, midiId, timingId, artifactId, otherId] =
  Array.from({ length: 8 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`);
const revision = { projectId, sourceId, jobId, noteEventsId, midiId };
const job = {
  project_id: projectId, job_id: timingId, capability: "bar_timing", provider_key: "duet",
  input: { input_artifact_id: midiId }, status: "succeeded", output: { artifact_ids: [artifactId] },
};
const artifact = {
  project_id: projectId, id: artifactId, parent_artifact_id: midiId, producing_job_id: timingId,
  type: "bar_map", metadata: { model_provider_key: "duet" },
};
const measures = [
  { number: 0, start: 0.4, end: 1.5, meter: "3/4" },
  { number: 1, start: 1.5, end: 3.8, meter: "3/4" },
  { number: 4, start: 8.1, end: 10, meter: "6/8" },
];
const payload = { schema_version: 1, measures };
const read = () => readDuetBars(revision, 10, new AbortController().signal);

test("preserves original pickup, numbering, silence and changing meter, and rejects invalid timings", () => {
  assert.deepEqual(decodeDuetBars(payload, 10), measures);
  for (const invalid of [
    { ...payload, schema_version: 2 }, { ...payload, measures: [] }, null, {},
    ...[{ start: 1.2 }, { end: 10.1 }, { start: -1 }, { end: 8.1 }, { number: 1 },
      { number: 2.5 }, { start: NaN }, { end: Infinity }, { meter: "4/0" }].map(change =>
      ({ ...payload, measures: [...measures.slice(0, 2), { ...measures[2], ...change }] })),
  ]) assert.equal(decodeDuetBars(invalid, 10), undefined);
});

test("reopening reads only the exact MIDI's saved DuET result, even with a newer failed job", async t => {
  const base = `/api/projects/${projectId}`;
  const path = `${base}/artifacts/${artifactId}`;
  const requests = [
    [`${base}/jobs?job_type=bar_timing&limit=100&input_artifact_id=${midiId}`, [
      { ...job, status: "failed" }, { ...job, input: { input_artifact_id: otherId } }, job,
    ]],
    [path, artifact], [path + "/download", payload],
  ];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.method, "GET");
    const [expected, body] = requests.shift()!;
    assert.equal(url, expected);
    return Response.json(body);
  });
  assert.deepEqual(await read(), measures);
  assert.equal(requests.length, 0);
});

test("waits only for matching jobs and refuses mismatched model, revision and artifact metadata", async t => {
  let jobs: unknown = [];
  let info: unknown;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.method, "GET");
    if (url.includes("/jobs?")) return Response.json(jobs);
    assert.ok(url.endsWith("/artifacts/" + artifactId));
    return Response.json(info);
  });
  jobs = [{ ...job, project_id: otherId }, { ...job, provider_key: "other" },
    { ...job, input: { input_artifact_id: sourceId } }];
  assert.equal(await read(), "missing");
  for (const status of ["queued", "running", "failed"]) {
    jobs = [{ ...job, status }];
    assert.equal(await read(), status === "failed" ? undefined : "pending");
  }
  jobs = [{ ...job, output: { artifact_ids: [artifactId, otherId] } }];
  assert.equal(await read(), undefined);
  jobs = [job];
  for (const change of [{ id: otherId }, { project_id: otherId }, { type: "note_events" },
    { parent_artifact_id: otherId }, { producing_job_id: jobId }, { metadata: { model_provider_key: "other" } }]) {
    info = { ...artifact, ...change };
    assert.equal(await read(), undefined);
  }
});
