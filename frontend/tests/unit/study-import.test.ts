import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleSong } from "../../src/features/study/example";
import { importSong } from "../../src/features/study/import-song";
import { MAX_MIDI_BYTES, parseMidiSong } from "../../src/features/study/midi-song";
import { reopenStudyRevision, type StudyRevision } from "../../src/features/study/study-reopen";
import { decodeNoteEvents, UnconfirmedSubmissionError } from "../../src/features/study/transcribe-audio";
import { parseYouTubeVideoId } from "../../src/features/study/youtube-link";

const freshSignal = () => new AbortController().signal;
const noProgress = () => {};
const endOfTrack = [0, 0xff, 0x2f, 0];
const tempo120 = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20];
const commonTime = [0, 0xff, 0x58, 4, 4, 2, 24, 8];
const note = [0, 0x90, 60, 85, 0x83, 0x60, 0x80, 60, 0];
const videoId = "M7lc1UVf-VE";
const videoUrl = `https://youtu.be/${videoId}?si=share-token&t=120`;

function midi(...tracks: number[][]) {
  const bytes = [
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, tracks.length > 1 ? 1 : 0,
    tracks.length >> 8, tracks.length & 0xff, 1, 224,
  ];
  for (const track of tracks) {
    bytes.push(0x4d, 0x54, 0x72, 0x6b, 0, 0, track.length >> 8, track.length & 0xff, ...track);
  }
  return Uint8Array.from(bytes).buffer;
}

function json(value: unknown) {
  return Response.json(value);
}

test("the piano example is deterministic and opens on the authored Fmaj7 voicing", () => {
  const song = exampleSong();
  assert.deepEqual(song, exampleSong());
  assert.equal(song.title, "After Hours");
  assert.equal(song.duration, 32);
  assert.equal(song.bpm, 120);
  assert.deepEqual(song.notes.filter(item => item.start === 0).map(item => item.pitch), [41, 48, 57, 60, 64]);
  assert.ok(song.notes.every(item => 0 <= item.start && item.start < item.end
    && item.end <= item.soundEnd && item.soundEnd <= song.duration));
});

test("local MIDI uses authored tempo and running status without requesting the backend", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected fetch"); });
  const data = midi([
    ...tempo120, ...commonTime,
    0, 0x90, 60, 85, 0x83, 0x60, 60, 0, // Note-off via running status and zero velocity.
    0x83, 0x60, 0xff, 0x2f, 0, // Authored empty beat at the end.
  ]);
  const result = await importSong(new File([data], "Night Changes.MID"), freshSignal(), noProgress);
  assert.equal(result.kind, "midi");
  assert.equal(result.title, "Night Changes");
  assert.equal(result.bpm, 120);
  assert.deepEqual(result.tempoMap, [{ time: 0, microsecondsPerQuarter: 500_000 }]);
  assert.equal(result.duration, 1);
  assert.deepEqual(result.notes, [{ id: "midi-note-1", pitch: 60, velocity: 85, start: 0, end: 0.5, soundEnd: 0.5 }]);
  assert.equal(fetch.mock.callCount(), 0);
});

test("an unauthored MIDI tempo uses standard timing without displaying an authored grid", () => {
  const result = parseMidiSong(midi([...note, ...endOfTrack]), "Untitled", "test");
  assert.equal(result.bpm, undefined);
  assert.equal(result.tempoMap, undefined);
  assert.equal(result.notes[0].end, 0.5);
});

test("MIDI preserves a later authored tempo without adding an implicit first event", () => {
  const result = parseMidiSong(midi(
    [0x83, 0x60, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, ...endOfTrack],
    [...note, ...endOfTrack],
  ), "Tempo Change", "test");
  assert.equal(result.bpm, undefined);
  assert.deepEqual(result.tempoMap, [{ time: 0.5, microsecondsPerQuarter: 1_000_000 }]);
});

