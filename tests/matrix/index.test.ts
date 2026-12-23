import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { Example } from '../../samples/esm-matrix/case.ts'
import { expectedIds } from '../../samples/esm-matrix/manifest.ts'
import { nativeCases } from '../../samples/esm-matrix/native.ts'
import { relays } from '../../samples/esm-matrix/relay.ts'
import { diamonds, triples } from '../../samples/esm-matrix/stars.ts'
import { cli } from '../helpers.ts'
import { expected, observe, verify } from './evidence.ts'
import { batches, build, scratch, type Batch } from './project.ts'

const examples = [...diamonds(), ...relays(), ...nativeCases, ...triples]
const select = process.env.DEPFOX_MATRIX_CASE
const report = process.env.DEPFOX_MATRIX_REPORT
const inventory = select === undefined ? expectedIds : [select]
const selected = examples.filter((c) => select === undefined || c.id === select)
const registered: string[] = []
const executed: string[] = []
const results: Result[] = []

type Result = {
  id: string
  expected: ReturnType<typeof expected>
  outcome: Example['expected']
  native: unknown
  actual?: ReturnType<typeof observe>['actual']
  failure?: string
  directory?: string
}

function differences(expected: string[], actual: string[]) {
  const required = new Set(expected)
  const seen = new Set(actual)
  const missing = expected.filter((id) => !seen.has(id))
  const extra = actual.filter((id) => !required.has(id))
  const duplicates = actual.filter((id, index) => actual.indexOf(id) !== index)
  return { missing, extra, duplicates }
}
const complete = { missing: [], extra: [], duplicates: [] }
assert.equal(expectedIds.length, 1876)
assert.equal(new Set(expectedIds).size, expectedIds.length)
assert.deepEqual(
  differences(
    expectedIds,
    examples.map((c) => c.id),
  ),
  complete,
  'Invalid matrix fixtures',
)
assert.deepEqual(
  differences(
    inventory,
    selected.map((c) => c.id),
  ),
  complete,
  'Unknown matrix selection',
)

function run(c: Example, batch: Batch) {
  const result: Result = {
    id: c.id,
    expected: expected(c),
    outcome: c.expected,
    native: batch.native.get(c.id) ?? {
      inapplicable: 'A broken static dependency prevents instantiating the native module',
      issues: c.issues,
    },
  }
  try {
    if (!c.issues?.length)
      assert.deepEqual(result.native, c.expected, 'Node import disagrees with fixture')
    assert(!batch.failure, batch.failure)
    assert(batch.graph)
    const evidence = observe(batch.graph, c)
    result.actual = evidence.actual
    assert.deepEqual(result.actual, result.expected)
    verify(batch.graph, c, batch.snapshot, evidence)
  } catch (error) {
    result.failure = String(error)
    result.directory = join(batch.root, c.id)
    throw error
  } finally {
    results.push(result)
  }
}

after(() => {
  const output = report ?? join(scratch, 'results.json')
  const coverage = {
    registered: differences(inventory, registered),
    executed: differences(inventory, executed),
    results: differences(
      inventory,
      results.map((r) => r.id),
    ),
  }
  const log = { cli, node: process.version, inventory, registered, executed, results, coverage }
  writeFileSync(output, JSON.stringify(log, null, 2), { flag: 'wx' })
  console.log('ESM matrix report', output)
  assert.deepEqual(coverage.registered, complete, 'Unexpected test registrations')
  assert.deepEqual(coverage.executed, complete, 'Tests skipped or executed more than once')
  assert.deepEqual(coverage.results, complete, 'Missing or unexpected results')
})

// Register synchronously. Yielding between top-level tests lets Node 22 run
// the file's after hook before the rest of the inventory is registered.
for (const group of batches(selected)) {
  let batch: Batch | undefined
  for (const c of group) {
    registered.push(c.id)
    void test(c.title ?? c.id, () => {
      executed.push(c.id)
      batch ??= build(group)
      try {
        run(c, batch)
      } finally {
        if (c === group.at(-1)) batch = undefined
      }
    })
  }
}
