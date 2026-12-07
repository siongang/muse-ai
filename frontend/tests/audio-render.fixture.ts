import { Clock } from '../src/features/audio-engine/core/clock';
import { AudioGraph } from '../src/features/audio-engine/core/graph';
import { Scheduler } from '../src/features/audio-engine/core/scheduler';
export { runCountInRenders, runSharedTransportRenders } from './shared-transport.fixture';
export { runLoopRenders } from './loop-render.fixture';
import type { Clip, Session } from '../src/features/audio-engine/core/types';

/** Render the production graph/scheduler; no app route or physical audio device is involved. */
export async function run() {
  const results: { sampleRate: number; scenario: string; expectedFrames: number[]; observedFrames: number[] }[] = [];
  for (const sampleRate of [44100, 48000]) {
    for (const scenario of ['delayed', 'seek', 'late-buffer', 'stall', 'cancel', '100-epochs']) {
      const output = new OfflineAudioContext(2, Math.round(sampleRate * 2), sampleRate);
      const time = { currentTime: 0, sampleRate };
      const clock = new Clock(time);
      const graph = new AudioGraph(output);
      const pending = new Map<number, () => void>();
      let timerId = 0;
      const timer = {
        setTimeout(callback: () => void) { pending.set(++timerId, callback); return timerId; },
        clearTimeout(id: number) { pending.delete(id); },
      };
      const tick = (contextTime: number) => {
        time.currentTime = contextTime;
        const next = pending.entries().next().value;
        if (!next) throw new Error('Missing scheduler tick');
        pending.delete(next[0]);
        next[1]();
      };
      const impulse = (seconds: number) => {
        const buffer = output.createBuffer(1, sampleRate * 2, sampleRate);
        buffer.getChannelData(0)[Math.round(seconds * sampleRate)] = 1;
        return buffer;
      };
      const clip: Clip = { id: 'impulse', assetId: 'source', start: .21, in: 0, duration: .1 };
      let expected: number[] = [.21];
      let sourceImpulse = 0;
      let origin = 0;
      if (scenario === 'seek') {
        time.currentTime = .1;
        origin = 10;
        Object.assign(clip, { start: 9.9, in: .05, duration: .5 });
        sourceImpulse = .2;
        expected = [.15];
      } else if (scenario === 'late-buffer') {
        Object.assign(clip, { start: .1, in: .2, duration: 1 });
        sourceImpulse = .65;
        expected = [.55];
      } else if (scenario === 'stall') {
        Object.assign(clip, { start: .25, in: .1, duration: 1.5 });
        sourceImpulse = .9;
        expected = [1.05];
      } else if (scenario === 'cancel') {
        expected = [];
      } else if (scenario === '100-epochs') {
        Object.assign(clip, { start: 0, duration: .002 });
        expected = Array.from({ length: 100 }, (_, i) => i * .01);
      }
      // Two aligned stems exercise real summing, gain and pan nodes.
      const session: Session = {
        tracks: ['left', 'right'].map(id => ({
          id, clips: [clip], gain: .3, pan: 0, mute: false, solo: false,
        })), masterGain: 1,
      };
      if (scenario === 'stall') {
        session.tracks[0].clips.push({ id: 'expired', assetId: 'expired', start: .21, in: 0, duration: .1 });
      }
      for (const track of session.tracks) {
        graph.createTrack(track.id);
        graph.setTrackGain(track.id, track.gain);
        graph.setTrackPan(track.id, track.id === "left" ? -1 : 1);
      }
      const buffers = new Map<string, AudioBuffer>();
      if (scenario !== 'late-buffer') buffers.set('source', impulse(sourceImpulse));
      buffers.set('expired', impulse(0));
      const scheduler = new Scheduler(time, graph, clock, session, buffers, timer);
      clock.start(origin);
      scheduler.start(origin);
      if (scenario === 'delayed' || scenario === 'cancel') tick(.025);
      if (scenario === 'late-buffer') { buffers.set('source', impulse(sourceImpulse)); tick(.5); }
      if (scenario === 'stall') tick(1);
      if (scenario === 'cancel') graph.stopAllSources();
      if (scenario === '100-epochs') {
        for (let i = 1; i < 100; i++) {
          scheduler.stop();
          clock.stop();
          time.currentTime = i * .01;
          clock.start(0);
          scheduler.start(0);
        }
      }
      scheduler.stop();
      const rendered = await output.startRendering();
      const channels = [rendered.getChannelData(0), rendered.getChannelData(1)];
      const allFrames: number[][] = [];
      for (const data of channels) {
      const observedFrames: number[] = [];
      let inImpulse = false;
      let peak = 0;
      for (let frame = 0; frame < data.length; frame++) {
        if (Math.abs(data[frame]) > .01) {
          if (!inImpulse) { observedFrames.push(frame); peak = Math.abs(data[frame]); }
          else if (Math.abs(data[frame]) > peak) {
            observedFrames[observedFrames.length - 1] = frame;
            peak = Math.abs(data[frame]);
          }
          inImpulse = true;
        } else inImpulse = false;
      }
      const expectedFrames = expected.map(t => Math.round(t * sampleRate));
      if (observedFrames.length !== expectedFrames.length || observedFrames.some((f, i) => Math.abs(f - expectedFrames[i]) > 1)) {
        throw new Error(`${scenario} at ${sampleRate}: expected ${expectedFrames}, observed ${observedFrames}`);
      }
      allFrames.push(observedFrames);
      }
      results.push({ scenario, sampleRate, expectedFrames: expected.map(t => Math.round(t * sampleRate)), observedFrames: allFrames[0] });
      graph.dispose();
    }
  }
  return results;
}
