import { addons } from "storybook/manager-api";
import { create } from "storybook/theming";

addons.setConfig({
  layoutCustomisations: {
    showPanel: (state, fallback) => state.storyId?.startsWith("workspace-shell--") ? false : fallback,
  },
  theme: create({
    base: "dark",
    brandTitle: "Muse",
    brandUrl: "./",
    colorSecondary: "#9dcaf3",
    appBg: "#1e1f21",
    appContentBg: "#26272a",
  }),
});
