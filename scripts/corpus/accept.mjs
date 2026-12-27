import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { caseIds } from '../coverage.mjs'
import { casePlan, legacy, requirements } from './inventory.mjs'
import { exact } from '../../tests/corpus/plan.mjs'
import { guardChecks } from '../../tests/corpus/guards.mjs'

const planOnly = process.argv[2] === 'plan'
const dir = resolve('.depfox/verification/workspace')
mkdirSync(dir, { recursive: true })
const report = resolve(dir, planOnly ? 'plan.json' : 'acceptance.json')
const result = {
  started: new Date().toISOString(),
  status: 'running',
  node: process.version,
  platform: process.platform,
}
const save = () => writeFileSync(report, JSON.stringify(result, null, 2))
function read(file) {
  return JSON.parse(readFileSync(resolve(dir, file + '.json'), 'utf8'))
}
function run(args, env = {}) {
  execFileSync(process.execPath, args, { stdio: 'inherit', env: { ...process.env, ...env } })
}
function originalEvidence() {
  const ids = []
  result.observations = {}
  for (const suite of ['unit', 'integration', 'behavior', 'matrix']) {
    run(['scripts/check-suite.mjs', suite])
    const log = read(suite)
    const actual = suite === 'matrix' ? log.results.map((r) => r.id) : caseIds(suite, log)
    exact(legacy[suite], actual, suite)
    result.observations[suite] = read(suite + '.observations')
    ids.push(...actual)
  }
  return new Set(ids)
}
function verify(rows) {
  assert(!process.env.DEPFOX_CLI, 'Use test:corpus for an installed CLI')
  const verified = originalEvidence()
  const temp = mkdtempSync(resolve(dir, 'mutation-'))
  const target = resolve(temp, 'evidence')
  run(['scripts/check-mutations.mjs'], { DEPFOX_MUTATION_REPORT: target + '.json' })
  run(['--import', 'tsx', 'scripts/corpus/run.mjs', 'acceptance'])
  const log = read('corpus-acceptance')
  assert.equal(log.status, 'passed')
  result.audit = log.audit
  const live = read(target)
  exact(
    rows.flatMap((row) => row.mutants),
    [...Object.keys(live), ...Object.keys(log.mutations)],
    'fault evidence',
  )
  result.mutations = { ...live, ...log.mutations }
  const observed = new Set()
  for (const [name, records] of Object.entries(log.results)) {
    for (const item of records) {
      assert.equal(item.passed, true)
      observed.add(name + ':' + item.id)
    }
  }
  for (const row of rows) {
    if (row.scope === 'external') continue
    assert(
      row.ids.every((id) => verified.has(id)),
      row.id,
    )
    assert(
      row.checks.every((id) => observed.has(id)),
      row.id,
    )
    assert(
      row.mutants.every((id) => Object.hasOwn(result.mutations, id)),
      row.id,
    )
    row.status = 'observations-passed'
  }
  console.log('Current run:', verified.size, 'legacy cases,', observed.size, 'corpus observations')
}
save()
try {
  const rows = requirements()
  guardChecks()
  result.casePlan = casePlan
  result.capabilities = rows.map((row) => ({
    ...row,
    status: row.scope === 'external' ? 'separate-evidence' : 'planned',
  }))
  console.log(
    rows.length,
    'capabilities including',
    rows.filter((r) => r.scope === 'external').length,
    'separate evidence tracks',
  )
  if (!planOnly) verify(result.capabilities)
  result.status = planOnly ? 'mapped' : 'local-checks-passed'
} catch (e) {
  result.status = 'failed'
  result.error = String(e)
  throw e
} finally {
  save()
  console.log(report)
}
