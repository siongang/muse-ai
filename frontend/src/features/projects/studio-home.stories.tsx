import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";
import { HomeReview, palettes } from "./studio-home-preview";

const meta = {
  title: "Studio/Home",
  component: HomeReview,
  parameters: { workspaceShell: true, layout: "fullscreen" },
} satisfies Meta<typeof HomeReview>;
export default meta;
type Story = StoryObj<typeof meta>;
export const DemoShelf: Story = { args: { palette: "Blend", flow: "B" } };
export const Guided: Story = { args: { ...DemoShelf.args, openOnStart: true }, tags: ["!autodocs"] };
export const QuickStart: Story = { args: { ...Guided.args, flow: "A", compareFlows: true }, tags: ["!autodocs"] };
export const SidePanel: Story = { args: { ...QuickStart.args, flow: "C" }, tags: ["!autodocs"] };
export const NewProject: Story = {
  args: DemoShelf.args,
  tags: ["!autodocs"],
  play: async ({ canvasElement, userEvent }) => {
    const view = within(canvasElement);
    const launch = view.getByRole("button", { name: "New project" });
    await userEvent.click(launch);
    const modal = within(await view.findByRole("dialog"));
    await expect(modal.queryByRole("group", { name: "Compare new project flows" })).toBeNull();
    for (const name of [/Choose a file/, /Paste a link/, /Try a sample/, /Start empty/]) {
      await expect(modal.getByRole("button", { name })).toBeVisible();
    }
    const input = canvasElement.querySelector<HTMLInputElement>('input[type="file"]')!;
    const openPicker = fn((event: MouseEvent) => event.preventDefault());
    input.addEventListener("click", openPicker);
    try {
      await userEvent.click(modal.getByRole("button", { name: /Choose a file/ }));
      const dropZone = modal.getByRole("button", { name: /Drop audio or MIDI here/ });
      await expect(dropZone).toBeVisible();
      await expect(openPicker).not.toHaveBeenCalled();
      await userEvent.click(dropZone);
      await expect(openPicker).toHaveBeenCalledTimes(1);
    } finally {
      input.removeEventListener("click", openPicker);
    }
    await userEvent.click(modal.getByRole("button", { name: "Back" }));
    await userEvent.click(modal.getByRole("button", { name: /Start empty/ }));
    await userEvent.type(modal.getByLabelText("Project name"), "Rehearsal");
    await userEvent.click(modal.getByRole("button", { name: "Back" }));
    await userEvent.click(modal.getByRole("button", { name: /Try a sample/ }));
    await expect(modal.getByLabelText("Project name")).toHaveValue("Rehearsal");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(launch).toHaveFocus());
  },
};
export const ImportShortcut: Story = {
  args: DemoShelf.args,
  tags: ["!autodocs"],
  play: async ({ canvas, userEvent }) => {
    const launch = canvas.getByRole("button", { name: "Import" });
    await userEvent.click(launch);
    await expect(canvas.getByRole("button", { name: /Drop audio or MIDI here/ })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(canvas.getByRole("button", { name: /Choose a file/ })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(launch).toHaveFocus());
  },
};

export const FlowComparison: Story = {
  args: { ...QuickStart.args, openOnStart: false },
  tags: ["!autodocs"],
  play: async ({ canvasElement, userEvent }) => {
    const view = within(canvasElement);
    const launch = view.getByRole("button", { name: "New project" });
    await userEvent.click(launch);
    const modal = within(await view.findByRole("dialog"));
    await userEvent.type(modal.getByRole("textbox", { name: "Recording link" }), "bad");
    await expect(modal.getByRole("alert")).toBeVisible();
    await expect(modal.getByRole("button", { name: "Create project" })).toBeDisabled();
    await userEvent.click(modal.getByRole("button", { name: /Guided/ }));
    await userEvent.click(modal.getByRole("button", { name: /Try a sample/ }));
    await userEvent.type(modal.getByLabelText("Project name"), " 2");
    await userEvent.click(modal.getByRole("button", { name: /Side panel/ }));
    await expect(modal.getByLabelText("Project name")).toHaveValue("Evening session 2");
    await userEvent.click(modal.getByRole("button", { name: "Create project" }));
    await expect(modal.getByRole("status")).toHaveTextContent("Nothing was uploaded or saved");
    await userEvent.click(modal.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(launch).toHaveFocus());
    await userEvent.click(launch);
    const drawer = within(await view.findByRole("dialog"));
    const input = canvasElement.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File([], "empty.mid"));
    await expect(drawer.getByRole("alert")).toHaveTextContent("4 MB");
    await userEvent.upload(input, new File(["test"], "Nocturne.mid"));
    await expect(drawer.getByLabelText("Project name")).toHaveValue("Nocturne");
    await expect(drawer.getByRole("button", { name: "Open MIDI" })).toBeEnabled();
    await expect(drawer.queryByRole("checkbox")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(launch).toHaveFocus());
  },
};
export const WarmColours: Story = { args: { palette: "Warm" } };
export const PracticeColours: Story = { args: { palette: "Practice" } };
export const BlendedColours: Story = { args: { palette: "Blend" } };
export const ColourComparison: Story = {
  args: { palette: "Warm" },
  play: async ({ canvasElement, userEvent }) => {
    const view = within(canvasElement);
    const first = view.getByRole("button", { name: "Star Waltz for Debby" });
    await userEvent.click(first);
    for (const name of palettes) {
      const button = view.getByRole("button", { name });
      await userEvent.click(button);
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(view.getByRole("heading", { name: "Demo projects" })).toBeVisible();
      await expect(first).toHaveAttribute("aria-pressed", "false");
    }
    await userEvent.click(first);
  },
};
export const CompactList: Story = { args: { initial: "B" } };
export const CoverGrid: Story = { args: { initial: "C" } };
export const Compare: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const view = within(canvasElement);
    const input = view.getByRole("searchbox");
    await userEvent.type(input, "Waltz");
    await userEvent.click(view.getByRole("button", { name: "C" }));
    await expect(view.getByText("Waltz for Debby")).toBeVisible();
    await expect(view.queryByText("Sunday rehearsal")).toBeNull();
    await userEvent.clear(input);
    await userEvent.click(view.getByRole("button", { name: "A" }));
  },
};
