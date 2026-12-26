import type { ReactNode } from "react";

const library = {
  waveform: <path d="M3 10v4m4-8v12m5-15v18m5-14v10m4-8v6" />,
  bell: <path d="M5 10a7 7 0 0 1 14 0q0 5 2 7H3q2-2 2-7m5 10q2 3 4 0" />,
  search: <path d="M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Z" />,
  star: <path d="m12 2.5 3 6.3 7 .9-5 5 1.2 7-6.2-3.4-6.2 3.4L7 14.7l-5-5 7-.9Z" />,
  sort: <path d="M3 6h12M3 11h8m-8 5h5m10-6v10m-4-4 4 4 4-4" />,
  arrowUpRight: <path d="M5 19 18 6M6 6h12v12" />,
  down: <path d="m6 9 6 6 6-6" />,
  starFilled: <path fill="currentColor" d="m12 2.5 3 6.3 7 .9-5 5 1.2 7-6.2-3.4-6.2 3.4L7 14.7l-5-5 7-.9Z" />,
} satisfies Record<string, ReactNode>;

const artwork = {
  ...library,
  play: <path fill="currentColor" stroke="none" d="M7 4.5v11l9-5.5z" />,
  pause: <path fill="currentColor" stroke="none" d="M6 5h3v10H6zm5 0h3v10h-3z" />,
  start: <path d="M5.5 5v10m8-9.5L7 10l6.5 4.5z" />,
  loop: <path d="m13.5 2.5 3 3-3 3m3-3H6a2.5 2.5 0 0 0-2.5 2.5v1m3 8.5-3-3 3-3m-3 3H14a2.5 2.5 0 0 0 2.5-2.5v-1" />,
  volume: <path d="M3.5 8v4h3l4 3V5l-4 3zm9.5-.7a3.8 3.8 0 0 1 0 5.4m2.3-7.7a7 7 0 0 1 0 10" />,
  mute: <path d="M3.5 8v4h3l4 3V5l-4 3zm10 0 4 4m0-4-4 4" />,
  import: <path d="M10 13V3m-4 4 4-4 4 4M4 12v4.5h12V12" />,
  download: <path d="M10 3v10m-4-4 4 4 4-4M4 13v4h12v-4" />,
  close: <path d="m5 5 10 10M15 5 5 15" />,
  left: <path d="m12 5-5 5 5 5" />,
  right: <path d="m8 5 5 5-5 5" />,
  fit: <path d="M2.5 4v12m15-12v12M5 10h10m-7-3-3 3 3 3m4-6 3 3-3 3" />,
  plus: <path d="M5 10h10m-5-5v10" />,
  minus: <path d="M5 10h10" />,
  music: <path d="M8 13V5l7-1.5v8M8 7.5 15 6M5.5 12c1.4-.5 2.5 0 2.5 1s-1.1 2-2.5 2.5S3 15.5 3 14.5s1.1-2 2.5-2.5Zm7-1.5c1.4-.5 2.5 0 2.5 1s-1.1 2-2.5 2.5-2.5 0-2.5-1 1.1-2 2.5-2.5Z" />,
  keyboard: <path d="M2.5 5.5h15v9h-15zm5 9v-5m5 5v-5M6 5.5v4h3v-4m2 0v4h3v-4" />,
  stage: <path d="M3 4.5h14v11H3zm0 7h14m-9.5 0v4m5-4v4" />,
  roll: <path d="M3 5h4m3 0h7M5 10h9m-5 5h8" />,
  link: <path d="M8 7.5 10.5 5a3.2 3.2 0 0 1 4.5 4.5L12.5 12M10 8l-2.5 2.5a3.2 3.2 0 0 0 4.5 4.5l2.5-2.5M8 12l4-4" />,
} satisfies Record<string, ReactNode>;

export function Icon({ name, size = 18 }: { name: keyof typeof artwork; size?: number }) {
  return (
    <svg width={size} height={size} viewBox={name in library ? "0 0 24 24" : "0 0 20 20"}
      fill="none" stroke="currentColor" strokeWidth={name in library ? 1.75 : 1.45} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {artwork[name]}
    </svg>
  );
}

export function MuseMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M2.5 17.5h3l3.15-11 3.35 11 3.35-11 3.15 11h3" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
