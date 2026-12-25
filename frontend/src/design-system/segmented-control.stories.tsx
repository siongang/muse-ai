import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";
import { SegmentedControl, type SegmentedControlProps } from "./segmented-control";

function Example(props: SegmentedControlProps) {
  const [value, setValue] = useState(props.value);
  return (
    <SegmentedControl {...props} value={value} onChange={(next) => {
      setValue(next);
      props.onChange(next);
    }} />
  );
}

const meta = {
  title: "Controls/Segmented control",
  component: SegmentedControl,
  parameters: { layout: "centered" },
  args: {
    label: "Workspace",
    options: [
      { value: "practice", label: "Practice" },
      { value: "study", label: "Study" },
    ],
    value: "practice",
    onChange: fn(),
  },
  argTypes: { value: { name: "Initial selection" } },
  render: (args) => <Example key={args.value} {...args} />,
} satisfies Meta<typeof SegmentedControl>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Workspace: Story = {
  play: async ({ canvas, userEvent }) => {
    const practice = canvas.getByRole("radio", { name: "Practice" });
    const study = canvas.getByRole("radio", { name: "Study" });
    await userEvent.click(study);
    await expect(study).toBeChecked();
    await userEvent.keyboard("{ArrowLeft}");
    await expect(practice).toBeChecked();
    await expect(practice).toHaveFocus();
  },
};

export const PianoTrack: Story = {
  args: {
    label: "Piano track display",
    options: [
      { value: "waveform", label: "Waveform" },
      { value: "notes", label: "Notes" },
    ],
    value: "notes",
  },
};

export const AwaitingTranscription: Story = {
  args: {
    label: "Piano track display",
    options: [
      { value: "waveform", label: "Waveform" },
      { value: "notes", label: "Notes", disabled: true },
    ],
    value: "waveform",
  },
  play: async ({ canvas, userEvent }) => {
    const notes = canvas.getByRole("radio", { name: "Notes" });
    await expect(notes).toBeDisabled();
    await userEvent.click(notes);
    await expect(canvas.getByRole("radio", { name: "Waveform" })).toBeChecked();
  },
};

export const Blend: Story = {
  args: {
    appearance: "blend",
    label: "Starting point",
    value: "file",
    options: ["File", "Link", "Sample", "Empty"].map(label => ({ label, value: label.toLowerCase() })),
  },
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("radio", { name: "File" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("radio", { name: "Link" })).toBeChecked();
  },
};
