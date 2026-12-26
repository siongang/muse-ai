import type { StudyHarmony, StudyTiming } from "@/session/study-context";
import type { timelineMarks } from "./timeline-marks";

type Marks = ReturnType<typeof timelineMarks>;

export function studyMarks(start: number, seconds: number, marks: Marks, timing?: StudyTiming, harmony?: StudyHarmony) {
  const end = start + seconds;
  const visible = (range: { start: number; end: number }) => range.end > start && range.start < end;
  const percent = (time: number) => (time - start) / seconds * 100;
  const bars = timing?.bars.filter(visible) ?? [];
  let ruler = marks;
  let grid = marks;
  if (bars.length) {
    const stride = Math.ceil(bars.length / 32);
    const boundaries = bars.filter(({ number }) => number % stride === 0).map(bar => ({
      index: bar.number, at: bar.start, left: percent(bar.start),
      label: bar.meter ? (bar.number ? "≈ " + bar.number : "Pickup") : bar.number,
    }));
    const gaps = marks.filter(mark => !bars.some(bar => bar.start <= mark.at && mark.at < bar.end));
    ruler = [...boundaries, ...gaps].sort((a, b) => a.at - b.at);
    // An estimated downbeat tells us nothing about the timing of interior beats.
    grid = bars[0].meter ? ruler : marks;
  }

  const keys = harmony?.keys.filter(visible) ?? [];
  const tempi = timing?.tempi.filter(visible) ?? [];
  const stops = new Set([start, end]);
  for (const range of [...keys, ...tempi]) {
    stops.add(Math.max(start, range.start));
    stops.add(Math.min(end, range.end));
  }
  const points = Array.from(stops).sort((a, b) => a - b);
  const bands: { start: number; end: number; key?: string; tempo?: string }[] = [];
  let k = 0, t = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const at = points[i];
    while (keys[k]?.end <= at) k++;
    while (tempi[t]?.end <= at) t++;
    const key = keys[k]?.start <= at ? keys[k].tonic + " " + keys[k].mode : undefined;
    const tempo = tempi[t]?.start <= at ? tempi[t].label : undefined;
    if (!key && !tempo) continue;
    const last = bands.at(-1);
    if (last && last.end === at && last.key === key && last.tempo === tempo) last.end = points[i + 1];
    else bands.push({ start: at, end: points[i + 1], key, tempo });
  }
  // At song scale don't crowd the strip with hundreds of unreadable fragments.
  return { grid, ruler, bands: bands.length > 48 ? [] : bands };
}
