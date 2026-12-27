import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { test as nodeTest } from 'node:test'

// An assertion belongs to the case that executed it, including async callbacks.
// Failed cases never contribute evidence. Each worker owns its own file.
const active = new AsyncLocalStorage()

function record(key) {
  const counts = active.getStore()
  assert(counts, 'Observation outside a running case: ' + key)
  counts[key] = (counts[key] ?? 0) + 1
}

export function expectValue(key, actual, expected) {
  assert.deepEqual(actual, expected, key)
  record(key)
}

export function expectFailure(key, run, reason) {
  assert.throws(run, reason, key)
  record(key)
}

export function test(name, run) {
  return nodeTest(name, async () => {
    const counts = Object.create(null)
    await active.run(counts, run)
    assert(Object.keys(counts).length, 'No observable outcome in ' + name)
    const dir = process.env.DEPFOX_OBSERVATIONS
    if (!dir) return
    const row = JSON.stringify({ name, counts })
    appendFileSync(join(dir, process.pid + '.jsonl'), row + '\n')
  })
}
