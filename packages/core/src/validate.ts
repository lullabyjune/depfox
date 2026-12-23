import { createHash } from 'node:crypto'
import { snapshotSchema } from './schema.ts'
import type { ReadSnapshot, Reference, ReferenceId, Snapshot } from './model.ts'
import { check, checkLinks } from './links.ts'

function checkAliases(s: ReadSnapshot) {
  const checked = new Set<ReferenceId>()
  for (const ref of s.references) {
    if (ref.aliasOf === undefined || checked.has(ref.id)) continue
    const chain = new Set<ReferenceId>()
    let current = ref
    while (current.aliasOf !== undefined && !checked.has(current.id)) {
      check(!chain.has(current.id), 'cyclic alias')
      chain.add(current.id)
      const prior = s.references[current.aliasOf]
      check(
        prior &&
          prior.file === current.file &&
          prior.usage === 'read' &&
          prior.local === current.local &&
          prior.source === current.source &&
          prior.via === current.via,
        'alias initializer',
      )
      current = prior
    }
    for (const id of chain) checked.add(id)
  }
}

function checkReferences(s: ReadSnapshot) {
  checkAliases(s)
  const plugins = new Set(s.meta.plugins)
  for (const r of s.references) {
    const owner = s.symbols[r.owner]
    check(owner, 'reference owner')
    if (r.source !== null) {
      const source = s.symbols[r.source]
      check(source, 'reference source')
      check(source.space !== 'type' || r.usage === 'type', 'type-only declaration used as a value')
    }
    if (r.usage === 'plugin') {
      check(plugins.has(r.plugin), 'reference producer')
      continue
    }
    check(owner.file === r.file, 'reference owner file')
    if (r.via !== null) {
      const binding = s.imports[r.via]
      check(
        binding?.file === r.file && binding.source === r.source && binding.local === r.local,
        'reference binding',
      )
      check(binding.space === 'value' || r.usage === 'type', 'type-only import used as a value')
      continue
    }
    const local = s.symbols[r.source]!
    check(local.file === r.file && local.name === r.local, 'local reference binding')
  }
}

export function precision(ref: Pick<Reference, 'usage'>) {
  return ref.usage === 'member' ? 'widened' : 'declaration'
}

// A v3 rule represents one complete use of a declaration for the single
// default target. Distinct occurrences, including on the same line, survive.
function checkEdges(s: ReadSnapshot) {
  const evidence = new Set<ReferenceId>()
  const pairs = new Set<string>()
  for (const edge of s.edges) {
    const key = edge.from + ':' + edge.to
    check(s.symbols[edge.from] && s.symbols[edge.to] && !pairs.has(key), 'edge endpoints')
    pairs.add(key)
    for (const rule of edge.rules) {
      const ref = s.references[rule.evidence]
      check(
        ref && ref.source === edge.from && ref.owner === edge.to && ref.usage !== 'type',
        'rule evidence',
      )
      check(
        !evidence.has(ref.id) && rule.precision === precision(ref),
        'rule precision or duplicate evidence',
      )
      evidence.add(ref.id)
    }
  }
  for (const ref of s.references) {
    if (ref.source !== null && ref.usage !== 'type')
      check(evidence.has(ref.id), 'missing propagation rule')
  }
}

function checkFacts(s: ReadSnapshot) {
  const plugins = new Set(s.meta.plugins)
  check(plugins.size === s.meta.plugins.length, 'duplicate plugin')
  for (const fact of s.facts) {
    check(s.symbols[fact.symbol] && plugins.has(fact.producer), 'fact subject or producer')
    if (fact.related) {
      check(
        fact.evidence !== undefined && new Set(fact.related).size === fact.related.length,
        'related evidence',
      )
      // A different read of the same symbol can be an ordinary use. Only
      // initializer reads in the cited occurrence's alias chain belong here.
      const chain = new Set<ReferenceId>()
      let id = s.references[fact.evidence]?.aliasOf
      while (id !== undefined) {
        chain.add(id)
        id = s.references[id]!.aliasOf
      }
      check(
        chain.size === fact.related.length && fact.related.every((id) => chain.has(id)),
        'related reference',
      )
    }
    if (fact.evidence === undefined) continue
    const ref = s.references[fact.evidence]
    check(
      ref?.source === fact.symbol &&
        ref.file === fact.file &&
        ref.line >= fact.line &&
        ref.end <= fact.end,
      'fact evidence',
    )
  }
}

function checkLocations(s: ReadSnapshot) {
  const files = new Map(s.files.map((f) => [f.file, f.lines]))
  check(files.size === s.files.length, 'duplicate file')
  for (const file of files.keys()) {
    check(
      s.meta.roots.some((root) => root === '.' || root === file || file.startsWith(root + '/')),
      'file outside roots',
    )
  }
  for (const records of [s.symbols, s.imports, s.references]) {
    records.forEach((row, i) => check(row.id === i, 'non-canonical ID'))
  }
  for (const records of [
    s.symbols,
    s.anchors,
    s.imports,
    s.requests,
    s.exports,
    s.references,
    s.facts,
    s.diagnostics,
  ]) {
    for (const row of records) {
      const lines = files.get(row.file)
      check(
        lines && row.line <= row.end && row.end <= lines,
        'location ' + row.file + ':' + row.line,
      )
    }
  }
  for (const anchor of s.anchors)
    check(s.symbols[anchor.symbol]?.file === anchor.file, 'anchor subject')
  return files
}

function checked(input: unknown): Snapshot {
  if (input && typeof input === 'object' && 'meta' in input) {
    const meta = input.meta
    if (meta && typeof meta === 'object' && 'schemaVersion' in meta && meta.schemaVersion !== 3) {
      throw new Error('Unsupported snapshot version. Rebuild the snapshot using schema v3')
    }
  }
  const s = snapshotSchema.parse(input)
  const files = checkLocations(s)
  checkLinks(s, files)
  checkReferences(s)
  checkEdges(s)
  checkFacts(s)
  return s
}

// A content ID covers all record fields and ordered arrays except the ID
// itself. Sorting object keys also normalizes arbitrary JSON inside facts.
function identity(s: Snapshot) {
  const data = { ...s, meta: { ...s.meta, snapshotId: undefined } }
  const json = JSON.stringify(data, (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    const row = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(row)
        .sort()
        .map((key) => [key, row[key]]),
    )
  })
  return createHash('sha256').update(json).digest('hex')
}

function freeze(value: unknown) {
  if (!value || typeof value !== 'object') return
  for (const child of Object.values(value)) freeze(child)
  Object.freeze(value)
}

// Only the writer may issue an identity. Readers never repair a stale one.
export function finalize(input: unknown): ReadSnapshot {
  const s = checked(input)
  s.meta.snapshotId = identity(s)
  freeze(s)
  return s
}

export function validate(input: unknown): ReadSnapshot {
  const s = checked(input)
  check(s.meta.snapshotId === identity(s), 'snapshot identity mismatch')
  freeze(s)
  return s
}
