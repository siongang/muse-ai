import { useState, type ComponentProps } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";
import { pitchName } from "@/session/harmony";
import { PianoKeyboard } from "./piano-views";
import styles from "./study.module.css";

function KeyboardExample(args: ComponentProps<typeof PianoKeyboard>) {
  const [full, setFull] = useState(args.full);
  const [selectedPitch, setSelectedPitch] = useState(60);
  return (
    <figure>
      <div className={styles.workspace + " rounded-md px-1 py-3 sm:px-4"} style={{ minHeight: 0 }}>
        <PianoKeyboard
          {...args}
          full={full}
          selectedPitch={selectedPitch}
          onToggleRange={() => {
            args.onToggleRange();
            setFull(!full);
          }}
          onAudition={(pitches) => {
            args.onAudition(pitches);
            setSelectedPitch(pitches[0]);
          }}
        />
      </div>
      <figcaption className="mt-3 text-xs text-zinc-300">
        Silent preview · Click a key or use the arrow keys and Enter. Selected {pitchName(selectedPitch)}.
      </figcaption>
    </figure>
  );
}

const meta = {
  title: "Legacy/Piano keyboard",
  tags: ["legacy"],
  component: PianoKeyboard,
  parameters: {
    controls: { include: ["full", "variant", "Start with 88 keys", "Layout"] },
    docs: {
      description: {
        component: "Compare pressed keys, pedal sustain and the selected note. Click a key or use the arrow keys and Enter. This preview records audition requests silently.",
      },
    },
  },
  args: {
    bounds: [48, 76],
    full: false,
    variant: "stage",
    activePitches: new Map<number, "pressed" | "held">([
      [48, "held"], [55, "held"], [64, "pressed"], [70, "pressed"],
    ]),
    labelPitch: pitchName,
    onToggleRange: fn(),
    onAudition: fn(),
  },
  argTypes: {
    full: { name: "Start with 88 keys", control: "boolean" },
    variant: { name: "Layout", options: ["stage", "roll"], control: "inline-radio" },
  },
  render: (args) => <KeyboardExample key={String(args.full)} {...args} />,
} satisfies Meta<typeof PianoKeyboard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PressedAndHeld: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Play C3" })).toHaveAttribute("data-activity", "held");
    await expect(canvas.getByRole("button", { name: "Play E4" })).toHaveAttribute("data-activity", "pressed");
  },
};

export const FullRange: Story = {
  args: { full: true, variant: "roll" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Focus" }));
    await expect(canvas.getAllByRole("button", { name: /^Play / })).toHaveLength(49);
    await userEvent.click(canvas.getByRole("button", { name: "88 keys" }));
    await expect(canvas.getAllByRole("button", { name: /^Play / })).toHaveLength(88);
  },
};

export const KeyboardNavigation: Story = {
  args: { activePitches: new Map() },
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("button", { name: "Play C4" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    const blackKey = canvas.getByRole("button", { name: "Play D♭4" });
    await expect(blackKey).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(blackKey).toHaveAttribute("data-selected", "true");
  },
};
