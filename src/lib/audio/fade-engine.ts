import type { TriCasterClient } from '#/lib/tricaster'
import type { AudioMixerPrefix } from '#/lib/tricaster/shortcuts.gen'
import { clampDb, dbToPos, posToDb } from './taper'

const TICK_MS = 40

export interface FadeOptions {
  /** Start levels to use instead of where the channels are now. */
  from?: Partial<Record<AudioMixerPrefix, number>>
  /**
   * Runs once every fade in the group has reached its target. Not called if
   * any of them is cancelled or replaced by another fade.
   */
  onComplete?: () => void
}

export interface ChannelFade {
  /** Level being shown/sent right now. */
  readonly db: number
  readonly targetDb: number
  /** 0..1 */
  readonly progress: number
  /** Who started it, e.g. "strip:input1" or "snapshot:<id>". */
  readonly group: string
}

interface Running extends ChannelFade {
  fromPos: number
  toPos: number
  t0: number
  ms: number
  lastSent?: number
}

/**
 * Runs timed volume fades on any number of mixer channels at once.
 *
 * Fades move linearly in fader travel (like pulling a physical fader at a
 * steady speed), not in dB. One timer drives every running fade; it ticks on
 * setInterval rather than rAF so fades keep going in a background tab. A
 * channel only gets a new value when its level changes by at least 0.1 dB,
 * and the last step always sends the exact target.
 *
 * Starting a fade on a channel that is already fading replaces that fade.
 */
export class FadeEngine {
  private fades = new Map<AudioMixerPrefix, Running>()
  private listeners = new Set<() => void>()
  private timer: ReturnType<typeof setInterval> | undefined
  private completions = new Map<string, () => void>()

  constructor(private readonly tc: TriCasterClient) {}

  /** The level a channel is at now: mid-fade value, else the TriCaster's state. */
  currentDb(ch: AudioMixerPrefix): number | undefined {
    const f = this.fades.get(ch)
    if (f) return f.db
    const raw = this.tc.getRawState(`${ch}_volume`)
    if (raw === undefined || raw.trim() === '') return undefined
    const n = Number(raw)
    return Number.isFinite(n) ? n : undefined
  }

  /**
   * Fades each channel in `targets` from where it is now to its target level
   * over `ms`. Channels whose level isn't known yet are skipped. Returns the
   * channels that started fading.
   */
  start(
    targets: Partial<Record<AudioMixerPrefix, number>>,
    ms: number,
    group: string,
    { from: fromLevels, onComplete }: FadeOptions = {},
  ) {
    const t0 = Date.now()
    const started: AudioMixerPrefix[] = []
    const displaced = new Set<string>()
    this.completions.delete(group)
    for (const [ch, target] of Object.entries(targets) as [AudioMixerPrefix, number][]) {
      const from = fromLevels?.[ch] ?? this.currentDb(ch)
      if (from === undefined || !Number.isFinite(target)) continue
      const targetDb = clampDb(target)
      const prev = this.fades.get(ch)
      if (prev && prev.group !== group) displaced.add(prev.group)
      this.fades.set(ch, {
        db: from,
        targetDb,
        progress: 0,
        group,
        fromPos: dbToPos(clampDb(from)),
        toPos: dbToPos(targetDb),
        t0,
        ms: Math.max(0, ms),
      })
      started.push(ch)
    }
    for (const g of displaced) this.dropCompletionIfIdle(g)
    if (onComplete) {
      if (started.length) this.completions.set(group, onComplete)
      else onComplete()
    }
    if (started.length) {
      this.tick()
      if (this.fades.size && !this.timer) this.timer = setInterval(() => this.tick(), TICK_MS)
    }
    return started
  }

  get(ch: AudioMixerPrefix): ChannelFade | undefined {
    return this.fades.get(ch)
  }

  /** Progress (0..1) of a group's fades, or undefined when none are running. */
  groupProgress(group: string): number | undefined {
    let p: number | undefined
    for (const f of this.fades.values()) if (f.group === group) p = Math.max(p ?? 0, f.progress)
    return p
  }

  /** Stops a channel where it is (the TriCaster keeps the last level sent). */
  cancel(ch: AudioMixerPrefix) {
    const f = this.fades.get(ch)
    if (!f) return
    this.fades.delete(ch)
    this.dropCompletionIfIdle(f.group)
    this.changed()
  }

  cancelGroup(group: string) {
    this.completions.delete(group)
    let any = false
    for (const [ch, f] of this.fades) if (f.group === group && this.fades.delete(ch)) any = true
    if (any) this.changed()
  }

  cancelAll() {
    this.completions.clear()
    if (!this.fades.size) return
    this.fades.clear()
    this.changed()
  }

  get active() {
    return this.fades.size > 0
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  dispose() {
    this.completions.clear()
    this.fades.clear()
    clearInterval(this.timer)
    this.timer = undefined
    this.listeners.clear()
  }

  /** A cancelled or displaced fade means its group never "completes". */
  private dropCompletionIfIdle(group: string) {
    for (const f of this.fades.values()) if (f.group === group) return
    this.completions.delete(group)
  }

  private tick() {
    const now = Date.now()
    const finished = new Set<string>()
    for (const [ch, f] of this.fades) {
      const progress = f.ms === 0 ? 1 : Math.min(1, (now - f.t0) / f.ms)
      const done = progress >= 1
      const db = done ? f.targetDb : posToDb(f.fromPos + (f.toPos - f.fromPos) * progress)
      if (done || db !== f.lastSent) void this.tc.send(`${ch}_volume`, db)
      if (done) {
        this.fades.delete(ch)
        finished.add(f.group)
      }
      // New object each tick so React snapshots see the change.
      else this.fades.set(ch, { ...f, db, progress, lastSent: db })
    }
    this.changed()
    for (const g of finished) {
      if ([...this.fades.values()].some((f) => f.group === g)) continue
      const done = this.completions.get(g)
      this.completions.delete(g)
      done?.()
    }
  }

  private changed() {
    if (!this.fades.size && this.timer) {
      clearInterval(this.timer)
      this.timer = undefined
    }
    for (const fn of this.listeners) fn()
  }
}
