"use client";

import { useCallback, useEffect, useRef, type ComponentProps } from "react";

type LevelSliderProps = Pick<ComponentProps<"input">, "disabled" | "className" | "id" | "ref"> & {
  label: string;
  value: number;
  onChange: (level: number) => void;
};

/** The UI presents a percentage. The player always receives a gain from 0 to 1. */
export function LevelSlider({ label, value, onChange, ...props }: LevelSliderProps) {
  return (
    <input {...props} type="range" aria-label={label} min={0} max={1} step={0.01}
      value={value} aria-valuetext={Math.round(value * 100) + "%"}
      onChange={event => onChange(event.currentTarget.valueAsNumber)} />
  );
}

/** Mount once per audible channel so all its controls restore the same gain. */
export function useLevel(value: number, onChange: (level: number) => void) {
  const previous = useRef(0.75);
  useEffect(() => {
    if (value > 0) previous.current = value;
  }, [value]);

  const toggleMute = useCallback(() => {
    onChange(value > 0 ? 0 : previous.current);
  }, [value, onChange]);

  return { toggleMute };
}
