import assert from 'node:assert/strict'
import { test } from 'node:test'
import { consumerGraph } from '../../../tests/consumer-fixture.ts'
import { locate, registrations } from './index.ts'

await test('Selection keeps duplicate inputs separate while sharing their states', () => {
  const g = consumerGraph()
  const row = { file: 'page.tsx', line: 1, end: 1 }
  const { roots, selections } = locate(g, [row, row])
  assert.equal(roots.size, 2)
  assert.equal(selections.length, 2)
  assert.equal(selections[0]?.diagnostics[0]?.code, 'multiple-owners')
})

await test('Recognized fact contracts validate their data at the consumer boundary', () => {
  const g = consumerGraph('web.mount@1', 123)
  const page = g.declarations('page.tsx')[2]!
  assert.throws(() => registrations(g, page.id, []), /Invalid web.mount path/)
})
