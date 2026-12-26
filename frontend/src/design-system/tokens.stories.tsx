import type { Meta, StoryObj } from "@storybook/nextjs-vite";

const groups = [
  { title: "Surfaces", names: ["canvas", "guide", "panel", "recess", "tool-bar", "transport"] },
  { title: "Controls", names: ["control", "raised", "button", "focus", "focus-dark", "loop"] },
  { title: "Blend · projects", names: ["home-canvas", "home-sidebar", "home-panel", "home-line", "home-text", "text-muted", "home-action", "home-action-ink", "blue", "home-selection", "active", "focus"] },
  { title: "Timeline", names: ["clip", "clip-note", "study-grid", "study-note", "active", "playhead"] },
  { title: "Keyboard", names: ["key-white", "key-white-pressed", "key-white-held", "key-black", "key-black-pressed", "key-black-held"] },
];

function StudioTokens() {
  return (
    <article style={{ fontFamily: "var(--muse-font)", color: "var(--muse-text)", background: "var(--muse-canvas)" }}>
      <h1 className="text-lg font-semibold">Studio foundations</h1>
      {groups.map(({ title, names }) => (
        <section key={title} className="mt-5">
          <h2 className="mb-2 font-medium">{title}</h2>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {names.map(name => (
              <div key={name}>
                <dt className="font-mono text-xs break-all text-[var(--muse-text-secondary)]">--muse-{name}</dt>
                <dd className="mt-1 h-10 rounded border border-white/20" style={{ background: `var(--muse-${name})` }}>
                  <span className="sr-only">{name} swatch</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <h2 className="mt-5 mb-2 font-medium">Audio track</h2>
      <div className="flex items-center px-4" style={{ height: "var(--muse-track-height)", background: "var(--muse-track)" }}>
        <code>--muse-track-height</code>
      </div>
      <h2 className="mt-5 mb-2 font-medium">Spacing</h2>
      <div className="flex flex-wrap gap-4">
        {["half", 1, 2, 3, 4, 5, 6, 8, 9, 10, 12].map(step => (
          <div key={step} className="grid gap-1 text-xs">
            <code>space-{step}</code>
            <span className="h-2 bg-[var(--muse-blue)]" style={{ width: `var(--muse-space-${step})` }} />
          </div>
        ))}
      </div>
      <h2 className="mt-5 mb-2 font-medium">Type scale</h2>
      <p style={{ fontSize: "var(--muse-home-title)", fontWeight: 660, letterSpacing: "-.052em" }}>Projects</p>
      <p style={{ fontSize: "var(--muse-home-section)", fontWeight: 610, letterSpacing: "-.034em" }}>Your projects</p>
      {["micro", "xs", "sm", "md", "lg"].map(size => (
        <p key={size} className="flex items-baseline gap-3 tabular-nums" style={{ fontSize: `var(--muse-size-${size})` }}>
          <code className="w-36 text-xs text-[var(--muse-text-secondary)]">--muse-size-{size}</code>
          <span>Grand piano · 01:03.24</span>
        </p>
      ))}
    </article>
  );
}

const meta = {
  title: "Foundations/Studio",
  component: StudioTokens,
  tags: ["!autodocs"],
} satisfies Meta<typeof StudioTokens>;

export default meta;

export const Tokens: StoryObj<typeof meta> = {};
