import { useEffect, useState, type CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent } from "storybook/test";
import { Icon, MuseMark } from "@/design-system/icons";
import { IconButton } from "@/design-system/primitives";
import { SegmentedControl } from "@/design-system/segmented-control";
import { timeLabel } from "@/session/format";
import { keysAt } from "@/session/passage";
import { ChordTones } from "../harmony/chord-tones";
import { ChordStaff } from "../notation/staff";
import { Keyboard } from "../piano/keyboard";
import { TimeRuler } from "./time-ruler";
import { NoteLane } from "./note-lane";
import { bars, beats, duration, passageNotes, sections } from "./chord-review.fixture";
import s from "./chord-review.module.css";

const layouts = [
  { value: "ribbon", label: "A · Ribbon" },
  { value: "function", label: "B · Harmony" },
  { value: "chart", label: "C · Chart" },
];
const palettes = [
  { value: "original", label: "Previous" },
  { value: "muse", label: "Muse" },
];
const percent = (time: number) => time / duration * 100 + "%";
const accent = (color: string) => ({ "--accent": color }) as CSSProperties;
const ink = (role: string) => role.toLowerCase().includes("dominant") ? "#ffbc86" : role === "Tonic" ? "#76dfc6" : "#96c7ff";
const beatName = (beat: number) => `Bar ${5 + Math.floor(beat / 4)}, beat ${1 + beat % 4}`;

function Review({ layout }: { layout: string }) {
  const [variant, choose] = useState(layout);
  const [palette, setPalette] = useState("muse");
  const [position, seek] = useState(bars[3].start + .65);
  const [selected, selectNote] = useState<(typeof passageNotes)[number]>();
  const [playing, play] = useState(false);
  const [loop, arm] = useState(false);
  const [from, startAt] = useState(8);
  const [to, endAt] = useState(24);
  const start = loop ? beats[from] : 0;
  const end = loop ? beats[to] : duration;
  const running = playing && (loop || position < duration);
  // Silent transport for Storybook only. All three designs share this cursor.
  useEffect(() => {
    if (!running) return;
    let previous = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const delta = (now - previous) / 1000;
      previous = now;
      seek(t => {
        if (!loop) return Math.min(duration, t + delta);
        if (t < start || t >= end) return start;
        return start + (t + delta - start) % (end - start);
      });
    }, 32);
    return () => clearInterval(timer);
  }, [running, loop, start, end]);

  function toggle() {
    if (!running && (position < start || position >= end)) seek(start);
    play(!running);
  }
  function jump(time: number) {
    if (loop && (time < start || time >= end)) play(false);
    seek(time);
  }

  const index = bars.findLastIndex(bar => bar.start <= position);
  const current = bars[index];
  const { chord, section } = current;
  const next = bars[index + 1];
  const keys = keysAt(passageNotes, position);
  const beat = Math.min(4, Math.floor(4 * (position - current.start) / (current.end - current.start)) + 1);
  const chart = variant === "chart";
  return (
    <main className={s.review} data-muse-theme="studio" data-layout={variant} data-palette={palette}
      onKeyDown={event => {
        if (event.code === "Space") {
          event.preventDefault();
          if (!event.repeat) toggle();
        }
      }}>
      <header className={s.reviewBar}>
        <div><MuseMark/><strong>Study</strong><span>After Hours</span></div>
        <SegmentedControl label="Chord layout" options={layouts} value={variant} onChange={choose}/>
        <div className={s.palette}>
          <small>Silent preview · Sample analysis</small>
          <SegmentedControl label="Palette" options={palettes} value={palette} onChange={setPalette}/>
        </div>
      </header>
      <div className={s.frame}>
        <div className={s.transport}>
          <div className={s.buttons}>
            <IconButton icon="start" label="Return to start" onClick={() => jump(start)}/>
            <IconButton icon={running ? "pause" : "play"} label={running ? "Pause" : "Play"} onClick={toggle} size={24}/>
            <IconButton icon="loop" label="Loop" pressed={loop} onClick={() => {
              if (!loop) seek(beats[from]);
              arm(!loop);
            }}/>
          </div>
          <div className={s.counter}><strong>{current.number} <i>·</i> {beat}</strong><span>{timeLabel(position, true)}</span></div>
          <div className={s.context}><strong>{section.key}</strong><span>4/4</span><b>♩ = {section.bpm}</b></div>
        </div>
        <div className={s.body}>
          <div className={s.left}>
            <div className={s.map} role="group" aria-label="Sections">
              {sections.map(part => {
                const group = bars.filter(bar => bar.section === part);
                const first = group[0].start;
                return <button key={part.label} type="button" style={{ ...accent(part.color), width: percent(group.at(-1)!.end - first) }}
                  onClick={() => jump(first)} aria-current={section === part}>
                  <strong>{part.label}</strong><span>{part.key}</span><b>♩ = {part.bpm}</b>
                </button>;
              })}
            </div>
            <div className={s.chords} role="group" aria-label="Chord progression">
              {bars.map((bar, i) => (
                <button type="button" key={bar.number} aria-current={i === index} onClick={() => jump(bar.start)}
                  aria-label={`Bar ${bar.number}, ${bar.chord.symbol}, ${bar.numeral}`}
                  style={{ ...accent(variant === "function" ? ink(bar.role) : bar.section.color), width: chart ? undefined : bar.width }}>
                  {chart && <small>{bar.number}</small>}
                  <strong>{bar.chord.symbol}</strong>
                  <span>{bar.numeral}</span>
                </button>
              ))}
            </div>
            <div className={s.score}>
              <TimeRuler className={s.ruler} start={0} seconds={duration} position={position} label="Seek passage" seek={jump}>
                {bars.map(bar => <span key={bar.number} style={{ width: bar.width }}
                  aria-current={current === bar}>{bar.number}</span>)}
              </TimeRuler>
              <div className={s.loop} data-armed={loop} role="group" aria-label="Loop range">
                <div style={{ left: percent(beats[from]), right: percent(duration - beats[to]) }}/>
                {[from, to].map((value, i) => (
                  <input key={i} type="range" aria-label={i ? "Loop end" : "Loop start"} aria-valuetext={beatName(value)}
                    style={{ "--correction": percent(beats[value] - duration * value / (beats.length - 1)) } as CSSProperties}
                    min={0} max={beats.length - 1} value={value}
                    onChange={event => {
                      const point = event.currentTarget.valueAsNumber;
                      if (i) endAt(Math.max(from + 1, point));
                      else startAt(Math.min(to - 1, point));
                    }}/>
                ))}
              </div>
              <div className={s.roll}>
                <NoteLane visible={passageNotes} bounds={[40, 79]} start={0} seconds={duration} position={position} study
                  names={false} pedal selected={selected} selectNote={selectNote}/>
                {beats.slice(0,-1).map((time, i) => <i key={i} data-bar={i % 4 === 0} style={{left: percent(time)}}/>)}
              </div>
            </div>
            <div className={s.keys}><Keyboard {...keys}/></div>
          </div>
          <aside className={s.detail} aria-label="Current chord" style={accent(variant === "function" ? ink(current.role) : section.color)}>
            <div className={s.now}><span>Now</span><span>Bar {current.number} · Beat {beat}</span></div>
            <h2>{chord.symbol}</h2>
            <div className={s.function}><strong>{current.numeral}</strong>in {section.key}</div>
            <div className={s.staff}><ChordStaff chord={chord}/></div>
            <ChordTones chord={chord}/>
            <dl>
              <dt>Bass</dt><dd>{chord.bass}</dd>
              <dt>Section</dt><dd>{section.label} · {section.key}</dd>
              <dt>Tempo</dt><dd>{section.bpm} BPM</dd>
            </dl>
            {next && <button className={s.next} type="button" onClick={() => jump(next.start)}>
              Next <b>{next.chord.symbol}</b><Icon name="right" size={16}/>
            </button>}
          </aside>
        </div>
      </div>
    </main>
  );
}

