import { useEffect, useRef, useState } from "react";
import { Icon, MuseMark } from "@/design-system/icons";
import { NewProjectPreview, type Flow } from "./new-project-preview";
import { ActionButton, IconButton, ToggleButton } from "@/design-system/primitives";
import { ProjectCard, ProjectRow, ProjectStar } from "./project-items";
import { Cover } from "./project-covers";
import s from "./studio-home.module.css";

// Illustrative library only. Dates are in descending order in each collection.
const projects = [
  ["Waltz for Debby", "Bill Evans", "Audio", "6:55", "12 min ago"],
  ["Étude in C major", "Seong-Jin Cho", "Audio", "2:08", "2 hours ago"],
  ["Sunday rehearsal", "Live session", "Multitrack", "4:32", "Yesterday"],
  ["Blue in Green", "Piano arrangement", "MIDI", "5:14", "Dec 21"],
  ["Autumn Leaves", "Trio rehearsal", "Multitrack", "3:57", "Dec 18"],
  ["Prelude in E minor", "Solo piano", "MIDI", "1:58", "Dec 15"],
];
const demos = [
  ["After Hours", "Jazz piano", "MIDI", "0:48"],
  ["Sunroom", "Soul", "Audio", "2:34"],
  ["In Bloom", "Neo-soul", "Multitrack", "3:19"],
  ["Still Water", "Classical", "MIDI", "2:47"],
  ["Orbit", "Fusion", "MIDI", "3:31"],
  ["Side B", "Funk", "Audio", "4:02"],
];
const sections = ["Projects", "Demo projects", "Notifications"] as const;
const sectionIcons = { Projects: "waveform", "Demo projects": "music", Notifications: "bell" } as const;

const layouts = ["A", "B", "C"] as const;
type Layout = typeof layouts[number];
type Section = typeof sections[number];
const examples = [...demos, ...projects];
const review = {
  A: "Demo shelf", B: "Compact list", C: "Cover grid",
};
export const palettes = ["Warm", "Practice", "Blend"] as const;
type Palette = typeof palettes[number];

