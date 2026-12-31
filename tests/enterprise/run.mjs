import { isolatedReplay, semantic } from '../contracts/replay.mjs'
import assert from 'node:assert/strict'
import { cli, daily, read, reportRoot, fixture, invoke, git, commit } from './project.mjs'
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { audit } from './source.mjs'
import { offline } from './offline.mjs'
import { distribution } from './distribution.mjs'
import { assessAmount, checkAmountControls } from './amount-contract.mjs'

const gold = read(join(fixture, 'expected.json'))
const work = mkdtempSync(join(tmpdir(), 'depfox-enterprise-'))
const root = join(work, 'system')
mkdirSync(reportRoot, { recursive: true })
const report = { started: new Date().toISOString(), cli, work, status: 'running', changes: [] }
function save() {
  writeFileSync(join(reportRoot, 'enterprise.json'), JSON.stringify(report, null, 2) + '\n')
}
// Isolate changes. Committing them on top of each other would include both in
// the second diff and would not exercise per-change attribution.
function edit(scenario) {
  const { name, before, after } = scenario
  const copy = join(work, name)
  cpSync(root, copy, { recursive: true })
  git(copy, 'init', '-q', '-b', 'main')
  const base = commit(copy, 'Original order')
  const relative = 'packages/order/pricing.ts'
  const file = join(copy, relative)
  const source = readFileSync(file, 'utf8')
  assert.equal(source.split(before).length, 2)
  const line = source.slice(0, source.indexOf(before)).split('\n').length
  writeFileSync(file, source.replace(before, after))
  const head = commit(copy, name)
  const snapshot = join(work, name + '.json')
  const changes = join(work, name + '.changes.json')
  const build = invoke(work, 'snapshot', '--ref', 'HEAD', '--root', copy, '-o', snapshot)
  assert.equal(build.meta.revision, head)
  const hit = semantic(invoke(work, 'consume', 'impact', '--root', copy, '--base', base))
  writeFileSync(changes, JSON.stringify(hit.changes))
  assert.deepEqual(hit.changes.selectors, [{ file: relative, line, end: line }])
  assert.equal(hit.changes.mergeBase, base)
  const replay = isolatedReplay(cli, snapshot, changes)
  assert.deepEqual(replay, hit)
  const selected = report.offline.edits.find((r) => r.name === name)
  const assessment = assessAmount(hit, scenario)
  assert.deepEqual(assessment, selected)
  assert.deepEqual(hit.paths.map((p) => p.mount.data.path).sort(), selected.pages)
  for (const p of hit.paths) assert.equal(p.path[0].symbol.name, name)
  return {
    name,
    line,
    base,
    head,
    ...assessment,
  }
}

function verify() {
  daily(root)
  report.amountControls = checkAmountControls(
    gold.pureEdits,
    (file, line) => readFileSync(join(root, file), 'utf8').split('\n')[line - 1],
  )
  const model = audit(root, 'daily')
  report.source = model.stats
  const snapshot = join(work, 'graph.json')
  const build = invoke(work, 'snapshot', '--root', root, '-o', snapshot)
  const graph = JSON.parse(readFileSync(snapshot, 'utf8'))
  report.graph = distribution(graph)
  const { symbols, edges, total, reachable } = report.graph
  assert.equal(build.symbols, symbols)
  assert.equal(build.edges, edges)
  assert(reachable.total / total > 0.99)
  report.offline = offline(work, dirname(cli), model)
  for (const scenario of gold.pureEdits) report.changes.push(edit(scenario))
  report.status = 'declaration-checks-passed'
  report.precision = report.offline.precisionGaps.length ? 'failed' : 'passed'
  report.missingWarnings = report.changes
    .filter((row) => row.uncertain.length)
    .map((row) => row.name)
  console.log({
    symbols,
    edges,
    total,
    status: report.status,
    precision: report.precision,
    missingWarnings: report.missingWarnings,
  })
}
save()
try {
  verify()
} catch (e) {
  report.status = 'failed'
  report.failure = String(e.stack)
  throw e
} finally {
  save()
}
if (process.argv.includes('--precision')) assert.deepEqual(report.offline.precisionGaps, [])
if (process.argv.includes('--diagnostics'))
  assert.deepEqual(report.missingWarnings, [], 'Missing M1 widening diagnostics')
