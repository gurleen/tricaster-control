import { createFileRoute } from '@tanstack/react-router'
import { Maximize, Pencil, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { SourcePreview } from '#/components/media/controls'
import { Button } from '#/components/ui/button'
import { useLocalSetting } from '#/lib/tricaster/react'
import { SOURCE_GROUPS, useSourceName, useTally, VIDEO_SOURCES } from '#/lib/tricaster/sources'
import { cn } from '#/lib/utils'

export const Route = createFileRoute('/multiview')({ component: Multiview })

interface Tile {
  source: string | null
  /** Takes a 2×2 block of cells. */
  big: boolean
}

interface Config {
  cols: number
  rows: number
  fps: number
  labels: boolean
  tally: boolean
  tiles: Tile[]
}

const MAX_DIM = 6
const PREVIEW_RATES = [0, 1, 2, 5] as const
const PRESETS = [
  { label: '2×2', cols: 2, rows: 2 },
  { label: '3×3', cols: 3, rows: 3 },
  { label: '4×3', cols: 4, rows: 3 },
  { label: '4×4', cols: 4, rows: 4 },
] as const

const DEFAULT: Config = {
  cols: 4,
  rows: 3,
  fps: 2,
  labels: true,
  tally: true,
  tiles: [
    { source: 'preview', big: true },
    { source: 'output1', big: true },
    { source: 'input1', big: false },
    { source: 'input2', big: false },
    { source: 'input3', big: false },
    { source: 'input4', big: false },
  ],
}

const EMPTY: Tile = { source: null, big: false }

interface Placed {
  tile: Tile
  index: number
  big: boolean
  row: number
  col: number
}

/**
 * Places tiles in order, left to right and top to bottom. A big tile goes in
 * the first free 2×2 block; if there is none it shows at normal size. Tiles
 * after the grid is full are left out (their settings are kept).
 */
function layout(cfg: Config): Placed[] {
  const { cols, rows } = cfg
  const used = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false))
  const free = (r: number, c: number, size: number) => {
    if (r + size > rows || c + size > cols) return false
    for (let dr = 0; dr < size; dr++) for (let dc = 0; dc < size; dc++) if (used[r + dr][c + dc]) return false
    return true
  }
  const find = (size: number) => {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (free(r, c, size)) return { r, c }
    return null
  }
  const placed: Placed[] = []
  for (let index = 0; ; index++) {
    const tile = cfg.tiles[index] ?? EMPTY
    let big = tile.big
    let at = big ? find(2) : null
    if (!at) {
      big = false
      at = find(1)
    }
    if (!at) break
    const size = big ? 2 : 1
    for (let dr = 0; dr < size; dr++) for (let dc = 0; dc < size; dc++) used[at.r + dr][at.c + dc] = true
    placed.push({ tile, index, big, row: at.r, col: at.c })
  }
  return placed
}

