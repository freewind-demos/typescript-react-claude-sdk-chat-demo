import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import openEditor from '@open-editor/vite'

function readRequestBody(req: IncomingMessage) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []

    req.on('data', (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function getTargetBaseUrl(req: IncomingMessage) {
  const header = req.headers['x-target-base-url']
  const value = Array.isArray(header) ? header[0] : header
  if (!value) return null

  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null
    }
    return url.toString().replace(/\/+$/, '')
  } catch {
    return null
  }
}

function buildUpstreamHeaders(req: IncomingMessage) {
  const headers = new Headers()

  for (const [key, rawValue] of Object.entries(req.headers)) {
    if (!rawValue) continue

    const lowerKey = key.toLowerCase()
    if (
      lowerKey === 'host' ||
      lowerKey === 'origin' ||
      lowerKey === 'referer' ||
      lowerKey === 'connection' ||
      lowerKey === 'content-length' ||
      lowerKey.startsWith('sec-') ||
      lowerKey.startsWith('x-forwarded-') ||
      lowerKey === 'x-target-base-url' ||
      lowerKey.startsWith('x-stainless-')
    ) {
      continue
    }

    const value = Array.isArray(rawValue) ? rawValue.join(', ') : rawValue
    headers.set(key, value)
  }

  return headers
}

function buildTargetUrl(req: IncomingMessage, targetBaseUrl: string) {
  const requestUrl = new URL(req.url ?? '/', 'http://localhost')
  const pathname = requestUrl.pathname
    .replace(/^\/api\/?/, '')
    .replace(/^\/+/, '')

  return new URL(`${pathname}${requestUrl.search}`, `${targetBaseUrl}/`)
}

async function handleProxy(req: IncomingMessage, res: ServerResponse) {
  const targetBaseUrl = getTargetBaseUrl(req)
  if (!targetBaseUrl) {
    res.statusCode = 400
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ error: 'Missing or invalid x-target-base-url header' }))
    return
  }

  const url = buildTargetUrl(req, targetBaseUrl)
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readRequestBody(req)

  try {
    const upstream = await fetch(url, {
      method: req.method,
      headers: buildUpstreamHeaders(req),
      body,
    })

    res.statusCode = upstream.status
    upstream.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'content-encoding') return
      res.setHeader(key, value)
    })

    if (!upstream.body) {
      res.end()
      return
    }

    Readable.fromWeb(upstream.body as never).pipe(res)
  } catch (error) {
    res.statusCode = 502
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({
      error: error instanceof Error ? error.message : 'Proxy request failed',
    }))
  }
}

function anthropicProxyPlugin(): Plugin {
  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const pathname = req.url ? new URL(req.url, 'http://localhost').pathname : ''
    // When mounted via `server.middlewares.use('/api', middleware)`,
    // Connect strips the mount prefix and `req.url` becomes `/v1/messages`.
    if (!pathname.startsWith('/')) {
      next()
      return
    }

    void handleProxy(req, res)
  }

  return {
    name: 'anthropic-local-proxy',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use('/api', middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api', middleware)
    },
  }
}

export default defineConfig({
  optimizeDeps: {
    include: ['@open-editor/client'],
  },
  plugins: [react(), openEditor(), anthropicProxyPlugin()],
})
