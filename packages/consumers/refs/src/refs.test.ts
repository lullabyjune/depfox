import assert from 'node:assert/strict'
import { test } from 'node:test'
import { consumerGraph } from '../../../../tests/consumer-fixture.ts'
import { findReferences, refs } from './index.ts'

await test('Zero consumers, unknown symbol and unscanned file are distinct', () => {
  const g = consumerGraph()
  const status = (name: string, file = 'page.tsx') => refs(g, [{ file, name }]).status
  assert.equal(status('App'), 'zero')
  assert.equal(status('missing'), 'incomplete')
  assert.equal(status('App', 'elsewhere'), 'out-of-scope')
})

await test('A refs query does not read path or snapshot tables', () => {
  const g = consumerGraph()
  const id = g.declarations('page.tsx')[1]!.id
  const graph = {
    ...g,
    get snapshot(): never {
      throw new Error('snapshot table access')
    },
    factsByKind(): never {
      throw new Error('unexpected page scan')
    },
  }
  assert.equal(findReferences(graph, id, 'jsx').length, 1)
  const hit = refs(graph, [{ file: 'page.tsx', name: 'a' }])
  assert.deepEqual(
    hit.direct.map((r) => r.ownerName),
    ['b'],
  )
  assert.deepEqual(
    hit.indirect.map((r) => r.name),
    ['Page'],
  )
})
