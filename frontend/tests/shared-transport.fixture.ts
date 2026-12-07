import { AudioEngine, type SharedTransport } from '../src/features/audio-engine/core';
import {
  prepareClickSource, prepareNoteSource, prepareTransportSession, type PreparedSource,
} from '../src/features/audio-engine/adapters/prepared-sources';

type Onset = { position: number; level: number };
type Sample = { frame: number; level: number };

class OfflinePlaybackContext extends OfflineAudioContext {
  private closed = false;

  override get state(): AudioContextState {
    return this.closed ? 'closed' : 'running';
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

function track(id: string, pan: number) {
  return { id, gain: 1, pan, mute: false, solo: false };
}

function impulses(context: BaseAudioContext, duration: number, onsets: Onset[]): AudioBuffer {
  const buffer = context.createBuffer(1, Math.ceil(duration * context.sampleRate), context.sampleRate);
  for (const { position, level } of onsets) {
    buffer.getChannelData(0)[Math.round(position * context.sampleRate)] = level;
  }
  return buffer;
}

function inspect(signal: Float32Array): Sample[] {
  const result: Sample[] = [];
  for (const [frame, level] of signal.entries()) {
    if (Math.abs(level) > .002) result.push({ frame, level: Math.round(level * 1000) / 1000 });
  }
  return result;
}

function verify(scenario: string, sampleRate: number, observations: Sample[][], expected: Onset[][]) {
  for (const [channel, onsets] of expected.entries()) {
    const wanted = onsets.map(({ position, level }) => ({ frame: Math.round(position * sampleRate), level }));
    const actual = observations[channel];
    if (actual.length !== wanted.length || wanted.some((sample, index) =>
      Math.abs(sample.frame - actual[index].frame) > 1 || Math.abs(sample.level - actual[index].level) > .002
    )) {
      throw new Error(`${scenario} at ${sampleRate} ch${channel}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
    }
  }
}

/** Drive the actual engine through SharedTransport and render its single graph. */
export async function runSharedTransportRenders() {
  const simultaneous = [
    [{ position: .04, level: .5 }, { position: .1, level: .1 }, { position: .12, level: .4 }],
    [{ position: .04, level: .5 }, { position: .11, level: .15 }, { position: .12, level: .35 }],
  ];
  const sought = [
    [{ position: .02, level: .1 }, { position: .04, level: .4 }],
    [{ position: .03, level: .15 }, { position: .04, level: .35 }],
  ];
  const scenarios = [
    { name: 'aligned stems, MIDI and click', expected: simultaneous },
    { name: 'seek into resolved pedal tail', expected: sought },
    { name: 'pause cancels all queued output', expected: [[], []] },
    { name: 'disabling click cancels a queued pulse without stopping stems', expected: [
      simultaneous[0], [simultaneous[1][0], simultaneous[1][2]],
    ] },
    { name: 'mute and solo share the mixer', expected: [[{ position: .04, level: .1 }, { position: .1, level: .1 }], []] },
  ];
  const results: { scenario: string; sampleRate: number; channels: Sample[][] }[] = [];
  for (const sampleRate of [44100, 48000]) {
    for (const { name, expected } of scenarios) {
      const context = new OfflinePlaybackContext(2, Math.round(sampleRate * .23), sampleRate);
      const transport: SharedTransport = new AudioEngine(() => context);
      const makeStem = (id: string, pan: number, level: number): PreparedSource => ({
        ...track(id, pan), kind: 'stem',
        clips: [{
          id: 'recording-span', start: 0, in: 0, duration: .23,
          buffer: impulses(context, .23, [{ position: .04, level }, { position: .12, level }]),
        }],
      });
      // The authored key is released at .065 and pedal lifts at .18.
      // The adapter receives the resolved sounding end and the seek starts after key release.
      const midi = prepareNoteSource(track('piano', -1), [{
        id: 'held-note', pitch: 48, velocity: .8, start: .04, soundEnd: .18,
      }], {
        renderNote: note => impulses(context, note.soundEnd - note.start,
          [{ position: 0, level: .1 }, { position: .06, level: .1 }]),
      });
      const click = prepareClickSource(track('click', 1), [
        { id: 'beat-1', sourceTime: .04 }, { id: 'beat-2', sourceTime: .11 },
      ], impulses(context, .01, [{ position: 0, level: .15 }]));

      try {
        await transport.init();
        transport.loadPreparedSession(prepareTransportSession([
          makeStem('left', -1, .4), makeStem('right', 1, .35), midi, click,
        ]));
        if (!await transport.play()) throw new Error('Transport did not start');
        if (name === 'seek into resolved pedal tail') transport.seek(.08);
        if (name === 'pause cancels all queued output') transport.pause();
        if (name === 'mute and solo share the mixer') {
          transport.setTrackMix('piano', { solo: true });
          transport.setTrackMix('click', { solo: true, mute: true });
          if (transport.getSnapshot().status !== 'playing') throw new Error('Changing mix interrupted playback');
        }
        const disableClick = name === 'disabling click cancels a queued pulse without stopping stems';
        const suspended = disableClick ? context.suspend(.075) : null;
        const rendering = context.startRendering();
        if (suspended) {
          await suspended;
          transport.setTrackMix('click', { mute: true });
          await context.resume();
        }
        const output = await rendering;
        const channels = [0, 1].map(channel => inspect(output.getChannelData(channel)));
        verify(name, sampleRate, channels, expected);
        results.push({ scenario: name, sampleRate, channels });
      } finally {
        transport.dispose();
      }
    }
  }
  return results;
}

export async function runCountInRenders() {
  const results = [];
  for (const sampleRate of [44100, 48000]) {
    for (const scenario of ['one-time count-in', 'repeated count-in', 'pause during count-in']) {
      const context = new OfflinePlaybackContext(2, Math.round(sampleRate * .17), sampleRate);
      const transport = new AudioEngine(() => context);
      const cue = impulses(context, .005, [{ position: 0, level: .2 }]);
      const regular = impulses(context, .005, [{ position: 0, level: .4 }]);
      const stem = impulses(context, .1, [{ position: .05, level: .5 }]);
      const session = prepareTransportSession([
        { ...track('stem', -1), kind: 'stem', clips: [{ id: 'stem', start: 0, in: 0, duration: .1, buffer: stem }] },
        prepareClickSource(track('click', 1), [{ id: 'opening', sourceTime: .05 }], regular),
      ]);
      try {
        await transport.init();
        transport.loadPreparedSession({ ...session, countIn: {
          trackId: 'click', targetSeconds: .05, duration: .04, repeat: scenario === 'repeated count-in',
          pulses: [{ seconds: 0, buffer: cue }, { seconds: .02, buffer: cue }],
        } });
        transport.setLoop({ start: .05, end: .1 });
        if (!await transport.play()) throw new Error('Count-in did not start');
        const pause = scenario === 'pause during count-in' ? context.suspend(.025) : null;
        const rendering = context.startRendering();
        if (pause) {
          await pause;
          if (transport.getCurrentTime() !== .05) throw new Error('Count-in moved the source playhead');
          transport.pause();
          await context.resume();
        }
        const rendered = await rendering;
        const channels = [0, 1].map(channel => inspect(rendered.getChannelData(channel)));
        const media = pause ? [] : scenario === 'repeated count-in' ? [.04, .13] : [.04, .09, .14];
        const cueTimes = scenario === 'repeated count-in' ? [0, .02, .09, .11] : [0, .02];
        verify(scenario, sampleRate, channels, [
          media.map(position => ({ position, level: .5 })),
          [...media.map(position => ({ position, level: .4 })),
            ...cueTimes.map(position => ({ position, level: .2 }))].sort((a, b) => a.position - b.position),
        ]);
        results.push({ scenario, sampleRate, channels });
      } finally {
        transport.dispose();
      }
    }
  }
  return results;
}
