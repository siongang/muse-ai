"use client";

import { useEffect, useRef } from "react";
import { waveformColumns, type Waveform } from "@/session/waveform";

type ClipProps = {
  waveform: Extract<Waveform, { state: "ready" }>;
  start: number;
  seconds: number;
  label: string;
};

export function WaveformClip({ waveform, start, seconds, label }: ClipProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const context = canvas.getContext("2d");
    if (!context) return;
    const observer = new ResizeObserver(([entry]) => {
      const scale = window.devicePixelRatio || 1;
      const width = Math.round(entry.contentRect.width * scale);
      const height = Math.round(entry.contentRect.height * scale);
      if (!width || !height) return;
      canvas.width = width;
      canvas.height = height;
      const columns = waveformColumns(waveform, start, seconds, width);
      const middle = height / 2;
      // Use the same gentle compression at every zoom so quieter passages
      // remain visible without normalizing each window independently.
      const amplitude = (peak: number) => middle * .92 * Math.log1p(4 * Math.abs(peak)) / Math.log(5);
      context.fillStyle = getComputedStyle(canvas).color;
      for (let x = 0; x < width; x++) {
        const top = Math.floor(middle - amplitude(columns[2 * x + 1]));
        const bottom = Math.ceil(middle + amplitude(columns[2 * x]));
        context.fillRect(x, top, 1, Math.max(1, bottom - top));
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [waveform, start, seconds]);

  return <canvas ref={ref} role="img" aria-label={label}/>;
}
