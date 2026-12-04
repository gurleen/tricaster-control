import handler from '@tanstack/react-start/server-entry'

export interface Env {
  /** Base URL the Worker uses to reach the TriCaster, e.g. https://tricaster.example.com */
  TRICASTER_URL?: string
  /** Optional "user:password" for TriCaster Basic auth (set as a secret). */
  TRICASTER_AUTH?: string
}

/**
 * Proxies /tc/v1/* to the TriCaster so the browser talks same-origin over HTTPS
 * (no mixed-content or CORS problems). WebSocket upgrades pass straight through.
 */
async function proxyToTriCaster(request: Request, env: Env): Promise<Response> {
  if (!env.TRICASTER_URL) {
    return new Response('TRICASTER_URL is not configured', { status: 503 })
  }
  const url = new URL(request.url)
  const path = url.pathname.slice('/tc'.length)
  if (!path.startsWith('/v1/')) return new Response('Not found', { status: 404 })

  const target = new URL(path + url.search, env.TRICASTER_URL)
  const headers = new Headers(request.headers)
  for (const h of ['host', 'cookie', 'origin', 'referer']) headers.delete(h)
  if (env.TRICASTER_AUTH) headers.set('authorization', `Basic ${btoa(env.TRICASTER_AUTH)}`)

  try {
    const res = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
    })
    if (path === '/v1/icon' && res.ok) return fixIcon(res)
    return res
  } catch (err) {
    return new Response(`TriCaster unreachable: ${String(err)}`, { status: 502 })
  }
}

/**
 * The TriCaster serves clip thumbnails (`/v1/icon`) as text/plain. Label them
 * with their real image type and let the browser cache them briefly.
 */
async function fixIcon(res: Response): Promise<Response> {
  const body = await res.arrayBuffer()
  const b = new Uint8Array(body, 0, Math.min(4, body.byteLength))
  const type =
    b[0] === 0x89 && b[1] === 0x50
      ? 'image/png'
      : b[0] === 0xff && b[1] === 0xd8
        ? 'image/jpeg'
        : (res.headers.get('content-type') ?? 'application/octet-stream')
  const headers = new Headers(res.headers)
  headers.set('content-type', type)
  headers.set('cache-control', 'private, max-age=300')
  headers.delete('content-length')
  return new Response(body, { status: res.status, headers })
}

export default {
  fetch(request: Request, env: Env) {
    const { pathname } = new URL(request.url)
    if (pathname === '/tc' || pathname.startsWith('/tc/')) return proxyToTriCaster(request, env)
    return handler.fetch(request)
  },
}
