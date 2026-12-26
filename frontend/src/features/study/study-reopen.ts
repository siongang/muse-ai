import { ApiClient } from "../../api-client/client";
import { ApiError } from "../../api-client/types";
import { DEFAULT_POLL_INTERVAL } from "../../api-client/config";
import { MAX_STUDY_DURATION, MAX_STUDY_NOTES } from "./midi-song";
import { applyPedal, type Pedal, type Song } from "@/session/song";

const INVALID_NOTES = "The transcription returned invalid note data.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isMidiValue(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 127;
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function decodeNoteEvents(data: unknown) {
  if (!isRecord(data) || data.schema_version !== 1 || !Array.isArray(data.notes) || !Array.isArray(data.sustain)
    || !isTime(data.duration_seconds)
    || (data.note_end_semantics !== "key_release" && data.note_end_semantics !== "pedal_extended"
      && data.note_end_semantics !== "unknown")) {
    throw new Error("The transcription uses an unsupported note format.");
  }
  const duration = data.duration_seconds;
  if (duration > MAX_STUDY_DURATION) throw new Error("Choose a recording up to 30 minutes long.");
  if (data.notes.length > MAX_STUDY_NOTES || data.sustain.length > MAX_STUDY_NOTES) {
    throw new Error("This recording contains too many note or pedal events to study.");
  }
  const ids = new Set<string>();
  const notes = data.notes.map(note => {
    if (!isRecord(note) || typeof note.id !== "string" || !note.id || ids.has(note.id)
      || !isMidiValue(note.pitch) || !isMidiValue(note.velocity) || !isTime(note.start_time)
      || !isTime(note.end_time) || note.end_time <= note.start_time || note.end_time > duration) {
      throw new Error(INVALID_NOTES);
    }
    ids.add(note.id);
    return { id: note.id, pitch: note.pitch, start: note.start_time, end: note.end_time, velocity: note.velocity };
  });
  const pedal: Pedal[] = data.sustain.map(event => {
    if (!isRecord(event) || !isTime(event.time) || event.time > duration || !isMidiValue(event.value)) {
      throw new Error(INVALID_NOTES);
    }
    return { time: event.time, value: event.value };
  });
  return {
    duration,
    notes: applyPedal(notes, data.note_end_semantics === "key_release" ? pedal : [], duration),
  };
}

function waitForNextPoll(signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, DEFAULT_POLL_INTERVAL);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

const api = new ApiClient("/api");
const fields = ["projectId", "jobId", "sourceId", "noteEventsId", "midiId"] as const;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?![\s\S])/i;
const invalidLink = "This recording link is invalid.";
const capability = "midi_transcription";
const provider = "transkun_v2";
const INITIAL_JOB_LOOKUP_LIMIT = 50;
const INITIAL_JOB_LOOKUP_TIMEOUT = 5000;

export type StudyRevision = {
  projectId: string;
  jobId: string;
  sourceId?: string;
  noteEventsId?: string;
  midiId?: string;
};

export class FailedTranscriptionError extends Error {
  constructor(readonly recording: Song, readonly revision: StudyRevision) {
    super("The transcription failed. Retry to transcribe the same recording again.");
    this.name = "FailedTranscriptionError";
  }
}

export class MissingStudyRevisionError extends Error {
  constructor() {
    super("The selected recording or transcription is unavailable.");
  }
}

type Job = {
  job_id: string;
  project_id: string;
  capability: string;
  provider_key?: string;
  status: "queued" | "running" | "succeeded" | "failed";
  input?: { input_artifact_id?: string };
  output?: { artifact_ids?: string[] } | null;
};

type Artifact = {
  id: string;
  project_id: string;
  type: string;
  parent_artifact_id: string | null;
  producing_job_id: string | null;
  metadata?: { duration_seconds?: number; extra?: { filename?: unknown; youtube_title?: unknown; recording_title?: unknown } };
};

function assertRevision(revision: StudyRevision) {
  if (!uuid.test(revision.projectId) || !uuid.test(revision.jobId) ||
    fields.some(field => revision[field] !== undefined && !uuid.test(revision[field]!))) {
    throw new Error(invalidLink);
  }
}

