import { useCallback, useEffect, useState } from 'react'
import { useTriCaster } from './react'

export interface PreviewOptions {
  /** Most frames shown per second. 0 turns the preview off. */
  fps: number
  xres?: number
  yres?: number
  /** JPEG quality, 1-100. */
  quality?: number
}

export type PreviewStatus = 'off' | 'connecting' | 'live' | 'polling' | 'error'

/**
 * Low-frame-rate preview of a TriCaster video source (e.g. "ddr1").
 *
 * Uses the same WebSocket LivePanel does (`/v1/video_notifications`), which
 * pushes a JPEG when the picture changes. Frames are shown at most `fps`
 * times a second; in between only the newest is kept. If the socket can't be
 * used, it polls `/v1/image` at `fps` instead and retries the socket every
 * 10 s. Everything stops while the tab is hidden.
 */
export function useVideoPreview(
  source: string,
  { fps, xres = 320, yres = 180, quality = 60 }: PreviewOptions,
) {
  const tc = useTriCaster()
  const [frame, setFrame] = useState<string | null>(null)
  const [status, setStatus] = useState<PreviewStatus>('off')
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible')
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  useEffect(() => {
    if (fps <= 0 || !visible) {
      setStatus('off')
      return
    }
    const interval = Math.max(100, 1000 / fps)
    let stopped = false
    let ws: WebSocket | undefined
    let pending: ArrayBuffer | Blob | null = null
    let shown: string | null = null
    let pollTimer: ReturnType<typeof setTimeout> | undefined
    /** True while the HTTP fallback loop is running. */
    let polling = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    const ctrl = new AbortController()

    const show = (data: ArrayBuffer | Blob) => {
      const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: 'image/jpeg' }))
      if (shown) URL.revokeObjectURL(shown)
      shown = url
      setFrame(url)
    }

    // Paint the newest socket frame at most `fps` times a second.
    const paint = setInterval(() => {
      if (pending) {
        show(pending)
        pending = null
      }
    }, interval)

    const poll = async () => {
      // The socket took over.
      if (stopped || ws?.readyState === WebSocket.OPEN) {
        polling = false
        return
      }
      try {
        const res = await fetch(tc.httpUrl(`/v1/image?name=${encodeURIComponent(source)}`), {
          signal: ctrl.signal,
          cache: 'no-store',
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const blob = await res.blob()
        if (!stopped) {
          show(blob)
          setStatus('polling')
        }
      } catch {
        if (!stopped) setStatus('error')
      }
      if (!stopped) pollTimer = setTimeout(poll, interval)
    }

    const connect = () => {
      if (stopped) return
      setStatus((s) => (s === 'polling' ? s : 'connecting'))
      const q = new URLSearchParams({
        name: source,
        xres: String(xres),
        yres: String(yres),
        q: String(quality),
      })
      let opened = false
      try {
        ws = new WebSocket(tc.socketUrl(`/v1/video_notifications?${q}`))
      } catch {
        fallBack()
        return
      }
      ws.binaryType = 'arraybuffer'
      ws.onopen = () => {
        opened = true
        clearTimeout(pollTimer)
        polling = false
        setStatus('live')
      }
      ws.onmessage = (e) => {
        if (typeof e.data !== 'string') pending = e.data
      }
      ws.onclose = () => {
        if (stopped) return
        ws = undefined
        // A socket that worked gets a quick retry; one that never opened
        // means polling for a while.
        if (opened) retryTimer = setTimeout(connect, 1000)
        else fallBack()
      }
    }

    const fallBack = () => {
      if (!polling) {
        polling = true
        void poll()
      }
      retryTimer = setTimeout(connect, 10_000)
    }

    connect()
    return () => {
      stopped = true
      clearInterval(paint)
      clearTimeout(pollTimer)
      clearTimeout(retryTimer)
      ctrl.abort()
      if (ws) {
        ws.onclose = null
        ws.close(1000)
      }
      if (shown) URL.revokeObjectURL(shown)
      setFrame(null)
    }
  }, [tc, source, fps, xres, yres, quality, visible])

  return { frame: fps > 0 ? frame : null, status }
}

/** Returns a function giving the TriCaster's thumbnail URL for a media file. */
export function useThumbnailUrl() {
  const tc = useTriCaster()
  return useCallback(
    (filePath: string) => tc.httpUrl(`/v1/icon?filename=${encodeURIComponent(filePath)}`),
    [tc],
  )
}