test("MIDI converts tempo changes and channel-specific sustain across tracks", () => {
  const result = parseMidiSong(midi(
    [...tempo120, ...commonTime, 0x83, 0x60, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, ...endOfTrack],
    [0, 0x90, 60, 70, 0, 0x91, 64, 80, 0x83, 0x60, 0x80, 60, 0, 0, 0x81, 64, 0,
      0x81, 0x70, 0x90, 60, 85, 0x83, 0x60, 0x80, 60, 0, ...endOfTrack],
    [0, 0xb0, 64, 127, 0x87, 0x40, 0xb0, 64, 0, ...endOfTrack],
  ), "Sustain", "test");
  assert.equal(result.bpm, undefined);
  assert.equal(result.duration, 2);
  assert.deepEqual(result.tempoMap, [
    { time: 0, microsecondsPerQuarter: 500_000 },
    { time: 0.5, microsecondsPerQuarter: 1_000_000 },
  ]);
  assert.deepEqual(result.notes.map(({ start, end, soundEnd, pitch }) => ({ start, end, soundEnd, pitch })), [
    { pitch: 60, start: 0, end: 0.5, soundEnd: 1 },
    { pitch: 64, start: 0, end: 0.5, soundEnd: 0.5 },
    { pitch: 60, start: 1, end: 2, soundEnd: 2 },
  ]);
});

test("MIDI requires well-formed chunks and at least one pitched note", () => {
  const full = midi([...note, ...endOfTrack]);
  assert.throws(() => parseMidiSong(full.slice(0, -1), "Broken", "test"), /incomplete or invalid/);
  assert.throws(() => parseMidiSong(midi([...endOfTrack]), "Empty", "test"), /No pitched notes/);
  assert.throws(() => parseMidiSong(midi([0xff, 0xff, 0xff, 0xff, 0x00, ...endOfTrack]), "Broken", "test"),
    /incomplete or invalid/);
});

test("a direct MIDI link fetches browser-readable bytes once and skips backend calls", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    assert.equal(url.href, "https://host.test/shared?download=1");
    assert.equal(options.mode, "cors");
    assert.equal(options.credentials, "omit");
    return new Response(midi([...note, ...endOfTrack]), { headers: { "content-type": "application/octet-stream" } });
  });
  const result = await importSong("https://host.test/shared?download=1", freshSignal(), noProgress);
  assert.equal(result.kind, "midi");
  assert.equal(result.title, "shared");
  assert.equal(fetch.mock.callCount(), 1);
});

test("a direct link rejects non-HTTP links, redirected pages and oversize streams", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    const response = new Response("<html>download page</html>", { headers: { "content-type": "text/html" } });
    Object.defineProperty(response, "url", { value: "https://host.test/download-page" });
    return response;
  });
  await assert.rejects(importSong("file:///song.mid", freshSignal(), noProgress), /direct HTTP/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(importSong("https://host.test/song.mid", freshSignal(), noProgress), /direct HTTP/);
  let cancelled = false;
  fetch.mock.mockImplementation(async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(MAX_MIDI_BYTES + 1)); },
    cancel() { cancelled = true; },
  }), { headers: { "content-type": "audio/midi" } }));
  await assert.rejects(importSong("https://host.test/large.mid", freshSignal(), noProgress), /up to 4 MB/);
  assert.equal(cancelled, true);
});

test("YouTube video links resolve to a single ID across common URL forms", () => {
  for (const link of [
    videoUrl,
    `https://www.youtube.com/watch?list=playlist&v=${videoId}`,
    `https://m.youtube.com/watch?v=${videoId}`,
    `https://youtube.com/shorts/${videoId}`,
    `https://www.youtube.com/live/${videoId}`,
    `https://www.youtube-nocookie.com/embed/${videoId}`,
  ]) {
    assert.equal(parseYouTubeVideoId(link), videoId);
  }
  assert.equal(parseYouTubeVideoId("https://youtube.com.host.test/piano.wav"), undefined);
});

