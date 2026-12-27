import assert from 'node:assert/strict'
import { observe, compare } from './checks.mjs'

// Fixtures in this module have one value declaration per (file, name).
// Numeric IDs are local to the opened snapshot, never a fixture oracle.
export const declaration = (file, name) => ({ file, name, mode: 'declaration' })
const key = ({ file, name }) => [file, name]
const sorted = (rows) => rows.map((row) => JSON.stringify(row)).sort()

function uniqueDeclaration(g, expected) {
  const [symbol, ...others] = g.declarations(expected.file).filter((s) => s.name === expected.name)
  assert(symbol && !others.length, 'Expected a unique declaration ' + key(expected))
  assert.deepEqual(key(symbol), key(expected))
  assert.deepEqual(g.symbol(symbol.id), symbol)
  return symbol
}

function evidence(g, ref) {
  const { ownerName, binding, component, ...record } = ref
  assert.deepEqual(record, g.reference(ref.id), 'Evidence disagrees with snapshot')
  const owner = g.symbol(ref.owner)
  assert.equal(ownerName, owner.name)
  assert.equal(ref.file, owner.file)
  assert.equal(ref.end, ref.line, 'Single-line occurrence')
  assert.deepEqual(binding, ref.via === null ? null : g.binding(ref.via))
  assert.notEqual(ref.source, null)
  const target = g.symbol(ref.source)
  if (component !== undefined) assert.deepEqual(component, target, 'Component identity')
  return [key(target), ref.file, owner.name, ref.line, ref.usage]
}

function uniqueSites(rows) {
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, 'Repeated reference ID')
}

function origins(g, result, rows) {
  assert.equal(result.snapshotId, g.meta.snapshotId)
  assert.deepEqual(
    result.origins.map((o) => o.input),
    rows.map((r) => r.input),
    'Per-input selectors',
  )
  for (const [i, { input, status, issue }] of rows.entries()) {
    const actual = result.origins[i]
    const ids = issue ? [] : [uniqueDeclaration(g, input).id]
    assert.deepEqual(actual.ids, ids, 'Declaration identity at input ' + i)
    assert.equal(actual.status, status, 'Status at input ' + i)
    assert.deepEqual(
      actual.diagnostics.map((d) => [d.file, d.line, d.end, d.code]),
      issue ? [[input.file, 1, 1, issue]] : [],
    )
  }
}

// Each row lists the complete set of direct uses of a declared value.
// The query preserves repeated inputs, but their usage sites are counted once.
export function assertRefs(g, result, rows, batchStatus) {
  observe('refs.origins', () => {
    const expected = rows.map((row) => ({
      ...row,
      status: row.status ?? (row.sites.length ? 'matched' : 'zero'),
    }))
    origins(g, result, expected)
    const anyUse = rows.some((r) => r.sites.length)
    assert.equal(result.status, batchStatus ?? (anyUse ? 'matched' : 'zero'))
    const distinct = new Map()
    for (const { input, sites } of rows)
      distinct.set(
        JSON.stringify(key(input)),
        sites.map((site) => [key(input), ...site]),
      )
    uniqueSites(result.direct)
    assert.deepEqual(
      sorted(result.direct.map((r) => evidence(g, r))),
      sorted([...distinct.values()].flat()),
      'Direct sites by source',
    )
  })
}

export function assertReader(g, input, sites) {
  observe('reader.occurrences', () => {
    const s = uniqueDeclaration(g, input)
    const handle = g.handle(s.id)
    assert.deepEqual(handle, { snapshotId: g.meta.snapshotId, symbolId: s.id })
    assert.deepEqual(g.resolveHandle(handle), s)
    const refs = g.references(s.id).filter((ref) => ['call', 'read', 'jsx'].includes(ref.usage))
    uniqueSites(refs)
    const actual = refs.map((ref) => {
      assert.equal(ref.source, s.id)
      assert.equal(ref.end, ref.line)
      assert.deepEqual(g.reference(ref.id), ref)
      const owner = g.symbol(ref.owner)
      assert.equal(owner.file, ref.file)
      const matches = g.uses(ref.owner).filter((r) => r.id === ref.id)
      assert.deepEqual(matches, [ref])
      return [ref.file, owner.name, ref.line, ref.usage]
    })
    assert.deepEqual(sorted(actual), sorted(sites), 'Reader occurrences')
    for (const owner of new Set(refs.map((ref) => ref.owner))) {
      const byOwner = g
        .uses(owner)
        .filter((r) => r.source === s.id && ['call', 'read', 'jsx'].includes(r.usage))
      const ids = (rs) => rs.map((r) => r.id).sort()
      assert.deepEqual(ids(byOwner), ids(refs.filter((r) => r.owner === owner)))
    }
  })
}