export function parseStudyRevision(url: URL, expectedOrigin = globalThis.location?.origin): StudyRevision | null {
  if ((url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username || url.password || (expectedOrigin && url.origin !== expectedOrigin)) {
    throw new Error(invalidLink);
  }
  const legacy = /^\/piano\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname);
  const study = /^\/(?:study|workspace)\/?$/.test(url.pathname);
  if (!legacy && !study) {
    if (url.pathname.startsWith("/piano/")) throw new Error(invalidLink);
    return null;
  }
  const query = url.searchParams;
  if (!legacy && !fields.some(field => query.has(field))) return null;
  if (fields.some(field => query.getAll(field).length > (legacy ? 0 : 1))) throw new Error(invalidLink);
  const revision = {
    projectId: legacy?.[1] ?? query.get("projectId") ?? "",
    jobId: legacy?.[2] ?? query.get("jobId") ?? "",
    sourceId: query.get("sourceId") ?? undefined,
    noteEventsId: query.get("noteEventsId") ?? undefined,
    midiId: query.get("midiId") ?? undefined,
  };
  assertRevision(revision);
  return {
    projectId: revision.projectId.toLowerCase(),
    jobId: revision.jobId.toLowerCase(),
    sourceId: revision.sourceId?.toLowerCase(),
    noteEventsId: revision.noteEventsId?.toLowerCase(),
    midiId: revision.midiId?.toLowerCase(),
  };
}

export function studyRevisionHref(revision: StudyRevision): string {
  assertRevision(revision);
  const query = new URLSearchParams();
  for (const field of fields) {
    const id = revision[field];
    if (id) query.set(field, id.toLowerCase());
  }
  return `/study?${query}`;
}

const projectPath = (projectId: string) => `/projects/${projectId}`;
const artifactPath = (projectId: string, artifactId: string) =>
  `${projectPath(projectId)}/artifacts/${artifactId}`;
const downloadPath = (projectId: string, artifactId: string) =>
  `${artifactPath(projectId, artifactId)}/download`;

function verifyJob(job: Job, revision: StudyRevision): string {
  const sourceId = job.input?.input_artifact_id;
  if (job.job_id !== revision.jobId || job.project_id !== revision.projectId ||
    job.capability !== capability || !sourceId || !uuid.test(sourceId) ||
    (revision.sourceId && revision.sourceId !== sourceId)) {
    throw new Error("This transcription does not belong to the selected recording.");
  }
  return sourceId;
}

async function readStudyData<T>(path: string, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  try {
    const data = await api.get<T>(path, { signal, headers: { "Cache-Control": "no-cache" } });
    signal.throwIfAborted();
    return data;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ApiError && error.status === 404) {
      throw new MissingStudyRevisionError();
    }
    throw new Error("Couldn’t load the recording or transcription. Try reopening it.");
  }
}

async function loadJob(revision: StudyRevision, signal: AbortSignal) {
  return readStudyData<Job>(`${projectPath(revision.projectId)}/jobs/${revision.jobId}`, signal);
}

export function recordingHref(projectId: string, sourceId: string) {
  if (!uuid.test(projectId) || !uuid.test(sourceId)) throw new Error(invalidLink);
  return `/workspace?recording=${projectId}&original=${sourceId}`;
}

export async function loadSource(projectId: string, sourceId: string, signal: AbortSignal): Promise<Song> {
  if (!uuid.test(projectId) || !uuid.test(sourceId)) throw new Error(invalidLink);
  const artifact = await readStudyData<Artifact>(artifactPath(projectId, sourceId), signal);
  if (artifact.id !== sourceId || artifact.project_id !== projectId || artifact.type !== "audio_file" ||
    artifact.parent_artifact_id != null || artifact.producing_job_id != null) {
    throw new Error("The selected source is not an original piano recording.");
  }
  const duration = artifact.metadata?.duration_seconds;
  if (!isTime(duration) || duration === 0 || duration > MAX_STUDY_DURATION) {
    throw new Error("This recording has an unsupported duration.");
  }
  const { filename, youtube_title: youtubeTitle, recording_title: title } = artifact.metadata?.extra ?? {};
  const filenameTitle = typeof filename === "string" && !/[/\\]/.test(filename)
    ? filename.replace(/\.[^.]+$/, "").trim() : "";
  return {
    id: sourceId,
    kind: "audio",
    recording: { projectId, sourceId },
    title: (typeof title === "string" && title.trim()) || (typeof youtubeTitle === "string" && youtubeTitle.trim()) || filenameTitle || "Piano recording",
    duration,
    notes: [],
    audioUrl: `/api${downloadPath(projectId, sourceId)}`,
  };
}

export async function submitStudyRevision(projectId: string, sourceId: string, signal: AbortSignal) {
  if (!uuid.test(projectId) || !uuid.test(sourceId)) throw new Error(invalidLink);
  const job = await api.post<Job>(`${projectPath(projectId)}/jobs`, {
    capability,
    input: { input_artifact_id: sourceId },
    params: { provider_key: provider },
  }, { signal });
  signal.throwIfAborted();
  const revision = { projectId, sourceId, jobId: job.job_id };
  assertRevision(revision);
  verifyJob(job, revision);
  if (job.provider_key !== provider) {
    throw new Error("The server did not confirm Transkun for this import. Check the Transkun worker setup or open a MIDI file.");
  }
  return revision;
}

