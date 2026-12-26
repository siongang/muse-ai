"use client";

import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { waveformColumns, type Waveform } from "@/session/waveform";

type ClipProps = {
  waveform: Extract<Waveform, { state: "ready" }>;
  start: number;
  seconds: number;
  label: string;
};

export function WaveformClip({ waveform, start, seconds, label }: ClipProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = useRef<DOMRectReadOnly>(null);
  const paint = useEffectEvent(() => {
    const canvas = ref.current;
    const rect = size.current;
    if (!canvas || !rect) return;
    const scale = window.devicePixelRatio || 1;
    const width = Math.round(rect.width * scale);
    const height = Math.round(rect.height * scale);
    if (!width || !height) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    // Setting either dimension resets the canvas, even when its value is unchanged.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.clearRect(0, 0, width, height);
    const columns = waveformColumns(waveform, start, seconds, width);
    const middle = height / 2;
    // Use the same gentle compression at every zoom so quieter passages
    // remain visible without normalizing each window independently.
    const amplitude = (peak: number) => middle * .92 * Math.log1p(4 * Math.abs(peak)) / Math.log(5);
    context.fillStyle = getComputedStyle(canvas).color;
    for (let x = 0; x < width; x++) {
      const top = middle - amplitude(columns[2 * x + 1]);
      const bottom = middle + amplitude(columns[2 * x]);
      context.fillRect(x, top, 1, Math.max(1, bottom - top));
    }
  });

  // Paint alongside the ruler and playhead instead of waiting for another resize.
  useLayoutEffect(() => { paint(); }, [waveform, start, seconds]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      size.current = entry.contentRect;
      paint();
    });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);

  return <canvas ref={ref} role="img" aria-label={label}/>;
}
