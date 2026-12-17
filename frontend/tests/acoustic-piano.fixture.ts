import { AudioEngine } from '../src/features/audio-engine/core';
import { prepareTransportSession } from '../src/features/audio-engine/adapters/prepared-sources';
import { loadAcousticPiano } from '../src/features/audio-engine/adapters/acoustic-piano';

class RenderContext extends OfflineAudioContext {
  override get state(): AudioContextState {
    return 'running';
  }

  async close(): Promise<void> {}
}

function peak(data: Float32Array, from: number, to: number, rate: number): number {
  let level = 0;
  for (let index = Math.floor(from * rate); index < Math.floor(to * rate); index++) {
    level = Math.max(level, Math.abs(data[index]));
  }
  return level;
}

export async function run() {
  const rate = 48_000;
  const loadContext = new OfflineAudioContext(1, 1, rate);
  const start = performance.now();
  const bank = await loadAcousticPiano(loadContext, new AbortController().signal);
  const loadMs = performance.now() - start;

  if (bank.get(20) || bank.get(109) || bank.get(60) !== bank.get(60)) {
    throw new Error('Expected 88 acoustic keys and stable per-key buffers');
  }
  for (let pitch = 21; pitch <= 108; pitch++) {
    const buffer = bank.get(pitch)!;
    if (peak(buffer.getChannelData(0), 0, .2, buffer.sampleRate) < .001) {
      throw new Error(`Acoustic key ${pitch} has no audible strike`);
    }
  }

  const results = [];
  for (const cancel of [false, true]) {
    const context = new RenderContext(2, rate / 2, rate);
    const engine = new AudioEngine(() => context);
    try {
      await engine.init();
      engine.loadPreparedSession(prepareTransportSession([{
        id: 'acoustic', kind: 'midi', gain: 1, pan: -1, mute: false, solo: false,
        clips: [
          // Bass key release at .2, pedal lift at 2.22, seek after key release.
          { id: 'pedal-bass', start: .01, in: 0, duration: 2.21, buffer: bank.get(29)! },
          { id: 'future-note', start: 2.38, in: 0, duration: .1, buffer: bank.get(72)! },
        ],
      }]));
      engine.seek(2);
      if (!await engine.play()) throw new Error('Playback failed to start');
      if (cancel) engine.pause();
      const data = (await context.startRendering()).getChannelData(0);
      const sustain = peak(data, .05, .19, rate);
      const afterPedal = peak(data, .27, .35, rate);
      if (cancel ? peak(data, 0, .49, rate) !== 0 : sustain < .0001 || afterPedal !== 0) {
        throw new Error(`Acoustic transport test failed: ${JSON.stringify({ cancel, sustain, afterPedal })}`);
      }
      results.push({ cancel, sustain, afterPedal });
    } finally {
      await engine.dispose();
    }
  }
  return { loadMs, results };
}
