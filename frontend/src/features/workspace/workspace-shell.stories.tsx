import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, within } from "storybook/test";
import { previewWaveform } from "../timeline/waveform.fixture";
import { initialLoopRange } from "@/session/loop-range";
import { exampleSong } from "@/session/example";
import type { WorkspaceView } from "./layout";
import type { WorkspacePlayer } from "@/session/player";
import { WorkspaceShell } from "./workspace-shell";
import { ComparisonCanvas } from "./practice-comparison";

const example = exampleSong();
const transcribed = { ...example, kind: "audio" as const };
const songs = { midi: example, transcribed, recording: { ...transcribed, notes: [] } };

function usePreview(initialView: WorkspaceView, media: keyof typeof songs) {
  const song = songs[media];
  const [view, switchView] = useState(initialView);
  const [position, seek] = useState(2.62);
  const [volume, setVolume] = useState(0.8);
  const [phrase, setPhrase] = useState(() => initialLoopRange(song));
  const [loop, setLoop] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [pianoSound, setSound] = useState<WorkspacePlayer["pianoSound"]>("electric");
  const [source, setSource] = useState<WorkspacePlayer["source"]>(song.kind === "audio" ? "recording" : "midi");

  const running = playing && (loop || position < song.duration);
  const start = phrase?.start ?? 0;
  const end = phrase?.end ?? song.duration;
  // Only animate the playhead. Storybook never opens an audio device.
  useEffect(() => {
    if (!running) return;
    let previous = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const delta = (now - previous) / 1000;
      previous = now;
      seek(time => {
        if (!loop) return Math.min(time + delta, song.duration);
        if (time < start || time >= end) return start;
        return start + (time - start + delta) % (end - start);
      });
    }, 40);
    return () => clearInterval(timer);
  }, [running, song.duration, loop, start, end]);

  const player: WorkspacePlayer = {
    position, seek, volume, setVolume, loop, phrase, setPhrase, pianoSound, source, setSource,
    waveform: song.kind === "audio" ? previewWaveform : undefined,
    playing: running, starting: false, soundLoading: false,
    toggleLoop: () => {
      if (!loop && (position < start || position >= end)) seek(start);
      setLoop(!loop);
    },
    pause: () => setPlaying(false),
    toggle: () => {
      if (position >= song.duration) { seek(0); setPlaying(true); }
      else setPlaying(!playing);
    },
    setPianoSound: async sound => setSound(sound),
  };
  return { song, player, view, switchView };
}

function ShellExample({ initialView, media }: { initialView: WorkspaceView; media: keyof typeof songs }) {
  const props = usePreview(initialView, media);
  return <WorkspaceShell {...props}/>;
}

function ComparisonExample({ media }: { media: keyof typeof songs }) {
  const props = usePreview("practice", media);
  return <ComparisonCanvas {...props}/>;
}

const meta = {
  title: "Workspace/Shell",
  component: ShellExample,
  tags: ["!autodocs"],
  parameters: {
    workspaceShell: true, layout: "fullscreen",
    docs: { description: { component: "Silent transport preview with sample recording peaks." } },
  },
  args: { initialView: "practice", media: "midi" },
  render: args => <ShellExample key={args.initialView + args.media} {...args}/>,
} satisfies Meta<typeof ShellExample>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Practice: Story = {
  play: async ({ canvas, userEvent }) => {
    const loop = canvas.getByRole("button", { name: "Loop" });
    const marker = canvas.getByRole("group", { name: "Loop range" });
    const left = canvas.getByRole("slider", { name: "Loop start" });
    const right = canvas.getByRole("slider", { name: "Loop end" });
    await expect(marker).toHaveAttribute("data-active", "false");
    left.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(left).toHaveAttribute("aria-valuenow", "0.05");
    right.focus();
    await userEvent.keyboard("{Shift>}{ArrowLeft}{/Shift}");
    await expect(right).toHaveAttribute("aria-valuenow", "3.5");
    await userEvent.click(loop);
    await expect(marker).toHaveAttribute("data-active", "true");
    const chords = canvas.getByRole("button", { name: "Chords" });
    await userEvent.click(chords);
    await userEvent.click(canvas.getByRole("radio", { name: "Study" }));
    await expect(canvas.getByRole("slider", { name: "Loop end" })).toHaveAttribute("aria-valuenow", "3.5");
    await expect(chords).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("complementary", { name: "Inspector" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Loop" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("radio", { name: "Practice" }));
    await expect(chords).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(chords);
    await userEvent.click(loop);
    loop.blur();
  },
};

export const PracticeComparison: Story = {
  name: "Practice comparison",
  render: args => <ComparisonExample key={args.media} media={args.media}/>,
  play: async ({ canvas, userEvent }) => {
    const a = within(canvas.getByRole("region", { name: "Current Studio" }));
    const b = within(canvas.getByRole("region", { name: "Modern Studio" }));
    const cursor = a.getByRole("slider", { name: "Seek through song" });
    const initial = cursor.getAttribute("value");
    await fireEvent.change(cursor, { target: { value: "4.25" } });
    await expect(b.getByRole("slider", { name: "Seek through song" })).toHaveValue("4.25");
    await fireEvent.change(cursor, { target: { value: initial } });
    const chords = a.getByRole("button", { name: "Chords" });
    await userEvent.click(chords);
    await expect(b.getByRole("button", { name: "Chords" })).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(chords);
    chords.blur();
  },
};

export const RecordingComparison: Story = {
  name: "Recording track comparison",
  args: { media: "recording" },
  render: args => <ComparisonExample key={args.media} media={args.media}/>,
  play: async ({ canvas, userEvent }) => {
    const a = within(canvas.getByRole("region", { name: "Current Studio" }));
    const b = within(canvas.getByRole("region", { name: "Modern Studio" }));
    const slider = b.getByRole("slider", { name: "Seek in timeline" });
    await userEvent.click(a.getByRole("button", { name: "Fit whole song" }));
    await expect(slider).toHaveAttribute("max", String(example.duration));
    await expect(b.getByRole("button", { name: "Zoom out" })).toBeDisabled();
    await userEvent.click(b.getByRole("button", { name: "Zoom in" }));
    await userEvent.click(a.getByRole("button", { name: "Zoom in" }));
    const start = Number(slider.getAttribute("min"));
    const end = Number(slider.getAttribute("max"));
    await expect(end - start).toBeCloseTo(8);
    await expect((2.62 - start) / (end - start)).toBeCloseTo(2.62 / example.duration);
    await expect(slider).toHaveValue("2.62");
  },
};

export const Study: Story = {
  args: { initialView: "study" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Hide inspector" }));
    await expect(canvas.queryByRole("complementary")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "View" }));
    await userEvent.click(canvas.getByRole("button", { name: "Reset layout" }));
    await expect(canvas.getByRole("complementary", { name: "Inspector" })).toBeVisible();
  },
};

