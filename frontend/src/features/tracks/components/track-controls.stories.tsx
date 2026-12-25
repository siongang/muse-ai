import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, fn } from 'storybook/test';

import { WaveformRenderer } from '@/features/views/waveform/components/WaveformRenderer';
import { DEFAULT_TRACK_HEIGHT } from './constants';
import { TrackHeader, type TrackHeaderProps } from './TrackHeader';

type TrackArgs = TrackHeaderProps & { waveform: 'Ready' | 'Loading' | 'Unavailable' };

// Deterministic display peaks with quiet gaps and transients. No audio source or clock.
const peaks = Array.from({ length: 720 }, (_, x) => {
  const attack = Math.exp(-(x % 90) / 34);
  const level = x > 320 && x < 360 ? 0.025 : 0.12 + 0.85 * attack;
  return {
    min: -level * (0.72 + 0.28 * Math.sin(x * 3.7)),
    max: level * (0.69 + 0.31 * Math.cos(x * 4.1)),
  };
});

function TrackExample({ waveform, ...args }: TrackArgs) {
  const [mute, setMute] = useState(args.mute);
  const [solo, setSolo] = useState(args.solo);
  const [gain, setGain] = useState(args.gain);
  const [pan, setPan] = useState(args.pan);
  return (
    <figure className="max-w-4xl">
      <div className="flex flex-wrap overflow-hidden rounded-md border border-zinc-700 bg-zinc-950">
        <TrackHeader
          {...args}
          mute={mute}
          solo={solo}
          gain={gain}
          pan={pan}
          onMuteToggle={() => { args.onMuteToggle?.(); setMute(!mute); }}
          onSoloToggle={() => { args.onSoloToggle?.(); setSolo(!solo); }}
          onGainChange={(gain) => { args.onGainChange?.(gain); setGain(gain); }}
          onPanChange={(pan) => { args.onPanChange?.(pan); setPan(pan); }}
        />
        <div className="min-w-0 flex-[1_1_200px] [&_canvas]:w-full!">
          <WaveformRenderer
            audioId="synthetic-peaks"
            width={peaks.length}
            height={DEFAULT_TRACK_HEIGHT}
            peaks={waveform === 'Ready' ? peaks : null}
            loading={waveform === 'Loading'}
          />
        </div>
      </div>
      <figcaption className="mt-3 text-xs text-zinc-300">
        Silent preview · Simulated peaks. Drag volume horizontally and pan vertically, or use the arrow keys.
      </figcaption>
    </figure>
  );
}

const meta = {
  title: 'Legacy/Track controls',
  tags: ['legacy'],
  component: TrackHeader,
  parameters: {
    controls: { include: ['name', 'mute', 'solo', 'gain', 'pan', 'waveform'] },
    docs: {
      description: {
        component: 'Try mute, solo, volume and pan against a synthetic waveform. Changing the initial mix in Controls resets the preview.',
      },
    },
  },
  args: {
    name: 'Piano',
    mute: false,
    solo: false,
    gain: 1,
    pan: 0,
    waveform: 'Ready',
    onMuteToggle: fn(),
    onSoloToggle: fn(),
    onGainChange: fn(),
    onPanChange: fn(),
  },
  argTypes: {
    gain: { control: { type: 'range', min: 0, max: 2, step: 0.01 } },
    pan: { control: { type: 'range', min: -1, max: 1, step: 0.01 } },
    waveform: { control: 'select', options: ['Ready', 'Loading', 'Unavailable'] },
  },
  render: (args) => (
    <TrackExample key={[args.mute, args.solo, args.gain, args.pan].join('/')} {...args} />
  ),
} satisfies Meta<TrackArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Interactive: Story = {
  play: async ({ canvas, userEvent }) => {
    const mute = canvas.getByRole('button', { name: 'Mute' });
    const solo = canvas.getByRole('button', { name: 'Solo' });
    await userEvent.click(mute);
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
    await expect(solo).toHaveAttribute('aria-pressed', 'false');
    await userEvent.keyboard('{Enter}');
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
    await userEvent.tab();
    await expect(solo).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(solo).toHaveAttribute('aria-pressed', 'true');
    await userEvent.keyboard(' ');
    await expect(solo).toHaveAttribute('aria-pressed', 'false');
    await expect(canvas.getByRole('slider', { name: 'Volume' })).toHaveAttribute('aria-valuenow', '1');
  },
};

export const KeyboardNavigation: Story = {
  args: { gain: 0, pan: -1 },
  play: async ({ canvas, userEvent }) => {
    const volume = canvas.getByRole('slider', { name: 'Volume' });
    const pan = canvas.getByRole('slider', { name: 'Pan' });
    canvas.getByRole('button', { name: 'Solo' }).focus();
    await userEvent.tab();
    await expect(volume).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(volume).toHaveAttribute('aria-valuenow', '0.01');
    await userEvent.keyboard('{End}');
    await expect(volume).toHaveAttribute('aria-valuenow', '2');
    await userEvent.keyboard('{Home}');
    await expect(volume).toHaveAttribute('aria-valuenow', '0');
    await userEvent.tab();
    await expect(pan).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    await expect(pan).toHaveAttribute('aria-valuenow', '-0.99');
    await userEvent.keyboard('{End}');
    await expect(pan).toHaveAttribute('aria-valuetext', '100% right');
    await userEvent.keyboard('{Home}');
    await expect(pan).toHaveAttribute('aria-valuetext', '100% left');
  },
};

export const Muted: Story = { args: { mute: true, gain: 0.7 } };
export const Solo: Story = { args: { name: 'Upright bass', solo: true, pan: -0.35 } };
export const Loading: Story = { args: { waveform: 'Loading' } };
export const Unavailable: Story = {
  args: { name: 'Grand piano · Live room microphone', waveform: 'Unavailable' },
};
