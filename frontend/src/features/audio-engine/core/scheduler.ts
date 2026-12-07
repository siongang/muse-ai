import type { Clip, Session } from './types';
import type { PreparedCountIn } from './transport';
import type { AudioGraph } from './graph';
import { Clock } from './clock';
import { getClipsInWindow, calculateClipScheduling } from './utils';

export interface SchedulerTimer {
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(id: number): void;
}

const browserTimer: SchedulerTimer = {
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: id => window.clearTimeout(id),
};

/** Replenishes 200 ms of audio clock scheduling in 25 ms ticks. */
export class Scheduler {
  private readonly lookAhead = 0.2;
  private readonly tickInterval = 25;
  private scheduleCursor = 0;
  private scheduled = new Map<number, { end: number; tracks: Map<string, Set<string>> }>();
  private tickTimer: number | null = null;
  private running = false;
  private generation = 0;
  private countIn: { trackId: string; clips: Clip[]; buffers: Map<string, AudioBuffer> } | null = null;

  constructor(
    private readonly ctx: Pick<BaseAudioContext, 'currentTime'>,
    private readonly graph: Pick<AudioGraph, 'createClipSource'>,
    private readonly clock: Clock,
    private session: Session,
    private readonly buffers: Map<string, AudioBuffer>,
    private readonly timer: SchedulerTimer = browserTimer,
  ) {}

  start(startTime: number, countIn?: PreparedCountIn): void {
    if (this.running) return;
    this.countIn = null;
    if (countIn) {
      const buffers = new Map<string, AudioBuffer>();
      const clips = countIn.pulses.map(({ seconds, buffer }, index) => {
        const id = String(index);
        buffers.set(id, buffer);
        return { id, assetId: id, start: seconds, in: 0, duration: buffer.duration };
      });
      this.countIn = { trackId: countIn.trackId, clips, buffers };
    }
    this.running = true;
    this.scheduleCursor = startTime;
    this.scheduled.clear();
    this.tick(++this.generation, true);
  }

  stop(): void {
    this.running = false;
    this.countIn = null;
    this.generation++;
    if (this.tickTimer !== null) {
      this.timer.clearTimeout(this.tickTimer);
      this.tickTimer = null;
    }
    this.scheduled.clear();
  }

  reset(timelineSeconds: number): void {
    this.scheduleCursor = timelineSeconds;
    this.scheduled.clear();
  }

  updateSession(session: Session): void {
    this.session = session;
  }

  forgetTrack(trackId: string): void {
    for (const occurrence of this.scheduled.values()) occurrence.tracks.delete(trackId);
  }

  private tick(generation: number, firstTick = false): void {
    if (!this.running || generation !== this.generation) return;

    const now = this.ctx.currentTime;
    const scheduleUntil = now + this.lookAhead;
    for (const [index, occurrence] of this.scheduled) {
      if (occurrence.end <= now) this.scheduled.delete(index);
    }

    for (const span of this.clock.spansBetween(now, scheduleUntil)) {
      const sourceNow = span.sourceStart + Math.max(0, now - span.contextStart) * span.rate;
      const sourceHorizon = scheduleUntil >= span.contextEnd
        ? span.sourceEnd
        : span.sourceStart + (scheduleUntil - span.contextStart) * span.rate;
      let occurrence = this.scheduled.get(span.occurrence);
      if (!occurrence) {
        occurrence = { end: span.contextEnd, tracks: new Map() };
        this.scheduled.set(span.occurrence, occurrence);
      }

      for (const track of this.session.tracks) {
        if (span.countIn && track.id !== this.countIn?.trackId) continue;
        // Click is an onset. A late tick or seek skips its tail instead of replaying it.
        if (track.kind === 'click' && track.mute) continue;
        let scheduled = occurrence.tracks.get(track.id);
        if (!scheduled) {
          scheduled = new Set();
          occurrence.tracks.set(track.id, scheduled);
        }
        // Other muted sources stay aligned behind the mixer.
        const click = track.kind === 'click';
        const includePlaybackStart = click && firstTick && (span.occurrence === 0 || span.occurrence === -1);
        const windowStart = includePlaybackStart ? span.sourceStart : sourceNow;
        const clips = span.countIn ? this.countIn!.clips : track.clips;
        const buffers = span.countIn ? this.countIn!.buffers : this.buffers;
        for (const clip of getClipsInWindow(clips, windowStart, sourceHorizon)) {
          if (scheduled.has(clip.id)) continue;
          const atPlaybackStart = includePlaybackStart && clip.start === span.sourceStart;
          if (click && clip.start < sourceNow && !atPlaybackStart) continue;
          const scheduleFrom = atPlaybackStart ? clip.start : sourceNow;
          const buffer = buffers.get(clip.assetId);
          if (!buffer) continue;

          const scheduling = calculateClipScheduling(clip, scheduleFrom);
          if (!scheduling) continue;
          const sourceStart = Math.max(clip.start, scheduleFrom);
          const when = Math.max(now, span.contextStart + (sourceStart - span.sourceStart) / span.rate);
          const offset = Math.max(scheduling.bufferOffset, 0);
          // Queue through the clip or loop end, even when that end is beyond this tick's horizon.
          const duration = Math.min(scheduling.duration, span.sourceEnd - sourceStart, buffer.duration - offset);
          if (duration > 0) {
            try {
              this.graph.createClipSource(clip, buffer, track.id, when, offset, duration, span.rate);
            } catch (error) {
              console.error(`Failed to schedule clip ${clip.id}:`, error);
              continue;
            }
          }
          scheduled.add(clip.id);
        }
      }
    }

    if (!this.running || generation !== this.generation) return;
    this.scheduleCursor = this.clock.toTimelineTime(scheduleUntil);
    this.tickTimer = this.timer.setTimeout(() => this.tick(generation), this.tickInterval);
  }

  getStatus(): { running: boolean; scheduleCursor: number; scheduledClipCount: number } {
    let scheduledClipCount = 0;
    for (const occurrence of this.scheduled.values()) {
      for (const clips of occurrence.tracks.values()) scheduledClipCount += clips.size;
    }
    return { running: this.running, scheduleCursor: this.scheduleCursor, scheduledClipCount };
  }
}
