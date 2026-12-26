import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { timelineMarks } from "./timeline-marks";
import { timeLabel } from "@/session/format";
import { LoopMarker, type LoopControl } from "./loop-marker";
import styles from "./time-ruler.module.css";

type Drag = { pointer: number; start: number; seconds: number; time: number; timeAt: (x: number) => number };

export function TimeRuler({ start, seconds, position, seek, stopZoom, loopControl, className, marks, children, label = "Seek in timeline" }: {
  start: number;
  seconds: number;
  position: number;
  seek: (time: number) => void;
  stopZoom?: () => void;
  loopControl?: LoopControl;
  className: string;
  marks?: ReturnType<typeof timelineMarks>;
  children?: ReactNode;
  label?: string;
}) {
  const [drag, setDrag] = useState<Drag>();
  const ruler = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ruler.current!);
    return () => observer.disconnect();
  }, []);
  // Preview against the window where the gesture started. Commit one seek on release.
  const from = drag?.start ?? start;
  const span = drag?.seconds ?? seconds;
  const time = drag?.time ?? position;
  const value = Math.min(from + span, Math.max(time, from));
  // Snap only the painted line to a pixel. At either edge the cap leans
  // inward while its tip stays directly above the source-time position.
  const visible = width > 0 && time >= from && time <= from + span;
  // Center the 2px stem on a whole pixel so both sides stay sharp.
  const x = Math.max(1, Math.min(Math.round((value - from) / span * width), Math.floor(width) - 1));
  const cap = Math.max(0, Math.min(x - 6, Math.floor(width) - 12));
  return <>
    <div ref={ruler} role="group" aria-label="Time ruler" className={styles.ruler + " " + className}
      data-dragging={!!drag} tabIndex={-1}
      onKeyDown={event => { if (event.key === "Escape") setDrag(undefined); }}
      onBlur={() => setDrag(undefined)}
      onPointerDown={event => {
        if (drag || !event.isPrimary || event.button !== 0) return;
        const { left, width } = event.currentTarget.getBoundingClientRect();
        if (!width) return;
        event.preventDefault();
        stopZoom?.();
        event.currentTarget.focus({ preventScroll: true });
        if (event.pointerId > 0) event.currentTarget.setPointerCapture(event.pointerId);
        const timeAt = (x: number) => start + Math.max(0, Math.min(1, (x - left) / width)) * seconds;
        setDrag({ pointer: event.pointerId, start, seconds, time: timeAt(event.clientX), timeAt });
      }}
      onPointerMove={event => {
        if (drag?.pointer === event.pointerId) setDrag({ ...drag, time: drag.timeAt(event.clientX) });
      }}
      onPointerUp={event => {
        if (drag?.pointer !== event.pointerId) return;
        setDrag(undefined);
        seek(drag.timeAt(event.clientX));
      }}
      onPointerCancel={event => { if (drag?.pointer === event.pointerId) setDrag(undefined); }}
      onLostPointerCapture={event => { if (drag?.pointer === event.pointerId) setDrag(undefined); }}>
      {marks?.map(({ at, left, label: text }, i) => {
        const tick = width * left / 100;
        const indent = tick >= 0 ? Math.max(4, 16 - tick) : 0;
        const first = tick + indent;
        const last = first + String(text).length * 7;
        // A covered number should disappear as a unit, never leave a partial time.
        const covered = visible && first < cap + 14 && last > cap - 2;
        return (
          <span key={at} style={{ left: left + "%", paddingLeft: indent }} data-even={i % 2 === 0}>
            {!covered && tick >= 0 && last <= width ? text : null}
          </span>
        );
      })}
      {children}
      {loopControl && <LoopMarker control={loopControl} start={start} seconds={seconds} stopZoom={stopZoom}/>}
      <input type="range" aria-label={label} min={from} max={from + span}
        value={value} step={.001} aria-valuetext={timeLabel(value, true)}
        onChange={event => { setDrag(undefined); stopZoom?.(); seek(event.currentTarget.valueAsNumber); }}/>
    </div>
    {visible && (
      <div className={styles.overlay} aria-hidden="true">
        <div className={styles.playhead} title="Drag playhead"
          style={{ left: cap, "--tip": x - cap - 1 + "px" } as CSSProperties}/>
      </div>
    )}
  </>;
}
