import type { KeyboardEvent } from 'react';

// The level and pan controls share a hundredth-unit keyboard step.
export function sliderKeys(value: number, min: number, max: number, onChange?: (value: number) => void) {
  return (event: KeyboardEvent) => {
    if (!onChange) return;
    let next: number;
    switch (event.key) {
      case 'Home': next = min; break;
      case 'End': next = max; break;
      case 'ArrowUp':
      case 'ArrowRight': next = (Math.round(value * 100) + 1) / 100; break;
      case 'ArrowDown':
      case 'ArrowLeft': next = (Math.round(value * 100) - 1) / 100; break;
      default: return;
    }
    event.preventDefault();
    onChange(Math.max(min, Math.min(max, next)));
  };
}
