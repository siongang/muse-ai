import type { TransportLoop } from './transport';

// The browser context uses the default Web Audio render quantum.
export const minimumLoopSeconds = (sampleRate: number): number => 128 / sampleRate;

export function enterLoop(position: number, loop: TransportLoop | null): number {
  return loop && (position < loop.start || position >= loop.end) ? loop.start : position;
}

interface PlaybackSpan {
  readonly occurrence: number;
  readonly contextStart: number;
  readonly contextEnd: number;
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly rate: number;
}

/** Maps a fixed audio clock epoch to linear source time and half-open loop occurrences. */
export class Clock {
  private startTime = 0;
  private startOffset = 0;
  private rate = 1;
  private loop: TransportLoop | null = null;
  private firstWrap = Infinity;
  private loopPeriod = Infinity;
  private running = false;

  constructor(private readonly ctx: Pick<BaseAudioContext, 'currentTime' | 'sampleRate'>) {}

  start(timelineSeconds: number, { loop = null, rate = 1 }: {
    loop?: TransportLoop | null;
    rate?: number;
  } = {}): void {
    if (!Number.isFinite(rate) || rate <= 0) throw new RangeError('Clock rate must be finite and positive');
    const startTime = this.ctx.currentTime;
    const startOffset = enterLoop(timelineSeconds, loop);
    const firstWrap = loop ? startTime + (loop.end - startOffset) / rate : Infinity;
    const loopPeriod = loop ? (loop.end - loop.start) / rate : Infinity;
    if (loop && (!Number.isFinite(firstWrap) || !Number.isFinite(loopPeriod) ||
        loopPeriod < minimumLoopSeconds(this.ctx.sampleRate) || firstWrap + loopPeriod <= firstWrap)) {
      throw new RangeError('Loop period must span a render quantum and be representable on the audio clock');
    }

    this.startTime = startTime;
    this.startOffset = startOffset;
    this.rate = rate;
    this.loop = loop;
    this.firstWrap = firstWrap;
    this.loopPeriod = loopPeriod;
    this.running = true;
  }

  stop(): number {
    const currentTime = this.getCurrentTime();
    this.startOffset = currentTime;
    this.running = false;
    return currentTime;
  }

  getCurrentTime(): number {
    return this.toTimelineTime(this.ctx.currentTime);
  }

  toTimelineTime(contextTime: number): number {
    if (!this.running) return this.startOffset;
    const linearPosition = this.startOffset + (contextTime - this.startTime) * this.rate;
    if (!this.loop) return linearPosition;
    if (contextTime < this.firstWrap) return enterLoop(linearPosition, this.loop);
    const index = this.loopIndex(contextTime);
    if (!Number.isSafeInteger(index + 1)) return this.loop.start;
    return enterLoop(this.loop.start + (contextTime - this.wrapTime(index)) * this.rate, this.loop);
  }

  /** Invert the initial linear segment. Repeated positions use the span's own context origin. */
  toContextTime(timelineSeconds: number): number {
    if (!this.running) throw new Error('Cannot schedule against a stopped clock');
    return this.startTime + (timelineSeconds - this.startOffset) / this.rate;
  }

  *spansBetween(contextStart: number, contextEnd: number): Iterable<PlaybackSpan> {
    if (!this.running || contextEnd <= contextStart) return;

    if (contextStart < this.firstWrap && contextEnd > this.startTime) {
      yield {
        occurrence: 0, contextStart: this.startTime, contextEnd: this.firstWrap,
        sourceStart: this.startOffset, sourceEnd: this.loop?.end ?? Infinity, rate: this.rate,
      };
    }

    if (!this.loop || contextEnd <= this.firstWrap) return;
    for (let index = this.loopIndex(Math.max(contextStart, this.firstWrap));
         Number.isSafeInteger(index + 1); index++) {
      const start = this.wrapTime(index);
      const end = this.wrapTime(index + 1);
      if (start >= contextEnd || end <= start) break;
      yield {
        occurrence: index + 1, contextStart: start, contextEnd: end,
        sourceStart: this.loop.start, sourceEnd: this.loop.end, rate: this.rate,
      };
    }
  }

  /** Derive every boundary from the epoch and occurrence number, avoiding accumulated rounding. */
  private wrapTime(index: number): number {
    return this.firstWrap + index * this.loopPeriod;
  }

  private loopIndex(contextTime: number): number {
    const index = Math.floor((contextTime - this.firstWrap) / this.loopPeriod);
    if (!Number.isSafeInteger(index + 1)) return index;
    // Division can round to the neighboring integer at a boundary.
    if (contextTime >= this.wrapTime(index + 1)) return index + 1;
    if (index > 0 && contextTime < this.wrapTime(index)) return index - 1;
    return index;
  }

  isRunning(): boolean {
    return this.running;
  }

  reset(timelineSeconds: number): void {
    this.startOffset = timelineSeconds;
    this.startTime = this.ctx.currentTime;
    this.running = false;
  }
}
