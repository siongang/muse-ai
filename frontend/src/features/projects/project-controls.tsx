import type { ReactNode } from "react";
import { Icon, MuseMark } from "@/design-system/icons";
import { ActionButton } from "@/design-system/primitives";
import s from "./studio-home.module.css";

const sections = ["Projects", "Demo projects", "Notifications"] as const;
const sectionIcons = { Projects: "waveform", "Demo projects": "music", Notifications: "bell" } as const;

export type Section = typeof sections[number];
export type Creation = "import" | "new";

export function ProjectSidebar({ section, navigate, onDownload, children }: {
  section: Section; navigate: (section: Section) => void; onDownload: () => void; children?: ReactNode;
}) {
  return (
    <aside className={s.sidebar}>
      <div className={s.brand}><MuseMark/>Muse</div>
      <nav aria-label="Studio">
        {sections.map(item => <button key={item} aria-current={section === item ? "page" : undefined} onClick={() => navigate(item)}>
          <Icon name={sectionIcons[item]}/><span>{item}</span>
        </button>)}
      </nav>
      <button className={s.download} onClick={onDownload}><Icon name="download"/><span>Download for Mac</span></button>
      {children}
    </aside>
  );
}

export function ProjectHeader({ section, setCreation }: {
  section: Section; setCreation: (choice: Creation) => void;
}) {
  return (
    <header className={s.heading}>
      <h1>{section}</h1>
      {section !== "Notifications" && <div className={s.actions}>
        <ActionButton onClick={() => setCreation("import")}><Icon name="import" size={17}/>Import</ActionButton>
        <ActionButton tone="primary" className={s.primary} onClick={() => setCreation("new")}><Icon name="plus" size={19}/>New project</ActionButton>
      </div>}
    </header>
  );
}

export function ProjectTools({ query, setQuery, sort, setSort }: {
  query: string; setQuery: (value: string) => void; sort: string; setSort: (value: string) => void;
}) {
  return <div className={s.tools}>
    <label className={s.search}><Icon name="search"/><input type="search" value={query} placeholder="Search projects" aria-label="Search projects" onChange={e => setQuery(e.target.value)}/></label>
    <label className={s.sort}><Icon name="sort"/><select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort projects">
      <option>Last updated</option><option>Name</option><option>Oldest first</option>
    </select><Icon name="down"/></label>
  </div>;
}

export function ProjectColumns() {
  return <div className={s.legend}><span>Project</span><span>Format</span><span>Duration</span><span>Updated</span></div>;
}
