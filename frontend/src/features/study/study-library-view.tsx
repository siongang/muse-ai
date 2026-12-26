"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { exampleSong } from "@/session/example";
import { readStudyLibrary, studyLibraryKey, studyLibraryLimit, type StudyReceipt } from "./study-library";
import { Icon, MuseMark } from "@/design-system/icons";
import study from "./study.module.css";
import styles from "./study-library.module.css";

const statusText = {
  processing: "Processing",
  ready: "Ready",
  failed: "Failed",
  unavailable: "Unavailable",
} as const;

const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });
const example = exampleSong();

export function StudyLibrary({ aside }: { aside: boolean }) {
  const [receipts, setReceipts] = useState<StudyReceipt[]>();
  useEffect(() => {
    const refresh = () => setReceipts(readStudyLibrary());
    const timer = window.setTimeout(refresh, 0);
    function onStorage(event: StorageEvent) {
      if (!event.key || event.key === studyLibraryKey) refresh();
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);

  const exampleSection = (
    <section aria-labelledby="playable-example" key="example">
      <h2 id="playable-example">Example</h2>
      <Link href="/study" className={styles.example}>
        <div><strong>{example.title}</strong><small>Playable MIDI example · {example.duration} sec</small></div>
        <span aria-hidden="true">→</span>
      </Link>
    </section>
  );

  const recentSection = (
    <section aria-labelledby="recent-recordings" key="recent">
      <h2 id="recent-recordings">Recent recordings</h2>
      {receipts === undefined ? (
        <p className={styles.empty} role="status">Reading this browser’s receipts…</p>
      ) : receipts.length === 0 ? (
        <p className={styles.empty}>No recordings yet. Import a solo piano recording to keep its Study result here.</p>
      ) : (
        <ul className={styles.rows}>
          {receipts.map(receipt => (
            <li key={receipt.href}>
              <Link className={styles.row} href={receipt.href} prefetch={false}>
                <div className={styles.identity}>
                  <strong>{receipt.title}</strong>
                  <small>Piano recording · {date.format(receipt.submittedAt)}</small>
                </div>
                <span className={styles.status} data-status={receipt.status}>{statusText[receipt.status]}</span>
                <span className={styles.arrow} aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.scope}>This browser keeps up to {studyLibraryLimit} recording links and their last known status. Study audio is stored on the server. MIDI opens in the current Study tab and can be imported again from its file.</p>
    </section>
  );

  return (
    <div className={`${study.workspace} ${styles.library}`}>
      <header className={styles.header}>
        <div className={styles.inner}>
          <Link className={`${study.brand} ${styles.brand}`} href="/"><MuseMark /><span>Muse</span></Link>
          <Link className={styles.back} href="/workspace">Workspace</Link>
        </div>
      </header>
      <main className={styles.inner}>
        <div className={styles.heading}>
          <h1>Your songs</h1>
          <Link href="/studio/projects">All projects</Link>
          <Link className={study.solidButton} href="/workspace?import=1">
            <Icon name="import" size={16} /> New song
          </Link>
        </div>
        <div className={aside ? styles.aside : styles.stacked}>
          {aside ? [exampleSection, recentSection] : [recentSection, exampleSection]}
        </div>
      </main>
    </div>
  );
}
