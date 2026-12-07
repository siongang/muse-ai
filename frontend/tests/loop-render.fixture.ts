import { prepareMetronome } from '../src/features/rhythm/metronome';
import { prepareTransportSession } from '../src/features/audio-engine/adapters/prepared-sources';
import { AudioEngine, type Session } from '../src/features/audio-engine/core';
import { Clock } from '../src/features/audio-engine/core/clock';
import { AudioGraph } from '../src/features/audio-engine/core/graph';
import { Scheduler } from '../src/features/audio-engine/core/scheduler';

const loop = { start: .06, end: .12 };

function fixture(output: OfflineAudioContext): { session: Session; buffers: Map<string, AudioBuffer> } {
  const pulse = (seconds: number, markers: number[]) => {
    const buffer = output.createBuffer(1, Math.round(seconds * output.sampleRate), output.sampleRate);
    for (const marker of markers) {
      const frame = Math.round(marker * output.sampleRate);
      buffer.getChannelData(0).fill(.5, frame, frame + 4);
    }
    return buffer;
  };
  const attack = pulse(.01, [0]);
  const click = prepareMetronome('click', { mode: 'follow', map: {
    version: 1, revision: 'loop-click', provenance: { kind: 'authored', source: 'loop fixture' },
    runs: [{ firstPulse: 0, anchors: [{ id: 'beat', seconds: .10 }] }], meters: [],
  } }, { duration: .14, subdivisions: false, gain: 1 },
  { downbeat: attack, pulse: attack, subdivision: attack });
  const prepared = prepareTransportSession([{ ...click, pan: 1 }]);
  return {
    session: {
      masterGain: 1,
      tracks: [
        ...prepared.session.tracks,
        { id: 'stem', clips: [
          { id: 'loop-start', assetId: 'attack', start: loop.start, in: 0, duration: .01 },
          { id: 'loop-end', assetId: 'attack', start: loop.end, in: 0, duration: .01 },
        ], gain: 1, pan: -1, mute: false, solo: false },
        { id: 'held-note', kind: 'midi', clips: [
          { id: 'held', assetId: 'held', start: .04, in: 0, duration: .1 },
        ], gain: 1, pan: 1, mute: false, solo: false },
      ],
    },
    buffers: new Map([...prepared.buffers, ['attack', attack], ['held', pulse(.1, [.04, .09])]]),
  };
}

function compare(rendered: AudioBuffer, expected: number[][], scenario: string) {
  return expected.map((times, channel) => {
    const samples = rendered.getChannelData(channel);
    const observed: number[] = [];
    let active = false;
    for (let frame = 0; frame < samples.length; frame++) {
      const audible = Math.abs(samples[frame]) > .22;
      if (audible && !active) observed.push(frame);
      active = audible;
    }
    const frames = times.map(time => Math.round(time * rendered.sampleRate));
    if (observed.length !== frames.length || frames.some((frame, i) => Math.abs(frame - observed[i]) > 1)) {
      const firstMismatch = frames.findIndex((frame, i) => Math.abs(frame - observed[i]) > 1);
      throw new Error(`${scenario} at ${rendered.sampleRate} Hz, channel ${channel}: ${observed.length}/${frames.length} attacks, first mismatch ${firstMismatch} (expected ${frames[firstMismatch]}, got ${observed[firstMismatch]})`);
    }
    return { attacks: observed.length, maxFrameError: Math.max(0, ...frames.map((frame, i) => Math.abs(frame - observed[i]))) };
  });
}

class OfflinePlaybackContext extends OfflineAudioContext {
  override get state(): AudioContextState { return 'running'; }
  async close(): Promise<void> {}
}

export async function runLoopRenders() {
  const results = [];
  for (const sampleRate of [44100, 48000]) {
    for (const rate of [.5, .75, 1]) {
      const period = (loop.end - loop.start) / rate;
      const end = 101 * period;
      const output = new OfflineAudioContext(2, Math.round(end * sampleRate), sampleRate);
      const { session, buffers } = fixture(output);
      const time = { currentTime: 0, sampleRate };
      const clock = new Clock(time);
      const graph = new AudioGraph(output);
      for (const track of session.tracks) {
        graph.createTrack(track.id);
        graph.setTrackPan(track.id, track.pan);
      }
      let next: (() => void) | undefined;
      const scheduler = new Scheduler(time, graph, clock, session, buffers, {
        setTimeout(callback) { next = callback; return 1; },
        clearTimeout() { next = undefined; },
      });
      clock.start(loop.start, { loop, rate });
      scheduler.start(loop.start);
      // A tick due 25 ms after the first dispatch runs 150 ms late.
      for (let tick = .175; tick < end; tick += .025) {
        time.currentTime = tick;
        next?.();
      }
      const starts = Array.from({ length: 101 }, (_, i) => i * period);
      const channels = compare(await output.startRendering(),
        [starts, starts.flatMap(start => [start + .02 / rate, start + .04 / rate])], `100 wraps at ${rate}× with 150 ms stall`);
      scheduler.stop();
      graph.dispose();
      results.push({ sampleRate, rate, wraps: 100, stallMilliseconds: 150, channels });
    }

    const output = new OfflinePlaybackContext(2, Math.round(.18 * sampleRate), sampleRate);
    const transport = new AudioEngine(() => output);
    try {
      await transport.init();
      transport.loadPreparedSession(fixture(output));
      transport.setLoop(loop);
      const suspended = output.suspend(.09);
      if (!await transport.play()) throw new Error('Loop transport failed to start');
      const rendering = output.startRendering();
      await suspended;
      transport.pause();
      await output.resume();
      const channels = compare(await rendering, [[0, .06], [.02, .04, .08]], 'pause after two rendered occurrences');
      results.push({ sampleRate, rate: 1, pauseAtSeconds: .09, channels });
    } finally {
      transport.dispose();
    }
  }
  return results;
}
