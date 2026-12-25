import { ApiClient, type ProjectDTO, type SourceAudioUploadResponse } from "@/api-client";
import { sourceAudioToObject, createProjectTree } from "@/adapters/musical-object";
import type { MusicalObject } from "@/types";
import { importSong } from "../study/import-song";
import { rememberStudySubmission } from "../study/study-library";
import { recordingHref, studyRevisionHref, submitInitialStudyRevision } from "../study/study-reopen";
import { localMidiHref } from "../study/local-midi";

const api = new ApiClient("/api");

export type ProjectDraft = {
  title: string;
  transcribe: boolean;
  source: File[] | string | null;
};

export type SaveAttempt = (signal: AbortSignal, progress: (message: string) => void) => Promise<string>;

/** A retry resumes the same receipt and never replays an acknowledged file. */
export function createSaveAttempt({ title, source, transcribe }: ProjectDraft): SaveAttempt {
  const key = crypto.randomUUID();
  const trackKeys = Array.isArray(source) ? source.map(() => crypto.randomUUID()) : [];
  const objects: MusicalObject[] = [];
  let projectId: string | undefined;
  let original: string | undefined;

  return async (signal, progress) => {
    if (!source) {
      const project = await api.post<ProjectDTO>("/projects", { name: title }, { signal, headers: { "Idempotency-Key": key } });
      return `/project/${project.id}`;
    }
    if (Array.isArray(source) && source.length > 1) {
      while (objects.length < source.length) {
        const file = source[objects.length];
        progress(`Saving ${objects.length + 1} of ${source.length} · ${file.name}`);
        const endpoint = projectId ? `/projects/${projectId}/artifacts/source-audio`
          : `/recordings/source-audio?title=${encodeURIComponent(title)}`;
        const result = await api.uploadFile<SourceAudioUploadResponse>(endpoint, file, undefined, {
          signal, timeout: 120_000, headers: { "Idempotency-Key": trackKeys[objects.length] },
        });
        projectId = result.project_id;
        objects.push(sourceAudioToObject({
          artifactId: result.artifact_id, filename: result.filename, duration: result.duration ?? undefined,
          sampleRate: result.sample_rate ?? undefined, channels: result.channels ?? undefined, format: result.format ?? undefined,
        }));
      }
      progress("Saving project…");
      await api.put(`/projects/${projectId}/tree`, createProjectTree(objects), { signal });
      return `/project/${projectId}`;
    }
    if (original) return original;
    const song = await importSong(typeof source === "string" ? source : source[0], signal, progress, {
      importKey: key, songTitle: title, originalOnly: true,
      onSaved: (project, artifact) => { original = recordingHref(project, artifact); },
    });
    if (song.kind === "midi") return localMidiHref({ ...song, title });
    if (!song.recording) throw new Error("The server returned an incomplete recording.");
    const { projectId: id, sourceId } = song.recording;
    if (!transcribe) return recordingHref(id, sourceId);

    // Navigate on the job receipt. Practice/Study own polling and failed-job recovery.
    progress("Recording saved. Submitting transcription…");
    try {
      const revision = await submitInitialStudyRevision(id, sourceId, signal);
      rememberStudySubmission(revision, title);
      return studyRevisionHref(revision);
    } catch {
      throw new Error("The recording was saved. Transcription couldn’t be confirmed. Retry to open the original.");
    }
  };
}