function Multiview() {
  const [cfg, setCfg] = useLocalSetting<Config>('multiview.config', DEFAULT)
  const [editing, setEditing] = useState(false)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const gridRef = useRef<HTMLOListElement>(null)
  const tally = useTally()

  const update = (patch: Partial<Config>) => setCfg({ ...cfg, ...patch })
  const setTile = (index: number, patch: Partial<Tile>) => {
    const tiles = [...cfg.tiles]
    while (tiles.length <= index) tiles.push(EMPTY)
    tiles[index] = { ...(tiles[index] ?? EMPTY), ...patch }
    update({ tiles })
  }
  const swap = (a: number, b: number) => {
    if (a === b) return
    const tiles = [...cfg.tiles]
    while (tiles.length <= Math.max(a, b)) tiles.push(EMPTY)
    ;[tiles[a], tiles[b]] = [tiles[b], tiles[a]]
    update({ tiles })
  }

  const shown = layout(cfg)
  const streams = shown.filter((s) => s.tile.source).length

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-xs">
        <span className="text-muted-foreground">Grid</span>
        <Stepper value={cfg.cols} onChange={(cols) => update({ cols })} label="Columns" />
        <span className="text-muted-foreground">×</span>
        <Stepper value={cfg.rows} onChange={(rows) => update({ rows })} label="Rows" />
        <div className="flex gap-0.5">
          {PRESETS.map((p) => (
            <Button
              key={p.label}
              variant={cfg.cols === p.cols && cfg.rows === p.rows ? 'secondary' : 'ghost'}
              size="sm"
              className="h-6 px-1.5 text-[11px]"
              onClick={() => update({ cols: p.cols, rows: p.rows })}
            >
              {p.label}
            </Button>
          ))}
        </div>

        <span className="ml-3 text-muted-foreground">Rate</span>
        <div className="flex overflow-hidden rounded-md border">
          {PREVIEW_RATES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => update({ fps: r })}
              className={cn(
                'h-6 px-2 text-[11px]',
                cfg.fps === r
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {r === 0 ? 'Off' : `${r} fps`}
            </button>
          ))}
        </div>

        <Check label="Labels" checked={cfg.labels} onChange={(labels) => update({ labels })} />
        <Check label="Tally" checked={cfg.tally} onChange={(t) => update({ tally: t })} />

        <span className="ml-3 text-muted-foreground" title="Video feeds open from the TriCaster">
          {streams} feeds
        </span>

        <div className="ml-auto flex items-center gap-1">
          <Button
            variant={editing ? 'secondary' : 'ghost'}
            size="sm"
            className="h-6 gap-1 px-2 text-[11px]"
            onClick={() => setEditing(!editing)}
          >
            <Pencil className="size-3" /> {editing ? 'Done' : 'Edit tiles'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-2 text-[11px]"
            onClick={() => void gridRef.current?.requestFullscreen()}
          >
            <Maximize className="size-3" /> Fullscreen
          </Button>
        </div>
      </div>

      <ol
        ref={gridRef}
        className="grid min-h-0 flex-1 gap-1 overflow-hidden bg-black p-1"
        style={{
          gridTemplateColumns: `repeat(${cfg.cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${cfg.rows}, minmax(0, 1fr))`,
        }}
      >
        {shown.map(({ tile, index, big, row, col }) => (
          <li
            key={index}
            className={cn('min-h-0 min-w-0', dragFrom === index && 'opacity-40')}
            style={{
              gridRow: `${row + 1} / span ${big ? 2 : 1}`,
              gridColumn: `${col + 1} / span ${big ? 2 : 1}`,
            }}
            draggable={editing}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', String(index))
              setDragFrom(index)
            }}
            onDragOver={(e) => {
              if (dragFrom !== null) e.preventDefault()
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (dragFrom !== null) swap(dragFrom, index)
              setDragFrom(null)
            }}
            onDragEnd={() => setDragFrom(null)}
          >
            <TileView
              tile={tile}
              big={big}
              fps={cfg.fps}
              labels={cfg.labels}
              onProgram={cfg.tally && !!tile.source && tally.program.has(tile.source)}
              onPreview={cfg.tally && !!tile.source && tally.preview.has(tile.source)}
              editing={editing}
              canBig={cfg.cols >= 2 && cfg.rows >= 2}
              onChange={(patch) => setTile(index, patch)}
            />
          </li>
        ))}
      </ol>
    </div>
  )
}

