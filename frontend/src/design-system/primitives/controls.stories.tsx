import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent } from "storybook/test";
import { IconButton, LevelSlider, ToggleButton, useLevel } from "./index";
import styles from "./controls.stories.module.css";

function Controls({ level, disabled }: { level: number; disabled: boolean }) {
  const [volume, setVolume] = useState(level);
  const [chords, showChords] = useState(true);
  const { toggleMute } = useLevel(volume, setVolume);
  return (
    <div className={styles.tools}>
      <ToggleButton pressed={chords} onPressedChange={showChords} disabled={disabled}>Chords</ToggleButton>
      <IconButton icon="mute" label="Mute piano" pressed={!volume} onClick={toggleMute} disabled={disabled} />
      <LevelSlider label="Piano level" value={volume} onChange={setVolume} disabled={disabled} />
      <output>{Math.round(volume * 100)}%</output>
    </div>
  );
}

const meta = {
  title: "Controls/Buttons and level",
  component: Controls,
  args: { level: 0.8, disabled: false },
  parameters: { layout: "centered" },
  argTypes: { level: { name: "Initial level", control: { type: "range", min: 0, max: 1, step: 0.01 } } },
  render: args => <Controls key={args.level} {...args} />,
} satisfies Meta<typeof Controls>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Interactive: Story = {
  play: async ({ canvas, userEvent }) => {
    const chords = canvas.getByRole("button", { name: "Chords" });
    const mute = canvas.getByRole("button", { name: "Mute piano" });
    const level = canvas.getByRole("slider", { name: "Piano level" });
    chords.focus();
    await userEvent.keyboard(" ");
    await expect(chords).toHaveAttribute("aria-pressed", "false");
    await userEvent.keyboard(" ");
    await userEvent.tab();
    await expect(mute).toHaveFocus();
    const initialValue = level.getAttribute("value");
    await fireEvent.change(level, { target: { value: "0.41" } });
    await userEvent.keyboard("{Enter}");
    await expect(level).toHaveValue("0");
    await expect(mute).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(mute);
    await expect(level).toHaveValue("0.41");
    await expect(level).toHaveAttribute("aria-valuetext", "41%");
    await fireEvent.change(level, { target: { value: initialValue } });
  },
};

export const Unavailable: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("slider")).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Mute piano" })).toBeDisabled();
  },
};