const meta = {
  title: "Workspace/Chord review", component: Review, tags: ["!autodocs"],
  parameters: { workspaceShell: true, layout: "fullscreen" },
  args: { layout: "function" },
  render: args => <Review key={args.layout} {...args}/>,
} satisfies Meta<typeof Review>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Ribbon: Story = { args: { layout: "ribbon" } };
export const Harmony: Story = {
  play: async ({ canvas, userEvent }) => {
    const loop = canvas.getByRole("button", { name: "Loop" });
    const seek = canvas.getByRole("slider", { name: "Seek passage" });
    const previous = seek.getAttribute("value");
    const muse = canvas.getByRole("radio", { name: "Muse" });
    await expect(muse).toBeChecked();
    await userEvent.click(loop);
    await userEvent.click(canvas.getByRole("radio", { name: "Previous" }));
    await userEvent.click(muse);
    await expect(loop).toHaveAttribute("aria-pressed", "true");
    await expect(seek).toHaveValue(beats[8].toFixed(3));
    await userEvent.click(loop);
    await expect(loop).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(canvas.getByRole("button", { name: /Bar 8, Fmaj7/ }));
    await expect(canvas.getByRole("heading", { name: "Fmaj7" })).toBeVisible();
    const ruler = canvas.getByRole("group", { name: "Time ruler" });
    const box = ruler.getBoundingClientRect();
    const at = beats[8] + .42;
    await fireEvent.pointerDown(ruler, { button: 0, isPrimary: true, clientX: box.left + box.width * at / duration });
    await fireEvent.pointerUp(ruler, { button: 0, isPrimary: true, clientX: box.left + box.width * at / duration });
    await expect(seek).toHaveValue(at.toFixed(3));
    await expect(canvas.getByRole("heading", { name: "C7" })).toBeVisible();
    await fireEvent.change(seek, { target: { value: previous } });
    await expect(canvas.getByRole("heading", { name: "Fmaj7" })).toBeVisible();
  },
};
export const Chart: Story = { args: { layout: "chart" } };
