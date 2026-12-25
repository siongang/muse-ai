import { useState } from "react";
import { usePanelSizes } from "./divider";

export type WorkspaceView = "practice" | "study";
export type PanelSettings = {
  chords: boolean;
  keys: boolean;
  staff: "chord" | "passage" | "off";
  video: boolean;
  inspector: boolean;
  names: boolean;
  pedal: boolean;
};

const practice: PanelSettings = {
  chords: true, keys: true, staff: "chord", video: true, inspector: false, names: true, pedal: true,
};
const study: PanelSettings = { ...practice, staff: "off", video: false, inspector: true };

function useLayout(defaults: PanelSettings) {
  const [settings, set] = useState(defaults);
  const sizes = usePanelSizes();
  return {
    settings,
    update: (change: Partial<PanelSettings>) => set(previous => ({ ...previous, ...change })),
    resize: sizes.resize,
    style: sizes.style,
    reset: () => {
      set(defaults);
      sizes.reset();
    },
  };
}

// Both views stay mounted at the state level. The song and player live above them.
export function useWorkspaceLayout(view: WorkspaceView) {
  const practiceLayout = useLayout(practice);
  const studyLayout = useLayout(study);
  return view === "study" ? studyLayout : practiceLayout;
}
