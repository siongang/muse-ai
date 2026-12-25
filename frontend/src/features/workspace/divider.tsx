import { useEffect, useRef, useState, type CSSProperties } from "react";
import styles from "./divider.module.css";

const panels = {
  dock: "Practice tools", harmony: "Chord details", video: "Video", keyboard: "Keyboard", staff: "Passage staff",
  rail: "Track controls", inspector: "Inspector",
};
type Panel = keyof typeof panels;
export type Resize = (panel: Panel, size?: number) => void;

export function usePanelSizes() {
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const resize: Resize = (panel, size) => setSizes(previous => ({
    ...previous, ["--size-" + panel]: size === undefined ? "" : Math.max(0, size) + "px",
  }));
  return { style: sizes as CSSProperties, resize, reset: () => setSizes({}) };
}

// The parent owns its limits in CSS. Measure the actual pane, including after a
// viewport change, so a fresh drag always starts at the visible edge.
export function Divider({ panel, edge, resize }: {
  panel: Panel; edge: "top" | "right" | "bottom" | "left"; resize: Resize;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const vertical = edge === "left" || edge === "right";
  const direction = edge === "top" || edge === "left" ? -1 : 1;
  const offset = useRef(0);
  const dimension = vertical ? "offsetWidth" : "offsetHeight";
  useEffect(() => {
    const divider = ref.current!;
    const pane = divider.parentElement!;
    const observer = new ResizeObserver(() => {
      divider.setAttribute("aria-valuenow", String(pane[dimension]));
      divider.setAttribute("aria-valuetext", pane[dimension] + " pixels");
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [dimension]);
  return (
    <div ref={ref} className={styles.divider} data-edge={edge} role="separator" tabIndex={0}
      aria-label={"Resize " + panels[panel]} aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-valuemin={0} aria-valuemax={4096} aria-valuenow={0}
      title={"Resize " + panels[panel] + " · Double-click to reset"}
      onDoubleClick={() => resize(panel)}
      onKeyDown={event => {
        if (event.key === "Home") { event.preventDefault(); resize(panel); return; }
        const arrows = vertical ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
        if (!arrows.includes(event.key)) return;
        event.preventDefault();
        resize(panel, event.currentTarget.parentElement![dimension] + direction * (event.key === arrows[0] ? -12 : 12));
      }}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        offset.current = event.currentTarget.parentElement![dimension] - direction * (vertical ? event.clientX : event.clientY);
      }}
      onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          resize(panel, offset.current + direction * (vertical ? event.clientX : event.clientY));
        }
      }}/>
  );
}
