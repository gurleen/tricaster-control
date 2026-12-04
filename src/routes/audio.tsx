import { createFileRoute } from '@tanstack/react-router'
import { Layers, Music } from 'lucide-react'
import type { ReactNode } from 'react'
import { ChannelStrip } from '#/components/audio/channel-strip'
import { SnapshotsPanel } from '#/components/audio/snapshots-panel'
import { SoundPlayer } from '#/components/audio/sound-player'
import { Button } from '#/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { useMixerLayout } from '#/lib/audio/mixer-layout'
import { useTriCaster } from '#/lib/tricaster'
import { useLocalSetting } from '#/lib/tricaster/react'

export const Route = createFileRoute('/audio')({ component: AudioMixer })

const MEM_SLOTS = 8

function AudioMixer() {
  const tc = useTriCaster()
  const layout = useMixerLayout()
  // null = every input the TriCaster has (it reports 32 on a TC2 Elite).
  const [inputsShown, setInputsShown] = useLocalSetting<number | null>('audio.inputsShown', null)
  const totalInputs = layout.inputs.length
  const inputCount = Math.min(inputsShown ?? totalInputs, totalInputs)
  const setInputCount = (n: number) => setInputsShown(n >= totalInputs ? null : Math.max(1, n))
  const [hiddenMedia, setHiddenMedia] = useLocalSetting<string[]>('audio.hiddenMedia', [
    'ddr3',
    'ddr4',
    'effects',
  ])

  const [fadeSeconds, setFadeSeconds] = useLocalSetting('audio.fadeSeconds', 3)
  const fadeMs = Math.round(fadeSeconds * 1000)

  const [showSnapshots, setShowSnapshots] = useLocalSetting('audio.showSnapshots', true)
  const [showSound, setShowSound] = useLocalSetting('audio.showSoundPlayer', true)

  const inputs = layout.inputs.slice(0, inputCount)
  const media = layout.media.filter((m) => !hiddenMedia.includes(m.ch))

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-xs">
        <span className="text-muted-foreground">Inputs</span>
        <Button
          variant="outline"
          size="sm"
          className="h-6 w-6 p-0"
          onClick={() => setInputCount(inputCount - 1)}
        >
          −
        </Button>
        <span
          className="w-12 text-center font-mono tabular-nums"
          title={`Showing ${inputCount} of the ${totalInputs} inputs on the TriCaster`}
        >
          {inputCount}/{totalInputs}
        </span>
        <Button
          variant="outline"
          size="sm"
          className="h-6 w-6 p-0"
          onClick={() => setInputCount(inputCount + 1)}
        >
          +
        </Button>
        {inputCount < totalInputs && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-[11px]"
            onClick={() => setInputsShown(null)}
          >
            All
          </Button>
        )}

        <span className="ml-3 text-muted-foreground">Media</span>
        {layout.media.map((m) => {
          const shown = !hiddenMedia.includes(m.ch)
          return (
            <Button
              key={m.ch}
              variant={shown ? 'secondary' : 'ghost'}
              size="sm"
              className="h-6 px-1.5 text-[11px]"
              onClick={() =>
                setHiddenMedia(shown ? [...hiddenMedia, m.ch] : hiddenMedia.filter((c) => c !== m.ch))
              }
            >
              {m.label}
            </Button>
          )
        })}

        <Tooltip>
          <TooltipTrigger asChild>
            <label htmlFor="fade-seconds" className="ml-3 text-muted-foreground">
              Fade
            </label>
          </TooltipTrigger>
          <TooltipContent>Time each strip's FADE button takes to reach -∞</TooltipContent>
        </Tooltip>
        <input
          id="fade-seconds"
          type="number"
          min={0}
          max={120}
          step={0.5}
          value={fadeSeconds}
          onChange={(e) => {
            const v = e.currentTarget.valueAsNumber
            if (Number.isFinite(v)) setFadeSeconds(Math.min(120, Math.max(0, v)))
          }}
          className="h-6 w-14 rounded-md border bg-background px-1.5 text-right font-mono tabular-nums"
        />
        <span className="text-muted-foreground">s</span>

        <div className="ml-auto flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-muted-foreground">Mem</span>
            </TooltipTrigger>
            <TooltipContent>Click to recall · Shift+click to store</TooltipContent>
          </Tooltip>
          {Array.from({ length: MEM_SLOTS }, (_, i) => (
            <Button
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed slots
              key={i}
              variant="outline"
              size="sm"
              className="h-6 w-6 p-0 font-mono text-[11px]"
              onClick={(e) =>
                void (e.shiftKey
                  ? tc.send('audiomixer_save_to_emem', i)
                  : tc.send('audiomixer_load_from_emem', i))
              }
            >
              {i + 1}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            className="ml-2 h-6 px-2 text-[11px]"
            onClick={() => void tc.send('audiomixer_solo', '')}
          >
            Clear solo
          </Button>
          <Button
            variant={showSound ? 'secondary' : 'ghost'}
            size="sm"
            className="ml-1 h-6 gap-1 px-2 text-[11px]"
            onClick={() => setShowSound(!showSound)}
          >
            <Music className="size-3" /> Sound
          </Button>
          <Button
            variant={showSnapshots ? 'secondary' : 'ghost'}
            size="sm"
            className="ml-1 h-6 gap-1 px-2 text-[11px]"
            onClick={() => setShowSnapshots(!showSnapshots)}
          >
            <Layers className="size-3" /> Snapshots
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 gap-3 overflow-auto p-3">
            <Section title="Inputs">
              {inputs.map((c) => (
                <ChannelStrip key={c.ch} channel={c.ch} label={c.label} follow fadeMs={fadeMs} />
              ))}
            </Section>
            <Section title="Media">
              {media.map((m) => (
                <ChannelStrip key={m.ch} channel={m.ch} label={m.label} fadeMs={fadeMs} />
              ))}
            </Section>
            <Section title="Outputs">
              {layout.outputs.map((o) => (
                <ChannelStrip
                  key={o.ch}
                  channel={o.ch}
                  label={o.label}
                  fadeMs={fadeMs}
                  className={o.ch === 'master' ? 'border-primary/40' : undefined}
                />
              ))}
            </Section>
          </div>
          {showSound && <SoundPlayer />}
        </div>
        {showSnapshots && (
          <SnapshotsPanel inputCount={inputCount} hiddenMedia={hiddenMedia} defaultFadeMs={fadeMs} />
        )}
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex shrink-0 flex-col gap-1">
      <h2 className="px-0.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
        {title}
      </h2>
      <div className="flex gap-1">{children}</div>
    </section>
  )
}
