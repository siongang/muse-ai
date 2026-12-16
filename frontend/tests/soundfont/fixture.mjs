import { WorkletSynthesizer } from 'spessasynth_lib';
import { measureTransport } from './transport.mjs';

async function measureBank(context, bank) {
  const loadStarted = performance.now();
  const synth = new WorkletSynthesizer(context, { effectsEnabled: false });
  await synth.isReady;
  await synth.soundBankManager.addSoundBank(bank.slice(0), 'evaluation');
  await synth.getSnapshot();
  const readyMs = performance.now() - loadStarted;

  const epoch = context.currentTime + 0.35;
  const start = epoch + 0.10;
  const sampleRate = context.sampleRate;
  const frame = time => Math.round(time * sampleRate);
  const window = (name, input, startTime, endTime) => ({ name, input, start: frame(epoch + startTime), end: frame(epoch + endTime) });
  const meter = new AudioWorkletNode(context, 'measure-audio', {
    numberOfInputs: 7,
    processorOptions: {
      windows: [
        window('piano', 0, 0.07, 0.20),
        window('part', 1, 0.07, 0.20),
        window('click', 2, 0.07, 0.20),
        window('sample', 3, 0.07, 0.20),
        window('sustain', 0, 0.22, 0.29),
        window('noPedalAfterRelease', 6, 0.22, 0.29),
        window('pedalUpTail', 0, 0.55, 0.63),
        window('noPedalTail', 6, 0.55, 0.63),
        window('stoppedFuture', 4, 0.41, 0.54),
        window('gatedFuture', 5, 0.41, 0.54),
      ],
    },
  });
  // The measurement node emits silence. The device is not part of the timing measurement.
  meter.connect(context.destination);
  const tapPart = (channel, input, gain = 1) => {
    const track = context.createGain();
    track.gain.value = gain;
    synth.connectChannel(track, channel);
    track.connect(meter, 0, input);
    return track;
  };
  tapPart(0, 0);
  tapPart(1, 1, 0.5);
  tapPart(3, 6);
  tapPart(2, 4);
  const gated = tapPart(2, 5);
  gated.gain.setValueAtTime(0, epoch + 0.32);

  const buffer = (duration, render) => {
    const clip = context.createBuffer(1, Math.ceil(sampleRate * duration), sampleRate);
    const data = clip.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = render(i);
    return clip;
  };
  const play = (clip, input) => {
    const source = context.createBufferSource();
    source.buffer = clip;
    source.connect(meter, 0, input);
    source.start(start);
  };
  play(buffer(0.01, index => index === 0 ? 1 : 0), 2);
  const sample = buffer(0.18, index => {
    const seconds = index / sampleRate;
    return Math.cos(2 * Math.PI * 440 * seconds) * Math.exp(-22 * seconds) * 0.25;
  });
  play(sample, 3);

  const midi = (time, bytes) => synth.sendMessage(bytes, 0, { time });
  midi(epoch + 0.06, [0xc1, 4]);
  midi(epoch + 0.08, [0xb0, 64, 127]);
  midi(start, [0x90, 69, 105]);
  midi(start, [0x91, 60, 105]);
  midi(start, [0x93, 69, 105]);
  midi(epoch + 0.16, [0x80, 69, 0]);
  midi(epoch + 0.16, [0x83, 69, 0]);
  midi(epoch + 0.19, [0x81, 60, 0]);
  midi(epoch + 0.31, [0xb0, 64, 0]);
  midi(epoch + 0.44, [0x92, 64, 110]);
  // Test whether stopping now cancels the notes already queued for future frames.
  synth.stopAll(true);

  const measurements = await new Promise(resolve => { meter.port.onmessage = event => resolve(event.data); });
  meter.disconnect();
  synth.destroy();
  const { click, piano, part, sample: sampled, sustain, noPedalAfterRelease, pedalUpTail, noPedalTail, stoppedFuture, gatedFuture } = measurements;
  return {
    sampleRate, readyMs,
    clickFrame: click.firstFrame,
    sampleFrame: sampled.firstFrame,
    pianoOnsetFrames: piano.firstFrame,
    secondPartOnsetFrames: part.firstFrame,
    pianoMinusClickFrames: piano.firstFrame - click.firstFrame,
    secondPartMinusClickFrames: part.firstFrame - click.firstFrame,
    sampleMinusClickFrames: sampled.firstFrame - click.firstFrame,
    sustainedPeak: sustain.peak,
    noPedalAfterReleasePeak: noPedalAfterRelease.peak,
    pedalUpTailPeak: pedalUpTail.peak,
    noPedalTailPeak: noPedalTail.peak,
    stopAllFuturePeak: stoppedFuture.peak,
    gatedFuturePeak: gatedFuture.peak,
  };
}

document.querySelector('#start').addEventListener('click', async () => {
  const context = new AudioContext();
  try {
    await context.resume();
    const bank = await (await fetch('/bank.sf2')).arrayBuffer();
    await context.audioWorklet.addModule('/synth.js');
    await context.audioWorklet.addModule('/measure.js');
    const renders = [];
    for (let take = 0; take < 3; take++) renders.push(await measureBank(context, bank));
    window.soundfontEvidence = { renders, transport: await measureTransport(context, bank) };
  } catch (error) {
    window.soundfontEvidence = { error: String(error) };
  } finally {
    await context.close();
  }
});
