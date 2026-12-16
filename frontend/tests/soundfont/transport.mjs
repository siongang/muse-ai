import { WorkletSynthesizer } from 'spessasynth_lib';
import { Clock } from '../../src/features/audio-engine/core/clock';

function measure(context, inputs, windows, connectInputs) {
  const meter = new AudioWorkletNode(context, 'measure-audio', {
    numberOfInputs: inputs,
    processorOptions: { windows },
  });
  const result = new Promise(resolve => { meter.port.onmessage = event => resolve(event.data); });
  connectInputs(meter);
  meter.connect(context.destination);
  return result.finally(() => {
    meter.port.close();
    meter.disconnect();
  });
}

export async function measureTransport(context, bank) {
  const synth = new WorkletSynthesizer(context, { effectsEnabled: false });
  const routes = [];
  const route = channel => {
    const gain = context.createGain();
    synth.connectChannel(gain, channel);
    routes.push(gain);
    return gain;
  };

  try {
    await synth.isReady;
    await synth.soundBankManager.addSoundBank(bank.slice(0), 'transport');
    await synth.getSnapshot();

    const original = route(0);
    const oldControl = route(0);
    const reconstructed = route(1);
    const clock = new Clock(context);
    const frame = time => Math.round(time * context.sampleRate);
    const window = (name, input, start, end) => ({ name, input, start: frame(start), end: frame(end) });
    const midi = (time, bytes) => synth.sendMessage(bytes, 0, { time });
    const pedal = (time, channel, value) => midi(time, [0xb0 + channel, 64, value]);
    const kill = (time, channel) => midi(time, [0xb0 + channel, 120, 0]);
    const attack = (time, channel) => midi(time, [0x90 + channel, 69, 105]);
    const release = (time, channel) => midi(time, [0x80 + channel, 69, 0]);

    const period = 0.125;
    const wraps = 100;
    clock.start(0, { loop: { start: 0, end: period }, lead: 0.35 });
    const start = clock.toContextTime(0);
    const end = start + (wraps + 1) * period;
    const spans = [...clock.spansBetween(start, end - 1 / context.sampleRate)];
    const windows = [];
    for (const span of spans) {
      const t = span.contextStart;
      pedal(t, 0, 127);
      attack(t + 0.015, 0);
      release(t + 0.045, 0);
      pedal(t + 0.085, 0, 0);
      kill(t + 0.092, 0);
      windows.push(
        window(`attack${span.occurrence}`, 0, t + 0.010, t + 0.045),
        window(`sustain${span.occurrence}`, 0, t + 0.060, t + 0.080),
        window(`reset${span.occurrence}`, 0, t + 0.105, t + 0.124),
      );
    }

    // An event already sent to the synth stays queued across a transport reset.
    const stale = end + 0.40;
    attack(stale, 0);
    const loop = await measure(context, 1, windows, meter => original.connect(meter));
    original.disconnect();

    const seek = 0.065;
    original.gain.setValueAtTime(0, context.currentTime);
    clock.reset(seek);
    const resetPosition = clock.getCurrentTime();
    clock.start(seek, { lead: 0.08 });
    const restart = clock.toContextTime(seek);
    // The fixture knows A4 was released at 45 ms and pedal lifts at 85 ms.
    // Approximate the continued voice with a new attack and pedal-held release.
    pedal(restart, 1, 127);
    attack(restart, 1);
    release(restart + 0.006, 1);
    pedal(clock.toContextTime(0.085), 1, 0);
    kill(clock.toContextTime(0.092), 1);
    const afterSeek = await measure(context, 3, [
      window('retrigger', 0, restart, restart + 0.022),
      window('retriggerReset', 0, restart + 0.050, restart + 0.070),
      window('staleControl', 1, stale, stale + 0.080),
      window('staleGated', 2, stale, stale + 0.080),
    ], meter => {
      reconstructed.connect(meter, 0, 0);
      oldControl.connect(meter, 0, 1);
      original.connect(meter, 0, 2);
    });

    return {
      wraps, resetPosition, sampleRate: context.sampleRate,
      wrapMeasurements: spans.map(span => {
        const id = span.occurrence;
        const { firstFrame, peak } = loop[`attack${id}`];
        return {
          occurrence: id,
          onsetOffsetFrames: firstFrame < 0 ? null : firstFrame - frame(span.contextStart + 0.015),
          attackPeak: peak,
          sustainPeak: loop[`sustain${id}`].peak,
          resetPeak: loop[`reset${id}`].peak,
        };
      }),
      afterSeek,
    };
  } finally {
    routes.forEach(gain => gain.disconnect());
    synth.destroy();
  }
}
