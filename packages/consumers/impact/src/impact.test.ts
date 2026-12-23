import assert from 'node:assert/strict'
import { test } from 'node:test'
import { consumerGraph } from '../../../../tests/consumer-fixture.ts'
import { impact, replay } from './index.ts'

await test('Overlapping changes preserve candidates, member precision and provenance', () => {
  const g = consumerGraph()
  const result = impact(g, [{ file: 'page.tsx', line: 1, end: 1 }])
  assert.equal(result.origins[0]?.ids.length, 2)
  assert.equal(result.stats.states, 3)
  assert.equal(result.stats.edges, 3)
  assert.equal(result.widened.length, 1)
  assert(result.diagnostics.some((d) => d.code === 'multiple-owners'))
  assert.deepEqual(
    result.paths.map((p) => p.path.map((n) => n.symbol.name)),
    [
      ['a', 'b', 'Page'],
      ['b', 'Page'],
    ],
  )
  assert.deepEqual(result.pages, ['/demo'])
})

await test('Replays reject mismatched snapshots', () => {
  assert.throws(
    () =>
      replay(consumerGraph(), {
        schemaVersion: 3,
        snapshotId: 'other',
        base: 'base',
        mergeBase: 'base',
        head: 'head',
        worktree: false,
        selectors: [],
        diagnostics: [],
      }),
    /mismatch/,
  )
})

await test('Unsupported mount versions never grant a confirmed route', () => {
  const result = impact(consumerGraph('web.mount@99'), [{ file: 'page.tsx', name: 'Page' }])
  assert.deepEqual(result.pages, [])
  assert(result.diagnostics.some((d) => d.code === 'unknown-contract'))
})
