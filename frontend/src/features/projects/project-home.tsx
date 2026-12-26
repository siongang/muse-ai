"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiClient, type ProjectListItemDTO } from "@/api-client";
import { Icon } from "@/design-system/icons";
import { ActionButton, IconButton } from "@/design-system/primitives";
import { exampleSong } from "@/session/example";
import { recordingHref } from "../study/study-reopen";
import { createSaveAttempt } from "./create-project";
import { NewProjectDialog } from "./new-project-dialog";
import { ProjectColumns, ProjectHeader, ProjectSidebar, ProjectTools, type Section, type Creation } from "./project-controls";
import { ProjectCard, ProjectRow } from "./project-items";
import s from "./studio-home.module.css";

const api = new ApiClient("/api");
const example = exampleSong();
const starsKey = "muse:starred-projects:v1";
const pageSize = 50;

function duration(seconds?: number | null) {
  if (!seconds) return "—";
  const rounded = Math.max(1, Math.round(seconds));
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}

function readStars(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(starsKey) ?? "[]");
    if (Array.isArray(value)) return value.filter(id => typeof id === "string");
  } catch { /* Storage is optional on private browsers. */ }
  return [];
}

function Library({ open }: { open: (href: string) => void }) {
  const [projects, setProjects] = useState<ProjectListItemDTO[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("Last updated");
  const [stars, setStars] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    api.get<ProjectListItemDTO[]>(`/projects?limit=${pageSize + 1}&offset=${page * pageSize}`, {
      signal: controller.signal, headers: { "Cache-Control": "no-cache" },
    }).then(rows => {
      if (controller.signal.aborted) return;
      const batch = rows.slice(0, pageSize);
      setProjects(previous => {
        const seen = new Set(previous.map(row => row.id));
        return page ? [...previous, ...batch.filter(row => !seen.has(row.id))] : batch;
      });
      setStars(readStars());
      setMore(rows.length > pageSize);
      setState("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setState("error");
    });
    return () => controller.abort();
  }, [page, refresh]);

  function toggle(id: string) {
    const next = stars.includes(id) ? stars.filter(item => item !== id) : [...stars, id];
    setStars(next);
    try { localStorage.setItem(starsKey, JSON.stringify(next)); } catch { /* In-memory stars still work. */ }
  }

  const rows = projects.filter(p => [p.name, p.original?.filename].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  if (sort === "Name") rows.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "Oldest first") rows.reverse();

  return (
    <section className={s.library}>
      <div className={s.bar}>
        <h2>Your projects</h2>
        <ProjectTools query={query} setQuery={setQuery} sort={sort} setSort={setSort}/>
      </div>
      {rows.length > 0 && <div className={s.table}>
        <ProjectColumns/>
        {rows.map(({ id, original, name, updated_at: updated }) =>
          <ProjectRow key={id} name={name} cover={6 + parseInt(id.slice(0, 4), 16) % 6}
            artist={original?.filename || "Project editor"} duration={duration(original?.duration)}
            format={original ? "Audio" : "Project"}
            updated={new Date(updated).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
            compact={false} selected={false} starred={stars.includes(id)} onToggle={() => toggle(id)}
            onOpen={() => open(original ? recordingHref(id, original.artifact_id) : `/project/${id}`)}/>
        )}
      </div>}
      {state === "loading" ? <p role="status" className={s.message}>Loading projects…</p>
        : state === "error" ? <div role="alert" className={s.message}>Couldn’t load projects.
          <ActionButton onClick={() => { setState("loading"); setRefresh(n => n + 1); }}>Retry</ActionButton>
        </div> : <>
          {!rows.length && <div className={s.message}>{query ? "No matching projects" : "No projects yet"}</div>}
          {more && <div className={s.message}><ActionButton onClick={() => {
            setState("loading");
            setPage(n => n + 1);
          }}>Load more projects</ActionButton></div>}
        </>}
      <Link className={s.songs} href="/study/projects">Saved recordings and transcriptions <Icon name="right"/></Link>
    </section>
  );
}

export function ProjectHome() {
  const router = useRouter();
  const [section, setSection] = useState<Section>("Projects");
  const [creation, setCreation] = useState<Creation>();
  const [revision, setRevision] = useState(0);
  const started = useRef(false);
  const download = useRef<HTMLDialogElement>(null);
  const open = (href: string) => router.push(href);

  return (
    <div data-muse-theme="studio">
      <div className={s.shell} data-layout="A" data-palette="Blend">
        <ProjectSidebar section={section} navigate={setSection} onDownload={() => download.current?.showModal()}/>
        <main className={s.main} key={section}>
          <div className={s.content}>
            <ProjectHeader section={section} setCreation={setCreation}/>
            {section === "Notifications" ? <div className={s.empty}><Icon name="bell"/>No notifications yet</div> :
              <section className={s.demos}>
                {section === "Projects" && <div className={s.subhead}><h2>Demo projects</h2></div>}
                <div className={s.shelf}>
                  <ProjectCard name={example.title} subtitle="Jazz piano · MIDI" cover={0} onOpen={() => open("/workspace")}/>
                </div>
              </section>}
            {section === "Projects" && <Library key={revision} open={open}/>}
          </div>
        </main>
        <dialog className={s.dialog} ref={download} aria-label="Download for Mac">
          <IconButton className={s.close} label="Close" icon="close" onClick={() => download.current?.close()}/>
          <h2>Download for Mac</h2><p>The Mac app isn’t available yet.</p>
        </dialog>
      </div>
      {creation && <NewProjectDialog initial="B" compare={false} startWithFile={creation === "import"}
        createAttempt={draft => {
          started.current = true;
          return createSaveAttempt(draft);
        }} onOpen={open} onDismiss={() => {
          setCreation(undefined);
          if (started.current) setRevision(n => n + 1);
          started.current = false;
        }}/>}
    </div>
  );
}
