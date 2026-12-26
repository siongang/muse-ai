import { useState, type CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, waitFor, within } from "storybook/test";
import { useLevel } from "@/design-system/primitives";
import { previewWaveform } from "./waveform.fixture";
import { exampleSong } from "@/session/example";
import { prepareNotes } from "@/session/note-index";
import { analyzeChords } from "@/session/harmony";
import { timeLabel } from "@/session/format";
import type { Note } from "@/session/song";
import { PianoTimeline, type PianoTimelineProps } from "./piano-timeline";

const song = exampleSong();
const chords = analyzeChords(song);
const timeline = prepareNotes(song);

function Example(args: PianoTimelineProps) {
  const [volume, setVolume] = useState(args.volume);
  const { toggleMute } = useLevel(volume, setVolume);
  const [position, seek] = useState(args.position);
  const [selected, selectNote] = useState<Note>();
  return (
    <div style={{
      display: "flex", flexDirection: "column", height: args.study ? 420 : 312,
      "--axis": args.study ? "38px" : "clamp(112px, 22vw, 226px)",
    } as CSSProperties}>
      <PianoTimeline {...args} waveform={args.waveform ?? (args.source === "recording" ? previewWaveform : undefined)} position={position} seek={seek}
        volume={volume} setVolume={setVolume} toggleMute={toggleMute} selected={selected} selectNote={selectNote}/>
    </div>
  );
}

const meta = {
  title: "Workspace/Piano timeline",
  component: PianoTimeline,
  parameters: {
    controls: { include: ["study", "showChords", "names", "pedal"] },
    docs: { description: { component: "Inspect the same passage in Practice and Study. This preview is silent." } },
  },
  args: {
    source: "midi", visible: timeline.between(0, 8), bounds: timeline.bounds,
    chords, start: 0, seconds: 8, position: 1.5, study: false,
    showChords: true, names: true, pedal: true, volume: .7,
    seek: fn(), setVolume: fn(), toggleMute: fn(), selectNote: fn(),
  },
  render: (args) => <Example {...args}/>,
} satisfies Meta<typeof PianoTimeline>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Practice: Story = {
  play: async ({ canvas, userEvent }) => {
    const mute = canvas.getByRole("button", { name: "Mute piano" });
    const level = canvas.getByRole("slider", { name: "Piano level" });
    await userEvent.click(mute);
    await expect(level).toHaveValue("0");
    await userEvent.click(mute);
    await expect(level).toHaveValue("0.7");
  },
};

export const Study: Story = {
  args: { study: true },
  play: async ({ canvas, userEvent }) => {
    const chord = chords[1];
    const change = canvas.getByRole("button", { name: chord.symbol + " at " + timeLabel(chord.start, true) });
    await userEvent.click(change);
    await expect(change).toHaveAttribute("aria-current", "true");
    const roll = within(canvas.getByRole("group", { name: "Piano notes" }));
    const [note] = roll.getAllByRole("button");
    await userEvent.click(note);
    await expect(note).toHaveAttribute("aria-pressed", "true");
    await expect(change).toHaveAttribute("aria-current", "true");
  },
};

export const RecordingOnly: Story = {
  args: { source: "recording", visible: [], chords: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Recording waveform" })).toBeVisible();
    await expect(canvas.queryByRole("group", { name: "Piano notes" })).toBeNull();
    const ruler = canvas.getByRole("group", { name: "Time ruler" });
    const box = ruler.getBoundingClientRect();
    await fireEvent.pointerDown(ruler, { button: 0, isPrimary: true, clientX: box.left + box.width * 3.25 / 8 });
    await fireEvent.pointerUp(ruler, { button: 0, isPrimary: true, clientX: box.left + box.width * 3.25 / 8 });
    await expect(canvas.getByRole("slider", { name: "Seek in timeline" })).toHaveValue("3.25");
  },
};

export const Unavailable: Story = {
  args: { ...RecordingOnly.args, waveform: { state: "unavailable" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Waveform unavailable");
    const ruler = canvas.getByRole("group", { name: "Time ruler" });
    const box = ruler.getBoundingClientRect();
    await fireEvent.pointerDown(ruler, { button: 0, isPrimary: true, clientX: box.left + box.width * 3.25 / 8 });
    await fireEvent.pointerUp(ruler, { button: 0, isPrimary: true, clientX: box.left + box.width * 3.25 / 8 });
    await expect(canvas.getByRole("slider", { name: "Seek in timeline" })).toHaveValue("3.25");
  },
};

// Repeat a single symbol at different widths to isolate how the ribbon fits text.
const dense = [[0, .2], [1, 1.78], [2, 5], [9.8, 10]].map(([start, end]) => ({ ...chords[3], start, end }));
export const DenseChords: Story = {
  args: {
    study: true, seconds: 10, chords: dense,
    harmony: { keys: [], labels: new Map(dense.map(chord => [chord, { numeral: "ii7", key: "C major" }])) },
  },
  render: args => <div style={{ width: 538 }}><Example {...args}/></div>,
  play: async ({ canvas, userEvent }) => {
    const ribbon = canvas.getByRole("group", { name: "Chord timeline" });
    const [first, compact, full, last] = within(ribbon).getAllByRole("button");
    await waitFor(() => expect(full.innerText).toContain("ii7"));
    await expect(first.innerText).toBe("");
    await expect(compact.innerText).toBe("Dm7");
    await expect(last.innerText).toBe("");
    await expect(first.getBoundingClientRect().width).toBeCloseTo(10, 0);
    await userEvent.click(compact);
    await userEvent.tab({ shift: true });
    await expect(first).toHaveFocus();
    const hint = first.nextElementSibling!;
    await expect(hint).toBeVisible();
    await expect(hint).toHaveTextContent("Dm7 · ii7");
    await expect(hint.getBoundingClientRect().left).toBeGreaterThanOrEqual(ribbon.getBoundingClientRect().left);
    await userEvent.click(full);
    await userEvent.tab();
    await expect(last).toHaveFocus();
    await expect(last.nextElementSibling).toBeVisible();
    await expect(last.nextElementSibling!.getBoundingClientRect().right).toBeLessThanOrEqual(ribbon.getBoundingClientRect().right);
    await userEvent.keyboard("{Enter}");
    await expect(last).toHaveAttribute("aria-current", "true");
  },
};
