import assert from 'node:assert/strict'
import { finalize, open } from '@depfox/core'
import { test, expectValue } from '../../../../tests/contracts/scenario.mjs'
import { consumerGraph } from '../../../../tests/consumer-fixture.ts'
import { components } from './index.ts'

await test('A compatible business plugin can contribute a mount independently of React plugin IDs', () => {
  const g = consumerGraph()
  const hit = components(g, '/demo')
  assert.deepEqual(
    hit.direct.map((r) => r.component?.name),
    ['b'],
  )
  expectValue('fact.mount', hit.mounts[0]?.producer, 'company@1')
  expectValue(
    'components.target',
    hit.direct.map((r) => [r.ownerName, r.line, r.component?.id, r.source, r.component?.file]),
    [['Page', 2, 1, 1, 'page.tsx']],
  )
  const missing = components(g, '/missing')
  expectValue(
    'components.target',
    [missing.status, missing.mounts, missing.direct],
    ['unknown-page', [], []],
  )
})

await test('Unknown fact versions carry diagnostics', () => {
  const hit = components(consumerGraph('web.mount@2'), '/demo')
  assert.deepEqual(hit.mounts, [])
  expectValue(
    'fact.invalid',
    hit.diagnostics.map((d) => [d.code, d.file, d.line]),
    [['unknown-contract', 'page.tsx', 3]],
  )
})

await test('Components distinguishes missing declarations in broken files from excluded files', () => {
  const snapshot = consumerGraph().snapshot
  const file = 'broken.tsx'
  const gap = { file, line: 2, end: 2, code: 'parse-error', message: 'Unexpected token' }
  const graph = open(
    finalize({
      ...snapshot,
      files: [...snapshot.files, { file, lines: 2, hash: 'broken', packageRoot: null }],
      diagnostics: [gap],
    }),
  )

  for (const [input, code] of [
    [{ file, name: 'Account' }, 'unknown-symbol'],
    [{ file, line: 1, end: 2 }, 'unknown-range'],
  ] as const) {
    const hit = components(graph, input)
    expectValue(
      'components.scope',
      [hit.status, hit.direct, hit.graphDiagnostics, hit.diagnostics.map((d) => d.code)],
      ['incomplete', [], [gap], [code, 'parse-error']],
    )
  }
  const outside = components(graph, { file: 'excluded.tsx', name: 'Account' })
  expectValue(
    'components.scope',
    [
      outside.status,
      outside.direct,
      outside.graphDiagnostics,
      outside.diagnostics.map((d) => d.code),
    ],
    ['out-of-scope', [], [], ['outside-snapshot']],
  )
})
