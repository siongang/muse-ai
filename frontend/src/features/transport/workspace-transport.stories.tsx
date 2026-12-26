import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";
import { useLevel } from "@/design-system/primitives";
import { previewWaveform } from "../timeline/waveform.fixture";
import { exampleSong } from "@/session/example";
import type { WorkspacePlayer } from "@/session/player";
import { WorkspaceTransport } from "./workspace-transport";

const example = exampleSong();
const recording = { ...example, kind: "audio" as const };
const songs = {
  MIDI: example,
  Transcribed: recording,
  "Audio only": { ...recording, notes: [] },
};

function TransportExample({ media, seconds }: { media: keyof typeof songs; seconds: number }) {
  const song = songs[media];
  const [position, seek] = useState(7.5);
  const [volume, setVolume] = useState(0.8);
  const { toggleMute } = useLevel(volume, setVolume);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [source, setSource] = useState<WorkspacePlayer["source"]>(media === "MIDI" ? "midi" : "recording");
  const [pianoSound, setSound] = useState<WorkspacePlayer["pianoSound"]>("electric");
  const player: WorkspacePlayer = {
    position, seek, volume, setVolume, source, setSource, pianoSound, playing, loop,
    starting: false, soundLoading: false,
    setPianoSound: async sound => setSound(sound),
    toggle: () => setPlaying(!playing),
    pause: () => setPlaying(false),
    toggleLoop: () => setLoop(!loop),
  };
  const start = Math.min(Math.floor(position / seconds) * seconds, song.duration - seconds);
  return (
    <figure>
      <div className="overflow-hidden rounded-t-lg border border-black">
        <WorkspaceTransport waveform={source === "recording" ? previewWaveform : undefined} song={song} toggleMute={toggleMute} player={player} start={start} seconds={seconds} />
      </div>
      <figcaption className="mt-3 text-xs text-zinc-300">
        Silent preview · Playback controls change state. Drag the overview to move the playhead.
      </figcaption>
    </figure>
  );
}

const meta = {
  title: "Workspace/Transport",
  component: TransportExample,
  args: { media: "MIDI", seconds: 4 },
  argTypes: {
    media: { control: "radio", options: Object.keys(songs) },
    seconds: { name: "Visible seconds", control: "inline-radio", options: [1, 2, 4, 8] },
  },
  render: args => <TransportExample key={args.media} {...args} />,
} satisfies Meta<typeof TransportExample>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Midi: Story = {
  name: "MIDI",
  play: async ({ canvas, userEvent }) => {
    const play = canvas.getByRole("button", { name: "Play" });
    play.focus();
    await userEvent.keyboard("{Enter}");
    await expect(play).toHaveAccessibleName("Pause");
    await userEvent.click(play);
    await userEvent.tab();
    const loop = canvas.getByRole("button", { name: "Loop" });
    await expect(loop).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(loop).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard(" ");
    const volume = canvas.getByRole("slider", { name: "Volume" });
    await userEvent.click(canvas.getByRole("button", { name: "Mute" }));
    await expect(volume).toHaveValue("0");
    await userEvent.click(canvas.getByRole("button", { name: "Unmute" }));
    await expect(volume).toHaveValue("0.8");
  },
};

export const Transcribed: Story = {
  args: { media: "Transcribed" },
  play: async ({ canvas, userEvent }) => {
    const original = canvas.getByRole("button", { name: "Original" });
    await expect(original).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: "MIDI" }));
    await expect(original).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(original);
    await expect(canvas.getByRole("slider", { name: "Seek through song" })).toHaveValue("7.5");
  },
};

export const AudioOnly: Story = {
  args: { media: "Audio only" },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByRole("group", { name: "Playback source" })).not.toBeInTheDocument();
    await expect(canvas.queryByRole("combobox")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Return to start" }));
    await expect(canvas.getByRole("slider", { name: "Seek through song" })).toHaveValue("0");
  },
};
