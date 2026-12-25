import { useEffect, useRef, useState } from "react";
import { Icon } from "@/design-system/icons";
import { SegmentedControl } from "@/design-system/segmented-control";
import { ActionButton, IconButton, ToggleButton } from "@/design-system/primitives";
import { parseYouTubeVideoId } from "../study/youtube-link";
import type { ProjectDraft, SaveAttempt } from "./create-project";
import { Cover } from "./project-covers";
import s from "./new-project-dialog.module.css";

const flows = ["A", "B", "C"] as const;
export type Flow = typeof flows[number];
const methods = [
  { id: "file", icon: "import", label: "Choose a file", hint: "Audio or MIDI from your device" },
  { id: "link", icon: "link", label: "Paste a link", hint: "YouTube or a direct file link" },
  { id: "sample", icon: "keyboard", label: "Try a sample", hint: "Explore a solo piano recording" },
  { id: "blank", icon: "plus", label: "Start empty", hint: "Add tracks later" },
] as const;
type Method = typeof methods[number]["id"];
const modes = { A: "Quick start", B: "Guided", C: "Side panel" };
const sample = "Evening session.wav";

function validLink(text: string) {
  try {
    const url = new URL(text.trim());
    parseYouTubeVideoId(text);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

function linkTitle(text: string) {
  if (!validLink(text)) return "";
  if (parseYouTubeVideoId(text)) return "YouTube recording";
  const file = new URL(text).pathname.split("/").pop();
  return file?.replace(/\.[^.]+$/, "") || "Linked recording";
}

/** Storybook omits the save adapter and keeps all comparison state local. */
export function NewProjectDialog({ initial, compare, startWithFile, onDismiss, createAttempt, onOpen }: {
  createAttempt?: (draft: ProjectDraft) => SaveAttempt;
  onOpen?: (href: string) => void;
  initial: Flow;
  compare: boolean;
  startWithFile: boolean;
  onDismiss: (flow: Flow) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [flow, setFlow] = useState(initial);
  const [method, setMethod] = useState<Method>("file");
  const [guided, setGuided] = useState(startWithFile);
  const [picked, setPicked] = useState<File[]>([]);
  const file = picked[0]?.name ?? "";
  const batch = method === "file" && picked.length > 1;
  const live = Boolean(createAttempt);
  const attempt = useRef<SaveAttempt | null>(null);
  const request = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState("");
  const [retry, setRetry] = useState(false);
  const [link, setLink] = useState("");
  const [edited, setEdited] = useState<string>();
  const [transcribe, setTranscribe] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [complete, setComplete] = useState(false);
  const filename = method === "sample" ? sample : method === "file" ? file : "";
  const source = method === "link" ? link.trim() : filename;
  const midi = /\.midi?($|[?#])/i.test(source);
  const blank = method === "blank";
  const ready = blank || (method === "link" ? validLink(link) : Boolean(filename));
  const title = edited ?? (method === "link" ? linkTitle(link) : filename.replace(/\.[^.]+$/, "")).slice(0, 255);
  const choosing = flow === "B" && !guided;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => { request.current?.abort(); element.close(); };
  }, []);

  // The button that advanced the dialog disappears when its step unmounts.
  useEffect(() => {
    heading.current?.focus();
  }, [choosing, complete, retry]);

  function choose(next: Method) {
    if (next !== method) {
      attempt.current = null;
      setRetry(false);
    }
    setMethod(next);
    setDrag(false);
    setError("");
    setGuided(true);
  }

  function pick(files: FileList | null) {
    setDrag(false);
    if (!files?.length) return;
    const selection = Array.from(files);
    if (selection.length > 1 && (!live || selection.some(item => /\.midi?$/i.test(item.name)))) {
      return setError("Choose one MIDI file or a group of audio tracks.");
    }
    for (const chosen of selection) {
      if (!/\.(mp3|wav|flac|m4a|aiff|ogg|aac|wma|webm|midi?)$/i.test(chosen.name)) {
        return setError("Choose an audio or MIDI file.");
      }
      const limit = /\.midi?$/i.test(chosen.name) ? 4 : 50;
      if (!chosen.size || chosen.size > limit * 1024 * 1024) return setError(`Choose a non-empty file up to ${limit} MB.`);
    }
    attempt.current = null;
    setRetry(false);
    setPicked(selection);
    choose("file");
  }

  const nameField = <label className={s.field}>Project name
    <input value={title} readOnly={retry} maxLength={255} onChange={e => setEdited(e.target.value)} placeholder="Untitled project"/>
  </label>;
  const upload = <button type="button" className={s.drop} data-drag={drag}
    onClick={() => picker.current?.click()} onDragOver={e => { e.preventDefault(); setDrag(true); }}
    onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); pick(e.dataTransfer.files); }}>
    <span><Icon name="import" size={24}/></span>
    <b>Drop audio or MIDI here</b><span>or <em>browse files</em></span>
    <small>Audio up to 50 MB · MIDI up to 4 MB</small>
    {live && <small>Select multiple audio files for a multitrack project.</small>}
  </button>;
  const linkField = <label className={s.link}>
    <Icon name="link"/><input aria-label="Recording link" aria-invalid={method === "link" && !!link.trim() && !ready} placeholder="Paste a YouTube or file link" type="url" value={method === "link" ? link : ""}
      onChange={e => { attempt.current = null; setRetry(false); setLink(e.target.value); choose("link"); }}/>
  </label>;
  const sourceCard = <div className={s.source}>
    <div>{method === "sample" ? <Cover index={0}/> : <Icon name={midi ? "keyboard" : "music"} size={23}/>}</div>
    <div><b>{filename}</b><span>{batch ? `${picked.length} audio tracks` : midi ? "MIDI · Local to this tab" : method === "sample" ? "Sample · Solo piano" : "Audio recording"}</span></div>
    <IconButton label="Remove file" icon="close" onClick={() => { setPicked([]); attempt.current = null; setRetry(false); choose("file"); setGuided(false); }}/>
  </div>;
  const showLink = method === "link" || (flow === "A" && !filename && !blank);
  const showDrop = !blank && !filename && (method === "file" || (flow === "A" && !link.trim()));
  const close = () => {
    request.current?.abort();
    dialog.current?.close();
  };
  async function submit() {
    if (choosing || !ready || request.current) return;
    if (!createAttempt || !onOpen) return setComplete(true);
    const controller = new AbortController();
    request.current = controller;
    setProgress("Creating project…");
    setError("");
    try {
      attempt.current ??= createAttempt({
        title: title.trim() || "Untitled project",
        source: blank ? null : method === "file" ? picked : link.trim(),
        transcribe: !batch && !blank && !midi && transcribe,
      });
      const href = await attempt.current(controller.signal, setProgress);
      if (!controller.signal.aborted) { setProgress("Opening project…"); onOpen(href); }
    } catch (failure) {
      if (controller.signal.aborted) return;
      request.current = null;
      setProgress("");
      setRetry(true);
      setError(failure instanceof Error ? failure.message : "Couldn’t create this project.");
    }
  }
  return <dialog className={s.overlay} ref={dialog} data-flow={flow} aria-labelledby="creation-title"
    onKeyDown={event => {
      if (event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        close();
      }
    }}
    onClose={event => { if (!event.currentTarget.open) onDismiss(flow); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}
    onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
    {compare && <div className={s.compare} role="group" aria-label="Compare new project flows">
      {flows.map(item => <ToggleButton key={item} pressed={item === flow}
        onPressedChange={() => { setFlow(item); setGuided(ready); setDrag(false); setComplete(false); setError(""); }}>
        {item} <span>{modes[item]}</span></ToggleButton>)}
    </div>}
    <form className={s.surface} onSubmit={e => { e.preventDefault(); void submit(); }}>
      <header>
        <h2 ref={heading} id="creation-title" tabIndex={-1}>{complete ? "Project preview" : "New project"}</h2>
        <IconButton label="Close new project" icon="close" onClick={close}/>
      </header>
      <input type="file" multiple={live} hidden ref={picker} accept=".mp3,.wav,.flac,.m4a,.aiff,.ogg,.aac,.wma,.webm,.mid,.midi"
        onChange={e => { pick(e.target.files); e.target.value = ""; }}/>
      {progress ? <div className={s.body}><p role="status">{progress}</p></div>
      : complete ? <div className={s.body}>
        <div className={s.summary}>
          <div><Cover index={method === "sample" ? 0 : 3}/></div>
          <h3>{title.trim() || "Untitled project"}</h3>
          <p>{blank ? "Empty workspace" : midi ? "Local MIDI" : transcribe ? "Original audio + piano transcription" : "Original audio"}</p>
        </div>
        <p role="status">Preview only. Nothing was uploaded or saved.</p>
      </div> : choosing ? <div className={s.body}>
        <p>How would you like to start?</p>
        <div className={s.choices}>{methods.map(option => <button key={option.id} type="button"
          onClick={() => live && option.id === "sample" ? onOpen?.("/workspace") : choose(option.id)}>
          <span><Icon name={option.icon} size={22}/></span>
          <span><b>{option.label}</b><small>{live && option.id === "sample" ? "Open After Hours · MIDI example" : option.hint}</small></span>
          <Icon name="right"/>
        </button>)}</div>
      </div> : <div className={s.body}>
        {flow === "C" && <>
          {nameField}
          <SegmentedControl appearance="blend" label="Starting point" value={method}
            options={methods.map(({ id }) => ({ value: id, label: id === "blank" ? "Empty" : id[0].toUpperCase() + id.slice(1) }))}
            onChange={id => choose(id as Method)}/>
        </>}
        {showDrop && upload}
        {showDrop && showLink && <div className={s.or}>or</div>}
        {showLink && linkField}
        {method === "link" && link.trim() && !ready && <p role="alert">Enter a valid file or single-video link.</p>}
        {method === "link" && ready && <p>Only import recordings you have permission to use.</p>}
        {filename && sourceCard}
        {flow !== "C" && ready && nameField}
        {blank && <p>Start with an empty workspace and add tracks later.</p>}
        {error && <p role="alert">{error}</p>}
        {flow === "A" && !ready && <div className={s.links}>
          <button type="button" onClick={() => choose("sample")}><Icon name="keyboard"/>Try a sample</button>
          <button type="button" onClick={() => choose("blank")}><Icon name="plus"/>Start empty</button>
        </div>}
        {!batch && !midi && !blank && (ready || flow === "C") && <label className={s.check}>
          <input type="checkbox" disabled={retry} checked={transcribe} onChange={e => setTranscribe(e.target.checked)}/>
          <span>Transcribe solo piano<small>You can also do this later in Practice.</small></span>
        </label>}
        {midi && method === "link" && <p>MIDI opens locally in this tab.</p>}
      </div>}
      {progress ? <footer><ActionButton onClick={close}>Cancel</ActionButton></footer> : !choosing && <footer>
        {complete ? <><ActionButton onClick={() => setComplete(false)}>Edit</ActionButton>
          <ActionButton tone="primary" onClick={close}>Done</ActionButton></> :
          <><ActionButton onClick={() => {
            if (flow === "B") { setGuided(false); setError(""); }
            else if (flow === "A" && blank) choose("file");
            else close();
          }}>{flow === "B" || (flow === "A" && blank) ? "Back" : "Cancel"}</ActionButton>
            <ActionButton tone="primary" disabled={!ready} type="submit">{retry ? "Retry" : midi ? "Open MIDI" : "Create project"}</ActionButton></>}
      </footer>}
    </form>
    {!live && <div className={s.note}>Design preview · Files and links stay on this device</div>}
  </dialog>;
}
