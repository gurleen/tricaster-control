import { useEffect, useState } from 'react'
import { VuMeter } from '#/components/media/vu-meter'
import { Slider } from '#/components/ui/slider'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { useChannelFade, useFadeEngine } from '#/lib/audio/react'
import { dbToPos, FADER_STEPS, FLOOR_DB, fmtDb, posToDb } from '#/lib/audio/taper'
import { useShortcutState, useThrottledSend, useTriCaster } from '#/lib/tricaster'
import type { AudioMixerPrefix } from '#/lib/tricaster/shortcuts.gen'
import { cn } from '#/lib/utils'

export function ChannelStrip({
  channel,
  label,
  follow = false,
  fadeMs = 3000,
  className,
}: {
  channel: AudioMixerPrefix
  label: string
  /** Show the "follow video" toggle (inputs only). */
  follow?: boolean
  /** How long the Fade button takes to bring the fader to -∞. */
  fadeMs?: number
  className?: string
}) {
  const tc = useTriCaster()
  const volume = useShortcutState(`${channel}_volume`)
  const mute = useShortcutState(`${channel}_mute`)
  const solo = useShortcutState(`${channel}_solo`)
  const following = useShortcutState(`${channel}_follow`)

  // While dragging, the local value wins over incoming state.
  const [dragDb, setDragDb] = useState<number | null>(null)
  const known = dragDb !== null || typeof volume === 'number'
  const sendVolume = useThrottledSend((v: number) => void tc.send(`${channel}_volume`, v))
  const engine = useFadeEngine()
  const fade = useChannelFade(channel)
  const cancelFade = () => engine.cancel(channel)

  const db = dragDb ?? fade?.db ?? (typeof volume === 'number' ? volume : 0)
  const atFloor = known && db <= FLOOR_DB + 0.5

  useEffect(() => {
    if (dragDb === null) return
    const end = () => setDragDb(null)
    window.addEventListener('pointerup', end)
    return () => window.removeEventListener('pointerup', end)
  }, [dragDb])

  return (
    <div
      className={cn(
        'flex w-14 shrink-0 flex-col items-center gap-1.5 rounded-md border bg-card px-1 py-1.5',
        mute && 'opacity-70',
        className,
      )}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="w-full truncate text-center font-medium text-[11px] leading-none">{label}</div>
        </TooltipTrigger>
        <TooltipContent side="top">
          {label} <span className="font-mono text-muted-foreground">({channel})</span>
        </TooltipContent>
      </Tooltip>

      <button
        type="button"
        title="Double-click for 0 dB"
        onDoubleClick={() => {
          cancelFade()
          void tc.send(`${channel}_volume`, 0)
        }}
        className="w-full rounded bg-background py-0.5 text-center font-mono text-[11px] tabular-nums"
      >
        {known ? fmtDb(db) : '—'}
      </button>

      <div className="relative flex h-44 w-full justify-center">
        <Scale />
        <VuMeter channel={channel} className="absolute inset-y-0 right-0" />
        <Slider
          orientation="vertical"
          min={0}
          max={FADER_STEPS}
          step={1}
          value={[dbToPos(db)]}
          onPointerDown={cancelFade}
          onValueChange={([p]) => {
            cancelFade()
            const v = posToDb(p)
            setDragDb(v)
            sendVolume(v)
          }}
          onDoubleClick={() => {
            cancelFade()
            void tc.send(`${channel}_volume`, 0)
          }}
          aria-label={`${label} volume`}
          className="h-full"
        />
      </div>

      <div className="grid w-full grid-cols-2 gap-0.5">
        <StripButton
          active={mute === true}
          activeClass="bg-red-600 text-white"
          onClick={() => void tc.send(`${channel}_mute`, !mute)}
          title="Mute"
        >
          M
        </StripButton>
        <StripButton
          active={solo === true}
          activeClass="bg-amber-400 text-black"
          onClick={() => void tc.send(`${channel}_solo`, !solo)}
          title="Solo"
        >
          S
        </StripButton>
      </div>
      <button
        type="button"
        disabled={!known || (atFloor && !fade)}
        onClick={() =>
          fade ? cancelFade() : engine.start({ [channel]: FLOOR_DB }, fadeMs, `strip:${channel}`)
        }
        title={
          fade
            ? `Fading to ${fmtDb(fade.targetDb)} · click to stop`
            : `Fade to -∞ over ${(fadeMs / 1000).toFixed(1).replace(/\.0$/, '')} s`
        }
        className={cn(
          'relative h-5 w-full overflow-hidden rounded font-semibold text-[10px] transition-colors disabled:opacity-40',
          fade ? 'bg-violet-950 text-white' : 'bg-secondary text-muted-foreground hover:text-foreground',
        )}
      >
        {fade && (
          <span
            className="absolute inset-y-0 left-0 bg-violet-600"
            style={{ width: `${fade.progress * 100}%` }}
          />
        )}
        <span className="relative">{fade ? 'STOP' : 'FADE'}</span>
      </button>
      {follow && (
        <StripButton
          active={following === true}
          activeClass="bg-sky-600 text-white"
          onClick={() => void tc.send(`${channel}_follow`, !following)}
          title="Follow video"
          className="w-full"
        >
          AFV
        </StripButton>
      )}
    </div>
  )
}

function StripButton({
  active,
  activeClass,
  className,
  ...props
}: React.ComponentProps<'button'> & { active: boolean; activeClass: string }) {
  return (
    <button
      type="button"
      className={cn(
        'h-5 rounded font-semibold text-[10px] transition-colors',
        active ? activeClass : 'bg-secondary text-muted-foreground hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

const MARKS = [12, 0, -10, -20, -40, -60]

function Scale() {
  return (
    <div className="pointer-events-none absolute inset-y-0 left-0 w-full">
      {MARKS.map((m) => (
        <span
          key={m}
          className="absolute left-0 -translate-y-1/2 font-mono text-[8px] text-muted-foreground leading-none"
          style={{ bottom: `${(dbToPos(m) / FADER_STEPS) * 100}%`, transform: 'translateY(50%)' }}
        >
          {m > 0 ? `+${m}` : m}
        </span>
      ))}
    </div>
  )
}
