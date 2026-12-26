import { SegmentedControl } from "@/design-system/segmented-control";
import { pitchName } from "@/session/harmony";
import { zoomLevels, type Zoom, type passageAt } from "@/session/passage";
import { Icon } from "@/design-system/icons";
import { IconButton } from "@/design-system/primitives";
import styles from "./timeline-tools.module.css";

const detailOptions = [{ value: "off", label: "Piano roll" }, { value: "passage", label: "Roll + staff" }];

export function TimelineTools({ showWaveform, hasNotes, study, showStaff, setStaff, pressed, held, zoom, setZoom, passage, duration, seek }: {
  showWaveform: boolean;
  hasNotes: boolean;
  study: boolean;
  showStaff: boolean;
  setStaff: (open: boolean) => void;
  pressed: number[];
  held: number[];
  zoom: Zoom;
  setZoom: (value: Zoom) => void;
  passage: ReturnType<typeof passageAt>;
  duration: number;
  seek: (time: number) => void;
}) {
  const { previous, next, seconds } = passage;
  const level = zoomLevels.indexOf(zoom);
  return (
    <div className={styles.tools}>
      {showWaveform ? <span className={styles.title}><Icon name="volume" size={17}/>Waveform</span> : study ? (
        <SegmentedControl label="Study detail" options={detailOptions} value={showStaff ? "passage" : "off"}
          onChange={value => setStaff(value === "passage")}/>
      ) : <span className={styles.title}><Icon name="roll" size={17}/>Piano roll</span>}
      {hasNotes && <span className={styles.readout}>Keys down <b>{pressed.map(pitchName).join("  ") || "—"}</b></span>}
      {hasNotes && <span className={styles.readout}>Pedal <b>{held.map(pitchName).join("  ") || "—"}</b></span>}
      <div className={styles.zoom} role="group" aria-label="Visible passage">
        <IconButton icon="left" label="Previous window" disabled={previous === undefined} onClick={() => previous !== undefined && seek(previous)} />
        <IconButton icon="minus" label="Zoom out" disabled={level === zoomLevels.length - 1 || duration <= zoom}
          onClick={() => setZoom(zoomLevels[level + 1])} />
        <span>{Number(seconds.toFixed(2))}s</span>
        <IconButton icon="plus" label="Zoom in" disabled={!level}
          onClick={() => setZoom(zoomLevels[level - 1])} />
        <IconButton icon="right" label="Next window" disabled={next === undefined} onClick={() => next !== undefined && seek(next)} />
      </div>
    </div>
  );
}
