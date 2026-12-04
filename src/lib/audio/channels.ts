import type { AudioMixerPrefix } from '#/lib/tricaster/shortcuts.gen'

/**
 * Built-in channel lists, used until (or if) the TriCaster's own list arrives
 * (see mixer-layout.ts). They match a TriCaster 2 Elite: 32 inputs, Talkback
 * as an input row, and no Stream channel.
 */
export const MAX_INPUTS = 32

export const OUTPUTS = [
  { ch: 'master', label: 'Master' },
  { ch: 'aux1', label: 'Aux 1' },
  { ch: 'aux2', label: 'Aux 2' },
  { ch: 'aux3', label: 'Aux 3' },
  { ch: 'phones', label: 'Phones' },
] as const satisfies readonly { ch: AudioMixerPrefix; label: string }[]

export const MEDIA = [
  { ch: 'ddr1', label: 'DDR 1' },
  { ch: 'ddr2', label: 'DDR 2' },
  { ch: 'ddr3', label: 'DDR 3' },
  { ch: 'ddr4', label: 'DDR 4' },
  { ch: 'sound', label: 'Sound' },
  { ch: 'effects', label: 'Effects' },
  { ch: 'talkback', label: 'Talkback' },
] as const satisfies readonly { ch: AudioMixerPrefix; label: string }[]

export type InputChannel = Extract<AudioMixerPrefix, `input${number}`>

export const inputChannels = (count: number) =>
  Array.from({ length: count }, (_, i) => `input${i + 1}` as InputChannel)

export const isInputChannel = (ch: string): ch is InputChannel => /^input\d+$/.test(ch)

/** Mixer order: inputs by number, then media, then outputs. */
export function channelOrder(ch: string) {
  if (isInputChannel(ch)) return Number(ch.slice(5))
  const m = MEDIA.findIndex((x) => x.ch === ch)
  if (m >= 0) return 1000 + m
  const o = OUTPUTS.findIndex((x) => x.ch === ch)
  return o >= 0 ? 2000 + o : 3000
}

/** Fixed label for a non-input channel ("DDR 1"), or "In N" for inputs. */
export function defaultChannelLabel(ch: AudioMixerPrefix) {
  if (isInputChannel(ch)) return `In ${ch.slice(5)}`
  return [...MEDIA, ...OUTPUTS].find((x) => x.ch === ch)?.label ?? ch
}
