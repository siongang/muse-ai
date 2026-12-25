import { useEffect, useState } from "react";
import { ApiClient } from "../../api-client/client";
import { DEFAULT_POLL_INTERVAL } from "../../api-client/config";
import { ApiError } from "../../api-client/types";
import type { Song } from "@/session/song";

export type DuetMeasure = { number: number; start: number; end: number; meter: string };
type Revision = NonNullable<Song["artifacts"]>;
type TimingJob = {
  project_id: string;
  job_id: string;
  capability: string;
  provider_key: string;
  input: { input_artifact_id: string };
  status: string;
  output?: { artifact_ids: string[] };
};
type BarArtifact = {
  id: string;
  project_id: string;
  type: string;
  parent_artifact_id: string;
  producing_job_id: string;
  metadata: { model_provider_key: string };
};

const api = new ApiClient("/api");
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

// An unbounded first or last measure is absent. Preserve gaps and original
// numbers rather than extending the previous bar through an unsupported span.
export function decodeDuetBars(payload: unknown, duration: number): DuetMeasure[] | undefined {
  if (!payload || typeof payload !== "object" || !("schema_version" in payload) || payload.schema_version !== 1 ||
    !("measures" in payload) || !Array.isArray(payload.measures) ||
    !payload.measures.length || payload.measures.length > 4096) return;
  const result: DuetMeasure[] = [];
  for (const measure of payload.measures) {
    if (!measure || typeof measure !== "object") return;
    const { number, start, end, meter } = measure;
    const previous = result.at(-1);
    if (!Number.isSafeInteger(number) || number <= (previous?.number ?? -1) ||
      !Number.isFinite(start) || !Number.isFinite(end) || start < (previous?.end ?? 0) ||
      end <= start || end > duration ||
      typeof meter !== "string" || !/^[1-9]\d*\/[1-9]\d*$/.test(meter)) return;
    result.push({ number, start, end, meter });
  }
  return result;
}

// Read only. The transcription worker enqueues timing after publishing MIDI,
// even when the browser closes. Opening a recording never schedules analysis.
export async function readDuetBars(
  { projectId, midiId }: Revision, duration: number, signal: AbortSignal,
): Promise<DuetMeasure[] | "pending" | "missing" | undefined> {
  if (!uuid.test(projectId) || !uuid.test(midiId)) return;
  const base = `/projects/${projectId}`;
  const options = { signal, headers: { "Cache-Control": "no-cache" } };
  const jobs = await api.get<TimingJob[]>(
    `${base}/jobs?job_type=bar_timing&limit=100&input_artifact_id=${midiId}`, options,
  );
  if (!Array.isArray(jobs)) return;
  const matches = jobs.filter(job => job?.project_id === projectId && job.capability === "bar_timing" &&
    job.provider_key === "duet" && job.input?.input_artifact_id === midiId && uuid.test(job.job_id));
  if (!matches.length) return "missing";
  const job = matches.find(candidate => candidate.status === "succeeded");
  if (!job) {
    if (matches.some(candidate => candidate.status === "running" || candidate.status === "queued")) return "pending";
    return;
  }
  const ids = job.output?.artifact_ids;
  if (!Array.isArray(ids) || ids.length !== 1 || typeof ids[0] !== "string" || !uuid.test(ids[0])) return;
  const path = `${base}/artifacts/${ids[0]}`;
  const artifact = await api.get<BarArtifact>(path, options);
  if (artifact?.id !== ids[0] || artifact.project_id !== projectId || artifact.type !== "bar_map" ||
    artifact.parent_artifact_id !== midiId || artifact.producing_job_id !== job.job_id ||
    artifact.metadata?.model_provider_key !== "duet") return;
  return decodeDuetBars(await api.get<unknown>(`${path}/download`, options), duration);
}

export function useDuetBars(song: Song): readonly DuetMeasure[] | undefined {
  const [result, setResult] = useState<{ revision: Revision; bars: DuetMeasure[] }>();
  useEffect(() => {
    const revision = song.artifacts;
    if (!revision || song.kind !== "audio" || !song.notes.length || song.barStarts?.length) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(75 * 60_000)]);
    let timer: ReturnType<typeof setTimeout>;
    let misses = 0;
    let failures = 0;
    async function refresh(selected: Revision) {
      try {
        if (signal.aborted) return;
        // Give each poll a short-lived signal so the request client's listeners
        // don't accumulate on the parent signal during a long inference.
        const bars = await readDuetBars(selected, song.duration, AbortSignal.any([signal]));
        if (signal.aborted) return;
        failures = 0;
        if (Array.isArray(bars)) setResult({ revision: selected, bars });
        // Allow for the short gap between MIDI publication and job creation.
        else if (bars === "pending" || (bars === "missing" && ++misses < 3)) {
          timer = setTimeout(() => void refresh(selected), DEFAULT_POLL_INTERVAL);
        }
      } catch (error) {
        // Retry only transient reads. Playback never depends on this request.
        if (signal.aborted || !(error instanceof ApiError) ||
          (error.status !== 0 && error.status !== 408 && error.status < 500) || ++failures > 3) return;
        timer = setTimeout(() => void refresh(selected), DEFAULT_POLL_INTERVAL * failures);
      }
    }
    void refresh(revision);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [song]);
  return result && result.revision === song.artifacts ? result.bars : undefined;
}
