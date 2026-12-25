import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";
import { exampleSong } from "../../study/example";
import { analyzeChords, pitchName } from "../../study/harmony";
import { timeLabel } from "../../study/study-format";
import { Divider, usePanelSizes } from "../divider";
import { ChordGuide, Keyboard, PassageStaff } from "./index";

const song = exampleSong();
const chords = analyzeChords(song);

function PianoGuideExample({ mode, start }: { mode: "Chords" | "Passage" | "No estimate"; start: number }) {
  const [position, seek] = useState(start);
  const [selected, setSelected] = useState<number>();
  const { style, resize } = usePanelSizes();
  const sounding = song.notes.filter(note => note.start <= position && note.soundEnd > position);
  const pressed = sounding.filter(note => note.end > position).map(note => note.pitch);
  const held = sounding.filter(note => note.end <= position).map(note => note.pitch);
  const seconds = 8;
  const windowStart = Math.min(song.duration - seconds, Math.floor(position / seconds) * seconds);

  return (
    <figure className="max-w-6xl" style={style}>
      <div style={{ background: "#26272a", overflow: "hidden", borderRadius: 8, fontSize: 13 }}>
        <div style={{ height: 165 }}>
          {mode === "Passage" ? (
            <PassageStaff notes={song.notes} start={windowStart} seconds={seconds}
              position={position} seek={time => { setSelected(undefined); seek(time); }}
              selectNote={note => { setSelected(note.pitch); seek(note.start); }}/>
          ) : (
            <ChordGuide chords={mode === "No estimate" ? [] : chords} position={position} seek={seek}
              showChords showStaff divider={<Divider panel="harmony" edge="right" resize={resize}/>}/>
          )}
        </div>
        <div style={{ height: 105, padding: "8px 12px" }}><Keyboard pressed={pressed} held={held}/></div>
      </div>
      <figcaption className="mt-3 flex items-center gap-4 text-xs text-zinc-300">
        <span>Silent example</span>
        <input type="range" className="min-w-0 flex-1 accent-sky-300" aria-label="Position in example"
          min={0} max={song.duration} step={0.001} value={position}
          onChange={event => { setSelected(undefined); seek(event.currentTarget.valueAsNumber); }}/>
        {selected !== undefined && <span>Selected {pitchName(selected)}</span>}
        <span className="tabular-nums">{timeLabel(position, true)}</span>
      </figcaption>
    </figure>
  );
}

const meta = {
  title: "Workspace/Piano guide",
  component: PianoGuideExample,
  parameters: {
    docs: { description: { component: "Seek through the built-in example, jump to the next chord or select a note on the passage staff. The keyboard distinguishes pressed keys from pedal sustain." } },
  },
  render: args => <PianoGuideExample key={args.start + args.mode} {...args}/>,
  args: { mode: "Chords", start: 0.8 },
  argTypes: { start: { control: { type: "range", min: 0, max: song.duration, step: 0.01 } } },
} satisfies Meta<typeof PianoGuideExample>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ChordAndKeys: Story = {
  play: async ({ canvas, userEvent }) => {
    const next = chords[1];
    await userEvent.click(canvas.getByRole("button", { name: "Next " + next.symbol }));
    await expect(canvas.getByRole("img", { name: /Chord diagram for Em7/ })).toBeVisible();
    await expect(canvas.getByRole("slider")).toHaveValue(String(next.start));
  },
};

export const PedalSustain: Story = {
  args: { start: 1.84 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: /Pedal/ })).toBeVisible();
    await expect(canvas.getByText("Last estimate")).toBeVisible();
  },
};

export const NoEstimate: Story = {
  args: { mode: "No estimate" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /Next/ })).toBeDisabled();
    await expect(canvas.getByRole("img", { name: /Pressed/ })).toBeVisible();
  },
};

export const Passage: Story = {
  args: { mode: "Passage" },
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("button", { name: "Staff note F2 at 00:00.00" }).focus();
    await userEvent.keyboard("{ArrowRight}{Enter}");
    await expect(canvas.getByText("Selected C3")).toBeVisible();
  },
};
