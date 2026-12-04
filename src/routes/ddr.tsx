import { createFileRoute } from '@tanstack/react-router'
import { DdrColumn, type DdrPlayer } from '#/components/ddr/ddr-column'
import { Button } from '#/components/ui/button'
import { useTriCaster } from '#/lib/tricaster'
import { useMediaPlaylists, useMediaTimecodes } from '#/lib/tricaster/media'
import { useLocalSetting } from '#/lib/tricaster/react'
import { useThumbnailUrl } from '#/lib/tricaster/video'
import { cn } from '#/lib/utils'

export const Route = createFileRoute('/ddr')({ component: DdrPage })

const DDRS: DdrPlayer[] = ['ddr1', 'ddr2', 'ddr3', 'ddr4']
const MAX_BANKS = 40
const PREVIEW_RATES = [0, 1, 2, 5] as const

function DdrPage() {
  const tc = useTriCaster()
  const codes = useMediaTimecodes()
  const { playlists, error, refresh, refreshSoon } = useMediaPlaylists(codes)
  // The TriCaster doesn't report how many banks exist, so this is a setting.
  const [bankCount, setBankCount] = useLocalSetting('media.bankCount', 8)
  const [previewFps, setPreviewFps] = useLocalSetting('ddr.previewFps', 2)
  const [showThumbs, setShowThumbs] = useLocalSetting('ddr.thumbnails', true)
  const thumbnailUrl = useThumbnailUrl()

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-xs">
        <span className="text-muted-foreground">Banks shown</span>
        <Button
          variant="outline"
          size="sm"
          className="h-6 w-6 p-0"
          onClick={() => setBankCount(Math.max(1, bankCount - 1))}
        >
          −
        </Button>
        <span className="w-5 text-center font-mono tabular-nums">{bankCount}</span>
        <Button
          variant="outline"
          size="sm"
          className="h-6 w-6 p-0"
          onClick={() => setBankCount(Math.min(MAX_BANKS, bankCount + 1))}
        >
          +
        </Button>

        <span className="ml-4 text-muted-foreground">Preview</span>
        <div className="flex overflow-hidden rounded-md border">
          {PREVIEW_RATES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setPreviewFps(r)}
              className={cn(
                'h-6 px-2 text-[11px]',
                previewFps === r
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {r === 0 ? 'Off' : `${r} fps`}
            </button>
          ))}
        </div>

        <label className="ml-4 flex items-center gap-1 text-muted-foreground">
          <input
            type="checkbox"
            checked={showThumbs}
            onChange={(e) => setShowThumbs(e.currentTarget.checked)}
            className="size-3"
          />
          Thumbnails
        </label>

        {error && <span className="ml-3 truncate text-amber-400">{error}</span>}
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto h-6 px-2 text-[11px]"
          onClick={() => {
            for (const p of DDRS) void tc.send(`${p}_stop`)
          }}
        >
          Stop all DDRs
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-2">
        {DDRS.map((p) => (
          <DdrColumn
            key={p}
            player={p}
            code={codes[p]}
            playlist={playlists[p]}
            bankCount={bankCount}
            previewFps={previewFps}
            thumbnail={showThumbs ? thumbnailUrl : undefined}
            onRefresh={() => void refresh()}
            onChanged={refreshSoon}
          />
        ))}
      </div>
    </div>
  )
}
