import { verifyCases, planCases } from '../contracts/ledger.mjs'
import { verifyExecution } from './proofs.mjs'
import assert from 'node:assert/strict'
import { inventory, requirements, verifyWitness } from '../../scripts/corpus/inventory.mjs'
import { planned, exact } from './plan.mjs'

function checkObservationGuards() {
  const cases = planCases(['UT23']).cases
  const row = { id: 'UT23', counts: { 'lifecycle.delivery': 3, 'adapter.once': 3 } }
  verifyCases(cases, [row])
  assert.throws(() => verifyCases(cases, []), /missing UT23/)
  assert.throws(() => verifyCases(cases, [row, row]), /duplicate result/)
  const partial = { ...row, counts: { ...row.counts, 'lifecycle.delivery': 2 } }
  assert.throws(() => verifyCases(cases, [partial]), /missing lifecycle.delivery/)
  const wrong = { ...row, counts: { 'adapter.once': 3, 'mount.pages': 3 } }
  assert.throws(() => verifyCases(cases, [wrong]), /missing lifecycle.delivery/)
  assert.throws(
    () => verifyWitness('engine.lifecycle', { witness: 'UT23', check: 'adapter.once' }),
    /incorrect witness/,
  )
  const swapped = inventory.map((row) =>
    row.id === 'engine.lifecycle' ? { ...row, tests: row.tests.replace('UT18', 'UT01') } : row,
  )
  assert.throws(() => requirements(swapped), /engine.lifecycle test obligations/)
  const wrongFault = inventory.map((row) =>
    row.id === 'core.codec' ? { ...row, mutants: ['reader.handle'] } : row,
  )
  assert.throws(() => requirements(wrongFault), /core.codec fault obligations/)
}

// Negative controls for the acceptance mechanism. Never write the altered inventory.
export function guardChecks() {
  checkObservationGuards()
  const omitted = inventory.filter((row) => row.id !== 'external.platform')
  assert.throws(() => requirements(omitted), /external.platform/)
  const damaged = inventory.map((row) =>
    row.id === 'refs.origins' ? { ...row, mutants: [] } : row,
  )
  assert.throws(() => requirements(damaged), /refs.first/)
  const reclassified = inventory.map((row) =>
    row.id === 'impact.precision' ? { ...row, scope: 'supported' } : row,
  )
  assert.throws(() => requirements(reclassified), /impact.precision/)
  const mislabeled = inventory.map((row) =>
    row.id === 'refs.origins'
      ? { ...row, related: ['UT48', 'UT01', 'overlap:uses and renders'] }
      : row,
  )
  assert.throws(() => requirements(mislabeled), /supporting evidence/)
  const misattributed = inventory.map((row) =>
    row.id === 'refs.origins' ? { ...row, corpus: [...row.corpus, 'overlap:partial'] } : row,
  )
  assert.throws(
    () => requirements(misattributed),
    /refs.origins direct observations.*unexpected overlap/,
  )
  const missing = planned().semantic.map((id) => ({ id, passed: true, contracts: [] }))
  assert.throws(() => verifyExecution('semantic', missing), /did not verify refs.origins/)
  const ids = planned().semantic
  assert.throws(() => exact(ids, ids.slice(1), 'test'), /missing/)
  assert.throws(() => exact(ids, [...ids, ids[0]], 'test'), /duplicate/)
  assert.throws(() => exact(ids, [...ids.slice(1), 'unregistered'], 'test'), /unregistered/)
}
