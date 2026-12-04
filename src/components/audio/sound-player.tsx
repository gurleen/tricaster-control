import { ListMusic, Pause, Play, RefreshCw, Repeat, SkipBack, SkipForward, Square } from 'lucide-react'
import type { MouseEvent } from 'react'
import {
  BankSelector,
  ClipList,
  ClipProgress,
  FilePicker,
  ModeButton,
  TransportButton,
} from '#/components/media/controls'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { useChannelFade, useFadeEngine } from '#/lib/audio/react'
import { clampDb, FLOOR_DB, fmtDb } from '#/lib/audio/taper'
import { useShortcutState, useTriCaster } from '#/lib/tricaster'
import {
  fmtClock,
  type LibraryFile,
  totalLength,
  useClipReorder,
  useMediaPlaylists,
  useMediaTimecodes,
} from '#/lib/tricaster/media'
import { useLocalSetting } from '#/lib/tricaster/react'
import { cn } from '#/lib/utils'

const GROUP = 'sound-player'
/** Below this a fade-out doesn't overwrite the remembered "up" level. */
const REMEMBER_ABOVE_DB = -60

/**
 * Transport, playlist and file picker for the TriCaster's SOUND player, with
 * play/stop linked to the SOUND mixer channel: play fades the channel up from
 * -∞ to the "up" level, stop fades it down and then stops the player.
 */