test("malformed and playlist-only YouTube links fail before a project or browser fetch", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected fetch"); });
  for (const link of [
    "https://www.youtube.com/playlist?list=PL123",
    `https://www.youtube.com/watch?v=${videoId}&v=${videoId}`,
    `https://youtu.be/${videoId}?v=abcdefghijk`,
    `https://youtu.be/${videoId}/extra`,
    `https://www.youtube.com/watch?v=${videoId}%0A`,
    "https://www.youtube.com/watch?v=too-short",
    `https://www.youtube.com:8443/watch?v=${videoId}`,
    `https://name@www.youtube.com/watch?v=${videoId}`,
  ]) {
    await assert.rejects(importSong(link, freshSignal(), noProgress), /YouTube link to a single video/);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

const payload = {
  schema_version: 1,
  duration_seconds: 2,
  note_end_semantics: "key_release",
  notes: [{ id: "note-0", pitch: 60, start_time: 0, end_time: 0.5, velocity: 65 }],
  sustain: [{ time: 0.4, value: 127 }, { time: 1, value: 0 }],
};

test("note artifacts extend only key releases and validate their timeline", () => {
  assert.equal(decodeNoteEvents(payload).notes[0].soundEnd, 1);
  assert.equal(decodeNoteEvents({ ...payload, note_end_semantics: "pedal_extended" }).notes[0].soundEnd, 0.5);
  assert.equal(decodeNoteEvents({ ...payload, notes: [] }).notes.length, 0);
  assert.throws(() => decodeNoteEvents({ ...payload, duration_seconds: 0.25 }), /invalid note data/);
  assert.throws(() => decodeNoteEvents({ ...payload, notes: [...payload.notes, ...payload.notes] }), /invalid note data/);
});

const projectId = "00000000-0000-4000-8000-000000000000";
const sourceId = "00000000-0000-4000-8000-000000000001";
const jobId = "00000000-0000-4000-8000-000000000002";
const noteEventsId = "00000000-0000-4000-8000-000000000003";
const midiId = "00000000-0000-4000-8000-000000000004";
const transcription = {
  job_id: jobId, project_id: projectId, capability: "midi_transcription",
  input: { input_artifact_id: sourceId },
};
const originalArtifact = {
  id: sourceId, project_id: projectId, type: "audio_file", parent_artifact_id: null, producing_job_id: null,
  metadata: { duration_seconds: 2 },
};

test("audio uploads source bytes and resolves a job's scoped result artifacts", async t => {
  const audio = new TextEncoder().encode("RIFFxxxxWAVE").buffer;
  const paths: string[] = [];
  const messages: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    paths.push(path);
    if (path === "/api/projects") {
      assert.deepEqual(JSON.parse(String(options.body)), { name: "My Piano" });
      return json({ id: projectId });
    }
    if (path.endsWith("/source-audio")) {
      assert.ok(options.body instanceof FormData);
      const uploadedFile = options.body.get("file");
      assert.ok(uploadedFile instanceof File);
      assert.equal(uploadedFile.name, "My Piano.wav");
      assert.deepEqual(await uploadedFile.arrayBuffer(), audio);
      return json({ artifact_id: sourceId });
    }
    if (path.endsWith("/jobs")) {
      assert.deepEqual(JSON.parse(String(options.body)), {
        capability: "midi_transcription", input: { input_artifact_id: sourceId },
        params: { provider_key: "transkun_v2" },
      });
      return json({ ...transcription, provider_key: "transkun_v2", status: "queued" });
    }
    if (path.endsWith(`/jobs/${jobId}`)) {
      return json({ ...transcription, provider_key: "transkun_v2", status: "succeeded", output: { artifact_ids: [midiId, noteEventsId] } });
    }
    if (path.endsWith(`/${noteEventsId}/download`)) return json(payload);
    if (path.endsWith(`/${sourceId}`)) return json(originalArtifact);
    const metadata = { project_id: projectId, parent_artifact_id: sourceId, producing_job_id: jobId };
    if (path.endsWith(`/${midiId}`)) return json({ ...metadata, id: midiId, type: "midi_file" });
    if (path.endsWith(`/${noteEventsId}`)) return json({ ...metadata, id: noteEventsId, type: "note_events" });
    throw new Error(`Unexpected request: ${path}`);
  });
  const result = await importSong(new File([audio], "My Piano.wav"), freshSignal(), message => messages.push(message));
  assert.equal(result.kind, "audio");
  assert.deepEqual(result.audio, audio);
  assert.equal(result.duration, 2);
  assert.equal(result.notes[0].soundEnd, 1);
  assert.equal(result.audioUrl, `/api/projects/${projectId}/artifacts/${sourceId}/download`);
  assert.equal(result.midiUrl, `/api/projects/${projectId}/artifacts/${midiId}/download`);
  assert.equal(result.artifacts?.jobId, jobId);
  assert.equal(result.bpm, undefined);
  assert.equal(paths.length, 8);
  assert.deepEqual(messages, ["Uploading recording…", "Loading piano notes…"]);
});

