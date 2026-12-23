import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '@depfox/core'
import { findReferences } from '@depfox/consumer-refs'
import { impact as impactOf } from '@depfox/consumer-impact'
import { build, impact, refs, page, isolated, temporary } from '../helpers.ts'
import uses from '../../samples/usage-kinds/expected.json' with { type: 'json' }
import barrels from '../../samples/esm-barrels/expected.json' with { type: 'json' }
import cycles from '../../samples/graph-cycles/expected.json' with { type: 'json' }

await test('R02/R15 · private declarations, shadowing, occurrence IDs, and immutable JSX filter', () => {
  const { file: s, summary } = build('samples/usage-kinds')
  assert.deepEqual(summary.diagnostics, [])
  const file = 'lib/index.tsx'
  const rendered = refs(s, file, 'Button')
  assert.deepEqual(
    rendered.direct.map((r) => r.ownerName),
    ['privateButton', 'Twice', 'Twice'],
  )
  assert.deepEqual(
    rendered.direct.slice(1).map((r) => r.line),
    uses.twice,
  )
  assert.equal(new Set(rendered.direct.map((r) => r.id)).size, 3)
  const hit = impact(s, file, 'Button')
  assert.deepEqual(hit.pages, [])
  assert(hit.diagnostics.some((d) => d.code === 'unknown-page'))
  const offline = isolated(s)
  assert.deepEqual(offline('refs', '--file', file, '--symbol', 'Button'), rendered)
  assert.deepEqual(
    offline('impact', '--file', 'pages.tsx', '--symbol', 'privateButton'),
    impact(s, 'pages.tsx', 'privateButton'),
  )
  assert.deepEqual(
    offline('impact', '--file', 'pages.tsx', '--line', '3'),
    impact(s, 'pages.tsx', 3),
  )
  const g = parse(readFileSync(s, 'utf8'))
  const id = g.declarations(file).find((s) => s.name === 'PairButton')!.id
  const all = findReferences(g, id)
  assert.deepEqual(
    all.map((r) => r.usage),
    uses.pair,
  )
  assert.deepEqual(findReferences(g, id, 'jsx'), [all[0]])
  assert.deepEqual(findReferences(g, id), all)
  assert.deepEqual(
    page(s, '/pair').direct.map((r) => r.id),
    [all[0]?.id],
  )
  const edge = g.outbound(id)
  assert.equal(edge.length, 1)
  assert.equal(edge[0]?.rules.length, 2)
})

await test('R16/R18 · sibling values, directory index, type-only and execution-only imports', () => {
  const s = build('samples/usage-kinds').file
  assert.deepEqual(impact(s, 'lib/index.tsx', 3).pages, uses.amount)
  assert.deepEqual(impact(s, 'lib\\index.tsx', 4).pages, uses.date)
  assert.deepEqual(
    refs(s, 'lib/index.tsx', 'amount').direct.map((r) => r.line),
    [7],
  )
  assert.equal(refs(s, 'lib/index.tsx', 'unused').status, 'zero')
  const g = parse(readFileSync(s, 'utf8'))
  assert(g.snapshot.requests.some((r) => r.kind === 'side-effect' && r.target === 'lib/index.tsx'))
  assert.deepEqual([...new Set(g.snapshot.requests.map((r) => r.target))], ['lib/index.tsx'])
  assert(g.snapshot.imports.some((i) => i.space === 'type'))
})

await test('Barrel precedence, same-origin diamond, cycles, ambiguity and default exclusion', () => {
  const { file: s, summary } = build('samples/esm-barrels')
  assert.deepEqual(
    summary.diagnostics.map((d) => d.code),
    barrels.errors,
  )
  assert.deepEqual(
    summary.diagnostics.map((d) => d.line),
    [5, 6, 7],
  )
  const result = refs(s, barrels.source, 'A')
  assert.deepEqual(
    result.direct.map((r) => r.ownerName),
    barrels.users,
  )
  assert.deepEqual(
    result.forwards.filter((f) => f.file === 'diamond.js').map((f) => f.line),
    [1, 2],
  )
  assert.equal(refs(s, 'other.js', 'A').direct.length, 0)
  assert.equal(refs(s, 'origin.js', 'Main').direct.length, 0)
})

await test('R13 · converging paths terminate with one explanation per root and mount', () => {
  const s = build('samples/graph-cycles').file
  const hit = impact(s, 'graph.tsx', 'seed')
  assert.deepEqual(hit.pages, cycles.pages)
  assert.equal(hit.stats.states, cycles.states)
  assert.equal(hit.stats.paths, 1)
  assert.deepEqual(
    hit.paths[0]?.path.map((p) => p.symbol.name),
    cycles.path,
  )
  const g = parse(readFileSync(s, 'utf8'))
  const inputs = ['left', 'right', 'left'].map((name) => ({ name, file: 'graph.tsx' }))
  const merged = impactOf(g, inputs)
  assert.equal(merged.paths.length, 2)
  assert.equal(merged.origins.length, 3)
  assert.deepEqual(merged.pages, cycles.pages)
  assert.equal(merged.stats.states, 5)
  assert.equal(merged.stats.edges, 6)
  for (const input of inputs) {
    const single = impactOf(g, [input])
    const id = single.origins[0]!.ids[0]!
    assert.deepEqual(
      merged.paths.filter((p) => p.root === id),
      single.paths,
    )
  }
})

await test('Hotspot with 24 diamonds visits linear states, without enumerating paths', () => {
  const root = temporary()
  const lines = ['export const x0=0']
  for (let i = 1; i <= 24; i++)
    lines.push(
      'const a' + i + '=x' + (i - 1) + ', b' + i + '=x' + (i - 1),
      'const x' + i + '=a' + i + '+b' + i,
    )
  for (let i = 0; i < 100; i++) lines.push('const leaf' + i + '=x0')
  lines.push('const Page=()=>x24', 'const route=<Route path="/hot" element={<Page/>}/>')
  writeFileSync(join(root, 'hot.tsx'), lines.join('\n'))
  const hit = impact(build(root).file, 'hot.tsx', 'x0')
  assert.deepEqual(hit.pages, ['/hot'])
  assert.equal(hit.stats.states, 174)
  assert.equal(hit.stats.paths, 1)
  assert.equal(hit.paths[0]?.path.length, 50)
})
