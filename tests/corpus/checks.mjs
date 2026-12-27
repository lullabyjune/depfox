import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { exact, planned } from './plan.mjs'

// Each process owns a single suite. Only completed observations enter the ledger.
const results = []
let current

// Credit a contract only after its assertions return. Never infer it from a test title.
export function observe(contract, verify) {
  try {
    verify()
    current.add(contract)
  } catch (error) {
    error.contract ??= contract
    throw error
  }
}
export function compare(contract, actual, expected) {
  observe(contract, () => assert.deepEqual(actual, expected, contract))
}

export function check(id, run) {
  current = new Set()
  try {
    run()
    assert(current.size, 'Missing assertion for ' + id)
    results.push({ id, passed: true, contracts: [...current] })
  } catch (error) {
    results.push({
      id,
      passed: false,
      code: error.code,
      contract: error.contract,
      error: error.message.slice(0, 900),
    })
  } finally {
    current = undefined
  }
}
export function finish(name, metrics = {}) {
  const failed = results.filter((r) => !r.passed)
  const file = process.env.DEPFOX_CORPUS_RESULT
  if (file) writeFileSync(file, JSON.stringify({ name, results, metrics }), { flag: 'wx' })
  exact(
    planned()[name],
    results.map((r) => r.id),
    name,
  )
  console.log(JSON.stringify({ name, groups: results.length, failed: failed.length, ...metrics }))
  if (!failed.length) return
  console.error(failed.slice(0, 3))
  process.exitCode = 1
}
