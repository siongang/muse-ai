import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";
import { Icon } from "../icons";
import { ActionButton } from "./buttons";

const meta = {
  title: "Controls/Actions",
  component: ActionButton,
  parameters: { layout: "centered" },
  render: args => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--muse-space-2)" }}>
      <ActionButton><Icon name="import" />Import</ActionButton>
      <ActionButton {...args} tone="primary"><Icon name="plus" />New project</ActionButton>
    </div>
  ),
} satisfies Meta<typeof ActionButton>;
export default meta;

export const Default: StoryObj<typeof meta> = {
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("button", { name: "Import" }).focus();
    await userEvent.tab();
    const primary = canvas.getByRole("button", { name: "New project" });
    await expect(primary).toHaveFocus();
    await expect(primary).toHaveAttribute("type", "button");
  },
};
export const Disabled: StoryObj<typeof meta> = { args: { disabled: true } };