/** Recover a lost submission receipt only for a newly created import project. */
export async function submitInitialStudyRevision(
  projectId: string, sourceId: string, signal: AbortSignal,
): Promise<StudyRevision> {
  signal.throwIfAborted();
  try {
    return await submitStudyRevision(projectId, sourceId, signal);
  } catch (error) {
    if (signal.aborted || !(error instanceof ApiError) ||
      (error.status !== 0 && error.status !== 408 && (error.status < 500 || error.status >= 600))) {
      throw error;
    }

    try {
      const lookupSignal = AbortSignal.any([signal, AbortSignal.timeout(INITIAL_JOB_LOOKUP_TIMEOUT)]);
      const jobs = await api.get<unknown>(`${projectPath(projectId)}/jobs?limit=${INITIAL_JOB_LOOKUP_LIMIT}`, {
        signal: lookupSignal, headers: { "Cache-Control": "no-cache" },
      });
      lookupSignal.throwIfAborted();
      // A full page could hide another match. A new project normally has just one job.
      if (Array.isArray(jobs) && jobs.length < INITIAL_JOB_LOOKUP_LIMIT) {
        const matches = jobs.filter(job => isRecord(job) && job.project_id === projectId &&
          job.capability === capability && job.provider_key === provider &&
          isRecord(job.input) && job.input.input_artifact_id === sourceId);
        if (matches.length === 1 && typeof matches[0].job_id === "string") {
          const revision = { projectId, sourceId, jobId: matches[0].job_id };
          assertRevision(revision);
          return revision;
        }
      }
    } catch {
      // A failed receipt lookup must leave the original submission error intact.
    }
    throw error;
  }
}

export async function retryStudyRevision(revision: StudyRevision, signal: AbortSignal): Promise<StudyRevision> {
  assertRevision(revision);
  const job = await loadJob(revision, signal);
  const sourceId = verifyJob(job, revision);
  if (job.status !== "failed") throw new Error("Only a failed transcription can be retried here.");
  await loadSource(revision.projectId, sourceId, signal);
  try {
    return await submitStudyRevision(revision.projectId, sourceId, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ApiError) throw new Error("Couldn’t retry the transcription. Check that Transkun is available.");
    throw error;
  }
}

export async function reopenStudyRevision(
  revision: StudyRevision, signal: AbortSignal,
  { onSource, onProgress }: { onSource?: (song: Song) => void; onProgress?: (message: string, pending: boolean) => void } = {},
): Promise<Song> {
  assertRevision(revision);
  const { projectId, jobId } = revision;
  let job = await loadJob(revision, signal);
  const sourceId = verifyJob(job, revision);
  const source = await loadSource(projectId, sourceId, signal);
  onSource?.(source);
  let previousStatus: Job["status"] | undefined;
  while (job.status === "queued" || job.status === "running") {
    if (job.status !== previousStatus) {
      onProgress?.(job.status === "queued" ? "Waiting for transcription…" : "Transcribing piano…", true);
      previousStatus = job.status;
    }
    await waitForNextPoll(signal);
    job = await loadJob(revision, signal);
    verifyJob(job, { ...revision, sourceId });
  }
  if (job.status === "failed") {
    throw new FailedTranscriptionError(source, { projectId, sourceId, jobId });
  }
  const outputIds = job.output?.artifact_ids;
  if (job.status !== "succeeded" || !Array.isArray(outputIds) ||
    outputIds.some(id => typeof id !== "string" || !uuid.test(id))) {
    throw new Error("The transcription service returned an incomplete result.");
  }

  onProgress?.("Loading piano notes…", false);
  const artifacts = await Promise.all([...new Set(outputIds)].map(async id => {
    const artifact = await readStudyData<Artifact>(artifactPath(projectId, id), signal);
    if (artifact.id !== id || artifact.project_id !== projectId ||
      artifact.parent_artifact_id !== sourceId || artifact.producing_job_id !== jobId) {
      throw new Error("The transcription result contains an artifact from a different recording or job.");
    }
    return artifact;
  }));
  const notes = artifacts.filter(item => item.type === "note_events" && (!revision.noteEventsId || item.id === revision.noteEventsId));
  const midi = artifacts.filter(item => item.type === "midi_file" && (!revision.midiId || item.id === revision.midiId));
  if (notes.length !== 1 || midi.length !== 1) throw new Error("The selected transcription result is missing its piano notes or MIDI file.");
  const noteEventsId = notes[0].id;
  const midiId = midi[0].id;
  const data = await readStudyData<unknown>(downloadPath(projectId, noteEventsId), signal);
  return {
    ...source,
    ...decodeNoteEvents(data),
    midiUrl: `/api${downloadPath(projectId, midiId)}`,
    artifacts: { projectId, sourceId, jobId, noteEventsId, midiId },
  };
}