export function SoundPlayer() {
  const [bankCount] = useLocalSetting('media.bankCount', 8)
  const tc = useTriCaster()
  const engine = useFadeEngine()
  const playing = useShortcutState('sound_play') === true
  const muted = useShortcutState('sound_mute') === true
  const loop = useShortcutState('sound_loop_mode_toggle') === true
  const autoplay = useShortcutState('sound_autoplay_mode_toggle') === true
  const single = useShortcutState('sound_single_mode_toggle') === true
  const volume = useShortcutState('sound_volume')
  const fade = useChannelFade('sound')

  const codes = useMediaTimecodes()
  const tcode = codes.sound
  const { playlists, error: playlistError, refresh, refreshSoon } = useMediaPlaylists(codes)
  const playlist = playlists.sound

  const [link, setLink] = useLocalSetting('sound.fadeLink', true)
  const [fadeSeconds, setFadeSeconds] = useLocalSetting('sound.fadeSeconds', 3)
  const [upDb, setUpDb] = useLocalSetting('sound.upDb', 0)
  const fadeMs = Math.round(fadeSeconds * 1000)

  const fadingOut = fade !== undefined && fade.targetDb <= FLOOR_DB
  const fadingIn = fade !== undefined && fade.group === GROUP && !fadingOut
  const level = fade?.db ?? (typeof volume === 'number' ? volume : undefined)

  // ---- linked fades -------------------------------------------------------

  /** Fade the channel up to the "up" level; from -∞ when starting playback. */
  const fadeUp = (fromSilence: boolean, startPlayback?: () => void) => {
    if (muted) void tc.send('sound_mute', false)
    // The first fade step (-∞) goes out before the play command, so nothing
    // is heard at the old level.
    engine.start({ sound: upDb }, fadeMs, GROUP, fromSilence ? { from: { sound: FLOOR_DB } } : {})
    startPlayback?.()
  }

  /** Fade the channel to -∞, stop the player, then run `then`. */
  const fadeDownAndStop = (then?: () => void) => {
    const now = engine.currentDb('sound')
    if (!fade && now !== undefined && now > REMEMBER_ABOVE_DB) setUpDb(Math.round(now * 10) / 10)
    const stop = () => {
      void tc.send('sound_stop')
      then?.()
    }
    if (now === undefined || now <= FLOOR_DB + 0.5) {
      engine.cancelGroup(GROUP)
      stop()
    } else {
      engine.start({ sound: FLOOR_DB }, fadeMs, GROUP, { onComplete: stop })
    }
  }

  /** Start something playing, fading out whatever plays now first. */
  const playWith = (startPlayback: () => void, e?: MouseEvent) => {
    if (!link || e?.shiftKey) {
      engine.cancelGroup(GROUP)
      startPlayback()
    } else if (playing && !fadingOut) {
      fadeDownAndStop(() => fadeUp(true, startPlayback))
    } else {
      fadeUp(true, startPlayback)
    }
  }

  const playPause = (e: MouseEvent) => {
    const instant = !link || e.shiftKey
    if (fadingOut) {
      // Change of mind mid fade-out: bring it back up from where it is.
      if (instant) engine.cancelGroup(GROUP)
      else fadeUp(false)
    } else if (playing) {
      if (instant) {
        engine.cancelGroup(GROUP)
        void tc.send('sound_stop')
      } else fadeDownAndStop()
    } else if (instant) {
      void tc.send('sound_play')
    } else {
      fadeUp(true, () => void tc.send('sound_play'))
    }
  }

  const playClip = (index: number, e: MouseEvent) =>
    playWith(() => {
      void tc.send('sound_move_playhead_to_clip', index)
      void tc.send('sound_play')
    }, e)

  const playFile = (file: LibraryFile, e: MouseEvent) =>
    playWith(() => void tc.send('sound_play_file', undefined, { path: file.path }), e)

  const addFile = (file: LibraryFile) => {
    void tc.send('sound_add_to_playlist', { filename: file.path, current: true, select: false })
    refreshSoon()
  }

  // ---- display ------------------------------------------------------------

  const clipIndex = tcode?.clipIndex ?? playlist?.currentClip ?? 0
  const { clips, move } = useClipReorder('sound', playlist?.clips, refresh)
  const clip = clips?.[clipIndex]
  const elapsed = tcode?.elapsed ?? 0
  const remaining = tcode?.remaining ?? 0
  const presetIndex = tcode?.presetIndex ?? playlist?.presetIndex ?? 0

  const playLabel = fadingOut
    ? 'Fading out · click to fade back up'
    : playing
      ? link
        ? `Fade out over ${fadeSeconds} s, then stop · Shift+click to stop now`
        : 'Stop · Shift+click also stops'
      : link
        ? `Play and fade up to ${fmtDb(upDb)} dB over ${fadeSeconds} s · Shift+click to play at the current level`
        : 'Play'

  return (
    <section className="flex h-56 shrink-0 gap-3 border-t bg-card/40 p-2">
      {/* Transport */}
      <div className="flex w-[23rem] shrink-0 flex-col gap-2">
        <div className="flex items-center gap-1.5 text-xs">
          <span className="font-semibold tracking-wide">SOUND</span>
          <span className={cn('size-2 rounded-full', playing ? 'bg-emerald-500' : 'bg-muted')} />
          <div className="ml-auto flex items-center gap-0.5">
            <ModeButton active={loop} onClick={() => void tc.send('sound_loop_mode_toggle')} title="Loop">
              <Repeat className="size-3" />
            </ModeButton>
            <ModeButton
              active={autoplay}
              onClick={() => void tc.send('sound_autoplay_mode_toggle')}
              title="Autoplay"
            >
              AUTO
            </ModeButton>
            <ModeButton
              active={single}
              onClick={() => void tc.send('sound_single_mode_toggle')}
              title="Single: stop at the end of each clip (off: play through the playlist)"
            >
              SINGLE
            </ModeButton>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <TransportButton title="Previous clip" onClick={() => void tc.send('sound_back')}>
            <SkipBack className="size-4" />
          </TransportButton>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={playPause}
                className={cn(
                  'relative flex h-9 w-16 items-center justify-center overflow-hidden rounded-md text-white transition-colors',
                  playing && !fadingOut
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-secondary hover:bg-accent',
                  fade?.group === GROUP && 'bg-violet-950',
                )}
                aria-label={playing && !fadingOut ? 'Pause' : 'Play'}
              >
                {fade?.group === GROUP && (
                  <span
                    className="absolute inset-y-0 left-0 bg-violet-600"
                    style={{ width: `${fade.progress * 100}%` }}
                  />
                )}
                <span className="relative">
                  {playing && !fadingOut ? <Pause className="size-4" /> : <Play className="size-4" />}
                </span>
              </button>
            </TooltipTrigger>
            <TooltipContent>{playLabel}</TooltipContent>
          </Tooltip>
          <TransportButton title="Next clip" onClick={() => void tc.send('sound_forward')}>
            <SkipForward className="size-4" />
          </TransportButton>
          <TransportButton
            title="Stop now and go back to the start of the clip"
            onClick={() => {
              engine.cancelGroup(GROUP)
              void tc.send('sound_stop')
              void tc.send('sound_scrub_to_time_from_beginning', 0)
            }}
          >
            <Square className="size-3.5" />
          </TransportButton>

          <div className="ml-auto text-right font-mono text-[11px] text-muted-foreground tabular-nums leading-tight">
            <div>
              {fadingIn ? 'fading up' : fadingOut ? 'fading out' : 'level'}{' '}
              <span className="text-foreground">{level === undefined ? '—' : fmtDb(level)}</span>
            </div>
            {muted && <div className="text-red-400">muted</div>}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <div className="truncate font-medium text-xs" title={clip?.path}>
            {clip?.name ?? (clips?.length === 0 ? 'Playlist is empty' : '—')}
          </div>
          <ClipProgress
            elapsed={elapsed}
            remaining={remaining}
            playing={playing}
            onSeek={(t) => void tc.send('sound_scrub_to_time_from_beginning', t)}
          />
        </div>

        <div className="mt-auto flex items-center gap-1.5 text-[11px]">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={link}
              onChange={(e) => setLink(e.currentTarget.checked)}
              className="size-3 accent-violet-500"
            />
            Fade with play/stop
          </label>
          <NumberBox
            label="Fade time in seconds"
            value={fadeSeconds}
            min={0}
            max={60}
            step={0.5}
            onChange={setFadeSeconds}
            disabled={!link}
          />
          <span className="text-muted-foreground">s to</span>
          <NumberBox
            label="Level to fade up to, dB"
            value={upDb}
            min={-60}
            max={12}
            step={0.5}
            onChange={(v) => setUpDb(clampDb(v))}
            disabled={!link}
          />
          <span className="text-muted-foreground">dB</span>
        </div>
      </div>

      {/* Playlist */}
      <div className="flex min-w-0 flex-1 flex-col rounded-md border">
        <div className="flex h-8 shrink-0 items-center gap-1 border-b px-2 text-xs">
          <ListMusic className="size-3.5 text-muted-foreground" />
          <span className="font-medium">Playlist</span>
          <BankSelector
            current={presetIndex}
            count={bankCount}
            onSelect={(i) => void tc.send('sound_select_preset', i)}
            onPrevious={() => void tc.send('sound_previous_preset')}
            onNext={() => void tc.send('sound_next_preset')}
          />
          <span className="text-muted-foreground" title="Total length of the playlist">
            · {clips?.length ?? 0} clips · {fmtClock(totalLength(clips ?? []))}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => void refresh()}
              className="rounded p-1 text-muted-foreground hover:text-foreground"
              title="Reload playlist"
            >
              <RefreshCw className="size-3" />
            </button>
            <FilePicker
              defaultKinds={['audio']}
              onAdd={addFile}
              onPlay={playFile}
              playTitle={link ? 'Play now with fade · Shift+click to cut' : 'Play now'}
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {playlistError && <p className="px-2 py-1 text-[11px] text-amber-400">{playlistError}</p>}
          {playlist && (
            <ClipList
              clips={clips ?? playlist.clips}
              onMove={move}
              current={clipIndex}
              playing={playing}
              onCue={(i) => void tc.send('sound_move_playhead_to_clip', i)}
              onPlay={playClip}
              playTitle={link ? 'Play with fade · Shift+click to cut' : 'Play'}
              empty="Playlist is empty"
            />
          )}
        </div>
      </div>
    </section>
  )
}

function NumberBox({
  label,
  value,
  onChange,
  ...props
}: Omit<React.ComponentProps<'input'>, 'onChange' | 'value'> & {
  label: string
  value: number
  onChange: (v: number) => void
}) {
  return (
    <input
      type="number"
      aria-label={label}
      title={label}
      value={value}
      onChange={(e) => {
        const v = e.currentTarget.valueAsNumber
        if (Number.isFinite(v)) onChange(v)
      }}
      className="h-6 w-12 rounded border bg-background px-1 text-right font-mono tabular-nums disabled:opacity-50"
      {...props}
    />
  )
}
