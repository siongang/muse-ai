import type { Preview } from "@storybook/nextjs-vite";
import { themes } from "storybook/theming";
import "../app/globals.css";
import "./preview.css";

const preview: Preview = {
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
    docs: { theme: themes.dark },
    nextjs: { appDirectory: true },
    a11y: { test: "error" },
  },
  decorators: [
    (Story, { parameters }) => (
      <div className="muse-preview dark" data-shell={parameters.workspaceShell || undefined}><Story /></div>
    ),
  ],
};

export default preview;
