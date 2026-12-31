import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { test, expectValue, expectFailure } from '../contracts/scenario.mjs'
import { finalize, open, parse, type Snapshot } from '@depfox/core'
import { replay } from '@depfox/consumer-impact'
import { build, temporary } from '../helpers.ts'
import { join } from 'node:path'

const json = readFileSync(build('samples/react-orders').file, 'utf8')

// Deliberately untrusted wire copies. The original remains available as a positive control.
function copy() {
  return JSON.parse(json) as Snapshot
}

function rejectsBoth(input: unknown, reason: RegExp) {
  expectFailure('codec.rejection', () => open(input), reason)
  expectFailure('codec.rejection', () => parse(JSON.stringify(input)), reason)
}

await test('A5 · a linked value cannot silently lose its origin, use and propagation', () => {
  const s = copy()
  const binding = s.imports.find((b) => b.local === 'B')!
  const use = s.references.find((r) => r.via === binding.id)!
  assert.equal(use.usage, 'jsx')
  binding.source = null
  use.source = null
  s.edges = s.edges.filter((edge) => !edge.rules.some((rule) => rule.evidence === use.id))
  rejectsBoth(s, /import source/)
})

await test('A5 · a type-only binding cannot back a JSX value or its edge', () => {
  const s = copy()
  s.imports.find((b) => b.local === 'B')!.space = 'type'
  rejectsBoth(s, /type-only/)
})

await test('A5 · same-file evidence for a sibling export is not interchangeable', () => {
  const s = copy()
  const link = s.links.find((l) => l.file === 'src/ui/index.ts' && l.name === 'Action')!
  const index = s.exports.findIndex((e) => e.file === link.file && e.name === 'Badge')
  assert(index >= 0)
  Object.assign(link, { steps: [index] })
  rejectsBoth(s, /link step/)
})

await test('A5 · a changed route cannot reuse the snapshot identity', () => {
  const s = copy()
  const mount = s.facts.find((f) => f.kind === 'web.mount' && f.data.path === '/order')!
  mount.data.path = '/audit'
  rejectsBoth(s, /snapshot identity/)
})

await test('A5 · positive controls open linked, unresolved and ambiguous modules', () => {
  assert.doesNotThrow(() => parse(json))
  const barrels = readFileSync(build('samples/esm-barrels').file, 'utf8')
  const wire = JSON.parse(barrels) as Snapshot
  assert(wire.links.some((l) => l.status === 'ambiguous'))
  assert(wire.links.some((l) => l.status === 'unresolved'))
  assert.doesNotThrow(() => open(wire))
  assert.doesNotThrow(() => parse(barrels))
  const restored = parse(barrels)
  expectValue(
    'codec.positive',
    [...new Set(restored.snapshot.links.map((link) => link.status))].sort(),
    ['ambiguous', 'linked', 'unresolved'],
  )
})

function rejectDraft(s: Snapshot, reason: RegExp) {
  assert.throws(() => finalize(s), reason)
  rejectsBoth(s, reason)
}

await test('K01 · a specifier outside its import cannot select a neighbouring declaration', () => {
  const graph = copy()
  const request = graph.requests.find((r) => r.kind === 'import')!
  request.specifierRange = { line: request.end + 1, end: request.end + 1 }
  rejectDraft(graph, /specifier range/)
})

await test('K02 · a forwarded captured value cannot be relabelled as a live binding', () => {
  const root = temporary()
  writeFileSync(join(root, 'button.js'), 'let Button=1; export default Button')
  writeFileSync(join(root, 'bar.js'), "export {default as Save} from './button.js'")
  const graph = JSON.parse(readFileSync(build(root).file, 'utf8')) as Snapshot
  const link = graph.links.find((entry) => entry.name === 'Save')!
  assert.notEqual(link.capture, undefined)
  delete link.capture
  rejectDraft(graph, /forwarded binding identity/)
})

function aliases() {
  const file = build('samples/routes-scope', '--scope', 'mixed.tsx', '--scope', 'page.tsx').file
  const graph = JSON.parse(readFileSync(file, 'utf8')) as Snapshot
  const mount = graph.facts.find((fact) => fact.data.path === '/orders')!
  assert.equal(mount.related?.length, 2)
  return { graph, mount }
}

await test('K03 · a circular initializer cannot be given a snapshot identity', () => {
  const { graph, mount } = aliases()
  const id = mount.related![0]!
  graph.references[id]!.aliasOf = id
  rejectDraft(graph, /cyclic alias/)
})

await test('K04 · a mount cannot claim a separate prop read of the same component', () => {
  const { graph, mount } = aliases()
  const prop = graph.references.find(
    (r) =>
      r.file === 'mixed.tsx' && r.line === 10 && r.source === mount.symbol && r.usage === 'read',
  )!
  mount.related![0] = prop.id
  rejectDraft(graph, /related reference/)
})

await test('K05 · old snapshots and old change files give migration guidance', () => {
  const graph = parse(json)
  const stale = copy()
  for (const schemaVersion of [2, 3, 4]) {
    Object.assign(stale.meta, { schemaVersion })
    rejectsBoth(stale, /Rebuild.*v5/)
  }
  for (const version of [{}, { schemaVersion: 2 }, { schemaVersion: 3 }, { schemaVersion: 4 }])
    assert.throws(
      () => replay(graph, { ...version, snapshotId: graph.meta.snapshotId }),
      /regenerate changes.*v5/,
    )
})
