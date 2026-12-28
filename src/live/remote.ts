import { publicList, upload } from './guest.ts'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'

export type Cached = { path: string; at: number }
export type ReadSource = (key: string, url: string, ttl: number, body?: string) => Promise<Cached>
export const day = 86_400_000
export const quoteLife = 60 * 60_000
export const readText = (file: Cached) => readFile(file.path, 'utf8')

/** Only public feed data lives here. URLs and cache keys are assembled in the adapters.
 * Never use stale quotes after a failed refresh or follow a redirect to another host. */
export function reader(directory: string, signal: AbortSignal): ReadSource {
  const next = new Map<string, number>()
  return async (key, address, ttl, body) => {
    signal.throwIfAborted()
    const url = new URL(address)
    if (
      !/^[a-z0-9][a-z0-9_.-]*$/i.test(key) ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      ![
        'cdn.rebrickable.com',
        'brickuj.cz',
        'bricks24-market.de',
        'bausteinstore.de',
        'www.lego.com',
        'www.cnb.cz',
        'eshop.czechrepubrick.cz',
        'www.legenio.cz',
        'www.sparkys.cz',
        'www.kockarczbricks.cz',
      ].includes(url.host)
    )
      throw new Error('Unexpected public feed address.')
    const path = join(directory, key)
    const previous = await stat(path).catch(() => undefined)
    if (
      previous?.isFile() &&
      previous.size &&
      Date.now() >= previous.mtimeMs &&
      Date.now() - previous.mtimeMs < ttl
    )
      return { path, at: Math.trunc(previous.mtimeMs) }
    // Reserve the next request start before yielding so concurrent pages
    // cannot all wake up and hit a shop at once. Cache hits need no slot.
    const now = Date.now()
    const start = Math.max(now, next.get(url.host) ?? 0)
    next.set(url.host, start + (url.host === 'brickuj.cz' ? 5000 : 950))
    if (start > now) await pause(start - now, undefined, { signal })
    signal.throwIfAborted()
    const agent =
      'BrickOptimizer/0.3 (personal set planner; +https://github.com/mrgrumpypug/BrickOptimizer)'
    const active = AbortSignal.any([signal, AbortSignal.timeout(90_000)])
    let bytes: Buffer
    if (body && address === upload) {
      bytes = Buffer.from(JSON.stringify(await publicList(body, active, agent)))
    } else {
      if (body && address !== 'https://www.kockarczbricks.cz/doplnit/api/seznam')
        throw new Error('Unsupported public catalog destination.')
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        redirect: 'error',
        signal: active,
        headers: {
          'user-agent': agent,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body,
      })
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error(url.hostname + ' returned HTTP ' + response.status + '.')
      }
      bytes = Buffer.from(await response.arrayBuffer())
      if (
        !bytes.length ||
        (key.endsWith('.gz') && !(bytes[0] === 31 && bytes[1] === 139)) ||
        (body && !response.headers.get('content-type')?.includes('json'))
      )
        throw new Error(url.hostname + ' returned an unexpected file.')
    }
    await mkdir(directory, { recursive: true })
    const pending = path + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(pending, bytes, { signal })
      await rename(pending, path)
    } finally {
      await rm(pending, { force: true })
    }
    return { path, at: Date.now() }
  }
}
