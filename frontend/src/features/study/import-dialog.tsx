"use client";

import { useEffect, useRef, useState } from "react";
import { importSong } from "./import-song";
import { updateStudyReceipt } from "./study-library";
import type { Song } from "@/session/song";
import { Icon } from "@/design-system/icons";
import {
  FailedTranscriptionError, MissingStudyRevisionError, parseStudyRevision, recordingHref, reopenStudyRevision, studyRevisionHref, type StudyRevision,
} from "./study-reopen";
import { UnconfirmedSubmissionError } from "./transcribe-audio";
import styles from "./study.module.css";

const SUBMITTED_RECORDING_KEY = "musicai:study:submitted-recording";

function readSubmittedRecording(): StudyRevision | undefined {
  try {
    const stored = window.sessionStorage.getItem(SUBMITTED_RECORDING_KEY);
    if (!stored) return;
    const revision = parseStudyRevision(new URL(stored, window.location.origin));
    if (revision?.sourceId && !revision.noteEventsId && !revision.midiId && studyRevisionHref(revision) === stored) {
      return revision;
    }
    window.sessionStorage.removeItem(SUBMITTED_RECORDING_KEY);
  } catch {
    // A malformed receipt or disabled storage cannot prevent local imports.
  }
}

function storeSubmittedRecording(revision?: StudyRevision) {
  try {
    if (revision) window.sessionStorage.setItem(SUBMITTED_RECORDING_KEY, studyRevisionHref(revision));
    else window.sessionStorage.removeItem(SUBMITTED_RECORDING_KEY);
  } catch {
    // Recovery still works in memory while this page stays open.
  }
}

