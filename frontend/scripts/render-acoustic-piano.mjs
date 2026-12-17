// Render a dry, mono sample for each key from the pinned MS Basic SF3.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { firstPitch, framesForPitch, lastPitch, sampleRate } from '../src/features/audio-engine/adapters/acoustic-piano-layout.mjs';

const [source, coreModule, output] = process.argv.slice(2);
if (!source || !coreModule || !output) {
  throw new Error('Usage: node render-acoustic-piano.mjs source.sf3 /path/to/spessasynth_core/dist/index.js output.flac');
}
const bytes = readFileSync(source);
const sha = createHash('sha256').update(bytes).digest('hex');
if (sha !== '5ea2375e8bd7d8e71def1036978c1621e85b66934169b6a2744b27b9b3c2d99c') {
  throw new Error('The SoundFont SHA-256 does not match the pinned MS Basic bank');
}

const { SoundBankLoader, SpessaSynthProcessor } = await import(coreModule);
const synth = new SpessaSynthProcessor(sampleRate, { effectsEnabled: false });
await synth.ready;
synth.soundBankManager.addSoundBank(SoundBankLoader.fromArrayBuffer(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
), 'ms-basic');
synth.setSystemParameter('effectsEnabled', false);
synth.programChange(0, 0);
const samples = [];
for (let pitch = firstPitch; pitch <= lastPitch; pitch++) {
  synth.stopAll(true);
  const frames = framesForPitch(pitch);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  synth.noteOn(0, pitch, 90);
  for (let start = 0; start < frames; start += 128) {
    synth.process(left, right, start, Math.min(128, frames - start));
  }
  const pcm = Buffer.alloc(frames * 2);
  let peak = 0;
  for (let frame = 0; frame < frames; frame++) {
    const fade = Math.min(1, (frames - frame - 1) / (sampleRate * .11));
    const sample = fade * (left[frame] + right[frame]) * .5;
    peak = Math.max(peak, Math.abs(sample));
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), frame * 2);
  }
  if (peak < .001) throw new Error(`Missing piano sample for MIDI pitch ${pitch}`);
  samples.push(pcm);
}
const encoder = spawnSync('ffmpeg', [
  '-hide_banner', '-loglevel', 'error', '-y',
  '-f', 's16le', '-ac', '1', '-ar', String(sampleRate), '-i', 'pipe:0',
  '-map_metadata', '-1', '-fflags', '+bitexact', '-c:a', 'flac', '-compression_level', '8', output,
], { input: Buffer.concat(samples), stdio: ['pipe', 'inherit', 'inherit'] });
if (encoder.status !== 0) throw encoder.error ?? new Error('FLAC encoding failed');
