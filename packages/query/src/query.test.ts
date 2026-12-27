import assert from 'node:assert/strict'
import { test, expectValue, expectFailure } from '../../../tests/contracts/scenario.mjs'
import { consumerGraph } from '../../../tests/consumer-fixture.ts'
import { locate, registrations } from './index.ts'

await test('Selection keeps duplicate inputs separate while sharing their states', () => {
  const g = consumerGraph()
  const row = { file: 'page.tsx', line: 1, end: 1 }
  const { roots, selections } = locate(g, [row, row])
  assert.equal(roots.size, 2)
  expectValue(
    'range.duplicates',
    selections.map((s) => [s.input, s.diagnostics.map((d) => d.code), s.states.length]),
    [
      [row, ['multiple-owners'], 2],
      [row, ['multiple-owners'], 2],
    ],
  )
  assert.equal(selections[0]?.diagnostics[0]?.code, 'multiple-owners')
})

await test('Recognized fact contracts validate their data at the consumer boundary', () => {
  const g = consumerGraph('web.mount@1', 123)
  const page = g.declarations('page.tsx')[2]!
  expectFailure('fact.invalid', () => registrations(g, page.id, []), /Invalid web.mount path/)
})
