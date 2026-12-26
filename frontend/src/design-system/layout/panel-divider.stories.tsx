import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";
import { PanelDivider, type PanelDividerProps } from "./panel-divider";
import { usePanelSizes } from "./use-panel-sizes";

function SplitView({ onResize, ...props }: PanelDividerProps) {
  const { style, resize } = usePanelSizes<"tools">();
  return (
    <div style={{ ...style, display: "flex", height: 160, maxWidth: 620 }}>
      <div style={{
        position: "relative", background: "var(--muse-recess, #141518)", padding: 16,
        width: "clamp(25%, var(--size-tools, 40%), 70%)",
      }}>
        Tools
        <PanelDivider {...props} onResize={size => {
          resize("tools", size);
          onResize(size);
        }}/>
      </div>
      <div style={{ flex: 1, background: "var(--muse-tool-bar, #46474a)", padding: 16 }}>Timeline</div>
    </div>
  );
}

const meta = {
  title: "Controls/Panel divider",
  component: PanelDivider,
  args: { label: "Resize tools", edge: "right", onResize: fn() },
  parameters: {
    controls: { disable: true },
    docs: { description: { component: "Drag a pane edge or use the arrow keys. Hold Shift for one-pixel changes. Double-click or press Home to restore the default." } },
  },
} satisfies Meta<typeof PanelDivider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Split: Story = {
  render: args => <SplitView {...args}/>,
  play: async ({ canvas, userEvent }) => {
    const handle = canvas.getByRole("separator", { name: "Resize tools" });
    const width = () => handle.parentElement!.offsetWidth;
    const initial = width();
    handle.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(width()).toBe(initial + 12);
    await userEvent.keyboard("{Shift>}{ArrowLeft}{/Shift}");
    await expect(width()).toBe(initial + 11);
    await userEvent.keyboard("{Home}");
    await expect(width()).toBe(initial);
    await expect(handle).toHaveFocus();
  },
};
