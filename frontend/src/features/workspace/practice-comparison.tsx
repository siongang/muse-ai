import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { SegmentedControl } from "@/design-system/segmented-control";
import { useWorkspaceModel, WorkspaceSurface, type WorkspaceShell } from "./workspace-shell";
import styles from "./practice-comparison.module.css";

const variants = [
  { value: "a", label: "Current", region: "Current Studio" },
  { value: "b", label: "Modern", region: "Modern Studio" },
];
const modes = [
  { value: "both", label: "Both" },
  { value: "a", label: "A · Current" },
  { value: "b", label: "B · Modern" },
];

// Fit the desktop controls into a narrow Storybook canvas. Each version can
// also be viewed at native size without losing the current song position.
export function ComparisonCanvas(props: ComponentProps<typeof WorkspaceShell>) {
  const model = useWorkspaceModel(props);
  const [mode, setMode] = useState("both");
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = grid.current!;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      const scale = width >= 760 ? Math.min(1, (width - 16) / (2 * 800)) : 1;
      element.style.setProperty("--fit", String(scale));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <main className={styles.comparison}>
      <header className={styles.bar}>
        <h1>{props.view === "practice" ? "Practice" : "Study"} <span>comparison</span></h1>
        <SegmentedControl label="Comparison layout" value={mode} options={modes} onChange={setMode}/>
        <span className={styles.sync}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M9 8H7a4 4 0 0 0 0 8h2m6 0h2a4 4 0 0 0 0-8h-2M8 12h8"/>
          </svg>
          Linked controls
        </span>
      </header>
      <div className={styles.grid} ref={grid} data-mode={mode}>
        {variants.map(({ value, label, region }) => (
          <div key={value} className={value === "b" ? styles.modern : styles.current}
            hidden={mode !== "both" && mode !== value}>
            {mode === "both" && <h2 className={styles.label}><span>{value.toUpperCase()}</span>{label}</h2>}
            <div className={styles.frame}>
              <WorkspaceSurface {...props} preview model={model} region={region}/>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
