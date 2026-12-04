import { Camera, Check, ChevronDown, ChevronRight, Copy, Plus, RefreshCw, Square, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button } from '#/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { channelOrder } from '#/lib/audio/channels'
import { useMixerLabel, useMixerLayout } from '#/lib/audio/mixer-layout'
import { useAnyFade, useFadeEngine, useGroupFade } from '#/lib/audio/react'
import { clampDb, FLOOR_DB, fmtDb } from '#/lib/audio/taper'
import { type TriCasterClient, useShortcutState, useTriCaster } from '#/lib/tricaster'
import { useLocalSetting } from '#/lib/tricaster/react'
import type { AudioMixerPrefix } from '#/lib/tricaster/shortcuts.gen'
import { cn } from '#/lib/utils'

export interface AudioSnapshot {
  id: string
  name: string
  /** Fade time used when this snapshot is recalled. */
  fadeMs: number
  /** Target level per channel. Channels not listed are left alone on recall. */
  levels: Partial<Record<AudioMixerPrefix, number>>
}

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`

/** How far a live level may be from the saved one and still count as a match. */
const MATCH_TOLERANCE_DB = 0.25

/** True when every channel in `levels` is at its saved level on the TriCaster right now. */
function levelsMatch(tc: TriCasterClient, levels: AudioSnapshot['levels']) {
  const entries = Object.entries(levels) as [AudioMixerPrefix, number][]
  if (!entries.length) return false
  return entries.every(([ch, want]) => {
    const raw = tc.getRawState(`${ch}_volume`)
    const live = raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw)
    if (!Number.isFinite(live)) return false
    // Anything at the bottom of the fader is -∞.
    if (live <= FLOOR_DB + 1 && want <= FLOOR_DB + 1) return true
    return Math.abs(live - want) <= MATCH_TOLERANCE_DB
  })
}

/**
 * Ids of the snapshots whose levels match the mixer right now. Reads the
 * TriCaster's reported levels (not mid-fade values we're sending), so a
 * snapshot shows as current once the mixer has actually landed there.
 */
function useMatchingSnapshots(snapshots: AudioSnapshot[]): Set<string> {
  const tc = useTriCaster()
  const subscribe = useCallback(
    (cb: () => void) =>
      tc.onStateChange((changed) => {
        for (const name of changed) if (name.endsWith('_volume')) return cb()
      }),
    [tc],
  )
  const ids = useSyncExternalStore(
    subscribe,
    () =>
      snapshots
        .filter((s) => levelsMatch(tc, s.levels))
        .map((s) => s.id)
        .join(','),
    () => '',
  )
  return new Set(ids ? ids.split(',') : [])
}

const fmtSeconds = (ms: number) => `${(ms / 1000).toFixed(1).replace(/\.0$/, '')} s`

export function SnapshotsPanel({
  inputCount,
  hiddenMedia,
  defaultFadeMs,
}: {
  inputCount: number
  hiddenMedia: string[]
  defaultFadeMs: number
}) {
  const layout = useMixerLayout()
  const engine = useFadeEngine()
  const anyFade = useAnyFade()
  const [snapshots, setSnapshots] = useLocalSetting<AudioSnapshot[]>('audio.snapshots', [])
  const [openId, setOpenId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const matching = useMatchingSnapshots(snapshots)
  const current = snapshots.filter((s) => matching.has(s.id))

  // Channels a new snapshot captures: what's on screen, minus the outputs
  // (recalling a snapshot shouldn't move Master unless you add it on purpose).
  const captureChannels: AudioMixerPrefix[] = [
    ...layout.inputs.slice(0, inputCount).map((c) => c.ch),
    ...layout.media.filter((m) => !hiddenMedia.includes(m.ch)).map((m) => m.ch),
  ]

  const readLevels = (channels: AudioMixerPrefix[]) => {
    const levels: AudioSnapshot['levels'] = {}
    for (const ch of channels) {
      const db = engine.currentDb(ch)
      if (db !== undefined) levels[ch] = db
    }
    return levels
  }

  const capture = () => {
    const levels = readLevels(captureChannels)
    if (!Object.keys(levels).length) {
      setNotice('No levels from the TriCaster yet. Check the connection.')
      return
    }
    setNotice(null)
    const snap: AudioSnapshot = {
      id: newId(),
      name: nextName(snapshots),
      fadeMs: defaultFadeMs,
      levels,
    }
    setSnapshots([...snapshots, snap])
    setOpenId(snap.id)
  }

  const update = (id: string, patch: Partial<AudioSnapshot>) =>
    setSnapshots(snapshots.map((s) => (s.id === id ? { ...s, ...patch } : s)))

  const remove = (id: string) => {
    engine.cancelGroup(`snapshot:${id}`)
    setSnapshots(snapshots.filter((s) => s.id !== id))
  }

  const duplicate = (snap: AudioSnapshot) => {
    const copy = { ...snap, id: newId(), name: `${snap.name} copy`, levels: { ...snap.levels } }
    const i = snapshots.findIndex((s) => s.id === snap.id)
    setSnapshots([...snapshots.slice(0, i + 1), copy, ...snapshots.slice(i + 1)])
    setOpenId(copy.id)
  }

  const move = (id: string, by: -1 | 1) => {
    const i = snapshots.findIndex((s) => s.id === id)
    const j = i + by
    if (i < 0 || j < 0 || j >= snapshots.length) return
    const next = [...snapshots]
    ;[next[i], next[j]] = [next[j], next[i]]
    setSnapshots(next)
  }

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l bg-card/40">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2 text-xs">
        <span className="font-medium">Snapshots</span>
        {current.length > 0 && (
          <span
            className="flex min-w-0 items-center gap-0.5 truncate text-emerald-400"
            title={`Mixer matches ${current.map((s) => s.name).join(', ')}`}
          >
            <Check className="size-3 shrink-0" />
            <span className="truncate">{current.map((s) => s.name).join(', ')}</span>
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {anyFade && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-2 text-[11px] text-violet-300"
              onClick={() => engine.cancelAll()}
            >
              <Square className="size-3" /> Stop fades
            </Button>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="secondary" size="sm" className="h-6 gap-1 px-2 text-[11px]" onClick={capture}>
                <Camera className="size-3" /> Capture
              </Button>
            </TooltipTrigger>
            <TooltipContent>Save the current levels of the input and media strips on screen</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {notice && <p className="border-b px-3 py-1.5 text-[11px] text-amber-400">{notice}</p>}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {snapshots.length === 0 ? (
          <p className="p-4 text-center text-muted-foreground text-xs leading-relaxed">
            Set the faders, then press <b>Capture</b>.
            <br />
            Press <b>GO</b> on a snapshot to fade the mixer to it.
          </p>
        ) : (
          snapshots.map((snap, i) => (
            <SnapshotRow
              key={snap.id}
              snap={snap}
              index={i}
              open={openId === snap.id}
              matched={matching.has(snap.id)}
              onToggle={() => setOpenId(openId === snap.id ? null : snap.id)}
              onChange={(patch) => update(snap.id, patch)}
              onRecapture={() => {
                const channels = Object.keys(snap.levels) as AudioMixerPrefix[]
                update(snap.id, { levels: { ...snap.levels, ...readLevels(channels) } })
              }}
              onDuplicate={() => duplicate(snap)}
              onDelete={() => remove(snap.id)}
              onMove={(by) => move(snap.id, by)}
              isFirst={i === 0}
              isLast={i === snapshots.length - 1}
              inputCount={inputCount}
              readLevel={(ch) => engine.currentDb(ch)}
            />
          ))
        )}
      </div>
    </aside>
  )
}

function nextName(snapshots: AudioSnapshot[]) {
  const taken = new Set(snapshots.map((s) => s.name))
  let n = snapshots.length + 1
  while (taken.has(`Snapshot ${n}`)) n++
  return `Snapshot ${n}`
}

function SnapshotRow({
  snap,
  index,
  open,
  matched,
  onToggle,
  onChange,
  onRecapture,
  onDuplicate,
  onDelete,
  onMove,
  isFirst,
  isLast,
  inputCount,
  readLevel,
}: {
  snap: AudioSnapshot
  index: number
  open: boolean
  /** The mixer is at this snapshot's levels right now. */
  matched: boolean
  onToggle: () => void
  onChange: (patch: Partial<AudioSnapshot>) => void
  onRecapture: () => void
  onDuplicate: () => void
  onDelete: () => void
  onMove: (by: -1 | 1) => void
  isFirst: boolean
  isLast: boolean
  inputCount: number
  readLevel: (ch: AudioMixerPrefix) => number | undefined
}) {
  const engine = useFadeEngine()
  const group = `snapshot:${snap.id}`
  const progress = useGroupFade(group)
  const fading = progress !== undefined
  const count = Object.keys(snap.levels).length
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!confirmDelete) return
    const t = setTimeout(() => setConfirmDelete(false), 3000)
    return () => clearTimeout(t)
  }, [confirmDelete])

  const go = (instant: boolean) => engine.start(snap.levels, instant ? 0 : snap.fadeMs, group)

  return (
    <div
      className={cn(
        'border-b border-l-2 border-l-transparent',
        open && 'bg-background/40',
        matched && 'border-l-emerald-500 bg-emerald-500/5',
      )}
    >
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        <button
          type="button"
          onClick={onToggle}
          className="text-muted-foreground hover:text-foreground"
          aria-label={open ? 'Close editor' : 'Edit snapshot'}
        >
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </button>
        <button type="button" onClick={onToggle} className="min-w-0 flex-1 text-left">
          <div className="truncate font-medium text-xs">
            <span className="mr-1.5 font-mono text-muted-foreground">{index + 1}</span>
            {snap.name}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            {count} ch · {fmtSeconds(snap.fadeMs)}
            {matched && (
              <span className="flex items-center gap-0.5 font-semibold text-emerald-400 uppercase tracking-wide">
                <Check className="size-2.5" /> Current
              </span>
            )}
          </div>
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              disabled={!count}
              onClick={(e) => (fading ? engine.cancelGroup(group) : go(e.shiftKey))}
              className={cn(
                'relative h-7 w-14 shrink-0 overflow-hidden rounded font-semibold text-[11px] transition-colors disabled:opacity-40',
                fading ? 'bg-violet-950 text-white' : 'bg-violet-600 text-white hover:bg-violet-500',
              )}
            >
              {fading && (
                <span
                  className="absolute inset-y-0 left-0 bg-violet-600"
                  style={{ width: `${progress * 100}%` }}
                />
              )}
              <span className="relative">{fading ? 'STOP' : 'GO'}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent>
            {fading
              ? 'Stop this fade where it is'
              : `Fade to this snapshot over ${fmtSeconds(snap.fadeMs)} · Shift+click to cut`}
          </TooltipContent>
        </Tooltip>
      </div>

      {open && (
        <div className="flex flex-col gap-2 px-2 pb-2">
          <div className="flex items-center gap-1.5">
            <input
              value={snap.name}
              onChange={(e) => onChange({ name: e.currentTarget.value })}
              onBlur={(e) => !e.currentTarget.value.trim() && onChange({ name: `Snapshot ${index + 1}` })}
              aria-label="Snapshot name"
              className="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs"
            />
            <input
              type="number"
              min={0}
              max={120}
              step={0.5}
              value={snap.fadeMs / 1000}
              onChange={(e) => {
                const v = e.currentTarget.valueAsNumber
                if (Number.isFinite(v)) onChange({ fadeMs: Math.round(Math.min(120, Math.max(0, v)) * 1000) })
              }}
              aria-label="Fade time in seconds"
              className="h-7 w-14 rounded-md border bg-background px-1.5 text-right font-mono text-xs tabular-nums"
            />
            <span className="text-[11px] text-muted-foreground">s</span>
          </div>

          <div className="flex flex-wrap gap-1">
            <IconButton title="Replace every level with the fader's current level" onClick={onRecapture}>
              <RefreshCw className="size-3" /> Update
            </IconButton>
            <IconButton title="Duplicate" onClick={onDuplicate}>
              <Copy className="size-3" />
            </IconButton>
            <IconButton title="Move up" onClick={() => onMove(-1)} disabled={isFirst}>
              ↑
            </IconButton>
            <IconButton title="Move down" onClick={() => onMove(1)} disabled={isLast}>
              ↓
            </IconButton>
            <IconButton
              title={confirmDelete ? 'Click again to delete' : 'Delete'}
              onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}
              className={cn('ml-auto', confirmDelete && 'bg-red-600 text-white hover:bg-red-500')}
            >
              <Trash2 className="size-3" />
              {confirmDelete && 'Delete?'}
            </IconButton>
          </div>

          <LevelsEditor
            levels={snap.levels}
            inputCount={inputCount}
            onChange={(levels) => onChange({ levels })}
            readLevel={readLevel}
          />
        </div>
      )}
    </div>
  )
}

function LevelsEditor({
  levels,
  inputCount,
  onChange,
  readLevel,
}: {
  levels: AudioSnapshot['levels']
  inputCount: number
  onChange: (levels: AudioSnapshot['levels']) => void
  readLevel: (ch: AudioMixerPrefix) => number | undefined
}) {
  const layout = useMixerLayout()
  const [showAll, setShowAll] = useState(false)
  const included = Object.keys(levels) as AudioMixerPrefix[]
  const candidates = new Set<AudioMixerPrefix>(included)
  if (showAll) {
    for (const c of layout.inputs.slice(0, inputCount)) candidates.add(c.ch)
    for (const m of [...layout.media, ...layout.outputs]) candidates.add(m.ch)
  }
  const rows = [...candidates].sort((a, b) => channelOrder(a) - channelOrder(b))

  const set = (ch: AudioMixerPrefix, db: number | undefined) => {
    const next = { ...levels }
    if (db === undefined) delete next[ch]
    else next[ch] = clampDb(db)
    onChange(next)
  }

  return (
    <div className="rounded-md border">
      <div className="flex items-center border-b px-2 py-1 text-[10px] text-muted-foreground uppercase tracking-wider">
        <span>Channel</span>
        <span className="ml-auto mr-[3.25rem]">Level dB</span>
      </div>
      {rows.length === 0 && (
        <p className="px-2 py-2 text-[11px] text-muted-foreground">No channels in this snapshot.</p>
      )}
      {rows.map((ch) => (
        <LevelRow
          key={ch}
          channel={ch}
          value={levels[ch]}
          onChange={(db) => set(ch, db)}
          onUseCurrent={() => set(ch, readLevel(ch) ?? levels[ch] ?? 0)}
        />
      ))}
      <button
        type="button"
        onClick={() => setShowAll(!showAll)}
        className="flex w-full items-center justify-center gap-1 py-1 text-[11px] text-muted-foreground hover:text-foreground"
      >
        <Plus className={cn('size-3', showAll && 'rotate-45')} />
        {showAll ? 'Hide channels not in snapshot' : 'Add channels'}
      </button>
    </div>
  )
}

function LevelRow({
  channel,
  value,
  onChange,
  onUseCurrent,
}: {
  channel: AudioMixerPrefix
  value: number | undefined
  onChange: (db: number | undefined) => void
  onUseCurrent: () => void
}) {
  const label = useMixerLabel(channel)
  const included = value !== undefined
  const live = useShortcutState(`${channel}_volume`)

  return (
    <div className={cn('flex items-center gap-1.5 px-2 py-0.5', !included && 'opacity-50')}>
      <input
        type="checkbox"
        checked={included}
        onChange={(e) => (e.currentTarget.checked ? onUseCurrent() : onChange(undefined))}
        aria-label={`Include ${channel}`}
        className="size-3 accent-violet-500"
      />
      <span className="min-w-0 flex-1 truncate text-[11px]" title={channel}>
        {label}
      </span>
      {included ? (
        <DbInput value={value} onCommit={onChange} />
      ) : (
        <span className="w-16 text-right font-mono text-[11px] text-muted-foreground">—</span>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onUseCurrent}
            disabled={typeof live !== 'number'}
            className="w-11 shrink-0 rounded bg-secondary py-0.5 text-right font-mono text-[10px] text-muted-foreground tabular-nums hover:text-foreground disabled:opacity-40"
          >
            {typeof live === 'number' ? fmtDb(live) : '—'}
          </button>
        </TooltipTrigger>
        <TooltipContent>Live level · click to use it</TooltipContent>
      </Tooltip>
    </div>
  )
}

/** Text box for a dB value. Accepts "-inf", "-∞" or anything ≤ -100 as -∞. */
function DbInput({ value, onCommit }: { value: number; onCommit: (db: number) => void }) {
  const shown = value <= FLOOR_DB ? '-∞' : value.toFixed(1)
  const [text, setText] = useState(shown)
  const [editing, setEditing] = useState(false)
  const cancelled = useRef(false)
  useEffect(() => {
    if (!editing) setText(shown)
  }, [shown, editing])

  const commit = () => {
    setEditing(false)
    if (cancelled.current) {
      cancelled.current = false
      setText(shown)
      return
    }
    const t = text.trim().toLowerCase()
    const db = /inf|∞/.test(t) ? FLOOR_DB : Number(t)
    if (t !== '' && Number.isFinite(db)) onCommit(db)
    else setText(shown)
  }

  return (
    <input
      value={text}
      inputMode="decimal"
      onFocus={(e) => {
        setEditing(true)
        e.currentTarget.select()
      }}
      onChange={(e) => setText(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          cancelled.current = true
          e.currentTarget.blur()
        }
      }}
      aria-label="Level in dB"
      className="h-5 w-16 rounded border bg-background px-1 text-right font-mono text-[11px] tabular-nums"
    />
  )
}

function IconButton({ className, ...props }: React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className={cn(
        'flex h-6 items-center gap-1 rounded bg-secondary px-2 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40',
        className,
      )}
      {...props}
    />
  )
}
