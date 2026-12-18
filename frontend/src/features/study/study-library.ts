import { parseStudyRevision, studyRevisionHref, type StudyRevision } from "./study-reopen";

export const studyLibraryKey = "musicai:study:recent-revisions:v1";
export const studyLibraryLimit = 20;

type ReceiptStatus = "processing" | "ready" | "failed" | "unavailable";

export type StudyReceipt = {
  href: string;
  title: string;
  status: ReceiptStatus;
  submittedAt: number;
};

function keyFor(revision: StudyRevision) {
  return `${revision.projectId.toLowerCase()}/${revision.sourceId?.toLowerCase()}/${revision.jobId.toLowerCase()}`;
}

function readReceipt(value: unknown) {
  if (!value || typeof value !== "object") return;
  const { href, title, status, submittedAt } = value as Partial<StudyReceipt>;
  if (typeof href !== "string" || href.length > 350 || typeof title !== "string" ||
    !title.trim() || title.length > 255 || typeof submittedAt !== "number" ||
    !Number.isFinite(submittedAt) || submittedAt < 0 || submittedAt > 8.64e15 ||
    (status !== "processing" && status !== "ready" && status !== "failed" &&
     status !== "unavailable")) return;
  try {
    const revision = parseStudyRevision(new URL(href, window.location.origin));
    if (!revision?.sourceId || studyRevisionHref(revision) !== href ||
      Boolean(revision.midiId) !== Boolean(revision.noteEventsId) ||
      (status === "ready" && !revision.midiId)) return;
    return { receipt: { href, title, status, submittedAt }, key: keyFor(revision) };
  } catch {
    return;
  }
}

function readEntries() {
  try {
    const raw = window.localStorage.getItem(studyLibraryKey);
    if (!raw || raw.length > 30_000) return [];
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    return entries.slice(0, studyLibraryLimit).map(readReceipt).filter(entry => entry !== undefined);
  } catch {
    return [];
  }
}

export function readStudyLibrary(): StudyReceipt[] {
  return readEntries().map(entry => entry.receipt);
}

function save(receipt: StudyReceipt, key: string, entries = readEntries()) {
  try {
    const latest = entries.filter(entry => entry.key !== key).map(entry => entry.receipt);
    window.localStorage.setItem(studyLibraryKey, JSON.stringify([receipt, ...latest].slice(0, studyLibraryLimit)));
  } catch {
    // Private or full browser storage must not interfere with Study.
  }
}

export function rememberStudySubmission(revision: StudyRevision, title: string) {
  if (!revision.sourceId) return;
  const entries = readEntries();
  const key = keyFor(revision);
  if (entries.some(entry => entry.key === key)) return;
  save({
    href: studyRevisionHref(revision),
    title: title.slice(0, 255).trim() || "Piano recording",
    status: "processing",
    submittedAt: Date.now(),
  }, key, entries);
}

/** A shared link never adds an entry to this browser's history. */
export function updateStudyReceipt(revision: StudyRevision, status: ReceiptStatus, title?: string) {
  const key = keyFor(revision);
  const entries = readEntries();
  const existing = entries.find(entry => entry.key === key)?.receipt;
  if (!existing || (status === "ready" && (!revision.midiId || !revision.noteEventsId))) return;
  const href = status === "ready" ? studyRevisionHref(revision) : existing.href;
  save({ ...existing, href, status, title: title?.slice(0, 255).trim() || existing.title }, key, entries);
}

export function rememberStudyRetry(previous: StudyRevision, next: StudyRevision) {
  const title = readEntries().find(entry => entry.key === keyFor(previous))?.receipt.title;
  if (title) rememberStudySubmission(next, title);
}
