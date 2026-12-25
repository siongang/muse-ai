import { useRef, useState, type PointerEvent } from "react";
import { ActionButton } from "@/design-system/primitives";
import { timeLabel } from "@/session/format";
import { minimumPassageSeconds, parsePassageSelection, visiblePassageSelection } from "@/session/passage-selection";
import type { PhraseRange } from "@/session/song";
import styles from "./passage-editor.module.css";

type Props = {
  ruler: boolean;
  position: number;
  duration: number;
  initial: PhraseRange;
  visible: { start: number; seconds: number };
  loop: PhraseRange | null;
  follow: () => void;
  playLoop: (selection: PhraseRange) => void;
};
type Fields = { start: string; end: string };

function fields({ start, end }: PhraseRange): Fields {
  return { start: String(start), end: String(end) };
}

export function PassageEditor({ ruler, position, duration, initial, visible, loop, follow, playLoop }: Props) {
  const [draft, setDraft] = useState(() => fields(initial));
  const selected = parsePassageSelection(draft.start, draft.end, duration);
  const shown = visiblePassageSelection(visible.start, visible.seconds, duration);
  const drag = useRef<{ id: number; from: number; downX: number; previous: Fields } | null>(null);
  const percent = (value: number) => value / duration * 100 + "%";
  const range = ({ start, end }: PhraseRange) => ({ left: percent(start), width: percent(end - start) });

  function timeAt(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const time = (event.clientX - left) / width * duration;
    return Math.max(0, Math.min(duration, Math.round(time * 100) / 100));
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (gesture?.id !== event.pointerId) return;
    if (event.clientX === gesture.downX) {
      setDraft(gesture.previous);
      return;
    }
    const to = timeAt(event);
    const next = parsePassageSelection(Math.min(gesture.from, to), Math.max(gesture.from, to), duration);
    setDraft(next ? fields(next) : gesture.previous);
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    setDraft(drag.current.previous);
    drag.current = null;
  }

  const entry = (key: keyof Fields, label: string) => (
    <label>{label}
      <input type="text" inputMode="decimal" aria-label={label + " in seconds"} value={draft[key]}
        aria-invalid={!selected} onChange={e => setDraft({ ...draft, [key]: e.target.value })}/>
    </label>
  );

  return (
    <section aria-label="Passage" className={styles.editor}>
      {ruler && <div className={styles.ruler} aria-hidden="true"
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0 || drag.current) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const time = timeAt(event);
          const tolerance = duration * 8 / event.currentTarget.getBoundingClientRect().width;
          let from = time;
          if (selected) {
            const left = Math.abs(time - selected.start);
            const right = Math.abs(time - selected.end);
            if (Math.min(left, right) <= tolerance) from = left < right ? selected.end : selected.start;
          }
          drag.current = { id: event.pointerId, from, downX: event.clientX, previous: draft };
        }}
        onPointerMove={move} onPointerCancel={cancel} onLostPointerCapture={cancel}
        onPointerUp={event => {
          if (drag.current?.id !== event.pointerId) return;
          move(event);
          drag.current = null;
        }}>
        {Array.from({ length: 9 }, (_, index) => <span key={index}>{timeLabel(index * duration / 8)}</span>)}
        {loop && <i className={styles.loop} style={range(loop)}/>}
        {selected && <i className={styles.selection} style={range(selected)}/>}
        <i className={styles.playhead} style={{ left: percent(position) }}/>
      </div>}
      <div className={styles.row}>
        <div className={styles.fields}>
          <strong>Selection</strong>
          {entry("start", "Start")}
          {entry("end", "End")}
          <span>s</span>
        </div>
        <div className={styles.actions}>
          <ActionButton disabled={!shown} onClick={() => shown && setDraft(fields(shown))}>Use window</ActionButton>
          <ActionButton onClick={follow}>Follow playhead</ActionButton>
          <ActionButton tone="primary" disabled={!selected} onClick={() => selected && playLoop(selected)}>Play loop</ActionButton>
        </div>
        <span className={styles.readout}>{loop
          ? "Loop " + timeLabel(loop.start, true) + " – " + timeLabel(loop.end, true) : "Loop off"}</span>
      </div>
      {!selected && <p role="alert">Enter a range from 0 to {duration} seconds, at least {minimumPassageSeconds} seconds long.</p>}
    </section>
  );
}
