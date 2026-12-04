import { useMemo } from 'react'
import { useRawState } from './react'

/**
 * Video sources the TriCaster can show a picture of (`/v1/image`,
 * `/v1/video_notifications`). Found by asking the TriCaster 2 Elite which
 * names it accepts: virtual inputs and M/Es are not available this way.
 */
export interface VideoSource {
  id: string
  label: string
  group: 'Outputs' | 'Inputs' | 'DDRs' | 'Buffers'
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

export const VIDEO_SOURCES: VideoSource[] = [
  { id: 'preview', label: 'Preview', group: 'Outputs' },
  ...range(8).map((i) => ({ id: `output${i}`, label: `Output ${i}`, group: 'Outputs' as const })),
  ...range(32).map((i) => ({ id: `input${i}`, label: `Input ${i}`, group: 'Inputs' as const })),
  ...range(4).map((i) => ({ id: `ddr${i}`, label: `DDR ${i}`, group: 'DDRs' as const })),
  ...range(15).map((i) => ({ id: `bfr${i}`, label: `Buffer ${i}`, group: 'Buffers' as const })),
]

export const SOURCE_GROUPS = ['Outputs', 'Inputs', 'DDRs', 'Buffers'] as const

const fallbackLabel = (id: string) => VIDEO_SOURCES.find((s) => s.id === id)?.label ?? id

/**
 * Name the operator gave a source on the TriCaster ("WIDE 1 - ABISHEK"),
 * falling back to its default ("Input 1").
 */
export function useSourceName(id: string, length: 'long' | 'short' = 'long') {
  const long = useRawState(`${id}_long_name`)
  const short = useRawState(`${id}_short_name`)
  const name = length === 'long' ? long || short : short || long
  return name?.trim() || fallbackLabel(id)
}

/**
 * What's on program and preview right now, from the TriCaster's
 * `program_tally` / `preview_tally` states ("INPUT13|INPUT25").
 */
export function useTally() {
  const pgm = useRawState('program_tally')
  const pvw = useRawState('preview_tally')
  return useMemo(() => {
    const set = (v: string | undefined) => new Set((v ?? '').split('|').map((s) => s.trim().toLowerCase()))
    return { program: set(pgm), preview: set(pvw) }
  }, [pgm, pvw])
}
