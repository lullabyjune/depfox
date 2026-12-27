import assert from 'node:assert/strict'

export function relation(a, b) {
  if (!a.size || !b.size) return 'empty'
  const common = [...a].filter((p) => b.has(p)).length
  if (!common) return 'disjoint'
  if (common === a.size && common === b.size) return 'same'
  if (common === Math.min(a.size, b.size)) return 'nested'
  return 'partial'
}

export function distribution() {
  const counts = { empty: 0, disjoint: 0, same: 0, nested: 0, partial: 0 }
  return {
    counts,
    add(a, b) {
      counts[relation(new Set(a), new Set(b))]++
    },
  }
}

// Count pairs by their independent page sets, not by how many files they contain.
export function meshRelations(expected) {
  const sets = new Map()
  for (const pages of expected) {
    const key = JSON.stringify(pages)
    const row = sets.get(key) ?? { set: new Set(pages), n: 0 }
    row.n++
    sets.set(key, row)
  }
  const groups = [...sets.values()]
  const counts = distribution().counts
  for (const [i, a] of groups.entries()) {
    counts[a.set.size ? 'same' : 'empty'] += (a.n * (a.n - 1)) / 2
    for (const b of groups.slice(i + 1)) counts[relation(a.set, b.set)] += a.n * b.n
  }
  assert.equal(groups.length, 44)
  assert.deepEqual(counts, {
    empty: 47180,
    disjoint: 176400,
    same: 23242,
    nested: 472578,
    partial: 0,
  })
  return { distinct: groups.length, pairs: counts }
}