test("YouTube submits only the video ID for the source and opens one scoped Transkun result", async t => {
  const projectPath = `/api/projects/${projectId}`;
  const artifactsPath = `${projectPath}/artifacts`;
  const submitted: { path: string; body: unknown }[] = [];
  const onRevision = t.mock.fn();
  const messages: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    if (options.method === "POST") submitted.push({ path, body: JSON.parse(String(options.body)) });
    if (path === "/api/projects") return json({ id: projectId });
    if (path === `${artifactsPath}/youtube-audio`) {
      return json({ artifact_id: sourceId, project_id: projectId, filename: "Evening_Prelude.wav", duration: 2 });
    }
    if (path === `${projectPath}/jobs`) {
      return json({ ...transcription, provider_key: "transkun_v2", status: "queued" });
    }
    if (path === `${projectPath}/jobs/${jobId}`) {
      return json({ ...transcription, provider_key: "transkun_v2", status: "succeeded", output: { artifact_ids: [midiId, noteEventsId] } });
    }
    if (path === `${artifactsPath}/${sourceId}`) {
      return json({
        ...originalArtifact, metadata: { duration_seconds: 2, extra: { filename: "Evening_Prelude.wav", youtube_title: "Evening Prelude" } },
      });
    }
    if (path === `${artifactsPath}/${noteEventsId}/download`) return json(payload);
    const metadata = { project_id: projectId, parent_artifact_id: sourceId, producing_job_id: jobId };
    if (path === `${artifactsPath}/${midiId}`) return json({ ...metadata, id: midiId, type: "midi_file" });
    if (path === `${artifactsPath}/${noteEventsId}`) return json({ ...metadata, id: noteEventsId, type: "note_events" });
    throw new Error(`Unexpected request: ${path}`);
  });
  const result = await importSong(videoUrl, freshSignal(), message => messages.push(message), { onRevision });
  assert.deepEqual(submitted, [
    { path: "/api/projects", body: { name: `YouTube · ${videoId}` } },
    { path: `${artifactsPath}/youtube-audio`, body: { video_id: videoId } },
    { path: `${projectPath}/jobs`, body: {
      capability: "midi_transcription", input: { input_artifact_id: sourceId }, params: { provider_key: "transkun_v2" },
    } },
  ]);
  assert.deepEqual(onRevision.mock.calls[0].arguments, [{ projectId, sourceId, jobId }]);
  assert.deepEqual(messages, ["Preparing YouTube import…", "Downloading YouTube audio…", "Loading piano notes…"]);
  assert.equal(result.kind, "audio");
  assert.equal(result.title, "Evening Prelude");
  assert.equal(result.audio, undefined);
  assert.equal(result.audioUrl, `${artifactsPath}/${sourceId}/download`);
  assert.equal(result.midiUrl, `${artifactsPath}/${midiId}/download`);
  assert.equal(result.notes[0].pitch, 60);
});

