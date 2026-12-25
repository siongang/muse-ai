"use client";

import { useId } from "react";
import styles from "./segmented-control.module.css";

export type SegmentedControlProps = {
  label: string;
  appearance?: "studio" | "blend";
  options: readonly { value: string; label: string; disabled?: boolean }[];
  value: string;
  onChange: (value: string) => void;
};

/** A single choice among a short list of related views or settings. */
export function SegmentedControl({ label, options, value, onChange, appearance = "studio" }: SegmentedControlProps) {
  const name = useId();

  return (
    <div className={styles.group} data-appearance={appearance} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label className={styles.segment} key={option.value}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={option.disabled}
            onChange={() => onChange(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
