import assert from 'node:assert/strict'
import { cpSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { compileFault } from '../../scripts/corpus/compile-fault.mjs'
import { probe } from './operations-probe.mjs'

const impact = 'packages/consumers/impact/src/index.ts'
const trace = 'packages/consumers/impact/src/propagate.ts'
const refs = 'packages/consumers/refs/src/index.ts'
const components = 'packages/consumers/components/src/index.ts'
const pair = 'pair:refundPrincipal+returnFreight'
const propagation = 'consumers/impact'
const references = 'consumers/refs'
const jsx = 'consumers/components'

// The witness and failure mode are specified before running either build.
// Each change applies to the general production rule, never a fixture name.
export const faults = [
  {
    id: 'ignore-export-package',
    entry: 'index',
    file: 'packages/core/src/reader.ts',
    variant: 'same-cycle-binding',
    witness: 'periods',
    assertion: 'period binding',
    before: 'link: (file: string, name: string) => links.get(slot(file, name)),',
    after: 'link: (_file: string, name: string) => [...links.values()].find(l=>l.name===name),',
  },
  {
    id: 'first-origin-evidence',
    entry: propagation,
    file: impact,
    witness: pair,
    assertion: 'impact direct sites',
    before: 'direct: directEvidence(g, roots)',
    after: 'direct: directEvidence(g, new Set([...roots].slice(0,1)))',
  },
  {
    id: 'hide-contract-warning',
    entry: propagation,
    file: 'packages/query/src/walk.ts',
    variant: 'period-correction',
    witness: 'flow:sales/048',
    assertion: 'contract warnings',
    before: "if (rule.precision !== 'widened') continue",
    after: "if (rule.precision !== 'widened' || issues.length) continue",
  },
  {
    id: 'joint-attribution',
    entry: propagation,
    file: impact,
    variant: 'exchange-consumers',
    witness: pair,
    assertion: 'pages by origin',
    before: '      pages,',
    after: '      pages: result.pages,',
  },
  {
    id: 'first-selector',
    entry: propagation,
    file: impact,
    witness: 'batch:repeat',
    assertion: 'origin count',
    before: 'const origins = selections.map',
    after: 'const origins = selections.slice(0,1).map',
  },
  {
    id: 'first-predecessor',
    entry: propagation,
    file: trace,
    witness: pair,
    assertion: 'pages by origin',
    before: 'record(t.to).incoming.push(t)',
    after: 'if (!record(t.to).incoming.length) record(t.to).incoming.push(t)',
  },
  {
    id: 'terminal-as-origin',
    entry: propagation,
    file: trace,
    witness: 'impact:reduceReview',
    assertion: 'paths by origin',
    before: 'root: symbolOf(root), mount',
    after: 'root: symbolOf(node), mount',
  },
  {
    id: 'no-cross-package',
    entry: propagation,
    file: 'packages/query/src/walk.ts',
    variant: 'review-reuse',
    witness: 'impact:carrierAppeal',
    assertion: 'impact pages',
    before: 'for (const edge of g.outbound(id)) {',
    after:
      "for (const edge of g.outbound(id)) { if (g.symbol(edge.to).file.split('/')[1] !== g.symbol(id).file.split('/')[1]) continue",
  },
  {
    id: 'discard-graph-gap',
    entry: propagation,
    file: 'packages/query/src/results.ts',
    variant: 'jsx-member',
    witness: 'impact:refundPrincipal',
    assertion: 'query status',
    before: 'const graphDiagnostics = outside ? [] : g.diagnostics',
    after: 'const graphDiagnostics = []',
  },
  {
    id: 'binding-used',
    entry: references,
    file: refs,
    witness: 'refs:legacyCeiling',
    assertion: 'import binding',
    before: 'used: g.via(b.id).some(isValueUse)',
    after: 'used: true',
  },
  {
    id: 'hide-star',
    entry: references,
    file: refs,
    variant: 'transparent-barrel',
    witness: 'refs:refundPrincipal',
    assertion: 'public forwarding',
    before: 'forwards.add(entry)',
    after: 'if (!entry.star) forwards.add(entry)',
  },
  {
    id: 'one-ref-per-line',
    entry: references,
    file: refs,
    variant: 'repeat-jsx',
    witness: 'refs:Money',
    assertion: 'direct use sites',
    before: 'const direct = directEvidence(g, roots)',
    after:
      'const direct = directEvidence(g, roots).filter((r,i,all) => all.findIndex(s=>s.file===r.file && s.line===r.line)===i)',
  },
  {
    id: 'lose-aliased-read',
    entry: references,
    file: refs,
    witness: 'refs:refundPrincipal',
    assertion: 'direct use sites',
    before: 'const direct = directEvidence(g, roots)',
    after:
      'const direct = directEvidence(g, roots).filter(r => !r.binding || r.binding.imported===r.binding.local)',
  },
  {
    id: 'same-display-name',
    entry: jsx,
    file: components,
    variant: 'switch-badge',
    witness: 'jsx:/refund/quote',
    assertion: 'render sites',
    before: 'null : g.symbol(r.source)',
    after: 'null : g.snapshot.symbols.find(s=>s.name===g.symbol(r.source).name)',
  },
  {
    id: 'single-render',
    entry: jsx,
    file: components,
    witness: 'jsx:/finance/reconcile',
    assertion: 'render sites',
    before: ".filter((r) => r.usage === 'jsx')",
    after: ".filter((r) => r.usage === 'jsx').slice(0,1)",
  },
  {
    id: 'props-as-render',
    entry: jsx,
    file: components,
    witness: 'jsx:/ops/review',
    assertion: 'render sites',
    before: ".filter((r) => r.usage === 'jsx')",
    after: ".filter((r) => r.usage === 'jsx' || r.usage==='read')",
  },
  {
    id: 'shadowed-const',
    entry: 'producer',
    file: 'packages/language-javascript/src/references.ts',
    witness: 'impact:claimBudget',
    assertion: 'impact pages',
    before: 'if (binding && !binding.scope.path.isProgram()) {',
    after: "if (binding && binding.kind !== 'const' && !binding.scope.path.isProgram()) {",
  },
]

async function observe(f, subject, folder, mutate) {
  await compileFault(f, folder, mutate)
  let snapshot = subject.snapshot
  if (f.entry === 'producer') {
    snapshot = join(folder, mutate ? 'mutated.json' : 'control.json')
    execFileSync(
      process.execPath,
      [join(folder, 'depfox.js'), 'build', '--root', subject.root, '--out', snapshot],
      { cwd: folder },
    )
  }
  return probe(folder, snapshot, subject.gold, f.witness)
}

async function test(f, subject, result) {
  const folder = join(subject.work, 'mutation-' + f.id)
  cpSync(subject.dist, folder, { recursive: true })
  writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
  const control = await observe(f, subject, folder, false)
  assert(control.records, 'Original did not pass: ' + JSON.stringify(control.failure))
  result.control = 'passed'
  const { failure } = await observe(f, subject, folder, true)
  if (!failure) return 'escaped'
  result.failure = failure
  if (failure.id !== f.witness || failure.assertion !== f.assertion) return 'wrong-witness'
  return 'detected'
}

export async function challenge(subjects, log, save) {
  for (const f of faults) {
    const variant = f.variant ?? 'original'
    const row = { id: f.id, variant, witness: f.witness, assertion: f.assertion }
    log.push(row)
    try {
      row.status = await test(f, subjects.get(variant), row)
    } catch (error) {
      row.status = 'invalid'
      row.error = String(error.stack)
    }
    save()
    console.log(row.status, f.id, row.witness)
  }
  assert.deepEqual(
    log.filter((r) => r.status !== 'detected').map((r) => r.id),
    [],
    'Incomplete mutation evidence',
  )
}