test("YouTube download failures give bounded guidance and never start or retry a job", async t => {
  const cases = [
    [503, /isn’t available on this server/],
    [413, /too large/],
    [422, /Check that it’s public/],
    [502, /Check that it’s public/],
    [504, /download timed out/],
  ] as const;
  for (const [status, expected] of cases) {
    const fetch = t.mock.method(globalThis, "fetch", async (path: string) => {
      if (path === "/api/projects") return json({ id: projectId });
      assert.equal(path, `/api/projects/${projectId}/artifacts/youtube-audio`);
      return Response.json({ detail: "Downloader failed in /private/tmp" }, { status });
    });
    await assert.rejects(importSong(videoUrl, freshSignal(), noProgress), (failure: Error) => {
      assert.match(failure.message, expected);
      assert.doesNotMatch(failure.message, /private/);
      return true;
    });
    assert.equal(fetch.mock.callCount(), 2);
    fetch.mock.restore();
  }
});

test("stopping a YouTube download fences a late source receipt", async t => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/projects") return json({ id: projectId });
    assert.equal(path, `/api/projects/${projectId}/artifacts/youtube-audio`);
    controller.abort();
    return json({ artifact_id: sourceId, project_id: projectId, filename: "Recording.wav", duration: 2 });
  });
  await assert.rejects(importSong(videoUrl, controller.signal, noProgress), { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 2);
});

test("WebM with an MP3 filename reaches audio-only validation with the original bytes", async t => {
  const bytes = Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d);
  const controller = new AbortController();
  const onRevision = t.mock.fn();
  const fetch = t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    if (path === "/api/projects") return json({ id: projectId });
    assert.equal(path, `/api/projects/${projectId}/artifacts/source-audio`);
    assert.ok(options.body instanceof FormData);
    const uploaded = options.body.get("file");
    assert.ok(uploaded instanceof File);
    assert.equal(uploaded.name, "Take.1.webm");
    assert.equal(uploaded.type, "audio/webm");
    assert.deepEqual(new Uint8Array(await uploaded.arrayBuffer()), bytes);
    controller.abort();
    throw controller.signal.reason;
  });
  const file = new File([bytes], "Take.1.mp3", { type: "audio/mpeg" });
  await assert.rejects(importSong(file, controller.signal, noProgress, { onRevision }), { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(onRevision.mock.callCount(), 0);
});

test("cancelling a submitted import preserves revision IDs and never submits on reopen", async t => {
  let completed = false;
  const fetch = t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    if (path.endsWith("/projects")) return json({ id: projectId });
    if (path.endsWith("/source-audio")) return json({ artifact_id: sourceId });
    if (path.endsWith(`/${sourceId}`)) return json(originalArtifact);
    if (path.endsWith("/jobs")) assert.equal(options.method, "POST");
    else assert.equal(options.method, "GET");
    if (path.endsWith(`/${noteEventsId}/download`)) return json(payload);
    const metadata = { project_id: projectId, parent_artifact_id: sourceId, producing_job_id: jobId };
    if (path.endsWith(`/${midiId}`)) return json({ ...metadata, id: midiId, type: "midi_file" });
    if (path.endsWith(`/${noteEventsId}`)) return json({ ...metadata, id: noteEventsId, type: "note_events" });
    return json({ ...transcription, provider_key: "transkun_v2", status: completed ? "succeeded" : "queued",
      output: completed ? { artifact_ids: [midiId, noteEventsId] } : null });
  });
  const controller = new AbortController();
  const onRevision = t.mock.fn<(revision: StudyRevision) => void>();
  const file = new File(["RIFFxxxxWAVE"], "Song.wav");
  await assert.rejects(importSong(file, controller.signal, status => {
    if (status === "Waiting for transcription…") controller.abort();
  }, { onRevision }), { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 5);
  assert.equal(onRevision.mock.callCount(), 1);
  const [revision] = onRevision.mock.calls[0].arguments;
  assert.deepEqual(revision, { projectId, sourceId, jobId });
  completed = true;
  const reopened = await reopenStudyRevision(revision, freshSignal());
  assert.equal(reopened.artifacts?.jobId, jobId);
  assert.ok(fetch.mock.calls.slice(5).every(call => call.arguments[1]?.method === "GET"));
});

