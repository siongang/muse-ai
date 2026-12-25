import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, within } from "storybook/test";
import { previewWaveform } from "../timeline/waveform.fixture";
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
  const [loop, setLoop] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [pianoSound, setSound] = useState<WorkspacePlayer["pianoSound"]>("electric");
  const [source, setSource] = useState<WorkspacePlayer["source"]>(song.kind === "audio" ? "recording" : "midi");

  const running = playing && position < song.duration;
  // Only animate the playhead. Storybook never opens an audio device.
  useEffect(() => {
    if (!running) return;
    let previous = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const delta = (now - previous) / 1000;
      previous = now;
      seek(time => loop ? (time + delta) % song.duration : Math.min(time + delta, song.duration));
    }, 40);
    return () => clearInterval(timer);
  }, [running, song.duration, loop]);

  const player: WorkspacePlayer = {
    position, seek, volume, setVolume, loop, pianoSound, source, setSource,
    waveform: song.kind === "audio" ? previewWaveform : undefined,
    playing: running, starting: false, soundLoading: false,
    toggleLoop: () => setLoop(!loop),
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
  return <WorkspaceShell preview {...props}/>;
}

function ComparisonExample() {
  const props = usePreview("practice", "midi");
  return <ComparisonCanvas {...props}/>;
}

const meta = {
  title: "Workspace/Shell",
  component: ShellExample,
  tags: ["!autodocs"],
  parameters: { workspaceShell: true, layout: "fullscreen" },
  args: { initialView: "practice", media: "midi" },
  render: args => <ShellExample key={args.initialView + args.media} {...args}/>,
} satisfies Meta<typeof ShellExample>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Practice: Story = {
  play: async ({ canvas, userEvent }) => {
    const loop = canvas.getByRole("button", { name: "Loop" });
    await userEvent.click(loop);
    const chords = canvas.getByRole("button", { name: "Chords" });
    await userEvent.click(chords);
    await userEvent.click(canvas.getByRole("radio", { name: "Study" }));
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
  render: () => <ComparisonExample/>,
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
  args: { media: "recording" },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByRole("button", { name: "Chords" })).toBeNull();
    await expect(canvas.getByRole("img", { name: "Full recording waveform" })).toBeVisible();
    await expect(canvas.getByRole("img", { name: "Recording waveform" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "MIDI" })).toBeNull();
    const overview = canvas.getByRole("slider", { name: "Seek through song" });
    await userEvent.click(canvas.getByRole("button", { name: "Seek to 00:03.00" }));
    await expect(overview).toHaveValue("3");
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
