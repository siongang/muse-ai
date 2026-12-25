import { IconButton } from "@/design-system/primitives";
import { Cover } from "./project-covers";
import s from "./studio-home.module.css";

type StarProps = { starred: boolean; onToggle: () => void };

export function ProjectStar({ name, starred, onToggle }: StarProps & { name: string }) {
  return <IconButton className={s.star} label={`Star ${name}`} pressed={starred}
    icon={starred ? "starFilled" : "star"} onClick={onToggle}/>;
}

type ItemProps = { cover: number; onOpen: () => void };

export function ProjectCard({ name, subtitle, duration, cover, onOpen }: ItemProps & {
  name: string; subtitle: string; duration?: string;
}) {
  return (
    <button type="button" onClick={onOpen} title={name}>
      <span className={s.art}><Cover index={cover}/>{duration && <span>{duration}</span>}</span>
      <strong>{name}</strong><small>{subtitle}</small>
    </button>
  );
}

type RowProps = ItemProps & StarProps & {
  name: string;
  artist: string;
  format: string;
  duration: string;
  updated?: string;
  compact: boolean;
  selected: boolean;
};

export function ProjectRow({
  name, artist, format, duration, updated, cover, compact, selected, onOpen, ...star
}: RowProps) {
  return (
    <div className={s.row} data-selected={selected}>
      <button type="button" className={s.name} onClick={onOpen} title={name}>
        <span className={s.art}><Cover index={cover}/></span>
        <span><strong>{name}</strong>{!compact && <small>{artist}</small>}</span>
      </button>
      <span>{format}</span><span>{duration}</span><span>{updated}</span>
      <ProjectStar name={name} {...star}/>
    </div>
  );
}