test("stopping the wait during submission still reads the job receipt and never polls", async t => {
  const controller = new AbortController();
  const onRevision = t.mock.fn();
  const fetch = t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    if (path.endsWith("/projects")) return json({ id: projectId });
    if (path.endsWith("/source-audio")) return json({ artifact_id: sourceId });
    assert.ok(path.endsWith("/jobs"));
    controller.abort();
    assert.equal(options.signal?.aborted, false);
    return json({ ...transcription, provider_key: "transkun_v2", status: "queued" });
  });
  const file = new File(["RIFFxxxxWAVE"], "Song.wav");
  await assert.rejects(importSong(file, controller.signal, noProgress, { onRevision }), { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual(onRevision.mock.calls[0].arguments, [{ projectId, sourceId, jobId }]);
});

test("reconciles a missing receipt even after the listener stops waiting", async t => {
  const controller = new AbortController();
  const onRevision = t.mock.fn();
  const methods: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    methods.push(options.method ?? "GET");
    if (path.endsWith("/projects")) return json({ id: projectId });
    if (path.endsWith("/source-audio")) return json({ artifact_id: sourceId });
    assert.equal(new URL(path, "http://localhost").pathname, `/api/projects/${projectId}/jobs`);
    if (options.method === "GET") return json([{ ...transcription, provider_key: "transkun_v2", status: "running" }]);
    controller.abort();
    throw new TypeError("Lost job acknowledgement");
  });
  await assert.rejects(importSong(new File(["RIFFxxxxWAVE"], "Song.wav"), controller.signal, noProgress, {
    onRevision,
  }), { name: "AbortError" });
  assert.deepEqual(methods, ["POST", "POST", "POST", "GET"]);
  assert.deepEqual(onRevision.mock.calls[0].arguments, [{ projectId, sourceId, jobId }]);
});

test("losing a receipt after stopping still reports the unconfirmed submission", async t => {
  const controller = new AbortController();
  const onRevision = t.mock.fn();
  const fetch = t.mock.method(globalThis, "fetch", async (path: string, options?: RequestInit) => {
    if (path.endsWith("/projects")) return json({ id: projectId });
    if (path.endsWith("/source-audio")) return json({ artifact_id: sourceId });
    assert.ok(new URL(path, "http://localhost").pathname.endsWith("/jobs"));
    if (options?.method === "GET") return json([]);
    controller.abort();
    throw new TypeError("Network connection lost");
  });
  await assert.rejects(importSong(new File(["RIFFxxxxWAVE"], "Song.wav"), controller.signal, noProgress, {
    onRevision,
  }), UnconfirmedSubmissionError);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[1]?.method === "POST").length, 3);
  assert.equal(onRevision.mock.callCount(), 0);
});

test("audio upload errors give safe next steps for unsupported and oversized recordings", async t => {
  const file = new File(["RIFFxxxxWAVE"], "Song.wav");
  const cases = [
    [413, "Too large in /private/uploads", /smaller file/],
    [408, "File upload timed out", /shorter recording/],
    [422, "Audio conversion timed out. Try a shorter recording.", /shorter recording/],
    [422, "Recording exceeds the 30-minute limit.", /up to 30 minutes/],
    [422, "WebM uploads must contain only audio streams.", /Export the audio by itself/],
    [422, "FFmpeg failed in /private/uploads", /Export a playable WAV/],
  ] as const;
  for (const [status, detail, expected] of cases) {
    const fetch = t.mock.method(globalThis, "fetch", async (path: string) => {
      if (path.endsWith("/projects")) return json({ id: projectId });
      assert.ok(path.endsWith("/source-audio"));
      return Response.json({ detail }, { status });
    });
    await assert.rejects(importSong(file, freshSignal(), noProgress), (failure: Error) => {
      assert.match(failure.message, expected);
      assert.doesNotMatch(failure.message, /private|FFmpeg/);
      return true;
    });
    assert.equal(fetch.mock.callCount(), 2);
    fetch.mock.restore();
  }
});