function TileView({
  tile,
  big,
  fps,
  labels,
  onProgram,
  onPreview,
  editing,
  canBig,
  onChange,
}: {
  tile: Tile
  big: boolean
  fps: number
  labels: boolean
  onProgram: boolean
  onPreview: boolean
  editing: boolean
  canBig: boolean
  onChange: (patch: Partial<Tile>) => void
}) {
  const tallyRing = onProgram
    ? 'ring-4 ring-inset ring-red-600'
    : onPreview
      ? 'ring-4 ring-inset ring-emerald-500'
      : undefined

  return (
    <div
      className={cn(
        'group relative h-full w-full overflow-hidden rounded-sm bg-neutral-950',
        editing && 'cursor-grab',
      )}
    >
      {tile.source ? (
        <SourcePreview
          source={tile.source}
          fps={fps}
          xres={big ? 640 : 320}
          yres={big ? 360 : 180}
          showBadge={false}
          className="aspect-auto h-full rounded-none"
        >
          {labels && <TileLabel source={tile.source} onProgram={onProgram} onPreview={onPreview} />}
        </SourcePreview>
      ) : (
        <div className="flex h-full items-center justify-center text-[11px] text-neutral-600">
          {editing ? 'Choose a source' : 'Empty'}
        </div>
      )}
      {tallyRing && <div className={cn('pointer-events-none absolute inset-0', tallyRing)} />}

      {editing && (
        <div className="absolute inset-x-0 top-0 flex items-center gap-1 bg-black/75 p-1">
          <select
            value={tile.source ?? ''}
            onChange={(e) => onChange({ source: e.currentTarget.value || null })}
            className="h-6 min-w-0 flex-1 rounded border bg-background px-1 text-[11px]"
            aria-label="Source"
          >
            <option value="">— Empty —</option>
            {SOURCE_GROUPS.map((g) => (
              <optgroup key={g} label={g}>
                {VIDEO_SOURCES.filter((s) => s.group === g).map((s) => (
                  <SourceOption key={s.id} id={s.id} />
                ))}
              </optgroup>
            ))}
          </select>
          <button
            type="button"
            disabled={!canBig}
            onClick={() => onChange({ big: !tile.big })}
            className={cn(
              'h-6 rounded px-1.5 font-semibold text-[10px] disabled:opacity-40',
              tile.big ? 'bg-sky-600 text-white' : 'bg-secondary text-muted-foreground hover:text-foreground',
            )}
            title="Make this tile 2×2"
          >
            2×2
          </button>
          {tile.source && (
            <button
              type="button"
              onClick={() => onChange({ source: null })}
              className="rounded p-1 text-muted-foreground hover:text-foreground"
              aria-label="Clear tile"
              title="Clear tile"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function TileLabel({
  source,
  onProgram,
  onPreview,
}: {
  source: string
  onProgram: boolean
  onPreview: boolean
}) {
  const name = useSourceName(source)
  return (
    <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/85 to-transparent px-2 pt-4 pb-1">
      {onProgram && <span className="rounded bg-red-600 px-1 font-bold text-[9px] text-white">PGM</span>}
      {!onProgram && onPreview && (
        <span className="rounded bg-emerald-600 px-1 font-bold text-[9px] text-white">PVW</span>
      )}
      <span className="truncate font-semibold text-[11px] text-white drop-shadow">{name}</span>
    </div>
  )
}

function SourceOption({ id }: { id: string }) {
  const name = useSourceName(id)
  const fallback = VIDEO_SOURCES.find((s) => s.id === id)?.label
  return <option value={id}>{name === fallback ? name : `${fallback} · ${name}`}</option>
}

function Stepper({
  value,
  onChange,
  label,
}: {
  value: number
  onChange: (v: number) => void
  label: string
}) {
  return (
    <fieldset className="m-0 flex min-w-0 items-center gap-0.5 border-0 p-0" aria-label={label}>
      <Button
        variant="outline"
        size="sm"
        className="h-6 w-6 p-0"
        onClick={() => onChange(Math.max(1, value - 1))}
        aria-label={`Fewer ${label.toLowerCase()}`}
      >
        −
      </Button>
      <span className="w-4 text-center font-mono tabular-nums">{value}</span>
      <Button
        variant="outline"
        size="sm"
        className="h-6 w-6 p-0"
        onClick={() => onChange(Math.min(MAX_DIM, value + 1))}
        aria-label={`More ${label.toLowerCase()}`}
      >
        +
      </Button>
    </fieldset>
  )
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="ml-3 flex items-center gap-1 text-muted-foreground">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
        className="size-3"
      />
      {label}
    </label>
  )
}
