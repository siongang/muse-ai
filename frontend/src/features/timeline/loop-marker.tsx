import { useState, type KeyboardEvent } from "react";
import { timeLabel } from "@/session/format";
import { MIN_LOOP_SECONDS } from "@/session/loop-range";
import type { PhraseRange } from "@/session/song";
import styles from "./loop-marker.module.css";

export type LoopControl = {
  range: PhraseRange;
  active: boolean;
  duration: number;
  change: (range: PhraseRange) => void;
};

type Edge = keyof PhraseRange;
type Drag = { edge: Edge; pointer: number; preview: PhraseRange; at: (x: number) => PhraseRange };

function adjust(range: PhraseRange, edge: Edge, time: number, duration: number): PhraseRange {
  const value = Math.round(time * 1000) / 1000;
  return edge === "start"
    ? { ...range, start: Math.max(0, Math.min(range.end - MIN_LOOP_SECONDS, value)) }
    : { ...range, end: Math.min(duration, Math.max(range.start + MIN_LOOP_SECONDS, value)) };
}

export function LoopMarker({ control, start, seconds, stopZoom }: {
  control: LoopControl;
  start: number;
  seconds: number;
  stopZoom?: () => void;
}) {
  const { range, active, duration, change } = control;
  const [drag, setDrag] = useState<Drag>();
  const shown = drag?.preview ?? range;
  const percent = (at: number) => Math.max(0, Math.min(100, (at - start) / seconds * 100));
  const left = percent(shown.start);
  const right = percent(shown.end);
  const middle = (left + right) / 2;

  function keyDown(event: KeyboardEvent, edge: Edge) {
    const step = event.shiftKey ? .5 : .05;
    let time = range[edge];
    switch (event.key) {
      case "Escape": setDrag(undefined); break;
      case "ArrowLeft":
      case "ArrowDown": time -= step; break;
      case "ArrowRight":
      case "ArrowUp": time += step; break;
      case "Home": time = 0; break;
      case "End": time = duration; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!drag && time !== range[edge]) change(adjust(range, edge, time, duration));
  }

  return (
    <div className={styles.marker} role="group" aria-label="Loop range"
      data-active={active} data-dragging={!!drag}>
      {right > left && <div className={styles.band} style={{ left: left + "%", width: right - left + "%" }}/>}
      {(["start", "end"] as const).map(edge => {
        const time = shown[edge];
        if (drag?.edge !== edge && (time < start || time > start + seconds)) return null;
        const first = edge === "start";
        const label = first ? "Loop start" : "Loop end";
        // Keep two distinct hit areas even when the range is narrower than the handles.
        const anchor = first ? "min(" + left + "%, " + middle + "% - 10px)"
          : "max(" + right + "%, " + middle + "% + 10px)";
        return (
          <div key={edge} className={styles.handle} data-edge={edge} data-held={drag?.edge === edge}
            style={{ left: first ? "clamp(0px, " + anchor + ", 100% - 20px)"
              : "clamp(20px, " + anchor + ", 100%)" }}
            role="slider" tabIndex={0} aria-label={label} aria-valuetext={timeLabel(time, true)}
            aria-valuemin={first ? 0 : range.start + MIN_LOOP_SECONDS} aria-valuenow={time}
            aria-valuemax={first ? range.end - MIN_LOOP_SECONDS : duration}
            onKeyDown={event => keyDown(event, edge)}
            onBlur={() => setDrag(undefined)}
            onPointerDown={event => {
              event.stopPropagation();
              if (drag || !event.isPrimary || event.button !== 0) return;
              const width = event.currentTarget.parentElement!.getBoundingClientRect().width;
              if (!width) return;
              event.preventDefault();
              stopZoom?.();
              event.currentTarget.focus({ preventScroll: true });
              event.currentTarget.setPointerCapture(event.pointerId);
              const origin = event.clientX;
              const at = (x: number) => x === origin ? range : adjust(range, edge,
                Math.max(start, Math.min(start + seconds, time + (x - origin) / width * seconds)), duration);
              setDrag({ edge, pointer: event.pointerId, preview: range, at });
            }}
            onPointerMove={event => {
              if (drag?.pointer === event.pointerId) setDrag({ ...drag, preview: drag.at(event.clientX) });
            }}
            onPointerUp={event => {
              if (drag?.pointer !== event.pointerId) return;
              const next = drag.at(event.clientX);
              setDrag(undefined);
              if (next[edge] !== range[edge]) change(next);
            }}
            onPointerCancel={() => setDrag(undefined)}
            onLostPointerCapture={() => setDrag(undefined)}>
            <i aria-hidden="true"/>
          </div>
        );
      })}
      {drag && <output className={styles.readout}
        style={{ left: "clamp(35px, " + percent(shown[drag.edge]) + "%, 100% - 35px)" }}>
        {timeLabel(shown[drag.edge], true)}
      </output>}
    </div>
  );
}