test("audio import explains when Transkun is unavailable and submits no fallback job", async t => {
  const errors = [
    { status: 400, detail: "Provider 'transkun_v2' not registered for capability 'midi_transcription'." },
    { status: 503, detail: "Provider transkun_v2 is not available in this environment" },
  ];
  const file = new File(["RIFFxxxxWAVE"], "Song.wav");
  for (const { status, detail } of errors) {
    const fetch = t.mock.method(globalThis, "fetch", async (path: string, options?: RequestInit) => {
      if (path.endsWith("/projects")) return json({ id: projectId });
      if (path.endsWith("/source-audio")) return json({ artifact_id: sourceId });
      if (options?.method === "GET") return json([]);
      assert.ok(path.endsWith("/jobs"));
      return Response.json({ detail }, { status });
    });
    await assert.rejects(importSong(file, freshSignal(), noProgress), /Transkun isn’t available on this server/);
    assert.equal(fetch.mock.calls.filter(call => call.arguments[1]?.method === "POST").length, 3);
    assert.equal(fetch.mock.callCount(), status === 503 ? 4 : 3);
    fetch.mock.restore();
  }
});

test("audio import does not accept a job using a different transcriber", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path.endsWith("/projects")) return json({ id: projectId });
    if (path.endsWith("/source-audio")) return json({ artifact_id: sourceId });
    assert.ok(path.endsWith("/jobs"));
    return json({ ...transcription, provider_key: "basic_pitch_v2", status: "queued" });
  });
  await assert.rejects(importSong(new File(["RIFFxxxxWAVE"], "Song.wav"), freshSignal(), noProgress), /did not confirm Transkun/);
  assert.equal(fetch.mock.callCount(), 3);
});

test("bar markers follow authored tempo and meter without moving note events", () => {
  const meter34 = [0, 0xff, 0x58, 4, 3, 2, 24, 8];
  const slower = [0x87, 0x40, 0xff, 0x51, 3, 0x0f, 0x42, 0x40];
  const changeTo34 = [0x87, 0x40, ...meter34.slice(1)];
  const result = parseMidiSong(midi([
    ...tempo120, ...commonTime, ...note,
    // note ends at tick 480. Elapse another quarter before the tempo change.
    ...[0x83, 0x60, ...slower.slice(2)], ...changeTo34,
    0x8b, 0x20, 0xff, 0x2f, 0, // first 3/4 bar then additional notes on track 2
  ], [
    0x9a, 0x54, 0x90, 62, 80, // attack at tick 3412, between grid positions
    0x83, 0x60, 0x80, 62, 0, ...endOfTrack,
  ]), "Changing meter", "bars");
  assert.deepEqual(result.barStarts, [0, 3, 6]);
  assert.equal(result.notes[0].end, 0.5);
  assert.equal(result.notes[1].start, 1 + (3412 - 960) / 480);
});

test("ambiguous meter change and missing initial tempo leave a seconds ruler", () => {
  const midMeasureChange = [0, 0xff, 0x58, 4, 3, 2, 24, 8];
  assert.equal(parseMidiSong(midi([
    ...tempo120, ...commonTime, ...note, ...midMeasureChange, ...endOfTrack,
  ]), "Pickup", "ambiguous").barStarts, undefined);
  assert.equal(parseMidiSong(midi([
    ...commonTime, ...note, ...endOfTrack,
  ]), "Untimed", "untimed").barStarts, undefined);
});
