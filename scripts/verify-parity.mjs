// A green installed suite alone does not prove it covered the same cases.
// Compare independent runs after both have passed their own semantic checks.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const folder = '.depfox/verification'
const read = (side, name) => JSON.parse(readFileSync(join(folder, side, name + '.json'), 'utf8'))
const plan = read('workspace', 'plan')
assert.equal(plan.status, 'mapped')
function verified(side, name, status = 'passed') {
  const r = read(side, name)
  assert(r.started >= plan.started, side + ' stale ' + name)
  assert.equal(r.status, status, side + ' ' + name)
  return r
}
function compare(suite) {
  for (const side of ['workspace', 'installed']) verified(side, suite + '.status')
  const original = read('workspace', suite)
  const installed = read('installed', suite)
  if (suite === 'matrix') assert.deepEqual(installed.results, original.results)
  if (suite !== 'matrix') assert.deepEqual(installed, original)
  if (suite !== 'm15')
    assert.deepEqual(
      read('installed', suite + '.observations'),
      read('workspace', suite + '.observations'),
    )
}
for (const suite of ['integration', 'behavior', 'matrix', 'm15', 'realworld']) compare(suite)

const accepted = verified('workspace', 'acceptance', 'local-checks-passed')
const faults = verified('workspace', 'm15-faults')
assert.equal(Object.keys(accepted.mutations).length, 37)
assert.equal(new Set(faults.detected).size, 4)
const corpus = verified('workspace', 'corpus-acceptance')
const installed = verified('installed', 'corpus-verify')
assert.notEqual(corpus.cli, installed.cli)
assert.deepEqual(installed.results, corpus.results)
const size = Object.values(corpus.results).reduce((sum, rows) => sum + rows.length, 0)
assert.equal(size, 51448)

// Each fixture has its own repository and output directory. Compare the
// observed selector, answer and coverage, not timestamps or local paths.
function business(side) {
  const report = verified(side, 'enterprise', 'declaration-checks-passed')
  const { graph, changes, missingWarnings, offline } = report
  assert.deepEqual(missingWarnings, [])
  const evidence = changes.map(
    ({
      name,
      line,
      pages,
      confirmed,
      potential,
      missing,
      extras,
      uncertain,
      status,
      diagnostics,
    }) => ({
      name,
      line,
      pages,
      confirmed,
      potential,
      missing,
      extras,
      uncertain,
      status,
      diagnostics,
    }),
  )
  const { contracts, fields, business, edits, precisionGaps, hotspot } = offline
  return { graph, evidence, contracts, fields, business, edits, precisionGaps, hotspot }
}
assert.deepEqual(business('installed'), business('workspace'))
const a = verified('workspace', 'operations-acceptance')
const b = verified('installed', 'operations-verify')
assert.equal(a.faults.length, 17)
assert(a.faults.every((f) => f.status === 'detected' && f.control === 'passed'))
assert.deepEqual(a.variants, b.variants)
const records = Object.values(a.variants).reduce((n, v) => n + Object.keys(v.records).length, 0)
assert.equal(records, 32737)
const attribution = (r) =>
  r.changes.map(({ label, selectors, pages, paths }) => ({ label, selectors, pages, paths }))
assert.deepEqual(attribution(a), attribution(b))
const desktop = verified('workspace', 'report-browser')
const portable = verified('installed', 'report-browser')
assert.deepEqual(desktop.small, portable.small)
assert.equal(desktop.H05.snapshotId, portable.H05.snapshotId)
console.log(
  'Workspace and installed evidence agree:',
  size,
  'corpus observations,',
  records,
  'operations observations, 37 + 17 + 4 detected faults',
)
