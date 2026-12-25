import type { Meta, StoryObj } from "@storybook/nextjs-vite";

const groups = [
  { title: "Surfaces", names: ["canvas", "guide", "panel", "recess", "tool-bar", "transport"] },
  { title: "Controls", names: ["control", "raised", "button", "focus", "focus-dark", "loop"] },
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
      <h2 className="mt-5 mb-2 font-medium">Type scale</h2>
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
