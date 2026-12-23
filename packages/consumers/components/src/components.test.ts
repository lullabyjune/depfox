import assert from 'node:assert/strict'
import { test } from 'node:test'
import { consumerGraph } from '../../../../tests/consumer-fixture.ts'
import { components } from './index.ts'

await test('A compatible business plugin can contribute a mount independently of React plugin IDs', () => {
  const g = consumerGraph()
  const hit = components(g, '/demo')
  assert.deepEqual(
    hit.direct.map((r) => r.component?.name),
    ['b'],
  )
  assert.equal(hit.mounts[0]?.producer, 'company@1')
  assert.equal(components(g, '/missing').status, 'unknown-page')
})

await test('Unknown fact versions carry diagnostics', () => {
  const hit = components(consumerGraph('web.mount@2'), '/demo')
  assert.deepEqual(hit.mounts, [])
  assert(hit.diagnostics.some((d) => d.code === 'unknown-contract'))
})
