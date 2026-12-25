import { SegmentedControl } from "@/design-system/segmented-control";
import { pitchName } from "../study/harmony";
import { Icon } from "../study/study-icons";
import styles from "./timeline-tools.module.css";

const zoomLevels = [1, 2, 4, 8, 16];
const detailOptions = [{ value: "off", label: "Piano roll" }, { value: "passage", label: "Roll + staff" }];

export function TimelineTools({ hasNotes, study, passage, setPassage, pressed, held, zoom, setZoom, start, duration, seek }: {
  hasNotes: boolean;
  study: boolean;
  passage: boolean;
  setPassage: (open: boolean) => void;
  pressed: number[];
  held: number[];
  zoom: number;
  setZoom: (value: number) => void;
  start: number;
  duration: number;
  seek: (time: number) => void;
}) {
  const level = zoomLevels.indexOf(zoom);
  const next = Math.floor(start / zoom + 1) * zoom;
  const previous = (Math.ceil(start / zoom) - 1) * zoom;
  return (
    <div className={styles.tools}>
      {!hasNotes ? <span className={styles.title}>Recording</span> : study ? (
        <SegmentedControl label="Study detail" options={detailOptions} value={passage ? "passage" : "off"}
          onChange={value => setPassage(value === "passage")}/>
      ) : <span className={styles.title}><Icon name="roll" size={17}/>Piano roll</span>}
      {hasNotes && <span className={styles.readout}>Keys down <b>{pressed.map(pitchName).join("  ") || "—"}</b></span>}
      {hasNotes && <span className={styles.readout}>Pedal <b>{held.map(pitchName).join("  ") || "—"}</b></span>}
      <div className={styles.zoom} role="group" aria-label="Visible passage">
        <button aria-label="Previous window" title="Previous window" disabled={start <= 0} onClick={() => seek(previous)}><Icon name="left"/></button>
        <button aria-label="Zoom out" title="Zoom out" disabled={level === zoomLevels.length - 1 || duration <= zoom}
          onClick={() => setZoom(zoomLevels[level + 1])}><Icon name="minus"/></button>
        <span>{Number(Math.min(zoom, duration).toFixed(2))}s</span>
        <button aria-label="Zoom in" title="Zoom in" disabled={!level}
          onClick={() => setZoom(zoomLevels[level - 1])}><Icon name="plus"/></button>
        <button aria-label="Next window" title="Next window" disabled={start + zoom >= duration} onClick={() => seek(next)}><Icon name="right"/></button>
      </div>
    </div>
  );
}
