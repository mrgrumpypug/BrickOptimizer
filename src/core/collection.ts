import { normalizeSet } from './lookup.ts'
import {
  activeBill,
  count,
  groupedQuantities,
  itemKey,
  mergeRows,
  numberField,
  safe,
  sameContents,
  validateProject,
} from './project.ts'
import type { Item, OwnedSet, Project } from './project.ts'

export interface SetRequest {
  set: string
  version?: number
}

/** Edition (-2) and catalog inventory revision (@2) are different identifiers. */
export function setRequests(text: string): SetRequest[] {
  const requests = new Map<string, SetRequest>()
  for (const token of text
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean)) {
    const [set, rev, ...extra] = token.split('@')
    if (extra.length) throw new Error('Use one inventory version per set, such as 31147-1@2.')
    const normalized = normalizeSet(set)
    const version = rev === undefined ? undefined : numberField(rev, 'inventory version', 1)
    requests.set(normalized + '@' + (version ?? ''), { set: normalized, version })
  }
  if (!requests.size) throw new Error('Enter at least one set number.')
  return [...requests.values()]
}

export function groupKey(group: Pick<OwnedSet, 'setNumber' | 'inventoryVersion'>) {
  return group.setNumber + '@' + group.inventoryVersion
}

export function savedSet(p: Project, query: SetRequest): OwnedSet {
  const versions = new Map<number, OwnedSet>()
  function add(inventoryVersion: number, name: string, rows: Item[]) {
    if (query.version !== undefined && inventoryVersion !== query.version) return
    const items = mergeRows(
      rows.map(({ part, color, qty }) => ({ part, color, qty })),
      p.catalog,
    )
    const other = versions.get(inventoryVersion)
    if (other && !sameContents(other.items, items))
      throw new Error('Saved inventories disagree. Start the local service to check this set.')
    versions.set(inventoryVersion, {
      setNumber: query.set,
      inventoryVersion,
      name,
      copies: 1,
      enabled: true,
      items,
    })
  }
  if (p.lookup?.setNumber === query.set) add(p.lookup.inventoryVersion, p.name, p.target)
  for (const o of p.offers) {
    if (o.kind === 'set' && o.setNumber === query.set && o.inventoryVersion && !o.quotedAt)
      add(o.inventoryVersion, o.name, o.items)
  }
  const last = [...versions.values()].sort((a, b) => b.inventoryVersion - a.inventoryVersion)[0]
  if (!last)
    throw new Error(
      'This edition is missing from this project. Start the local service or import the parts list.',
    )
  return last
}

/** Look up one public bill at a time. Local inventory and prices stay in the
 * project. A failure anywhere in the sequence discards the entire draft. */
export async function resolveSets(
  p: Project,
  text: string,
  lookup?: (query: SetRequest, i: number, total: number) => Promise<Project>,
): Promise<OwnedSet[]> {
  if (p.catalog !== 'rebrickable') throw new Error('Use Rebrickable IDs to add sets by number.')
  const requests = setRequests(text)
  const result: OwnedSet[] = []
  const seen = new Set(p.ownedSets?.map(groupKey))
  for (const [i, q] of requests.entries()) {
    try {
      let group: OwnedSet
      if (lookup) {
        const data = await lookup(q, i, requests.length)
        const meta = data.lookup
        if (
          data.catalog !== 'rebrickable' ||
          meta?.setNumber !== q.set ||
          meta.delivery !== 'inventory' ||
          (q.version !== undefined && q.version !== meta.inventoryVersion)
        )
          throw new Error('The requested inventory version was not returned.')
        group = {
          setNumber: q.set,
          inventoryVersion: meta.inventoryVersion,
          name: data.name,
          copies: 1,
          enabled: true,
          items: data.target.map(({ part, color, qty }) => ({ part, color, qty })),
        }
      } else group = savedSet(p, q)
      const key = groupKey(group)
      if (seen.has(key))
        throw new Error(
          'Inventory v' + group.inventoryVersion + ' is already listed. Adjust its copies instead.',
        )
      seen.add(key)
      result.push(group)
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') throw e
      throw new Error(
        q.set + ' · ' + (e instanceof Error ? e.message : 'Could not check this set.'),
      )
    }
  }
  return result
}

/** Preview exact matches, crediting loose inventory and active sets first. Each
 * target slot can be credited once, even when two sets contain the same part. */
export function collectionPreview(p: Project, incoming: OwnedSet[]) {
  if (p.catalog !== 'rebrickable') throw new Error('Use Rebrickable IDs to add sets by number.')
  const target = activeBill(p)
  const open = new Map(target.map((row) => [itemKey(row), row.qty]))
  function take(items: Item[], copies: number) {
    let n = 0
    for (const row of items) {
      const key = itemKey(row)
      const want = open.get(key) || 0
      const used = Math.min(want, safe(row.qty * copies))
      if (used) {
        open.set(key, want - used)
        n = safe(n + used)
      }
    }
    return n
  }
  const before = take(p.owned, 1)
  const seen = new Set(p.ownedSets?.map(groupKey))
  let pieces = 0
  const hits = incoming.map((group) => {
    const key = groupKey(group)
    if (seen.has(key)) throw new Error(key + ' is already listed. Adjust its copies instead.')
    seen.add(key)
    if (!group.enabled) throw new Error('Only available sets can be added here.')
    const n = safe(count(group.items) * group.copies)
    pieces = safe(pieces + n)
    return take(group.items, group.copies)
  })
  const additional = hits.reduce((a, b) => safe(a + b), 0)
  return { before, hits, additional, pieces, required: count(target) }
}

function piecesOf(groups: OwnedSet[]) {
  return groups.flatMap((group) =>
    group.enabled
      ? group.items.map(({ part, color, qty }) => ({ part, color, qty: safe(qty * group.copies) }))
      : [],
  )
}

/** The saved aggregate includes these pieces exactly once. No inventory or
 * project settings are sent to any price or catalog provider. */
export function addOwnedSets(p: Project, groups: OwnedSet[]) {
  if (!groups.length) throw new Error('Choose a set to add.')
  collectionPreview(p, groups)
  return validateProject({
    ...p,
    owned: [...p.owned, ...piecesOf(groups)],
    ownedSets: [...(p.ownedSets || []), ...groups],
  })
}

export type SetChange = 'remove' | 'loose' | { enabled: boolean } | { copies: number }

export function changeOwnedSet(p: Project, key: string, change: SetChange): Project {
  const groups = p.ownedSets || []
  const old = groups.find((g) => groupKey(g) === key)
  if (!old) throw new Error('This set is no longer in the collection.')
  const other = groups.filter((g) => g !== old)
  if (change === 'loose') {
    if (!old.enabled) throw new Error('Make the set available before converting it to loose parts.')
    return validateProject({ ...p, ownedSets: other })
  }
  const reserved = groupedQuantities([old])
  const left = p.owned.flatMap((row) => {
    const qty = row.qty - (reserved.get(itemKey(row)) || 0)
    if (qty < 0) throw new Error('Inventory has fewer parts than this set requires.')
    return qty ? [{ ...row, qty }] : []
  })
  if (change === 'remove') return validateProject({ ...p, owned: left, ownedSets: other })
  const replacement = { ...old, ...change }
  return validateProject({
    ...p,
    owned: [...left, ...piecesOf([replacement])],
    ownedSets: groups.map((g) => (g === old ? replacement : g)),
  })
}
