import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FolderOpen,
  Play,
  Plus,
  RefreshCw,
} from 'lucide-react'
import { type MouseEvent, type ReactNode, useMemo, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import {
  fmtClock,
  type LibraryFile,
  type LibraryKind,
  type MediaClip,
  useLibrary,
} from '#/lib/tricaster/media'
import { useVideoPreview } from '#/lib/tricaster/video'
import { cn } from '#/lib/utils'

export function TransportButton({
  title,
  className,
  ...props
}: React.ComponentProps<'button'> & { title: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={title}
          className={cn(
            'flex h-9 w-9 items-center justify-center rounded-md bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground',
            className,
          )}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  )
}

export function ModeButton({
  active,
  title,
  ...props
}: React.ComponentProps<'button'> & { active: boolean; title: string }) {
  return (
    <button
      type="button"
      title={title}
      className={cn(
        'flex h-5 items-center rounded px-1.5 font-semibold text-[10px] transition-colors',
        active ? 'bg-sky-600 text-white' : 'bg-secondary text-muted-foreground hover:text-foreground',
      )}
      {...props}
    />
  )
}

/** Clip progress with elapsed/remaining; click to jump. */
export function ClipProgress({
  elapsed,
  remaining,
  playing,
  onSeek,
}: {
  elapsed: number
  remaining: number
  playing: boolean
  /** Seconds from the clip's start (in-point). */
  onSeek: (seconds: number) => void
}) {
  const total = elapsed + remaining
  const progress = total > 0 ? elapsed / total : 0
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        className="relative h-2 w-full overflow-hidden rounded bg-secondary"
        title="Click to jump"
        onClick={(e) => {
          if (total <= 0) return
          const r = e.currentTarget.getBoundingClientRect()
          const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
          onSeek(Math.round(frac * total * 100) / 100)
        }}
      >
        <span
          className={cn('absolute inset-y-0 left-0', playing ? 'bg-emerald-500' : 'bg-muted-foreground')}
          style={{ width: `${progress * 100}%` }}
        />
      </button>
      <div className="flex justify-between font-mono text-[11px] text-muted-foreground tabular-nums">
        <span>{fmtClock(elapsed)}</span>
        <span>-{fmtClock(remaining)}</span>
      </div>
    </div>
  )
}

/** Bank (playlist preset) switcher: arrows plus numbered buttons. */
export function BankSelector({
  current,
  count,
  onSelect,
  onPrevious,
  onNext,
}: {
  /** Zero-based. */
  current: number
  count: number
  onSelect: (index: number) => void
  onPrevious: () => void
  onNext: () => void
}) {
  // Always show the current bank, even past the configured count.
  const n = Math.max(count, current + 1)
  return (
    <div className="flex flex-wrap items-center gap-0.5">
      <button
        type="button"
        onClick={onPrevious}
        className="rounded p-0.5 text-muted-foreground hover:text-foreground"
        aria-label="Previous bank"
      >
        <ChevronLeft className="size-3.5" />
      </button>
      {Array.from({ length: n }, (_, i) => (
        <button
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed slots
          key={i}
          type="button"
          onClick={() => onSelect(i)}
          className={cn(
            'h-5 min-w-5 rounded px-1 font-mono text-[10px] tabular-nums',
            i === current
              ? 'bg-primary text-primary-foreground'
              : 'bg-secondary text-muted-foreground hover:text-foreground',
          )}
          aria-label={`Bank ${i + 1}`}
          aria-pressed={i === current}
        >
          {i + 1}
        </button>
      ))}
      <button
        type="button"
        onClick={onNext}
        className="rounded p-0.5 text-muted-foreground hover:text-foreground"
        aria-label="Next bank"
      >
        <ChevronRight className="size-3.5" />
      </button>
    </div>
  )
}

/**
 * A player's playlist: click to cue, double-click or ▶ to play. With
 * `onMove`, clips can be dragged into a new order or nudged with ↑/↓.
 */
