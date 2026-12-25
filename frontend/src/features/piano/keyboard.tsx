import { pitchName } from "@/session/harmony";
import { isBlack } from "@/session/format";
import styles from "./keyboard.module.css";

function pianoKeys() {
  let white = 0;
  return Array.from({ length: 88 }, (_, index) => {
    const pitch = index + 21;
    const black = isBlack(pitch);
    const style = { left: white / 52 * 100 + "%", width: (black ? 61 : 100) / 52 + "%" };
    if (!black) white++;
    const label = pitchName(pitch);
    return { pitch, black, style, label: black ? label.slice(0, -1) : label };
  });
}

const keys = pianoKeys();

export function Keyboard({ pressed, held, onAudition }: {
  pressed: number[];
  held: number[];
  onAudition?: (pitches: number[]) => void;
}) {
  const down = new Set(pressed);
  const sustained = new Set(held.filter(pitch => !down.has(pitch)));
  const description = [
    down.size && "Pressed " + Array.from(down, pitchName).join(", "),
    sustained.size && "Pedal " + Array.from(sustained, pitchName).join(", "),
  ].filter(Boolean).join(". ");

  return (
    <div className={styles.keyboard} role={onAudition ? "group" : "img"} aria-label={description || "Piano keyboard at rest"}>
      {keys.map(({ pitch, black, style, label }) => {
        const activity = down.has(pitch) ? "pressed" : sustained.has(pitch) ? "held" : undefined;
        const className = black ? styles.black : styles.white;
        const text = (activity || pitch % 12 === 0) && label;
        return onAudition ? (
          <button key={pitch} type="button" aria-label={pitchName(pitch)}
            className={className} data-activity={activity} style={style}
            onPointerDown={event => {
              if (event.button === 0) onAudition([pitch]);
            }}
            onClick={event => {
              // Keyboard and assistive clicks have no preceding pointer press.
              if (event.detail === 0) onAudition([pitch]);
            }}>
            {text}
          </button>
        ) : (
          <span key={pitch} className={className} data-activity={activity} style={style}>{text}</span>
        );
      })}
    </div>
  );
}
