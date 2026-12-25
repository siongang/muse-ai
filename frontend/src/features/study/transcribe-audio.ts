import { rememberStudySubmission, updateStudyReceipt } from "./study-library";
import { ApiClient } from "../../api-client/client";
import { ApiError, type SourceAudioUploadResponse } from "../../api-client/types";
import { MAX_STUDY_DURATION } from "./midi-song";
import { FailedTranscriptionError, reopenStudyRevision, submitInitialStudyRevision, type StudyRevision } from "./study-reopen";
import type { Song } from "@/session/song";

export { decodeNoteEvents } from "./study-reopen";

const api = new ApiClient("/api");
// Allow the worker's one-hour execution budget plus time for upload and queueing.
const TRANSCRIPTION_TIMEOUT = 75 * 60_000;
const YOUTUBE_DOWNLOAD_TIMEOUT = 180_000;

type RecordingInput = { file: File; audio: ArrayBuffer; title: string } | { videoId: string };
export type ImportTranscriptionEvents = {
  onDownloadingYouTube?: () => void;
  onSubmitting?: () => void;
  onRevision?: (revision: StudyRevision) => void;
};

export class UnconfirmedSubmissionError extends Error {
  constructor() {
    super("Your last recording may still be processing. Importing it again could start a second transcription.");
    this.name = "UnconfirmedSubmissionError";
  }
}

function uploadError(error: ApiError) {
  if (error.status === 413) return "The server rejected this recording as too large. Try a smaller file.";
  if (error.status === 408 || error.status === 504 ||
    /^(?:Audio conversion|Checking WebM audio) timed out\./i.test(error.message)) {
    return "Preparing the audio timed out. Try a shorter recording or export it as WAV.";
  }
  if (error.status === 422 && /^Recording exceeds the \d+-minute limit\.$/i.test(error.message)) {
    const minutes = Math.min(Number(error.message.match(/\d+/)?.[0]), MAX_STUDY_DURATION / 60);
    return `Choose a recording up to ${minutes} minutes long.`;
  }
  if (error.status === 422 && /^WebM uploads must contain only audio streams\.$/i.test(error.message)) {
    return "This WebM contains video. Export the audio by itself, then import it again.";
  }
  if (error.status === 400 || error.status === 415 || error.status === 422) {
    return "The server couldn’t read audio from this file. Export a playable WAV, MP3 or FLAC and try again.";
  }
}

function youtubeDownloadError(error: ApiError) {
  if (error.status === 503) return "YouTube import isn’t available on this server.";
  if (error.status === 413) return "The YouTube recording is too large. Try a shorter video.";
  if (error.status === 408 || error.status === 504) return "The YouTube download timed out. Try a shorter video or try again later.";
  if (error.status === 422 && /^Recording exceeds the \d+-minute limit\.$/i.test(error.message)) {
    return "Choose a YouTube video up to 30 minutes long.";
  }
  if ([400, 403, 404, 422, 502].includes(error.status)) {
    return "Couldn’t download audio from this YouTube video. Check that it’s public and available, or try another video.";
  }
  return "Couldn’t download the YouTube recording. Try again when the import service is available.";
}

export async function transcribeAudio(
  source: RecordingInput, signal: AbortSignal, progress: (message: string) => void,
  { onDownloadingYouTube, onSubmitting, onRevision }: ImportTranscriptionEvents = {},
): Promise<Song> {
  const deadline = AbortSignal.timeout(TRANSCRIPTION_TIMEOUT);
  const requestSignal = AbortSignal.any([signal, deadline]);
  const options = { signal: requestSignal };
  let stage: "project" | "source" | "submit" | "wait" = "project";
  const fromYouTube = "videoId" in source;
  let received: StudyRevision | undefined;
  try {
    const title = fromYouTube ? `YouTube · ${source.videoId}` : source.title;
    progress(fromYouTube ? "Preparing YouTube import…" : "Uploading recording…");
    const project = await api.post<{ id: string }>("/projects", { name: title.slice(0, 255) }, options);
    requestSignal.throwIfAborted();
    const projectPath = `/projects/${encodeURIComponent(project.id)}`;
    const artifactsPath = `${projectPath}/artifacts`;
    stage = "source";
    let upload: SourceAudioUploadResponse;
    if (fromYouTube) {
      onDownloadingYouTube?.();
      progress("Downloading YouTube audio…");
      upload = await api.post<SourceAudioUploadResponse>(`${artifactsPath}/youtube-audio`, {
        video_id: source.videoId,
      }, { ...options, timeout: YOUTUBE_DOWNLOAD_TIMEOUT });
    } else {
      upload = await api.uploadFile<SourceAudioUploadResponse>(
        `${artifactsPath}/source-audio`, source.file, undefined, { ...options, timeout: 120_000 },
      );
    }
    if (upload.duration && upload.duration > MAX_STUDY_DURATION) {
      throw new Error("Choose a recording up to 30 minutes long.");
    }
    requestSignal.throwIfAborted();
    stage = "submit";
    onSubmitting?.();
    // Once the POST starts, keep reading its receipt so stopping the local wait
    // cannot discard the IDs of a job the server has already accepted.
    const revision = await submitInitialStudyRevision(project.id, upload.artifact_id, deadline);
    received = revision;
    const videoTitle = fromYouTube && typeof upload.filename === "string"
      ? upload.filename.replace(/\.[^.]+$/, "").replaceAll("_", " ").trim() : "";
    rememberStudySubmission(revision, videoTitle || title);
    onRevision?.(revision);
    stage = "wait";
    requestSignal.throwIfAborted();
    const song = await reopenStudyRevision(revision, requestSignal, {
      onProgress: progress,
      onSource: fromYouTube ? original => updateStudyReceipt(revision, "processing", original.title) : undefined,
    });
    if (song.artifacts) updateStudyReceipt(song.artifacts, "ready");
    if (fromYouTube) return song;
    return { ...song, title: source.title, audio: source.audio };
  } catch (error) {
    if (received && error instanceof FailedTranscriptionError) updateStudyReceipt(received, "failed");
    if (stage !== "submit") signal.throwIfAborted();
    if (deadline.aborted && stage === "wait") {
      throw new Error("The transcription is taking longer than 75 minutes. Check the submitted recording again later.");
    }
    if (error instanceof Error && /\btranskun(?:_v2)?\b/i.test(error.message)
      && /\b(?:not registered|not configured|not available|unavailable)\b/i.test(error.message)) {
      throw new Error("Transkun isn’t available on this server. Check the Transkun worker setup or open a MIDI file.");
    }
    if (error instanceof ApiError) {
      const message = stage === "source" ? (fromYouTube ? youtubeDownloadError(error) : uploadError(error)) : undefined;
      if (message) throw new Error(message);
      if (stage === "submit" && (error.status === 0 || error.status === 408 || error.status >= 500)) {
        throw new UnconfirmedSubmissionError();
      }
      if (error.status === 408) throw new Error("The server took too long to respond. Try again when it is available.");
      if (error.status === 0 || error.status === 502 || error.status === 504) {
        throw new Error("The transcription service is unreachable. Check that the API and worker are running.");
      }
      throw new Error("Couldn’t upload or transcribe the recording. Try again or open a MIDI file.");
    }
    throw error;
  }
}
