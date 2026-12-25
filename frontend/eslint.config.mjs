import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Controls and song data must be usable in isolation. Only the route adapter
  // needs to know how a recording is loaded or an audio player is created.
  ...["design-system", "session"].map(layer => {
    const other = layer === "session" ? "design-system" : "session";
    return {
      files: [`src/${layer}/**/*.{ts,tsx}`],
      rules: {
        "no-restricted-imports": ["error", { patterns: [{
          regex: `(^|/)(features|adapters|api-client|app|${other})(/|$)`,
          message: `Keep ${layer} independent of ${other}, routes, feature views and network adapters.`,
        }] }],
      },
    };
  }),
  {
    files: ["src/features/{workspace,piano,notation,harmony,inspector,timeline,video,transport}/**/*.{ts,tsx}"],
    ignores: ["src/features/workspace/song-workspace.tsx", "src/features/transport/components/TransportBar.tsx"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        regex: "(^|/)(study|audio-engine|adapters|api-client)(/|$)",
        message: "Pass data and commands from SongWorkspace instead of calling playback or import adapters here.",
      }] }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "storybook-static/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
