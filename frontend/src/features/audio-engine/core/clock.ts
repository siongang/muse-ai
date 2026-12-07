import type { TransportLoop } from './transport';

// The browser context uses the default Web Audio render quantum.
export const minimumLoopSeconds = (sampleRate: number): number => 128 / sampleRate;

export function enterLoop(position: number, loop: TransportLoop | null): number {
  return loop && (position < loop.start || position >= loop.end) ? loop.start : position;
}

interface PlaybackSpan {
  readonly occurrence: number;
  readonly countIn?: true;
  readonly contextStart: number;
  readonly contextEnd: number;
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly rate: number;
}

/** Maps a fixed audio clock epoch to linear source time and half-open loop occurrences. */
export class Clock {
  private epoch = 0;
  private startTime = 0;
  private startOffset = 0;
  private rate = 1;
  private loop: TransportLoop | null = null;
  private firstWrap = Infinity;
  private loopPeriod = Infinity;
  private repeatLead = 0;
  private running = false;

  constructor(private readonly ctx: Pick<BaseAudioContext, 'currentTime' | 'sampleRate'>) {}

  start(timelineSeconds: number, { loop = null, rate = 1, lead = 0, repeatLead = 0 }: {
    loop?: TransportLoop | null;
    rate?: number;
    lead?: number;
    repeatLead?: number;
  } = {}): void {
    if (!Number.isFinite(rate) || rate <= 0) throw new RangeError('Clock rate must be finite and positive');
    if (![lead, repeatLead].every(value => Number.isFinite(value) && value >= 0)) {
      throw new RangeError('Count-in duration must be finite and nonnegative');
    }
    const epoch = this.ctx.currentTime;
    const startTime = epoch + lead / rate;
    if (!Number.isFinite(startTime) || (lead > 0 && startTime <= epoch)) {
      throw new RangeError('Count-in must be representable on the audio clock');
    }
    const startOffset = enterLoop(timelineSeconds, loop);
    const firstWrap = loop ? startTime + (loop.end - startOffset) / rate : Infinity;
    const loopPeriod = loop ? (loop.end - loop.start + repeatLead) / rate : Infinity;
    if (loop && (!Number.isFinite(firstWrap) || !Number.isFinite(loopPeriod) ||
        loopPeriod < minimumLoopSeconds(this.ctx.sampleRate) || firstWrap + loopPeriod <= firstWrap)) {
      throw new RangeError('Loop period must span a render quantum and be representable on the audio clock');
    }

    this.epoch = epoch;
    this.startTime = startTime;
    this.repeatLead = repeatLead;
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
    if (contextTime < this.startTime) return this.startOffset;
    const linearPosition = this.startOffset + (contextTime - this.startTime) * this.rate;
    if (!this.loop) return linearPosition;
    if (contextTime < this.firstWrap) return enterLoop(linearPosition, this.loop);
    const index = this.loopIndex(contextTime);
    if (!Number.isSafeInteger(index + 1)) return this.loop.start;
    const elapsed = (contextTime - this.wrapTime(index)) * this.rate - this.repeatLead;
    return enterLoop(this.loop.start + Math.max(0, elapsed), this.loop);
  }

  /** Invert the initial linear segment. Repeated positions use the span's own context origin. */
  toContextTime(timelineSeconds: number): number {
    if (!this.running) throw new Error('Cannot schedule against a stopped clock');
    return this.startTime + (timelineSeconds - this.startOffset) / this.rate;
  }

  *spansBetween(contextStart: number, contextEnd: number): Iterable<PlaybackSpan> {
    if (!this.running || contextEnd <= contextStart) return;

    if (this.epoch < this.startTime && contextStart < this.startTime && contextEnd > this.epoch) {
      yield this.leadSpan(-1, this.epoch, this.startTime);
    }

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
      const playbackStart = start + this.repeatLead / this.rate;
      if (start < playbackStart && contextStart < playbackStart) {
        yield this.leadSpan(-index - 2, start, playbackStart);
      }
      if (contextEnd > playbackStart) {
        yield {
          occurrence: index + 1, contextStart: playbackStart, contextEnd: end,
          sourceStart: this.loop.start, sourceEnd: this.loop.end, rate: this.rate,
        };
      }
    }
  }

  private leadSpan(occurrence: number, contextStart: number, contextEnd: number): PlaybackSpan {
    return {
      occurrence, countIn: true, contextStart, contextEnd,
      sourceStart: 0, sourceEnd: (contextEnd - contextStart) * this.rate, rate: this.rate,
    };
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