export function ImportDialog({ open, onClose, onSong }: {
  open: boolean;
  onClose: () => void;
  onSong: (song: Song, failure?: FailedTranscriptionError) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const importKey = useRef<string>("");
  const [songTitle, setSongTitle] = useState("");
  const [saved, setSaved] = useState("");
  const [transcribe, setTranscribe] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const request = useRef<{ controller: AbortController; submitting: boolean } | null>(null);
  const [lastSource, setLastSource] = useState<File | string | null>(null);
  const [downloadingYouTube, setDownloadingYouTube] = useState(false);
  const [submissionPending, setSubmissionPending] = useState(false);
  const [waitingForResult, setWaitingForResult] = useState(false);
  const [submitted, setSubmitted] = useState<StudyRevision>();
  const [submissionWarning, setSubmissionWarning] = useState("");
  const [recovered, setRecovered] = useState<{ song: Song; failure?: FailedTranscriptionError }>();
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [url, setUrl] = useState("");
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) element.showModal();
    if (!open && element?.open) element.close();
  }, [open]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSubmitted(readSubmittedRecording()), 0);
    return () => {
      clearTimeout(timer);
      request.current?.controller.abort();
    };
  }, []);

  function rememberSubmission(revision?: StudyRevision) {
    setSubmitted(revision);
    storeSubmittedRecording(revision);
  }

  function cancel() {
    request.current?.controller.abort();
    if (!request.current?.submitting) request.current = null;
    setProgress("");
    setDownloadingYouTube(false);
    setWaitingForResult(false);
  }

  function close() {
    cancel();
    setDragging(false);
    setError("");
    setNotice("");
    setUrl("");
    setTranscribe(false);
    setSongTitle("");
    setSaved("");
    setRecovered(undefined);
    setLastSource(null);
    onClose();
  }

  function openResult(song: Song, failure?: FailedTranscriptionError) {
    if (song.artifacts || failure) rememberSubmission();
    close();
    onSong(song, failure);
  }

  async function start(source: File | string | StudyRevision, retry = false) {
    if (request.current) return;

    const revision = typeof source === "string" || source instanceof File ? undefined : source;
    const controller = new AbortController();
    const attempt = { controller, submitting: false };
    request.current = attempt;
    const onProgress = (message: string) => {
      if (!controller.signal.aborted) setProgress(message);
    };
    setWaitingForResult(Boolean(revision));
    setProgress(revision ? "Checking submitted recording…" : "Opening song…");
    setError("");
    setNotice("");
    setRecovered(undefined);
    setSaved("");
    let confirmed = revision;
    try {
      if (typeof source === "string" || source instanceof File) {
        if (!retry) importKey.current = crypto.randomUUID();
        setLastSource(source);
        const song = await importSong(source, controller.signal, onProgress, {
          importKey: importKey.current, originalOnly: !transcribe, songTitle: songTitle.trim(),
          onSaved(projectId, sourceId) {
            if (!controller.signal.aborted) setSaved(recordingHref(projectId, sourceId));
          },
          onDownloadingYouTube() {
            setDownloadingYouTube(true);
          },
          onSubmitting() {
            setLastSource(null);
            setDownloadingYouTube(false);
            attempt.submitting = true;
            setSubmissionPending(true);
            onProgress("Submitting transcription…");
          },
          onRevision(saved) {
            confirmed = saved;
            attempt.submitting = false;
            setSubmissionPending(false);
            rememberSubmission(saved);
            setSubmissionWarning("");
            if (!controller.signal.aborted) setWaitingForResult(true);
          },
        });
        if (!controller.signal.aborted) openResult(song.kind === "midi" && songTitle.trim() ? { ...song, title: songTitle.trim() } : song);
      } else {
        setLastSource(null);
        const deadline = AbortSignal.timeout(75 * 60_000);
        const signal = AbortSignal.any([controller.signal, deadline]);
        const song = await reopenStudyRevision(source, signal, { onProgress }).catch(failure => {
          if (deadline.aborted) throw new Error("The transcription is still taking time. Check the submitted recording again later.");
          throw failure;
        });
        if (song.artifacts) updateStudyReceipt(song.artifacts, "ready");
        if (!controller.signal.aborted) setRecovered({ song });
      }
    } catch (failure) {
      if (failure instanceof UnconfirmedSubmissionError) {
        setNotice("");
        setSubmissionWarning(failure.message);
        return;
      }
      if (attempt.submitting && controller.signal.aborted) {
        setNotice("");
        setSubmissionWarning(failure instanceof Error ? failure.message : "Couldn’t confirm the latest submission.");
        return;
      }
      if (controller.signal.aborted) return;
      if (confirmed && failure instanceof MissingStudyRevisionError) updateStudyReceipt(confirmed, "unavailable");
      if (failure instanceof FailedTranscriptionError) {
        updateStudyReceipt(failure.revision, "failed");
        setRecovered({ song: failure.recording, failure });
        setError("Transcription failed. You can still play the original recording.");
      } else {
        setError(failure instanceof Error ? failure.message : "Couldn’t open this song.");
      }
    } finally {
      if (request.current === attempt) {
        request.current = null;
        setProgress("");
        setDownloadingYouTube(false);
        setSubmissionPending(false);
        setWaitingForResult(false);
      }
    }
  }

  const busy = Boolean(progress) || submissionPending;
  const stoppingWait = downloadingYouTube || submissionPending || waitingForResult;

  return (
    <dialog
      className={styles.dialog}
      ref={dialog}
      aria-labelledby="study-import-title"
      onCancel={(event) => { event.preventDefault(); close(); }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
    >
      <header className={styles.dialogHeader}>
        <h2 id="study-import-title">Import song</h2>
        <button type="button" onClick={close} aria-label="Close import" className={styles.iconButton}>
          <Icon name="close" />
        </button>
      </header>
      <p className={styles.dialogIntro}>Save a recording to Songs or open a MIDI file locally.</p>
      <div className={styles.urlForm}>
        <label htmlFor="song-title">Song name (optional)</label>
        <div><input id="song-title" placeholder="Use the file or video title" maxLength={255}
          disabled={busy} value={songTitle} onChange={event => setSongTitle(event.currentTarget.value)} /></div>
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".mid,.midi,.wav,.mp3,.flac,.m4a,.ogg,.wma,.aac,.aiff,.webm"
        onChange={(event) => {
          const source = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (source) void start(source);
        }}
      />
      <button
        type="button"
        className={styles.dropZone}
        data-dragging={dragging}
        disabled={busy}
        onClick={() => picker.current?.click()}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files[0];
          if (file) void start(file);
        }}
      >
        <span className={styles.dropIcon}><Icon name="import" size={24} /></span>
        <strong>Choose a file</strong>
        <span>or drop it here</span>
      </button>
      <form
        className={styles.urlForm}
        onSubmit={(event) => { event.preventDefault(); if (url.trim()) void start(url.trim()); }}
      >
        <label htmlFor="study-source-url">YouTube or direct file link</label>
        <div>
          <input id="study-source-url" type="url" placeholder="https://…" value={url} onChange={(event) => setUrl(event.currentTarget.value)} disabled={busy} required />
          <button type="submit" className={styles.solidButton} aria-label="Import from link" disabled={!url.trim() || busy}><Icon name="link" /> Open</button>
        </div>
      </form>
      <label className={styles.transcribeOption}>
        <input type="checkbox" checked={transcribe} disabled={busy}
          onChange={event => setTranscribe(event.currentTarget.checked)} />
        Transcribe solo piano during import
      </label>
      <p className={styles.importHint}>MIDI up to 4 MB is read in your browser. The server processes audio up to 50 MB. Files can be up to 30 minutes long. Only import YouTube audio you have permission to download.</p>
      {(progress || error || notice) && (
        <div className={styles.importFeedback}>
          <p role={error ? "alert" : "status"}>{progress || error || notice}</p>
          {progress ? (
            <button type="button" className={styles.outlineButton} onClick={() => {
              cancel();
              if (stoppingWait) setLastSource(null);
              setNotice(submissionPending ? "Stopped waiting. The server hasn’t confirmed the submission yet."
                : waitingForResult ? "Stopped waiting. Transcription can continue in the background."
                : downloadingYouTube ? "Stopped waiting for the YouTube download." : "Stopped waiting. Check Songs before importing again.");
            }}>{stoppingWait ? "Stop waiting" : "Cancel import"}</button>
          ) : lastSource && !busy ? (
            <button type="button" className={styles.outlineButton} onClick={() => { if (lastSource) void start(lastSource, true); }}>Retry</button>
          ) : null}
        </div>
      )}
      {saved && !busy && !recovered && (error || submissionWarning) && (
        <div className={styles.importFeedback}>
          <p>The original is saved in Songs.</p>
          <a className={styles.outlineButton} href={saved}>Open original</a>
        </div>
      )}
      {submissionWarning && (
        <div className={styles.importFeedback}>
          <p role="alert">{submissionWarning}</p>
        </div>
      )}
      {recovered ? (
        <div className={styles.importFeedback}>
          {!recovered.failure && <p role="status">Your recording is ready.</p>}
          <button type="button" className={styles.outlineButton} onClick={() => openResult(recovered.song, recovered.failure)}>Open recording</button>
        </div>
      ) : submitted && !busy ? (
        <div className={styles.importFeedback}>
          <p>Your {submissionWarning ? "previous" : "last"} recording is available in this tab.</p>
          <button type="button" className={styles.outlineButton} onClick={() => void start(submitted)}>Check transcription</button>
        </div>
      ) : null}
    </dialog>
  );
}
