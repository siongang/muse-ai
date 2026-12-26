import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { SegmentedControl } from "@/design-system/segmented-control";
import { Icon, MuseMark } from "@/design-system/icons";
import { IconButton } from "@/design-system/primitives";
import type { PanelSettings, WorkspaceView } from "./layout";
import styles from "./workspace-header.module.css";

type Options = {
  view: WorkspaceView;
  settings: PanelSettings;
  update: (change: Partial<PanelSettings>) => void;
  reset: () => void;
  hasNotes: boolean;
  hasVideo: boolean;
  attachVideo?: (file: File | null) => void;
};

function ViewOptions({ view, settings, update, reset, hasNotes, hasVideo, attachVideo }: Options) {
  const panelId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function option(key: Exclude<keyof PanelSettings, "staff">, label: string) {
    return <label>
      <input type="checkbox" checked={settings[key]} aria-keyshortcuts="Enter"
        onKeyDown={event => { if (event.key === "Enter") event.currentTarget.click(); }}
        onChange={() => update({ [key]: !settings[key] })}/>
      {label}
    </label>;
  }

  return (
    <div ref={menu} className={styles.disclosure}>
      <button className={styles.tool} ref={trigger} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        <Icon name="stage" size={16}/>View<Icon name="right" size={13}/>
      </button>
      {attachVideo && <input hidden type="file" accept="video/*" ref={picker} aria-label="Local performance video"
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) { attachVideo(file); update({ video: true }); }
          e.target.value = "";
        }}/>}
      <div id={panelId} hidden={!open} className={styles.menu} role="group" aria-label="View options">
        <strong>{view === "study" ? "Study" : "Practice"} panels</strong>
        {hasNotes && <label>Staff
          <select aria-label="Staff" value={settings.staff}
            onChange={e => update({ staff: e.currentTarget.value as PanelSettings["staff"] })}>
            {view === "practice" && <option value="chord">Chord</option>}
            <option value="passage">Passage</option><option value="off">Off</option>
          </select>
        </label>}
        {option("keys", "Keyboard")}
        {hasNotes && view === "study" && option("inspector", "Inspector")}
        {view === "practice" && hasVideo && option("video", "Video")}
        {hasNotes && <>
          <strong>Piano roll</strong>
          {option("names", "Note names")}
          {option("pedal", "Pedal tails")}
        </>}
        {view === "practice" && attachVideo && (
          hasVideo
            ? <button onClick={() => { attachVideo(null); close(); }}>Remove video</button>
            : <button onClick={() => { close(); picker.current?.click(); }}>Attach local video…</button>
        )}
        <button onClick={() => { reset(); close(); }}>Reset layout</button>
      </div>
    </div>
  );
}

export function WorkspaceHeader({ title, midiUrl, switchView, onImport, onTranscribe, canStudy, ...props }: Options & {
  title: string;
  canStudy: boolean;
  midiUrl?: string;
  switchView: (view: WorkspaceView) => void;
  onImport?: () => void;
  onTranscribe?: () => void;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        {onImport
          ? <Link href="/studio/projects" aria-label="Back to projects" title="Back to projects"><MuseMark/>Muse</Link>
          : <span><MuseMark/>Muse</span>}
        <SegmentedControl label="Workspace" value={props.view}
          options={[
            { value: "practice", label: "Practice" },
            { value: "study", label: "Study", disabled: !canStudy },
          ]}
          onChange={mode => switchView(mode === "study" ? "study" : "practice")}/>
      </div>
      <h1 className={styles.title} title={title}>{title}</h1>
      <div className={styles.tools}>
        {onTranscribe && <button type="button" className={styles.tool} onClick={onTranscribe}>
          <Icon name="keyboard" size={16}/>Transcribe piano
        </button>}
        {props.hasNotes && <IconButton className={styles.tool} label="Chords" icon="music" size={16}
          pressed={props.settings.chords} onClick={() => props.update({ chords: !props.settings.chords })}/>}
        <ViewOptions {...props}/>
        {midiUrl && <a href={midiUrl} download aria-label="Download MIDI" title="Download MIDI" className={styles.tool}>
          <Icon name="download" size={16}/>
        </a>}
        {onImport && <IconButton className={styles.import} icon="import" label="Import song" onClick={onImport} />}
      </div>
    </header>
  );
}
