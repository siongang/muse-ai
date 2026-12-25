import { SegmentedControl } from "@/design-system/segmented-control";
import { pitchName } from "@/session/harmony";
import { Icon } from "@/design-system/icons";
import styles from "./timeline-tools.module.css";

const detailOptions = [{ value: "off", label: "Piano roll" }, { value: "passage", label: "Roll + staff" }];

export function TimelineTools({ showWaveform, hasNotes, study, showStaff, setStaff, pressed, held, seconds }: {
  showWaveform: boolean;
  hasNotes: boolean;
  study: boolean;
  showStaff: boolean;
  setStaff: (open: boolean) => void;
  pressed: number[];
  held: number[];
  seconds: number;
}) {
  return (
    <div className={styles.tools}>
      {showWaveform ? <span className={styles.title}><Icon name="volume" size={17}/>Waveform</span> : study ? (
        <SegmentedControl label="Study detail" options={detailOptions} value={showStaff ? "passage" : "off"}
          onChange={value => setStaff(value === "passage")}/>
      ) : <span className={styles.title}><Icon name="roll" size={17}/>Piano roll</span>}
      {hasNotes && <span className={styles.readout}>Keys down <b>{pressed.map(pitchName).join("  ") || "—"}</b></span>}
      {hasNotes && <span className={styles.readout}>Pedal <b>{held.map(pitchName).join("  ") || "—"}</b></span>}
      <span className={styles.zoom} title="Scroll vertically to zoom, horizontally to pan">{Number(seconds.toFixed(2))}s</span>
    </div>
  );
}