export function ClipList({
  clips,
  current,
  playing,
  onCue,
  onPlay,
  playTitle = 'Play',
  empty = 'Bank is empty',
  thumbnail,
  onMove,
}: {
  clips: MediaClip[]
  current: number
  playing: boolean
  onCue: (index: number) => void
  onPlay: (index: number, e: MouseEvent) => void
  playTitle?: string
  empty?: ReactNode
  /** Thumbnail URL for a clip's file; omit for a compact list. */
  thumbnail?: (path: string) => string
  /** Move the clip at `from` so it ends up at index `to`. */
  onMove?: (from: number, to: number) => void
}) {
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  /** Insertion point while dragging: 0..clips.length (before that row). */
  const [dropAt, setDropAt] = useState<number | null>(null)
  const endDrag = () => {
    setDragFrom(null)
    setDropAt(null)
  }
  const drop = () => {
    if (onMove && dragFrom !== null && dropAt !== null) {
      const to = dropAt > dragFrom ? dropAt - 1 : dropAt
      if (to !== dragFrom) onMove(dragFrom, to)
    }
    endDrag()
  }

  if (!clips.length) return <p className="p-3 text-center text-[11px] text-muted-foreground">{empty}</p>
  return (
    <ol>
      {clips.map((c) => {
        const isCurrent = c.index === current
        return (
          <li
            key={`${c.index}:${c.path}`}
            draggable={!!onMove}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', String(c.index))
              setDragFrom(c.index)
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              const r = e.currentTarget.getBoundingClientRect()
              setDropAt(e.clientY < r.top + r.height / 2 ? c.index : c.index + 1)
            }}
            onDrop={(e) => {
              e.preventDefault()
              drop()
            }}
            onDragEnd={endDrag}
            className={cn(
              'group flex items-center gap-2 px-2 text-[11px]',
              thumbnail ? 'py-1' : 'py-0.5',
              onMove && 'cursor-grab active:cursor-grabbing',
              dragFrom === c.index && 'opacity-40',
              dropAt === c.index && dragFrom !== null && 'shadow-[inset_0_2px_0_0_var(--color-primary)]',
              dropAt === c.index + 1 &&
                c.index === clips.length - 1 &&
                dragFrom !== null &&
                'shadow-[inset_0_-2px_0_0_var(--color-primary)]',
              isCurrent
                ? playing
                  ? 'bg-emerald-500/15 text-foreground'
                  : 'bg-primary/10 text-foreground'
                : 'text-muted-foreground hover:bg-accent/40',
            )}
          >
            <span className="w-5 shrink-0 text-right font-mono tabular-nums">{c.index + 1}</span>
            {thumbnail && (
              <Thumbnail
                src={thumbnail(c.path)}
                onClick={() => onCue(c.index)}
                onDoubleClick={(e) => onPlay(c.index, e)}
                className={cn(isCurrent && (playing ? 'ring-2 ring-emerald-500' : 'ring-2 ring-primary'))}
              />
            )}
            <button
              type="button"
              onClick={() => onCue(c.index)}
              onDoubleClick={(e) => onPlay(c.index, e)}
              className="min-w-0 flex-1 truncate text-left hover:text-foreground"
              title={`${c.path}\nClick to cue · double-click to play`}
            >
              {c.name}
            </button>
            <span className="shrink-0 font-mono tabular-nums">{fmtClock(c.length)}</span>
            {onMove && (
              <div className="flex shrink-0 flex-col opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                <button
                  type="button"
                  disabled={c.index === 0}
                  onClick={() => onMove(c.index, c.index - 1)}
                  className="rounded hover:bg-accent disabled:invisible"
                  aria-label="Move up"
                  title="Move up"
                >
                  <ChevronUp className="size-3" />
                </button>
                <button
                  type="button"
                  disabled={c.index === clips.length - 1}
                  onClick={() => onMove(c.index, c.index + 1)}
                  className="rounded hover:bg-accent disabled:invisible"
                  aria-label="Move down"
                  title="Move down"
                >
                  <ChevronDown className="size-3" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={(e) => onPlay(c.index, e)}
              className={cn(
                'shrink-0 rounded p-0.5 hover:bg-emerald-600 hover:text-white',
                isCurrent && playing
                  ? 'text-emerald-400'
                  : 'opacity-0 group-hover:opacity-100 focus:opacity-100',
              )}
              title={playTitle}
            >
              <Play className="size-3" />
            </button>
          </li>
        )
      })}
    </ol>
  )
}

const KIND_LABELS: Record<LibraryKind, string> = { clip: 'Video', audio: 'Audio', still: 'Stills' }

