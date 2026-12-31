import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { cli, daily, fixture, invoke, reportRoot } from './project.mjs'
import { auditOperations } from './operations-source.mjs'
import { contract, plan, workflows } from './operations-plan.mjs'
import { audit as auditWorkflows } from './source.mjs'
import { transformations } from './transformations.mjs'
import { probe, compareVariant } from './operations-probe.mjs'
import { exact } from '../corpus/plan.mjs'
import { challenge, faults } from './operations-faults.mjs'
import { checkSourceDelta, checkDeltaControls } from './operations-relations.mjs'

const mode = process.argv[2] ?? 'verify'
assert(['verify', 'acceptance', 'plan', 'mutations'].includes(mode))
const dist = dirname(cli)
const work = mkdtempSync(join(tmpdir(), 'depfox-operations-'))
const report = {
  mode,
  started: new Date().toISOString(),
  work,
  cli,
  status: 'running',
  variants: {},
}
mkdirSync(reportRoot, { recursive: true })
function save() {
  writeFileSync(
    join(reportRoot, 'operations-' + mode + '.json'),
    JSON.stringify(report, null, 2) + '\n',
  )
}

function trial(t) {
  const id = t?.id ?? 'original'
  const root = join(work, id)
  daily(root)
  cpSync(join(fixture, 'operations'), root, { recursive: true, force: false, errorOnExist: true })
  const gold = contract()
  if (t) t.apply(root, gold)
  if (t) checkSourceDelta(id, join(work, 'original'), root)
  if (!t) report.workflowSource = auditWorkflows(root, 'daily').stats
  const audit = auditOperations(root, gold)
  gold.flows = workflows(gold)
  gold.audit = audit
  gold.periodSites = audit.periodSites
  const snapshot = join(work, id + '.json')
  const { files, symbols, edges } = invoke(work, 'snapshot', '--root', root, '-o', snapshot)
  const { records } = probe(dist, snapshot, gold)
  const delta = t ? compareVariant(t, report.variants.original.records, records) : []
  report.variants[id] = {
    reason: t?.reason ?? 'Frozen project',
    files,
    symbols,
    edges,
    source: audit.stats,
    delta,
    records,
  }
  save()
  console.log(
    id,
    Object.keys(records).length,
    'observations',
    delta.length,
    'changed checks outside pairs',
  )
  return { root, gold, snapshot, work, dist }
}

function design() {
  report.plan = plan(contract())
  const required = [
    'ignore-export-package',
    'first-origin-evidence',
    'hide-contract-warning',
    'joint-attribution',
    'first-selector',
    'first-predecessor',
    'terminal-as-origin',
    'no-cross-package',
    'discard-graph-gap',
    'binding-used',
    'hide-star',
    'one-ref-per-line',
    'lose-aliased-read',
    'same-display-name',
    'single-render',
    'props-as-render',
    'shadowed-const',
  ]
  exact(
    required,
    faults.map((f) => f.id),
    'operations faults',
  )
  report.plan.mutations = faults.map(({ id, witness, assertion, variant = 'original' }) => ({
    id,
    witness,
    assertion,
    variant,
  }))
  const allChecks = new Set(Object.values(report.plan.mapping).flat())
  for (const f of faults) assert(allChecks.has(f.witness), f.witness)
  return required
}
async function verify() {
  const required = design()
  const { checks, orderedPairs, unorderedPairs, distinctPageSets } = report.plan
  console.log('Operations', { checks, orderedPairs, unorderedPairs, distinctPageSets })
  if (mode === 'plan') return
  const baseline = trial()
  report.controls = checkDeltaControls(baseline.root, report.variants.original.records)
  const subjects = new Map([['original', baseline]])
  for (const t of transformations) {
    if (mode === 'mutations' && !faults.some((f) => f.variant === t.id)) continue
    subjects.set(t.id, trial(t))
  }
  if (mode !== 'mutations') {
    exact(
      ['original', ...Object.values(report.plan.variants).flat()],
      Object.keys(report.variants),
      'verified variants',
    )
    const { checkChanges } = await import('./operations-git.mjs')
    report.changes = checkChanges(baseline)
    save()
  }
  if (['mutations', 'acceptance'].includes(mode)) {
    assert(!process.env.DEPFOX_CLI, 'Implementation faults require the workspace build')
    report.faults = []
    await challenge(subjects, report.faults, save)
    exact(
      required,
      report.faults.map((f) => f.id),
      'executed faults',
    )
  }
}
save()
try {
  await verify()
  report.status = mode === 'plan' ? 'planned' : 'passed'
} catch (error) {
  report.status = 'failed'
  report.failure = String(error.stack)
  throw error
} finally {
  save()
}