export function HomeReview({ initial = "A", palette, flow, compareFlows = false, openOnStart = false }: {
  initial?: Layout; palette?: Palette; flow?: Flow; compareFlows?: boolean; openOnStart?: boolean;
}) {
  const [selectedFlow, setSelectedFlow] = useState<Flow>(flow ?? "B");
  const [creation, setCreation] = useState<"new" | "import" | null>(openOnStart ? "new" : null);
  const [color, setColor] = useState<Palette>(palette ?? "Warm");
  const [layout, setLayout] = useState<Layout>(initial);
  const [section, setSection] = useState<Section>("Projects");
  const [starred, setStarred] = useState([6, 8]);
  const [favorites, setFavorites] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("Last updated");
  const [panel, setPanel] = useState<number | "download">();
  const [selection, setSelection] = useState(6);
  const modal = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const demo = section === "Demo projects";
  const inbox = section === "Notifications";
  const compact = layout === "B";
  const gallery = layout === "C" || demo;
  const items = (demo ? demos : projects).map((_, i) => demo ? i : i + demos.length)
    .filter(i => (!favorites || starred.includes(i)) && examples[i].slice(0, 3).join(" ").toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b) => sort === "Name" ? examples[a][0].localeCompare(examples[b][0]) : sort === "Oldest first" ? b-a : a-b);
  const current = items.includes(selection) ? selection : items[0];
  useEffect(() => {
    if (panel !== undefined) modal.current?.showModal();
  }, [panel]);
  function navigate(next: Section) {
    setSection(next);
    setQuery("");
    setFavorites(false);
    main.current?.scrollTo(0, 0);
  }
  function toggleStar(index: number) {
    setStarred(previous => previous.includes(index)
      ? previous.filter(id => id !== index)
      : [...previous, index]);
  }
  function details(index: number) {
    const [name, artist, kind, length, date] = examples[index];
    return <>
      <div className={s.art}><Cover index={index}/></div>
      <h2>{name}</h2><p>{artist}</p>
      <dl>{[["Format", kind], ["Duration", length], ["Updated", date]].map(([key, value]) => value &&
        <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    </>;
  }
  const toolbar = <div className={s.tools}>
    <label className={s.search}><Icon name="search"/><input type="search" value={query} placeholder="Search projects" aria-label="Search projects" onChange={e => setQuery(e.target.value)}/></label>
    <label className={s.sort}><Icon name="sort"/><select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort projects">
      <option>Last updated</option><option>Name</option><option>Oldest first</option>
    </select><Icon name="down"/></label>
  </div>;
  return <><div className={s.shell} data-layout={layout} data-palette={layout === "A" ? color : undefined}>
    <aside className={s.sidebar}>
      <div className={s.brand}><MuseMark/>Muse</div>
      <nav aria-label="Studio">
        {sections.map(item => <button key={item} aria-current={section === item ? "page" : undefined} onClick={() => navigate(item)}>
          <Icon name={sectionIcons[item]}/><span>{item}</span>
        </button>)}
      </nav>
      <button className={s.download} onClick={() => setPanel("download")}><Icon name="download"/><span>Download for Mac</span></button>
      {flow ? null : palette ? <div className={s.review}>
        <span>Colour preview</span>
        <div className={s.palettes} role="group" aria-label="Compare colours">
          {palettes.map(name => <ToggleButton key={name} aria-label={name} title={name} pressed={color === name}
            onPressedChange={() => setColor(name)}><i aria-hidden="true"/><span>{name}</span></ToggleButton>)}
        </div>
      </div> : <div className={s.review}>
        <span>Layout preview</span>
        <div role="group" aria-label="Compare home layouts">{layouts.map(item => <ToggleButton key={item} pressed={layout === item}
          title={review[item]} onPressedChange={() => { setLayout(item); setSection("Projects"); main.current?.scrollTo(0,0); }}>{item}</ToggleButton>)}</div>
      </div>}
    </aside>
    <main className={s.main} ref={main}>
      <div className={s.content}>
        <header className={s.heading}>
          <h1>{section}</h1>
          {!inbox && <div className={s.actions}>
            <ActionButton onClick={() => setCreation("import")}><Icon name="import" size={17}/>Import</ActionButton>
            <ActionButton tone="primary" className={s.primary} onClick={() => setCreation("new")}><Icon name="plus" size={19}/>New project</ActionButton>
          </div>}
        </header>
        {inbox ? <div className={s.empty}><Icon name="bell"/>No notifications yet</div> : <>
          {layout === "A" && !demo && !query && !favorites && <section className={s.demos}>
            <div className={s.subhead}><h2>Demo projects</h2><button onClick={() => navigate("Demo projects")}>View all <Icon name="right" size={15}/></button></div>
            <div className={s.shelf}>
              {demos.slice(0, 5).map(([name, genre], i) =>
                <ProjectCard key={name} name={name} subtitle={genre} cover={i} onOpen={() => setPanel(i)}/>
              )}
            </div>
          </section>}
          <section className={s.library}>
            <div className={s.bar}>
              {layout === "A" && !demo ? <h2>Your projects</h2> : <div className={s.tabs}>
                <ToggleButton pressed={!favorites} onPressedChange={() => setFavorites(false)}>All projects</ToggleButton>
                <ToggleButton pressed={favorites} onPressedChange={() => setFavorites(true)}>Starred</ToggleButton>
              </div>}
              {toolbar}
            </div>
            {!items.length ? <div className={s.empty}>No matching projects<button className={s.reset} onClick={() => navigate(section)}>Show all</button></div> :
              gallery ? <div className={s.grid}>{items.map(i =>
                <article className={s.tile} key={i}>
                  <ProjectCard name={examples[i][0]} subtitle={examples[i].slice(1, 3).join(" · ")}
                    duration={examples[i][3]} cover={i} onOpen={() => setPanel(i)}/>
                  <ProjectStar name={examples[i][0]} starred={starred.includes(i)} onToggle={() => toggleStar(i)}/>
                </article>
              )}</div> : <div className={s.split}>
                <div className={s.table}>
                  <div className={s.legend}><span>Project</span><span>Format</span><span>Duration</span><span>Updated</span></div>
                  {items.map(i => <ProjectRow key={i} cover={i}
                    name={examples[i][0]} artist={examples[i][1]} format={examples[i][2]}
                    duration={examples[i][3]} updated={examples[i][4]}
                    compact={compact} selected={compact && current === i}
                    onOpen={() => compact ? setSelection(i) : setPanel(i)}
                    starred={starred.includes(i)} onToggle={() => toggleStar(i)}/>)}
                </div>
                {compact && <aside className={s.detail} aria-label="Selected project">
                  {details(current)}
                  <ActionButton tone="primary" className={s.primary} onClick={() => setPanel(current)}>View project <Icon name="arrowUpRight"/></ActionButton>
                </aside>}
              </div>}
          </section>
        </>}
      </div>
    </main>
    <dialog className={s.dialog} ref={modal} aria-label="Project preview" onClose={() => setPanel(undefined)}>
      <IconButton className={s.close} label="Close" icon="close" onClick={() => modal.current?.close()}/>
      {typeof panel === "number" ? <>{details(panel)}<small>Sample project for layout review</small></> :
        <><h2>Download for Mac</h2><p>The Mac app isn’t available yet.</p></>}
    </dialog>
  </div>
  {creation && <NewProjectPreview initial={creation === "import" ? "B" : selectedFlow}
    startWithFile={creation === "import"} compare={compareFlows} onDismiss={next => {
    if (creation === "new") setSelectedFlow(next);
    setCreation(null);
  }}/>}
  </>;
}
