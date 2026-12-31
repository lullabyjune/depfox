import assert from 'node:assert/strict'
import { test, expectValue, expectFailure } from '../../../../tests/contracts/scenario.mjs'
import { consumerGraph } from '../../../../tests/consumer-fixture.ts'
import { impact, replay } from './index.ts'

await test('Overlapping changes preserve candidates, member precision and provenance', () => {
  const g = consumerGraph()
  const result = impact(g, [{ file: 'page.tsx', line: 1, end: 1 }])
  assert.equal(result.origins[0]?.ids.length, 2)
  assert.equal(result.stats.states, 3)
  assert.equal(result.stats.edges, 3)
  expectValue(
    'impact.widened',
    result.widened.map((d) => [d.file, d.line, d.code]),
    [['page.tsx', 1, 'member-widened']],
  )
  expectValue(
    'impact.widened',
    result.origins[0]?.ids.map((id) => g.symbol(id).name),
    ['a', 'b'],
  )
  expectValue(
    'impact.widened',
    result.diagnostics.filter((d) => d.code === 'member-widened').map((d) => [d.file, d.line]),
    [['page.tsx', 1]],
  )
  assert(result.diagnostics.some((d) => d.code === 'multiple-owners'))
  expectValue(
    'impact.pages',
    result.paths.map((p) => p.path.map((n) => n.symbol.name)),
    [
      ['a', 'b', 'Page'],
      ['b', 'Page'],
    ],
  )
  assert.deepEqual(result.pages, ['/demo'])
})

await test('Replays reject mismatched snapshots', () => {
  const graph = consumerGraph()
  const changes = {
    schemaVersion: 5,
    snapshotId: graph.meta.snapshotId,
    base: 'base',
    mergeBase: 'base',
    head: 'head',
    worktree: true,
    sourceId: 'fixture',
    selectors: [{ file: 'page.tsx', line: 1, end: 1 }],
    diagnostics: [],
  }
  // A second mismatched field would let a missing identity check pass unnoticed.
  assert.deepEqual(replay(graph, changes).pages, ['/demo'])
  for (const wrong of [{ snapshotId: 'other' }, { head: 'other' }, { sourceId: 'other' }])
    expectFailure('replay.mismatch', () => replay(graph, { ...changes, ...wrong }), /mismatch/)
  expectFailure(
    'replay.mismatch',
    () => replay(graph, { ...changes, sourceId: undefined, worktree: false }),
    /mismatch/,
  )
})

await test('Unsupported mount versions never grant a confirmed route', () => {
  const result = impact(consumerGraph('web.mount@99'), [{ file: 'page.tsx', name: 'Page' }])
  assert.deepEqual(result.pages, [])
  expectValue(
    'fact.invalid',
    result.diagnostics.filter((d) => d.code === 'unknown-contract').map((d) => [d.file, d.line]),
    [['page.tsx', 3]],
  )
})
