import { useCallback, useEffect, useRef, useState } from 'react'
import type { TriCasterClient } from './client'
import { useTriCaster } from './react'

/** The TriCaster's media players that have playlists. */
export const MEDIA_PLAYERS = ['ddr1', 'ddr2', 'ddr3', 'ddr4', 'sound'] as const
export type MediaPlayer = (typeof MEDIA_PLAYERS)[number]

/** Live position of a media player, from `ddr_timecode`. */
export interface MediaTimecode {
  /** Seconds into the clip, counted from its in-point. */
  elapsed: number
  remaining: number
  clipIndex: number
  numClips: number
  presetIndex: number
  playSpeed: number
}

export interface MediaClip {
  index: number
  name: string
  path: string
  /** Playable length (after in/out points), seconds. */
  length: number
}

export interface MediaPlaylist {
  /** Display name set on the TriCaster ("DDR 1" unless renamed). */
  name: string
  presetIndex: number
  currentClip: number
  clips: MediaClip[]
}

export type LibraryKind = 'clip' | 'audio' | 'still'

export interface LibraryFile {
  path: string
  name: string
  /** Containing folder, for grouping/search. */
  folder: string
  kind: LibraryKind
}

type PerPlayer<T> = Partial<Record<MediaPlayer, T>>

const num = (el: Element, attr: string, fallback = 0) => {
  const raw = el.getAttribute(attr)
  const n = raw === null ? Number.NaN : Number(raw)
  return Number.isFinite(n) ? n : fallback
}

const parseXml = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml')

export function parseTimecodes(xml: string): PerPlayer<MediaTimecode> {
  const doc = parseXml(xml)
  const out: PerPlayer<MediaTimecode> = {}
  for (const p of MEDIA_PLAYERS) {
    const el = doc.getElementsByTagName(p)[0]
    if (!el) continue
    out[p] = {
      elapsed: num(el, 'clip_seconds_elapsed'),
      remaining: num(el, 'clip_seconds_remaining'),
      clipIndex: num(el, 'clip_index'),
      numClips: num(el, 'num_clips'),
      presetIndex: num(el, 'preset_index'),
      playSpeed: num(el, 'play_speed', 1),
    }
  }
  return out
}

export function parsePlaylists(xml: string): PerPlayer<MediaPlaylist> {
  const doc = parseXml(xml)
  const out: PerPlayer<MediaPlaylist> = {}
  for (const p of MEDIA_PLAYERS) {
    const player = doc.getElementsByTagName(p)[0]
    if (!player) continue
    const name = player.getAttribute('custom_long_name') || player.getAttribute('custom_short_name') || p
    const lists = Array.from(player.getElementsByTagName('playlist'))
    const list = lists.find((l) => l.getAttribute('contains_playhead') === 'true') ?? lists[0]
    out[p] = list
      ? {
          name,
          presetIndex: num(list, 'preset_index'),
          currentClip: num(list, 'current_clip'),
          clips: Array.from(list.getElementsByTagName('clip')).map((c, index) => {
            const path = c.getAttribute('filename') ?? ''
            return {
              index,
              path,
              name: c.getAttribute('alias') || baseName(path),
              length: num(c, 'clip_length', num(c, 'file_length')),
            }
          }),
        }
      : { name, presetIndex: 0, currentClip: 0, clips: [] }
  }
  return out
}

export function parseLibrary(xml: string): LibraryFile[] {
  const doc = parseXml(xml)
  const files: LibraryFile[] = []
  const read = (section: string, kind: LibraryKind) => {
    const el = doc.getElementsByTagName(section)[0]
    if (!el) return
    for (const f of Array.from(el.getElementsByTagName('file'))) {
      const path = f.getAttribute('path') ?? ''
      if (!path) continue
      files.push({ path, name: f.getAttribute('name') || baseName(path), folder: folderName(path), kind })
    }
  }
  read('clips', 'clip')
  read('audio', 'audio')
  read('stills', 'still')
  return files
}

function baseName(path: string) {
  return (path.split(/[\\/]/).pop() ?? path).replace(/\.[^.]+$/, '')
}

function folderName(path: string) {
  const parts = path.split(/[\\/]/)
  return parts.length > 1 ? parts[parts.length - 2] : ''
}

