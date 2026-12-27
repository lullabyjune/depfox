import { expandCases, planCases } from '../../tests/contracts/ledger.mjs'
import { challenges, witnesses } from './challenges.mjs'
import { faults as corpusFaults, damage } from './mutations.mjs'
import { obligations } from '../../tests/contracts/requirements.mjs'
import { proofs, observations, verifyAssociation } from '../../tests/corpus/proofs.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { expectedIds } from '../../samples/esm-matrix/manifest.ts'
import { legacyCases } from '../coverage.mjs'
import { exact, planned, range } from '../../tests/corpus/plan.mjs'
import { faults, scope, observations as counts } from '../../tests/corpus/policy.mjs'

export const inventory = JSON.parse(
  readFileSync(new URL('../../tests/corpus/capabilities.json', import.meta.url), 'utf8'),
)
export const legacy = { ...legacyCases(), matrix: expectedIds }
const original = Object.values(legacy).flat()
const groups = planned()
const experiments = Object.values(faults).flat()

function codes(prefix, n) {
  return range(n).map((i) => prefix + String(i + 1).padStart(2, '0'))
}
const checked = planCases(original, true)
export const casePlan = Object.fromEntries(checked.cases)
// A case may exercise several capabilities. Its ID alone does not establish
// which failure the experiment detected.
export function verifyWitness(capability, { witness, check }) {
  assert(
    casePlan[witness]?.[check] && obligations[capability]?.[check],
    capability + ' incorrect witness ' + witness + ' ' + check,
  )
}
function verifyFaults(rows) {
  const all = [...challenges, ...corpusFaults, ...damage]
  exact(
    experiments,
    all.map((f) => f.id),
    'injection points',
  )
  for (const row of rows) {
    if (row.scope === 'external') continue
    assert(row.mutants.length, row.id + ' has no fault control')
    for (const fault of challenges.filter((f) => row.mutants.includes(f.id))) {
      for (const probe of witnesses(fault)) {
        assert(row.ids.includes(probe.witness), fault.id)
        verifyWitness(row.id, probe)
      }
    }
    for (const fault of corpusFaults.filter((f) => row.mutants.includes(f.id))) {
      const proof = proofs[fault.contract]
      assert.equal(proof.capability, row.id, fault.id)
      const targets = fault.witnesses ?? { [fault.suite]: fault.witness }
      // A nested assertion (e.g. a path hop) applies only to groups with paths.
      // Check group ownership here and the actual baseline assertion at replay.
      const ids = new Set(row.checks)
      for (const [suite, witness] of Object.entries(targets))
        assert(ids.has(suite + ':' + witness), fault.id + ' ' + witness)
    }
  }
}
function expand(row) {
  for (const field of ['id', 'rules', 'axes', 'expect', 'exclude', 'boundary', 'oracle', 'tests']) {
    assert(typeof row[field] === 'string' && row[field].trim(), row.id + ' missing ' + field)
  }
  assert(['supported', 'limited', 'diagnostic', 'external'].includes(row.scope), row.id)
  const ids = row.tests.split(' ').flatMap((token) => {
    const matches = expandCases(token, original)
    assert(
      matches.length && matches.every((id) => original.includes(id)),
      row.id + ' invalid ' + token,
    )
    return matches
  })
  const checks = [...new Set(row.corpus.flatMap(observations))]
  const entry = {
    id: row.id,
    scope: row.scope,
    ids,
    checks,
    related: row.related ?? [],
    mutants: row.mutants,
  }
  exact(faults[row.id] ?? [], row.mutants, row.id + ' fault obligations')
  if (row.scope !== 'external' || row.id === 'external.holdout') {
    assert(checked.groups[row.id], row.id + ' has no test obligations')
    exact(checked.groups[row.id], ids, row.id + ' test obligations')
  }
  verifyAssociation(entry)
  return entry
}

export function requirements(rows = inventory) {
  for (const [level, ids] of Object.entries(scope)) {
    exact(
      ids,
      rows.filter((r) => r.scope === level).map((r) => r.id),
      'scope ' + level,
    )
  }
  exact(Object.keys(counts), Object.keys(groups), 'required suites')
  for (const [suite, n] of Object.entries(counts)) assert.equal(groups[suite].length, n, suite)
  const required = rows.map(expand)
  assert.equal(new Set(required.map((row) => row.id)).size, rows.length, 'Duplicate capability')
  const union = (values) => [...new Set(values)]
  const codesRequired = [
    ...codes('I', 12),
    ...codes('E', 12),
    ...codes('C', 4),
    ...codes('R', 18),
    'standards',
  ]
  exact(codesRequired, union(rows.flatMap((r) => r.rules.split(' '))), 'M1 rules')
  exact(original, union(required.flatMap((r) => r.ids)), 'unmapped legacy cases')
  exact(
    Object.entries(groups).flatMap(([name, list]) => list.map((id) => name + ':' + id)),
    union(required.flatMap((r) => r.checks)),
    'unmapped corpus observations',
  )
  exact(experiments, union(required.flatMap((r) => r.mutants)), 'faults')
  verifyFaults(required)
  return required
}