export function assertPage(g, result, path, owners, uses, status) {
  observe('components.identity', () => {
    assert.equal(result.snapshotId, g.meta.snapshotId)
    assert.equal(result.status, status ?? (uses.length ? 'matched' : 'zero'))
    compare(
      'mount.owners',
      sorted(result.mounts.map((m) => [m.data.path, key(g.symbol(m.symbol))])),
      sorted(owners.map((o) => [path, key(o)])),
    )
    uniqueSites(result.direct)
    const actual = result.direct.map((r) => {
      assert(r.component, 'Missing JSX target')
      assert.equal(r.component.id, r.source, 'Component identity')
      return evidence(g, r)
    })
    const expected = uses.map(([owner, target, line]) => [
      key(target),
      owner.file,
      owner.name,
      line,
      'jsx',
    ])
    assert.deepEqual(sorted(actual), sorted(expected), 'Owner, component and occurrence')
  })
}

export function assertPages(g, result, rows) {
  observe('impact.origins', () => {
    assert.equal(result.status, rows.some((r) => r.pages.length) ? 'matched' : 'zero')
    origins(
      g,
      result,
      rows.map(({ input, pages }) => ({ input, status: pages.length ? 'matched' : 'zero' })),
    )
    assert.deepEqual(
      result.origins.map((o) => o.pages),
      rows.map((r) => r.pages),
    )
    assert.deepEqual(result.pages, [...new Set(rows.flatMap((r) => r.pages))].sort())
  })
}

// The independent template chooses the permitted line and use kind. GraphReader
// additionally proves that each returned reference belongs to these two endpoints.
export function assertPath(g, p, input, position) {
  observe('impact.path', () => {
    assert.equal(p.root, uniqueDeclaration(g, input).id)
    assert.equal(p.path[0].symbol.id, p.root)
    assert.equal(p.path[0].via, null)
    assert.equal(p.path.at(-1).symbol.id, p.mount.symbol)
    for (const [index, { symbol, via }] of p.path.entries()) {
      assert.deepEqual(symbol, g.symbol(symbol.id))
      if (!index) continue
      const previous = p.path[index - 1].symbol
      const [line, usage] = position(symbol, previous)
      assert(via, 'Missing step evidence')
      assert.equal(via.line, line, 'Use line')
      assert.equal(via.end, line, 'Single-line occurrence')
      assert.equal(via.usage, usage)
      assert.equal(via.owner, symbol.id)
      assert.equal(via.source, previous.id)
      evidence(g, via)
    }
  })
}

// Each reachable mount needs an explanation even when multiple mounts share a URL.
// Only endpoints and valid transitions are prescribed, never a traversal order.
export function assertExplanations(g, result, input, mounts, position) {
  observe('impact.explanations', () => {
    const reached = result.paths.map((p) => [p.mount.data.path, key(g.symbol(p.mount.symbol))])
    assert.deepEqual(
      sorted(reached),
      sorted(mounts.map(([path, target]) => [path, key(target)])),
      'Explanations per mount',
    )
    for (const p of result.paths) assertPath(g, p, input, position)
  })
}

// Multiple selectors can reach the same mount. They may share work but each
// distinct root still owns its explanations.
export function assertBatch(g, result, rows, position) {
  observe('impact.batch', () => {
    const required = new Map()
    for (const { input, mounts } of rows) {
      const id = uniqueDeclaration(g, input).id
      required.set(id, { input, mounts, paths: [] })
    }
    for (const p of result.paths) {
      assert(required.has(p.root), 'Path starts outside this batch')
      required.get(p.root).paths.push(p)
    }
    for (const { input, mounts, paths } of required.values()) {
      assert.equal(paths.length, mounts.length, 'Explanation count per root')
      assertExplanations(g, { paths }, input, mounts, position)
    }
  })
}