/** Searchable list of the TriCaster's media library with Add and Play. */
export function FilePicker({
  defaultKinds,
  onAdd,
  onPlay,
  playTitle = 'Play now',
  align = 'end',
  side = 'top',
  thumbnail,
}: {
  defaultKinds: LibraryKind[]
  onAdd: (f: LibraryFile) => void
  onPlay: (f: LibraryFile, e: MouseEvent) => void
  playTitle?: string
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom'
  /** Thumbnail URL for video clips and stills. */
  thumbnail?: (path: string) => string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [kinds, setKinds] = useState<Set<LibraryKind>>(new Set(defaultKinds))
  const [added, setAdded] = useState<Set<string>>(new Set())
  const { files, loading, error, reload } = useLibrary(open)

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (files ?? []).filter(
      (f) =>
        kinds.has(f.kind) && (!q || f.name.toLowerCase().includes(q) || f.folder.toLowerCase().includes(q)),
    )
  }, [files, query, kinds])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex h-6 items-center gap-1 rounded bg-secondary px-2 text-[11px] hover:bg-accent"
        >
          <FolderOpen className="size-3" /> Add files
        </button>
      </PopoverTrigger>
      <PopoverContent align={align} side={side} className="flex h-[26rem] w-[30rem] flex-col gap-2 p-2">
        <div className="flex items-center gap-1.5">
          <input
            // biome-ignore lint/a11y/noAutofocus: picker opens to search
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            placeholder="Search the TriCaster's media…"
            className="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs"
          />
          {(Object.keys(KIND_LABELS) as LibraryKind[]).map((k) => (
            <ModeButton
              key={k}
              active={kinds.has(k)}
              title={`Show ${KIND_LABELS[k].toLowerCase()}`}
              onClick={() => {
                const next = new Set(kinds)
                if (next.has(k)) next.delete(k)
                else next.add(k)
                setKinds(next)
              }}
            >
              {KIND_LABELS[k]}
            </ModeButton>
          ))}
          <button
            type="button"
            onClick={() => void reload()}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
            title="Rescan media"
          >
            <RefreshCw className={cn('size-3', loading && 'animate-spin')} />
          </button>
        </div>
        {error && <p className="text-[11px] text-amber-400">{error}</p>}
        <div className="min-h-0 flex-1 overflow-y-auto rounded border">
          {files === null && loading && (
            <p className="p-3 text-center text-muted-foreground text-xs">Loading…</p>
          )}
          {files !== null && shown.length === 0 && (
            <p className="p-3 text-center text-muted-foreground text-xs">No matching files.</p>
          )}
          {shown.map((f) => (
            <div
              key={`${f.kind}:${f.path}`}
              className="flex items-center gap-2 px-2 py-1 text-[11px] hover:bg-accent/40"
            >
              {thumbnail && f.kind !== 'audio' && <Thumbnail src={thumbnail(f.path)} />}
              <div className="min-w-0 flex-1" title={f.path}>
                <div className="truncate">{f.name}</div>
                <div className="truncate text-[10px] text-muted-foreground">
                  {KIND_LABELS[f.kind]} · {f.folder}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onAdd(f)
                  setAdded(new Set(added).add(f.path))
                }}
                className="flex h-6 items-center gap-0.5 rounded bg-secondary px-1.5 hover:bg-accent"
                title="Add to the end of the current bank"
              >
                <Plus className="size-3" /> {added.has(f.path) ? 'Added' : 'Add'}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  onPlay(f, e)
                  setOpen(false)
                }}
                className="flex h-6 items-center gap-0.5 rounded bg-emerald-700 px-1.5 text-white hover:bg-emerald-600"
                title={playTitle}
              >
                <Play className="size-3" /> Play
              </button>
            </div>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground">
          {files ? `${shown.length} of ${files.length} files · ` : ''}Play adds the file to the bank if it
          isn't there yet.
        </p>
      </PopoverContent>
    </Popover>
  )
}

/** Small 16:9 file thumbnail; collapses to a plain box if it fails to load. */
export function Thumbnail({ src, className, ...props }: React.ComponentProps<'button'> & { src: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <button
      type="button"
      tabIndex={-1}
      className={cn('h-7 w-12 shrink-0 overflow-hidden rounded-sm bg-black/60', className)}
      {...props}
    >
      {!failed && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      )}
    </button>
  )
}

/** Low-frame-rate live picture of a TriCaster video source. */
export function SourcePreview({
  source,
  fps,
  playing,
  className,
  xres,
  yres,
  showBadge = true,
  children,
}: {
  source: string
  fps: number
  playing?: boolean
  className?: string
  /** Requested picture size (the TriCaster doesn't always honour it). */
  xres?: number
  yres?: number
  showBadge?: boolean
  /** Overlays drawn over the picture (labels, tally). */
  children?: ReactNode
}) {
  const { frame, status } = useVideoPreview(source, { fps, xres, yres })
  return (
    <div className={cn('relative aspect-video w-full overflow-hidden rounded bg-black', className)}>
      {frame ? (
        <img
          src={frame}
          alt={`${source} preview`}
          draggable={false}
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
          {fps <= 0 ? 'Preview off' : status === 'error' ? 'No picture' : 'Connecting…'}
        </div>
      )}
      {showBadge && fps > 0 && (
        <span
          className={cn(
            'absolute top-1 left-1 rounded px-1 font-semibold text-[9px] tracking-wide',
            playing ? 'bg-emerald-600 text-white' : 'bg-black/60 text-muted-foreground',
          )}
          title={
            status === 'polling'
              ? 'Video socket unavailable: fetching stills instead'
              : `Up to ${fps} frame${fps === 1 ? '' : 's'} per second`
          }
        >
          {status === 'polling' ? 'STILLS' : `${fps} FPS`}
        </span>
      )}
      {children}
    </div>
  )
}
