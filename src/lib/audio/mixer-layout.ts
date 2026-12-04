import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { type TriCasterClient, useTriCaster } from '#/lib/tricaster'
import type { AudioMixerPrefix } from '#/lib/tricaster/shortcuts.gen'
import {
  channelOrder,
  type InputChannel,
  inputChannels,
  isInputChannel,
  MAX_INPUTS,
  MEDIA,
  OUTPUTS,
} from './channels'

export interface MixerChannel<C extends AudioMixerPrefix = AudioMixerPrefix> {
  ch: C
  /** Name shown on the TriCaster's mixer ("APPS", "PxP 18", "DDR 1"). */
  label: string
}

export interface MixerLayout {
  inputs: MixerChannel<InputChannel>[]
  /** Non-camera input rows: DDRs, Sound, Effects, Talkback. */
  media: MixerChannel[]
  outputs: MixerChannel[]
  /** True once the TriCaster's own list has been read. */
  fromTriCaster: boolean
}

const FALLBACK: MixerLayout = {
  inputs: inputChannels(MAX_INPUTS).map((ch) => ({ ch, label: `In ${ch.slice(5)}` })),
  media: MEDIA.map((m) => ({ ch: m.ch, label: m.label })),
  outputs: OUTPUTS.map((o) => ({ ch: o.ch, label: o.label })),
  fromTriCaster: false,
}

/** Mixer order on screen: Master first among outputs, as before. */
const OUTPUT_ORDER = ['master', 'aux1', 'aux2', 'aux3', 'phones']

/**
 * Parses the `audiomixer` dictionary: the same list LivePanel builds its
 * mixer from. `<inputs><input index name display_name/>…` and `<outputs>…`.
 */
export function parseMixerLayout(xml: string): MixerLayout | null {
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const rows = (section: string, tag: string) =>
    Array.from(doc.getElementsByTagName(section)[0]?.getElementsByTagName(tag) ?? [])
      .map((el) => ({
        index: Number(el.getAttribute('index')),
        ch: (el.getAttribute('name') ?? '').toLowerCase() as AudioMixerPrefix,
        label: (el.getAttribute('display_name') ?? '').trim(),
      }))
      .filter((r) => r.ch)
      .sort((a, b) => a.index - b.index)
  const ins = rows('inputs', 'input')
  const outs = rows('outputs', 'output')
  if (!ins.length && !outs.length) return null
  const fallbackLabel = (ch: AudioMixerPrefix) =>
    [...FALLBACK.media, ...FALLBACK.outputs].find((m) => m.ch === ch)?.label ?? ch
  return {
    inputs: ins
      .filter((r) => isInputChannel(r.ch))
      .map((r) => ({ ch: r.ch as InputChannel, label: r.label || `In ${r.ch.slice(5)}` })),
    media: ins
      .filter((r) => !isInputChannel(r.ch))
      .map((r) => ({ ch: r.ch, label: r.label || fallbackLabel(r.ch) }))
      .sort((a, b) => channelOrder(a.ch) - channelOrder(b.ch)),
    outputs: outs
      .map((r) => ({ ch: r.ch, label: r.label || fallbackLabel(r.ch) }))
      .sort((a, b) => OUTPUT_ORDER.indexOf(a.ch) - OUTPUT_ORDER.indexOf(b.ch)),
    fromTriCaster: true,
  }
}

/** One shared copy per client, re-read when the TriCaster says the mixer changed. */
class LayoutStore {
  layout: MixerLayout = FALLBACK
  private listeners = new Set<() => void>()
  private loading = false
  private offNotify?: () => void

  constructor(private readonly tc: TriCasterClient) {}

  subscribe(fn: () => void) {
    this.listeners.add(fn)
    if (!this.offNotify) {
      this.offNotify = this.tc.onNotification((msg) => {
        if (msg.includes('audiomixer')) void this.load()
      })
    }
    if (!this.layout.fromTriCaster) void this.load()
    return () => this.listeners.delete(fn)
  }

  async load() {
    if (this.loading) return
    this.loading = true
    try {
      const next = parseMixerLayout(await this.tc.fetchDictionary('audiomixer'))
      if (next) {
        this.layout = next
        for (const fn of this.listeners) fn()
      }
    } catch {
      // Keep what we have; the next subscribe or notification retries.
    } finally {
      this.loading = false
    }
  }
}

const stores = new WeakMap<TriCasterClient, LayoutStore>()

/**
 * The TriCaster's audio mixer channels and their names, as LivePanel shows
 * them. Until the TriCaster answers, a built-in list is returned.
 */
export function useMixerLayout(): MixerLayout {
  const tc = useTriCaster()
  let store = stores.get(tc)
  if (!store) {
    store = new LayoutStore(tc)
    stores.set(tc, store)
  }
  const s = store
  // Retry when the connection comes back, in case the first read failed.
  useEffect(() => tc.onStatusChange(() => tc.status === 'connected' && void s.load()), [tc, s])
  const subscribe = useCallback((cb: () => void) => s.subscribe(cb), [s])
  return useSyncExternalStore(
    subscribe,
    () => s.layout,
    () => FALLBACK,
  )
}

/** Mixer name of one channel ("APPS" for input16). */
export function useMixerLabel(ch: AudioMixerPrefix): string {
  const layout = useMixerLayout()
  return (
    [...layout.inputs, ...layout.media, ...layout.outputs].find((c) => c.ch === ch)?.label ??
    [...FALLBACK.inputs, ...FALLBACK.media, ...FALLBACK.outputs].find((c) => c.ch === ch)?.label ??
    ch
  )
}
