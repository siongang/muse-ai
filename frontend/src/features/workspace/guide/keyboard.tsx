import { pitchName } from "../../study/harmony";
import { isBlack } from "../../study/study-format";
import styles from "./guide.module.css";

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

export function Keyboard({ pressed, held }: { pressed: number[]; held: number[] }) {
  const down = new Set(pressed);
  const sustained = new Set(held.filter(pitch => !down.has(pitch)));
  const description = [
    down.size && "Pressed " + Array.from(down, pitchName).join(", "),
    sustained.size && "Pedal " + Array.from(sustained, pitchName).join(", "),
  ].filter(Boolean).join(". ");

  return (
    <div className={styles.keyboard} role="img" aria-label={description || "Piano keyboard at rest"}>
      {keys.map(({ pitch, black, style, label }) => {
        const activity = down.has(pitch) ? "pressed" : sustained.has(pitch) ? "held" : undefined;
        return (
          <span key={pitch} className={black ? styles.black : styles.white} data-activity={activity} style={style}>
            {(activity || pitch % 12 === 0) && label}
          </span>
        );
      })}
    </div>
  );
}
