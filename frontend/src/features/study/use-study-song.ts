import { rememberStudyRetry, updateStudyReceipt } from "./study-library";
import { useCallback, useEffect, useRef, useState } from "react";
import { exampleSong } from "@/session/example";
import type { Song } from "@/session/song";
import {
  FailedTranscriptionError, MissingStudyRevisionError, parseStudyRevision, reopenStudyRevision, retryStudyRevision,
  studyRevisionHref, type StudyRevision,
} from "./study-reopen";

type Notice = {
  message: string;
  action?: "Reload" | "Retry transcription" | "Open notes";
  result?: Song;
  failed?: boolean;
};

function selectRevision(revision?: StudyRevision) {
  const current = new URL(window.location.href);
  const next = new URL(revision ? studyRevisionHref(revision) : "/study", current.origin);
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
    selectRevision(failure?.revision ?? next.artifacts);
    if (failure) {
      setNotice({ message: failure.message, action: "Retry transcription", failed: true });
      return;
    }
    if (next.artifacts) updateStudyReceipt(next.artifacts, "ready");
    setNotice(next.kind === "audio" && !next.notes.length
      ? { message: "No piano notes detected. You can still play the recording." } : undefined);
  }, []);

  const restore = useCallback(async (retry = false) => {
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
      revision = parseStudyRevision(new URL(window.location.href));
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
      if (pending || retry) {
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
        message: submitting ? "Couldn’t confirm the retry. Check the project for a new transcription before trying again."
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
    setNotice(undefined);
    if (song.kind === "example") selectRevision();
  }

  return {
    song, openSong, notice, dismissNotice,
    actOnNotice: () => notice?.result ? openSong(notice.result) : void restore(notice?.action === "Retry transcription"),
  };
}
