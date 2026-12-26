import { rememberStudySubmission, rememberStudyRetry, updateStudyReceipt } from "./study-library";
import { useCallback, useEffect, useRef, useState } from "react";
import { localMidiSong } from "./local-midi";
import { exampleSong } from "@/session/example";
import type { Song } from "@/session/song";
import {
  FailedTranscriptionError, MissingStudyRevisionError, parseStudyRevision, reopenStudyRevision, retryStudyRevision,
  loadSource, recordingHref, submitInitialStudyRevision, studyRevisionHref, type StudyRevision,
} from "./study-reopen";

type Notice = {
  message: string;
  action?: "Transcribe piano" | "Reload" | "Retry transcription" | "Open notes";
  result?: Song;
  dismissed?: boolean;
  failed?: boolean;
};

function selectRevision(revision?: StudyRevision, recording?: Song["recording"]) {
  const current = new URL(window.location.href);
  const next = new URL(revision ? studyRevisionHref(revision)
    : recording ? recordingHref(recording.projectId, recording.sourceId) : "/study", current.origin);
  if (current.pathname === "/workspace") next.pathname = "/workspace";
  for (const key of ["view", "keys"]) {
    const value = current.searchParams.get(key);
    if (value) next.searchParams.set(key, value);
  }
  window.history.replaceState(window.history.state, "", next);
}

/** Use an explicit job so a new transcription cannot replace the selected one. */
export function useStudySong() {
  const [song, setSong] = useState(exampleSong);
  const [notice, setNotice] = useState<Notice>();
  const request = useRef<AbortController | null>(null);

  const openSong = useCallback((next: Song, failure?: FailedTranscriptionError) => {
    request.current?.abort();
    setSong(next);
    selectRevision(failure?.revision ?? next.artifacts, next.recording);
    if (!failure && next.recording && !next.artifacts) {
      setNotice({ message: "Original recording", action: "Transcribe piano" });
      return;
    }
    if (failure) {
      setNotice({ message: failure.message, action: "Retry transcription", failed: true });
      return;
    }
    if (next.artifacts) updateStudyReceipt(next.artifacts, "ready");
    setNotice(next.kind === "audio" && !next.notes.length
      ? { message: "No piano notes detected. You can still play the recording." } : undefined);
  }, []);

  const restore = useCallback(async (retry = false, transcribe = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const deadline = AbortSignal.timeout(75 * 60_000);
    const signal = AbortSignal.any([controller.signal, deadline]);
    let source: Song | undefined;
    let pending = false;
    let submitting = retry;
    let revision: StudyRevision | null = null;
    function keepRecording(original: Song) {
      setSong(previous => previous.id === original.id ? previous : original);
    }
    try {
      const url = new URL(window.location.href);
      const token = url.searchParams.get("localMidi");
      if (token) {
        const local = localMidiSong(token);
        if (!local) throw new Error("This MIDI file was local to the previous tab. Import it again to continue.");
        setSong(local);
        setNotice({ message: "Local MIDI · Available in this tab only" });
        return;
      }
      revision = parseStudyRevision(url);
      if (!revision && (url.searchParams.has("recording") || url.searchParams.has("original"))) {
        const projectId = url.searchParams.get("recording") ?? "";
        const sourceId = url.searchParams.get("original") ?? "";
        setNotice({ message: transcribe ? "Submitting transcription…" : "Opening recording…" });
        source = await loadSource(projectId, sourceId, signal);
        signal.throwIfAborted();
        if (!transcribe) {
          keepRecording(source);
          setNotice({ message: "Original recording", action: "Transcribe piano" });
          return;
        }
        submitting = true;
        revision = await submitInitialStudyRevision(projectId, sourceId, signal);
        signal.throwIfAborted();
        rememberStudySubmission(revision, source.title);
        selectRevision(revision);
        submitting = false;
      }
      if (!revision) {
        setSong(exampleSong());
        setNotice(undefined);
        return;
      }
      setNotice({ message: retry ? "Retrying transcription…" : "Opening recording…" });
      if (retry) {
        const next = await retryStudyRevision(revision, signal);
        signal.throwIfAborted();
        rememberStudyRetry(revision, next);
        revision = next;
        selectRevision(revision);
        submitting = false;
      }
      const result = await reopenStudyRevision(revision, signal, {
        onSource: original => { source = original; },
        onProgress: (message, waiting) => {
          if (signal.aborted) return;
          if (revision && waiting) updateStudyReceipt(revision, "processing");
          if (source && !pending && waiting) {
            pending = true;
            keepRecording(source);
          }
          setNotice({ message });
        },
      });
      signal.throwIfAborted();
      if (pending || retry || transcribe) {
        // Even an immediately completed retry must leave the playing original alone.
        if (result.artifacts) updateStudyReceipt(result.artifacts, "ready");
        selectRevision(result.artifacts);
        setNotice(result.notes.length
          ? { message: "Transcription ready.", action: "Open notes", result }
          : { message: "No piano notes detected. You can still play the recording." });
      } else openSong(result);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (source) keepRecording(source);
      if (revision && error instanceof FailedTranscriptionError) updateStudyReceipt(revision, "failed");
      if (revision && error instanceof MissingStudyRevisionError) updateStudyReceipt(revision, "unavailable");
      setNotice({
        failed: true,
        message: submitting && transcribe ? "Couldn’t confirm transcription. The original is still saved in Projects."
          : submitting ? "Couldn’t confirm the retry. Check the project for a new transcription before trying again."
          : deadline.aborted ? "The recording took too long to open."
          : error instanceof Error ? error.message : "Couldn’t open the recording.",
        action: submitting ? undefined : error instanceof FailedTranscriptionError ? "Retry transcription" : "Reload",
      });
    }
  }, [openSong]);

  useEffect(() => {
    const onNavigate = () => { void restore(); };
    const timer = window.setTimeout(onNavigate, 0);
    window.addEventListener("popstate", onNavigate);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", onNavigate);
      request.current?.abort();
    };
  }, [restore]);

  function dismissNotice() {
    request.current?.abort();
    // Dismissing the banner must leave a completed transcription available in Study.
    setNotice(notice?.result ? { ...notice, dismissed: true } : undefined);
    if (song.kind === "example") selectRevision();
  }

  return {
    song, openSong, dismissNotice,
    notice: notice?.dismissed ? undefined : notice,
    readySong: notice?.result,
    actOnNotice: () => notice?.result ? openSong(notice.result) : void restore(notice?.action === "Retry transcription", notice?.action === "Transcribe piano"),
  };
}