export const AudioOnly: Story = {
  args: { media: "recording", initialView: "study" },
  play: async ({ canvas, userEvent }) => {
    const practice = canvas.getByRole("radio", { name: "Practice" });
    const study = canvas.getByRole("radio", { name: "Study" });
    await expect(study).toBeDisabled();
    await expect(practice).toBeChecked();
    await userEvent.click(study);
    practice.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(practice).toBeChecked();
    await expect(canvas.queryByRole("button", { name: "Chords" })).toBeNull();
    await expect(canvas.getByRole("img", { name: "Full recording waveform" })).toBeVisible();
    await expect(canvas.getByRole("img", { name: "Recording waveform" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "MIDI" })).toBeNull();
    const overview = canvas.getByRole("slider", { name: "Seek through song" });
    const ruler = canvas.getByRole("group", { name: "Time ruler" });
    const box = ruler.getBoundingClientRect();
    await fireEvent.pointerDown(ruler, { button: 0, isPrimary: true, clientX: box.left + box.width * 3.25 / 8 });
    await fireEvent.pointerUp(ruler, { button: 0, isPrimary: true, clientX: box.left + box.width * 3.25 / 8 });
    await expect(overview).toHaveValue("3.25");
    await userEvent.click(canvas.getByRole("button", { name: "Return to start" }));
    await expect(overview).toHaveValue("0");
  },
};

export const Transcribed: Story = {
  args: { media: "transcribed" },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("img", { name: "Recording waveform" })).toBeVisible();
    await expect(canvas.queryByRole("group", { name: "Piano notes" })).toBeNull();
    const level = canvas.getByRole("slider", { name: "Volume" });
    await fireEvent.change(level, { target: { value: "0.43" } });
    await userEvent.click(canvas.getByRole("button", { name: "Mute recording" }));
    await expect(level).toHaveValue("0");
    await userEvent.click(canvas.getByRole("button", { name: "Unmute" }));
    await expect(canvas.getByRole("slider", { name: "Recording level" })).toHaveValue("0.43");

    await userEvent.click(canvas.getByRole("button", { name: "MIDI" }));
    await expect(canvas.queryByRole("img", { name: /waveform/ })).toBeNull();
    const lane = within(canvas.getByRole("group", { name: "Piano notes" }));
    const note = lane.getAllByRole("button")[1];
    await userEvent.click(note);
    const playhead = canvas.getByRole("slider", { name: "Seek through song" });
    const position = playhead.getAttribute("value");
    await userEvent.click(canvas.getByRole("radio", { name: "Study" }));
    await expect(canvas.getByText("Selected note")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "MIDI" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("radio", { name: "Practice" }));
    await expect(playhead).toHaveValue(position);
    await expect(canvas.getByRole("slider", { name: "Piano level" })).toHaveValue("0.43");
    await expect(note).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(canvas.getByRole("button", { name: "Original" }));
    await expect(canvas.getByRole("img", { name: "Recording waveform" })).toBeVisible();
    await expect(playhead).toHaveValue(position);
    await expect(level).toHaveValue("0.43");
    await userEvent.click(canvas.getByRole("radio", { name: "Study" }));
    await expect(canvas.getByRole("group", { name: "Piano notes" })).toBeVisible();
    await userEvent.click(canvas.getByRole("radio", { name: "Practice" }));
    await expect(canvas.getByRole("img", { name: "Full recording waveform" })).toBeVisible();
    await fireEvent.change(level, { target: { value: "0.8" } });
    await fireEvent.change(playhead, { target: { value: "2.62" } });
  },
};
