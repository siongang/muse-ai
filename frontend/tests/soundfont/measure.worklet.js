/* global AudioWorkletProcessor, currentFrame, registerProcessor */
class MeasureAudio extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.windows = options.processorOptions.windows.map(window => ({ ...window, firstFrame: -1, peak: 0 }));
    this.endFrame = Math.max(...this.windows.map(window => window.end));
  }

  process(inputs, outputs) {
    const blockLength = outputs[0][0].length;
    for (const window of this.windows) {
      const start = Math.max(0, window.start - currentFrame);
      const end = Math.min(blockLength, window.end - currentFrame);
      for (let i = start; i < end; i++) {
        for (const samples of inputs[window.input]) {
          const level = Math.abs(samples[i]);
          if (level > 1e-4 && window.firstFrame < 0) window.firstFrame = currentFrame + i;
          window.peak = Math.max(window.peak, level);
        }
      }
    }
    if (currentFrame + blockLength >= this.endFrame) {
      this.port.postMessage(Object.fromEntries(this.windows.map(({ name, firstFrame, peak }) => [name, { firstFrame, peak }])));
      return false;
    }
    return true;
  }
}

registerProcessor('measure-audio', MeasureAudio);
