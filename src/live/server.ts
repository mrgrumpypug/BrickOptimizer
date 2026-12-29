import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import manifest from '../../package.json' with { type: 'json' }
import { deliveries, normalizeSet } from '../core/lookup.ts'
import type { Delivery, Query } from '../core/lookup.ts'
import { pack } from '../core/workspace.ts'
import { reader } from './remote.ts'
import { search } from './search.ts'

// The launcher may reuse a running companion only for the same app version.
export const serviceId = 'BrickOptimizer/' + manifest.version
export function parseQuery(url: URL): Query {
  const args = url.searchParams
  for (const key of args.keys()) {
    if (!['set', 'delivery', 'version'].includes(key) || args.getAll(key).length !== 1)
      throw new Error('Only one public set, delivery and inventory version may be requested.')
  }
  const set = normalizeSet(args.get('set') || '')
  const delivery = (args.get('delivery') || 'home') as Delivery
  if (!deliveries.includes(delivery)) throw new Error('Unknown delivery method.')
  const version = args.get('version')
  if (version !== null && !/^[1-9]\d{0,5}$/.test(version))
    throw new Error('Check the inventory version.')
  return { set, delivery, ...(version ? { version: Number(version) } : {}) }
}

/** Same-origin, loopback-only companion. No proxy, upload or checkout endpoints. */
export function companion(offlineHtml: string, directory: string, lookup = search) {
  const html = offlineHtml
    .replace("connect-src 'none'", "connect-src 'self'")
    .replace('<html lang="en">', '<html lang="en" data-connected="true">')
  let running: AbortController | undefined
  const server = createServer(async (req, res) => {
    const host = '127.0.0.1:' + (server.address() as AddressInfo).port
    const origin = 'http://' + host
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    function fail(status: number, message: string) {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(message)
    }
    if (
      req.headers.host !== host ||
      (req.headers.origin !== undefined && req.headers.origin !== origin)
    )
      return fail(403, 'Local access only.')
    if (
      req.method !== 'GET' ||
      req.headers['transfer-encoding'] ||
      Number(req.headers['content-length'] || 0) > 0
    )
      return fail(405, 'GET only.')
    let url: URL
    try {
      url = new URL(req.url || '/', origin)
    } catch {
      return fail(400, 'Invalid path.')
    }
    if (url.origin !== origin) return fail(403, 'Local access only.')
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(html)
      return
    }
    if (url.pathname === '/status') return fail(200, serviceId)
    if (url.pathname !== '/api/lookup') return fail(404, 'Unknown path.')
    if (
      req.headers['x-brickoptimizer'] !== 'lookup' ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    )
      return fail(403, 'Use the local app.')
    let query: Query
    try {
      query = parseQuery(url)
    } catch (e) {
      return fail(400, e instanceof Error ? e.message : 'Invalid set number.')
    }
    if (running) return fail(409, 'Another set is loading. Try again when it finishes.')
    const controller = new AbortController()
    running = controller
    const { signal } = controller
    res.on('close', () => controller.abort())
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
    const send = (item: unknown) => {
      if (!signal.aborted) res.write(JSON.stringify(item) + '\n')
    }
    try {
      send({ message: 'Opening the catalog' })
      const project = await lookup(query, reader(directory, signal), signal, (message) =>
        send({ message }),
      )
      send({ data: pack(project) })
    } catch (error) {
      send({
        error: error instanceof Error ? error.message : 'Set lookup failed. Check your connection.',
      })
    } finally {
      running = undefined
      controller.abort()
      res.end()
    }
  })
  return server
}
