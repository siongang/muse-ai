import { PanelDivider, type PanelDividerProps } from "@/design-system/layout/panel-divider";
import { usePanelSizes as useSizes } from "@/design-system/layout/use-panel-sizes";
import styles from "./divider.module.css";

const panels = {
  dock: "Practice tools", harmony: "Chord details", video: "Video", keyboard: "Keyboard", staff: "Passage staff",
  rail: "Track controls", inspector: "Inspector",
};
type Panel = keyof typeof panels;
export const usePanelSizes = useSizes<Panel>;
export type Resize = ReturnType<typeof usePanelSizes>["resize"];

export function Divider({ panel, edge, resize }: {
  panel: Panel; edge: PanelDividerProps["edge"]; resize: Resize;
}) {
  return (
    <PanelDivider className={styles.divider} label={"Resize " + panels[panel]}
      edge={edge} onResize={size => resize(panel, size)}/>
  );
}
