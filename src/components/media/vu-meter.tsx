import { useEffect, useRef } from 'react'
import { useVuStore, VU_CEIL, VU_FLOOR, type VuLevel } from '#/lib/tricaster/vu'
import { cn } from '#/lib/utils'

const pos = (db: number) => Math.min(1, Math.max(0, (db - VU_FLOOR) / (VU_CEIL - VU_FLOOR)))

// Colour bands fixed to the scale: green below 0, amber to +10, red above.
const zero = pos(0) * 100
const amber = pos(10) * 100
const gradient = (dir: string) =>
  `linear-gradient(${dir}, #15803d 0%, #22c55e ${zero - 2}%, #eab308 ${zero}%, #eab308 ${amber - 1}%, #dc2626 ${amber}%)`

/**
 * Stereo level meter for a mixer channel ("input1", "ddr1", "master").
 * Bars and peak-hold ticks are written straight to the DOM on each update.
 */
export function VuMeter({
  channel,
  orientation = 'vertical',
  className,
  barClassName,
}: {
  channel: string
  orientation?: 'vertical' | 'horizontal'
  className?: string
  barClassName?: string
}) {
  const store = useVuStore()
  const root = useRef<HTMLDivElement>(null)
  const fills = useRef<(HTMLDivElement | null)[]>([])
  const peaks = useRef<(HTMLDivElement | null)[]>([])
  const vertical = orientation === 'vertical'

  useEffect(() => {
    const apply = (lvl: VuLevel) => {
      const vals = [
        [lvl.l, lvl.peakL],
        [lvl.r, lvl.peakR],
      ]
      vals.forEach(([db, peak], i) => {
        const f = fills.current[i]
        const p = peaks.current[i]
        const lit = (1 - pos(db)) * 100
        if (f) f.style.clipPath = vertical ? `inset(${lit}% 0 0 0)` : `inset(0 ${lit}% 0 0)`
        if (p) {
          const at = pos(peak) * 100
          p.style.opacity = peak > VU_FLOOR + 1 ? '1' : '0'
          if (vertical) p.style.bottom = `calc(${at}% - 1px)`
          else p.style.left = `calc(${at}% - 1px)`
          p.style.backgroundColor = peak >= 10 ? '#dc2626' : peak >= 0 ? '#eab308' : '#4ade80'
        }
      })
      root.current?.toggleAttribute('data-muted', lvl.muted)
    }
    return store.subscribe(channel, apply)
  }, [store, channel, vertical])

  return (
    <div
      ref={root}
      className={cn(
        'group/vu flex shrink-0 gap-px data-[muted]:opacity-40',
        vertical ? 'h-full flex-row' : 'w-full flex-col',
        className,
      )}
      aria-hidden="true"
      title={`${channel} audio level (L/R)`}
    >
      {[0, 1].map((i) => (
        <div
          key={i}
          className={cn(
            'relative overflow-hidden rounded-[1px] bg-black/60',
            vertical ? 'h-full w-1' : 'h-1 w-full',
            barClassName,
          )}
        >
          <div
            ref={(el) => {
              fills.current[i] = el
            }}
            className="absolute inset-0 transition-[clip-path] duration-100 ease-linear"
            style={{
              background: gradient(vertical ? 'to top' : 'to right'),
              clipPath: vertical ? 'inset(100% 0 0 0)' : 'inset(0 100% 0 0)',
            }}
          />
          <div
            ref={(el) => {
              peaks.current[i] = el
            }}
            className={cn('absolute opacity-0', vertical ? 'inset-x-0 h-0.5' : 'inset-y-0 w-0.5')}
          />
        </div>
      ))}
    </div>
  )
}
