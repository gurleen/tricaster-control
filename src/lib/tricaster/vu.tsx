import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react'
import type { TriCasterClient } from './client'
import { useTriCaster } from './react'

/** Bottom of the meter scale, dB. Anything quieter reads as this. */
export const VU_FLOOR = -60
/** Top of the meter scale, dB (LivePanel's dBVU scale runs -60..+20). */
export const VU_CEIL = 20

const PEAK_HOLD_MS = 1200
const PEAK_FALL_DB_PER_S = 24
const RECONNECT_MAX_MS = 10_000
/** Close the socket this long after the last meter goes away. */
const IDLE_CLOSE_MS = 3000

export interface VuLevel {
  /** Left/right level, dB (VU_FLOOR when silent). */
  l: number
  r: number
  /** Held peaks, dB. */
  peakL: number
  peakR: number
  muted: boolean
}

type Listener = (level: VuLevel) => void

const toDb = (ratio: number) => (ratio > 0 ? Math.max(VU_FLOOR, 20 * Math.log10(ratio)) : VU_FLOOR)

/**
 * Audio meters for every mixer channel from `/v1/vu_notifications`.
 *
 * The socket sends binary records (the layout LivePanel decodes):
 *   u8 channel count · u8 row (bit 7 set = output row) ·
 *   16 × float32 LE level ratio · u8 muted.
 * Rows are mapped to channel names ("input1", "ddr1", "master") with the
 * `audiomixer` dictionary. Only the first two channels (L/R) are used.
 *
 * One socket serves every meter; it opens while at least one meter is
 * subscribed and the tab is visible.
 */
export class VuStore {
  private levels = new Map<string, VuLevel & { peakAtL: number; peakAtR: number; at: number }>()
  private listeners = new Map<string, Set<Listener>>()
  private rows: { in: string[]; out: string[] } | null = null
  private ws: WebSocket | undefined
  private retry: ReturnType<typeof setTimeout> | undefined
  private idle: ReturnType<typeof setTimeout> | undefined
  private backoff = 1000
  private running = false
  private visible = typeof document === 'undefined' || document.visibilityState === 'visible'

  constructor(private readonly tc: TriCasterClient) {}

  subscribe(channel: string, fn: Listener): () => void {
    let set = this.listeners.get(channel)
    if (!set) {
      set = new Set()
      this.listeners.set(channel, set)
    }
    set.add(fn)
    clearTimeout(this.idle)
    this.sync()
    const last = this.levels.get(channel)
    if (last) fn(last)
    return () => {
      set.delete(fn)
      if (!set.size) this.listeners.delete(channel)
      if (!this.listeners.size) this.idle = setTimeout(() => this.sync(), IDLE_CLOSE_MS)
    }
  }

  setVisible(visible: boolean) {
    this.visible = visible
    this.sync()
  }

  dispose() {
    this.listeners.clear()
    this.stop()
  }

  /** Opens or closes the socket to match whether anyone is watching. */
  private sync() {
    const want = this.visible && this.listeners.size > 0
    if (want && !this.running) this.start()
    else if (!want && this.running) this.stop()
  }

  private start() {
    this.running = true
    void this.loadRows()
    this.connect()
  }

  private stop() {
    this.running = false
    clearTimeout(this.retry)
    if (this.ws) {
      this.ws.onclose = null
      this.ws.close(1000)
      this.ws = undefined
    }
  }

  private async loadRows() {
    try {
      const doc = new DOMParser().parseFromString(await this.tc.fetchDictionary('audiomixer'), 'text/xml')
      const read = (section: string, tag: string) => {
        const out: string[] = []
        const el = doc.getElementsByTagName(section)[0]
        for (const r of Array.from(el?.getElementsByTagName(tag) ?? [])) {
          const i = Number(r.getAttribute('index'))
          const name = r.getAttribute('name')
          if (Number.isInteger(i) && name) out[i] = name.toLowerCase()
        }
        return out
      }
      this.rows = { in: read('inputs', 'input'), out: read('outputs', 'output') }
    } catch {
      // Retried on the next (re)connect.
    }
  }

  private connect() {
    if (!this.running) return
    let ws: WebSocket
    try {
      ws = new WebSocket(this.tc.socketUrl('/v1/vu_notifications'))
    } catch {
      this.scheduleReconnect()
      return
    }
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => {
      this.backoff = 1000
      if (!this.rows) void this.loadRows()
    }
    ws.onmessage = (e) => {
      if (e.data instanceof ArrayBuffer) this.handle(e.data)
    }
    ws.onclose = () => {
      this.ws = undefined
      this.scheduleReconnect()
    }
    this.ws = ws
  }

  private scheduleReconnect() {
    if (!this.running) return
    clearTimeout(this.retry)
    this.retry = setTimeout(() => this.connect(), this.backoff)
    this.backoff = Math.min(this.backoff * 2, RECONNECT_MAX_MS)
  }

  private handle(buf: ArrayBuffer) {
    if (!this.rows) return
    const dv = new DataView(buf)
    const n = dv.byteLength
    const now = Date.now()
    let p = 0
    while (p + 2 <= n) {
      p++ // channel count (we always read 16 slots, like LivePanel)
      const row = dv.getUint8(p++)
      const isOut = (row & 0x80) !== 0
      const ratios: number[] = []
      for (let i = 0; i < 16 && p + 4 <= n; i++, p += 4) ratios.push(dv.getFloat32(p, true))
      if (p >= n) break
      const muted = dv.getUint8(p++) === 1
      const channel = (isOut ? this.rows.out : this.rows.in)[row & 0x7f]
      if (channel) this.update(channel, toDb(ratios[0] ?? 0), toDb(ratios[1] ?? ratios[0] ?? 0), muted, now)
    }
  }

  private update(channel: string, l: number, r: number, muted: boolean, now: number) {
    const prev = this.levels.get(channel)
    const fall = prev ? (PEAK_FALL_DB_PER_S * (now - prev.at)) / 1000 : 0
    const hold = (level: number, peak: number | undefined, peakAt: number | undefined) => {
      if (peak === undefined || peakAt === undefined || level >= peak) return [level, now] as const
      if (now - peakAt < PEAK_HOLD_MS) return [peak, peakAt] as const
      return [Math.max(level, peak - fall), peakAt] as const
    }
    const [peakL, peakAtL] = hold(l, prev?.peakL, prev?.peakAtL)
    const [peakR, peakAtR] = hold(r, prev?.peakR, prev?.peakAtR)
    const next = { l, r, peakL, peakR, peakAtL, peakAtR, muted, at: now }
    this.levels.set(channel, next)
    const set = this.listeners.get(channel)
    if (set) for (const fn of set) fn(next)
  }
}

const Ctx = createContext<VuStore | null>(null)

export function VuProvider({ children }: { children: ReactNode }) {
  const tc = useTriCaster()
  const store = useMemo(() => new VuStore(tc), [tc])
  useEffect(() => {
    const onVis = () => store.setVisible(document.visibilityState === 'visible')
    onVis()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      store.dispose()
    }
  }, [store])
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useVuStore(): VuStore {
  const s = useContext(Ctx)
  if (!s) throw new Error('useVuStore must be used inside <VuProvider>')
  return s
}
