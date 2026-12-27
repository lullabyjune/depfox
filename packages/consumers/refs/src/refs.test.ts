import assert from 'node:assert/strict'
import { test, expectValue } from '../../../../tests/contracts/scenario.mjs'
import { consumerGraph } from '../../../../tests/consumer-fixture.ts'
import { findReferences, refs } from './index.ts'

await test('Zero consumers, unknown symbol and unscanned file are distinct', () => {
  const g = consumerGraph()
  const inputs = [
    { file: 'page.tsx', name: 'App' },
    { file: 'page.tsx', name: 'missing' },
    { file: 'elsewhere', name: 'App' },
  ]
  const rows = inputs.map((input) => refs(g, [input]))
  expectValue(
    'scope.states',
    rows.map((r) => [
      r.status,
      r.origins[0]?.status,
      r.direct,
      r.origins[0]?.diagnostics.map((d) => d.code),
    ]),
    [
      ['zero', 'zero', [], []],
      ['incomplete', 'incomplete', [], ['unknown-symbol']],
      ['out-of-scope', 'out-of-scope', [], ['outside-snapshot']],
    ],
  )
})

await test('A refs query does not read path or snapshot tables', () => {
  const g = consumerGraph()
  const id = g.declarations('page.tsx')[1]!.id
  const reads: string[] = []
  const graph = {
    ...g,
    get snapshot() {
      reads.push('snapshot')
      return g.snapshot
    },
    factsByKind(kind: string) {
      reads.push(kind)
      return g.factsByKind(kind)
    },
  }
  assert.equal(findReferences(graph, id, 'jsx').length, 1)
  const hit = refs(graph, [{ file: 'page.tsx', name: 'a' }])
  expectValue(
    'refs.occurrences',
    hit.direct.map((r) => r.ownerName),
    ['b'],
  )
  expectValue('offline.access', reads, [])
  expectValue(
    'offline.boundary',
    hit.indirect.map((r) => r.name),
    ['Page'],
  )
})
