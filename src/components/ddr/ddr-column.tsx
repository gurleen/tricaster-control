import { Pause, Play, RefreshCw, Repeat, SkipBack, SkipForward, Square } from 'lucide-react'
import type { MouseEvent } from 'react'
import {
  BankSelector,
  ClipList,
  ClipProgress,
  FilePicker,
  ModeButton,
  SourcePreview,
  TransportButton,
} from '#/components/media/controls'
import { VuMeter } from '#/components/media/vu-meter'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { useShortcutState, useTriCaster } from '#/lib/tricaster'
import {
  fmtClock,
  type LibraryFile,
  type MediaPlaylist,
  type MediaTimecode,
  totalLength,
  useClipReorder,
} from '#/lib/tricaster/media'
import { cn } from '#/lib/utils'

export type DdrPlayer = 'ddr1' | 'ddr2' | 'ddr3' | 'ddr4'

/** One DDR: bank switcher, now-playing, transport, modes and its clip list. */
export function DdrColumn({
  player,
  code,
  playlist,
  bankCount,
  previewFps,
  thumbnail,
  onRefresh,
  onChanged,
}: {
  player: DdrPlayer
  code: MediaTimecode | undefined
  playlist: MediaPlaylist | undefined
  bankCount: number
  /** Live preview rate; 0 hides it. */
  previewFps: number
  /** Thumbnail URL for a file; omit to hide thumbnails. */
  thumbnail?: (path: string) => string
  onRefresh: () => void
  /** Called after an edit to the bank, so the playlist is re-read. */
  onChanged: () => void
}) {
  const tc = useTriCaster()
  const playing = useShortcutState(`${player}_play`) === true
  const loop = useShortcutState(`${player}_loop_mode_toggle`) === true
  const autoplay = useShortcutState(`${player}_autoplay_mode_toggle`) === true
  const single = useShortcutState(`${player}_single_mode_toggle`) === true
  const stateBank = useShortcutState(`${player}_select_preset`)
  const stateName = useShortcutState(`${player}_name`)

  const name =
    (typeof stateName === 'string' && stateName.trim()) || playlist?.name || `DDR ${player.slice(3)}`
  const bank = code?.presetIndex ?? (typeof stateBank === 'number' ? stateBank : (playlist?.presetIndex ?? 0))
  const clipIndex = code?.clipIndex ?? playlist?.currentClip ?? 0
  const { clips, move } = useClipReorder(player, playlist?.clips, onRefresh)
  const clip = clips?.[clipIndex]
  const speed = code?.playSpeed ?? 1

  const playClip = (index: number) => {
    void tc.send(`${player}_move_playhead_to_clip`, index)
    void tc.send(`${player}_play`)
  }
  const playFile = (f: LibraryFile, _e: MouseEvent) => {
    void tc.send(`${player}_play_file`, undefined, { path: f.path })
    onChanged()
  }
  const addFile = (f: LibraryFile) => {
    void tc.send(`${player}_add_to_playlist`, { filename: f.path, current: true, select: false })
    onChanged()
  }

  return (
    <section
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col rounded-md border bg-card',
        playing && 'border-emerald-600/60',
      )}
    >
      <header className="flex flex-col gap-1.5 border-b px-2 py-1.5">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-semibold text-sm">{name}</span>
          <span className={cn('size-2 shrink-0 rounded-full', playing ? 'bg-emerald-500' : 'bg-muted')} />
          {playing && <span className="font-semibold text-[10px] text-emerald-400">PLAYING</span>}
          {speed !== 1 && (
            <span className="ml-auto font-mono text-[10px] text-amber-400" title="Play speed">
              {Math.round(speed * 1000) / 10}%
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 text-[11px]">
          <span className="text-muted-foreground">Bank</span>
          <BankSelector
            current={bank}
            count={bankCount}
            onSelect={(i) => void tc.send(`${player}_select_preset`, i)}
            onPrevious={() => void tc.send(`${player}_previous_preset`)}
            onNext={() => void tc.send(`${player}_next_preset`)}
          />
        </div>
      </header>

      <div className="flex flex-col gap-2 border-b px-2 py-2">
        {previewFps > 0 ? (
          <SourcePreview source={player} fps={previewFps} playing={playing}>
            <VuMeter channel={player} className="absolute inset-y-1 right-1" barClassName="w-1.5" />
          </SourcePreview>
        ) : (
          <VuMeter channel={player} orientation="horizontal" />
        )}
        <div className="min-h-8">
          <div className="text-[10px] text-muted-foreground uppercase tracking-wider">
            {clip ? `Clip ${clipIndex + 1} of ${clips?.length ?? 0}` : 'No clip'}
          </div>
          <div className="truncate font-medium text-xs" title={clip?.path}>
            {clip?.name ?? '—'}
          </div>
        </div>
        <ClipProgress
          elapsed={code?.elapsed ?? 0}
          remaining={code?.remaining ?? 0}
          playing={playing}
          onSeek={(t) => void tc.send(`${player}_scrub_to_time_from_beginning`, t)}
        />
        <div className="flex items-center gap-1">
          <TransportButton title="Previous clip" onClick={() => void tc.send(`${player}_back`)}>
            <SkipBack className="size-4" />
          </TransportButton>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => void tc.send(playing ? `${player}_stop` : `${player}_play`)}
                className={cn(
                  'flex h-9 flex-1 items-center justify-center rounded-md text-white transition-colors',
                  playing ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-secondary hover:bg-accent',
                )}
                aria-label={playing ? 'Pause' : 'Play'}
              >
                {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
              </button>
            </TooltipTrigger>
            <TooltipContent>{playing ? 'Pause' : 'Play'}</TooltipContent>
          </Tooltip>
          <TransportButton title="Next clip" onClick={() => void tc.send(`${player}_forward`)}>
            <SkipForward className="size-4" />
          </TransportButton>
          <TransportButton
            title="Stop and go back to the start of the clip"
            onClick={() => {
              void tc.send(`${player}_stop`)
              void tc.send(`${player}_scrub_to_time_from_beginning`, 0)
            }}
          >
            <Square className="size-3.5" />
          </TransportButton>
        </div>
        <div className="flex items-center gap-0.5">
          <ModeButton active={loop} onClick={() => void tc.send(`${player}_loop_mode_toggle`)} title="Loop">
            <Repeat className="mr-0.5 size-3" /> LOOP
          </ModeButton>
          <ModeButton
            active={autoplay}
            onClick={() => void tc.send(`${player}_autoplay_mode_toggle`)}
            title="Autoplay: play when this DDR is taken to program"
          >
            AUTO
          </ModeButton>
          <ModeButton
            active={single}
            onClick={() => void tc.send(`${player}_single_mode_toggle`)}
            title="Single: stop at the end of each clip (off: play through the bank)"
          >
            SINGLE
          </ModeButton>
        </div>
      </div>

      <div className="flex h-8 shrink-0 items-center gap-1 border-b px-2 text-[11px]">
        <span className="font-medium">Bank {bank + 1}</span>
        <span className="text-muted-foreground" title="Total length of the bank">
          · {clips?.length ?? 0} clips · {fmtClock(totalLength(clips ?? []))}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
            title="Reload bank"
          >
            <RefreshCw className="size-3" />
          </button>
          <FilePicker
            defaultKinds={['clip', 'still']}
            thumbnail={thumbnail}
            onAdd={addFile}
            onPlay={playFile}
            side="bottom"
            align={player === 'ddr4' ? 'end' : 'start'}
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-0.5">
        {playlist ? (
          <ClipList
            clips={clips ?? playlist.clips}
            onMove={move}
            current={clipIndex}
            playing={playing}
            onCue={(i) => void tc.send(`${player}_move_playhead_to_clip`, i)}
            onPlay={(i) => playClip(i)}
            thumbnail={thumbnail}
          />
        ) : (
          <p className="p-3 text-center text-[11px] text-muted-foreground">Loading…</p>
        )}
      </div>
    </section>
  )
}
