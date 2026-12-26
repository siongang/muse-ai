"use client";

import { useEffect, useId, useRef } from "react";
import styles from "./panel-divider.module.css";

export type PanelDividerProps = {
  label: string;
  edge: "top" | "right" | "bottom" | "left";
  /** Requested panel size in pixels. Omit to restore the CSS default. */
  onResize: (size?: number) => void;
  className?: string;
};

/** Place directly inside a positioned pane. Its layout owns the size limits. */
export function PanelDivider({ label, edge, onResize, className }: PanelDividerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const hint = useId();
  const offset = useRef(0);
  const vertical = edge === "left" || edge === "right";
  const direction = edge === "top" || edge === "left" ? -1 : 1;
  const dimension = vertical ? "offsetWidth" : "offsetHeight";
  const coordinate = vertical ? "clientX" : "clientY";

  // Report the rendered size, including CSS clamping and viewport changes.
  useEffect(() => {
    const divider = ref.current!;
    const pane = divider.parentElement!;
    const container = pane.parentElement;
    const observer = new ResizeObserver(() => {
      const size = pane[dimension];
      divider.setAttribute("aria-valuemax", String(Math.max(size, container?.[dimension] ?? 0)));
      divider.setAttribute("aria-valuenow", String(size));
      divider.setAttribute("aria-valuetext", size + " pixels");
    });
    observer.observe(pane);
    if (container) observer.observe(container);
    return () => observer.disconnect();
  }, [dimension]);

  return (
    <div
      ref={ref}
      className={className ? styles.divider + " " + className : styles.divider}
      data-edge={edge}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-valuemin={0}
      aria-valuenow={0}
      aria-describedby={hint}
      onDoubleClick={() => onResize()}
      onKeyDown={event => {
        if (event.key === "Home") {
          event.preventDefault();
          onResize();
          return;
        }
        const [back, forward] = vertical ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
        if (event.key !== back && event.key !== forward) return;
        event.preventDefault();
        const step = event.shiftKey ? 1 : 12;
        const delta = direction * (event.key === back ? -step : step);
        onResize(Math.max(0, event.currentTarget.parentElement![dimension] + delta));
      }}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        offset.current = event.currentTarget.parentElement![dimension] - direction * event[coordinate];
      }}
      onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          onResize(Math.max(0, offset.current + direction * event[coordinate]));
        }
      }}
    >
      <span hidden id={hint}>Use the arrow keys to resize. Double-click or press Home to reset.</span>
    </div>
  );
}
