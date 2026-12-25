"use client";

import { useCallback, useState, type CSSProperties } from "react";

/** Set --size-<panel> on a shared ancestor. Leave defaults and bounds in CSS. */
export function usePanelSizes<Panel extends string>() {
  const [style, setStyle] = useState<CSSProperties & Record<`--size-${string}`, string>>({});
  const resize = useCallback((panel: Panel, size?: number) => {
    setStyle(previous => ({
      ...previous,
      ["--size-" + panel]: size === undefined ? "" : Math.max(0, size) + "px",
    }));
  }, []);
  const reset = useCallback(() => setStyle({}), []);
  return { style, resize, reset };
}