export const fmtClock = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  const mm = h ? m.toString().padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${sec.toString().padStart(2, '0')}`
}

/**
 * Polls every media player's position in one request: four times a second
 * while any of them plays, every 1.5 s otherwise. A player starting (from
 * here or from the TriCaster) triggers an immediate read.
 */
export function useMediaTimecodes(): PerPlayer<MediaTimecode> {
  const tc = useTriCaster()
  const [codes, setCodes] = useState<PerPlayer<MediaTimecode>>({})

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let inFlight = false
    const ctrl = new AbortController()
    const anyPlaying = () => MEDIA_PLAYERS.some((p) => tc.getRawState(`${p}_play`) === 'true')

    const poll = async () => {
      clearTimeout(timer)
      if (inFlight) return
      inFlight = true
      try {
        const next = parseTimecodes(await tc.fetchDictionary('ddr_timecode', ctrl.signal))
        if (!stopped) setCodes(next)
      } catch {}
      inFlight = false
      if (!stopped) timer = setTimeout(poll, anyPlaying() ? 250 : 1500)
    }

    const off = tc.onStateChange((changed) => {
      for (const p of MEDIA_PLAYERS) if (changed.has(`${p}_play`)) return void poll()
    })
    void poll()
    return () => {
      stopped = true
      off()
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [tc])

  return codes
}

/**
 * Every media player's current playlist. Re-read when the TriCaster says
 * `ddr_playlist` changed, when any player's clip count or bank changes, or
 * on `refresh()` (e.g. right after adding a file).
 */
export function useMediaPlaylists(codes: PerPlayer<MediaTimecode>) {
  const tc = useTriCaster()
  const [playlists, setPlaylists] = useState<PerPlayer<MediaPlaylist>>({})
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)

  const refresh = useCallback(async () => {
    const mine = ++seq.current
    try {
      const next = parsePlaylists(await tc.fetchDictionary('ddr_playlist'))
      if (mine === seq.current) {
        setPlaylists(next)
        setError(null)
      }
    } catch (err) {
      if (mine === seq.current) setError(String(err))
    }
  }, [tc])

  /** Refresh a little later, once the TriCaster has applied a change. */
  const refreshSoon = useCallback(() => void setTimeout(() => void refresh(), 600), [refresh])

  const shape = MEDIA_PLAYERS.map((p) => `${codes[p]?.numClips}/${codes[p]?.presetIndex}`).join(',')
  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch when any clip count or bank changes
  useEffect(() => {
    void refresh()
  }, [refresh, shape])

  useEffect(
    () =>
      tc.onNotification((msg) => {
        if (msg.includes('ddr_playlist')) void refresh()
      }),
    [tc, refresh],
  )

  return { playlists, error, refresh, refreshSoon }
}

/** The TriCaster's media library: video clips, audio files and stills. */
export function useLibrary(enabled: boolean) {
  const tc = useTriCaster()
  const [files, setFiles] = useState<LibraryFile[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      // Ask the TriCaster to rescan its media folders first.
      await tc.send('request_filebrowser_update').catch(() => {})
      await new Promise((r) => setTimeout(r, 400))
      setFiles(parseLibrary(await tc.fetchDictionary('filebrowser')))
      setError(null)
    } catch (err) {
      setError(String(err))
    } finally {
      setLoading(false)
    }
  }, [tc])

  useEffect(() => {
    if (enabled && files === null && !loading) void load()
  }, [enabled, files, loading, load])

  return { files, loading, error, reload: load }
}

/** Total playable length of a bank, seconds. */
export const totalLength = (clips: MediaClip[]) => clips.reduce((sum, c) => sum + (c.length || 0), 0)

/** Gap between reorder steps: the TriCaster runs these shortcuts on threads. */
const MOVE_STEP_MS = 80
const moveQueues = new Map<MediaPlayer, Promise<void>>()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Moves a clip within a player's current bank, from index `from` to `to`.
 * The TriCaster can only nudge the selected clip one place at a time
 * (`_move_selected`, true = earlier), so this selects the clip and steps it.
 * Moves on the same player run one after another.
 */
export function moveClip(tc: TriCasterClient, player: MediaPlayer, from: number, to: number): Promise<void> {
  const run = async () => {
    if (from === to) return
    await tc.send(`${player}_select_clip`, from)
    const earlier = to < from
    for (let i = 0; i < Math.abs(to - from); i++) {
      await sleep(MOVE_STEP_MS)
      await tc.send(`${player}_move_selected`, earlier)
    }
  }
  const next = (moveQueues.get(player) ?? Promise.resolve()).then(run, run)
  moveQueues.set(player, next)
  return next
}

/**
 * A bank's clips with drag-to-reorder. Moves show at once; the real order is
 * re-read from the TriCaster after the last queued move has been sent.
 */
export function useClipReorder(player: MediaPlayer, clips: MediaClip[] | undefined, refresh: () => void) {
  const tc = useTriCaster()
  const [optimistic, setOptimistic] = useState<MediaClip[] | null>(null)
  const pending = useRef(0)

  // A fresh read from the TriCaster replaces the local guess (unless more
  // moves are still on their way).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a new clip list arrives
  useEffect(() => {
    if (pending.current === 0) setOptimistic(null)
  }, [clips])

  const move = useCallback(
    (from: number, to: number) => {
      const base = optimistic ?? clips
      if (!base || from === to || to < 0 || to >= base.length) return
      const next = [...base]
      const [c] = next.splice(from, 1)
      next.splice(to, 0, c)
      setOptimistic(next.map((x, i) => ({ ...x, index: i })))
      pending.current++
      void moveClip(tc, player, from, to).finally(() => {
        pending.current--
        if (pending.current === 0) setTimeout(refresh, 300)
      })
    },
    [tc, player, clips, optimistic, refresh],
  )

  return { clips: optimistic ?? clips, move, moving: optimistic !== null }
}
