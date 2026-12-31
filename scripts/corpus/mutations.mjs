import { join } from 'node:path'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

export const faults = [
  {
    id: 'impact.firstPath',
    entry: 'impact',
    before: '...summary(g, origins, issues), ...result, direct:',
    after:
      '...summary(g, origins, issues), ...result, paths:result.paths.filter(p=>p.root===origins[0]?.ids[0]), direct:',
    contract: 'impact.batch',
    witnesses: {
      graph: '0 batch 0 1',
      'positive-corpus': 'named-00 multi-origin impact',
      semantic: 'function-named-unused-0 sibling negative + batches',
      mesh: 'batch 0',
    },
  },
  {
    id: 'refs.repeat',
    entry: 'refs',
    before: '...summary(g, origins, issues), direct,',
    after: '...summary(g, origins.map(()=>origins[0]), issues), direct,',
    contract: 'refs.origins',
    witnesses: {
      'positive-corpus': 'named-00 multi-origin refs',
      graph: '0 batch 0 1',
      semantic: 'function-named-unused-0 repeated and missing refs',
      boundary: 'missing-file sibling unaffected by gap',
    },
  },
  {
    id: 'components.owner',
    entry: 'components',
    before: 'component: r.source === null ? null : g.symbol(r.source)',
    after: 'component: r.source === null ? null : {...g.symbol(r.source),id:r.owner}',
    contract: 'components.identity',
    witnesses: {
      graph: '1 shared components',
      'positive-corpus': 'named-00 shared mount components',
      semantic: 'function-named-jsx-0 page components',
      boundary: 'missing-file confirmed sibling mount',
    },
  },
  {
    id: 'impact.line',
    entry: 'impact',
    before: 'via = evidence(g, step.evidence);',
    after: 'via = evidence(g, step.evidence); if(via.usage==="call") via={...via,line:via.line+1};',
    contract: 'impact.path',
    witnesses: {
      semantic: 'function-named-call-0 impact',
      mesh: 'impact 0',
      overlap: 'partial ab',
    },
  },
  {
    id: 'components.empty',
    entry: 'components',
    before: 'status: missing ? "unknown-page" :',
    after: 'status: missing ? "zero" :',
    contract: 'components.identity',
    witnesses: { semantic: 'unmounted page' },
  },
  {
    id: 'impact.mount',
    entry: 'impact',
    before: 'const result = { files, symbols, pages, paths, widened,',
    after:
      'const result = { files, symbols, pages, paths: paths.filter((p,i,ps)=>ps.findIndex(q=>q.root===p.root&&q.mount.data.path===p.mount.data.path)===i), widened,',
    contract: 'impact.explanations',
    witnesses: { 'positive-corpus': 'named-01 impact 1', graph: '1 single 1' },
  },
  {
    id: 'reader.handle',
    entry: 'index',
    before: 'Object.freeze({ snapshotId, symbolId: ',
    after: 'Object.freeze({ snapshotId, symbolId: 1 + ',
    contract: 'reader.occurrences',
    witnesses: { semantic: 'function-named-jsx-0 reader evidence' },
  },
  {
    id: 'refs.first',
    contract: 'refs.origins',
    suite: 'positive-corpus',
    entry: 'refs',
    before: 'locate(g, selectors);',
    after: 'locate(g, selectors.slice(0,1));',
    witness: 'named-00 multi-origin refs',
  },
  {
    id: 'components.first',
    contract: 'mount.owners',
    suite: 'positive-corpus',
    entry: 'components',
    before: 'if (reg?.path === input) mounts.push(fact);',
    after: 'if (reg?.path === input && !mounts.length) mounts.push(fact);',
    witness: 'named-00 shared mount components',
  },
  {
    id: 'components.merge',
    contract: 'components.identity',
    suite: 'semantic',
    entry: 'components',
    before: 'g.uses(id).filter((r) => r.usage === "jsx")',
    after:
      'g.uses(id).filter((r) => r.usage === "jsx").filter((r,i,rs)=>rs.findIndex(x=>x.line===r.line && x.source===r.source)===i)',
    witness: 'function-named-jsx-twice-0 page components',
  },
  {
    id: 'impact.truncate',
    contract: 'impact.explanations',
    suite: 'mesh',
    entry: 'impact',
    before: 'stats.states++;',
    after: 'stats.states++; if(stats.states>32) break;',
    witness: 'impact 0',
  },
]
export const damage = [
  {
    id: 'fixture.call',
    dir: 'mesh',
    file: 'packages/p0/src/N0001.ts',
    before: 'N0000(depth-1)',
    after: '1',
    witness: 'N0001.ts',
  },
  {
    id: 'fixture.shadow',
    dir: 'semantic',
    file: 'src/function-named-shadow-0/app.tsx',
    before: 'Target(Source:any){return <Source/>}',
    after: 'Target(){return null}',
    witness: 'function-named-shadow-0',
  },
]

function inject(file, { id, before, after }) {
  const original = readFileSync(file, 'utf8')
  assert.equal(original.split(before).length, 2, id + ' injection site changed')
  writeFileSync(file, original.replace(before, after))
}
export function mutate({ work, dist, query, verifier, run, baseline }) {
  const report = {}
  for (const fault of faults) {
    const copy = join(work, fault.id)
    cpSync(dist, copy, { recursive: true })
    const entry = fault.entry === 'index' ? 'index.js' : join('consumers', fault.entry + '.js')
    inject(join(copy, entry), fault)
    const targets = fault.witnesses ?? { [fault.suite]: fault.witness }
    const suites = {}
    for (const [suite, witness] of Object.entries(targets)) {
      const original = baseline[suite].find((row) => row.id === witness)
      assert(
        original?.passed && original.contracts.includes(fault.contract),
        fault.id + ' unproven baseline',
      )
      const errors = query(suite, copy, fault.id + '-' + suite)
      assert(
        errors.every((r) => r.code === 'ERR_ASSERTION'),
        fault.id + ' invalid failure',
      )
      const found = errors.find((r) => r.id === witness)
      assert(found, fault.id + ' escaped ' + witness)
      assert(fault.contract, fault.id)
      assert.equal(found.contract, fault.contract, fault.id + ' failed an unrelated assertion')
      suites[suite] = { witness, contract: found.contract, detectedBy: errors.map((r) => r.id) }
    }
    report[fault.id] = { suites }
  }
  for (const fault of damage) {
    const copy = join(work, fault.id)
    cpSync(join(work, fault.dir), copy, { recursive: true })
    inject(join(copy, fault.file), fault)
    assert.throws(
      () => run([verifier(fault.dir + '-source'), copy]),
      (e) =>
        e.status === 1 && e.stderr.includes('AssertionError') && e.stderr.includes(fault.witness),
      fault.id + ' invalid or missed fixture failure',
    )
    report[fault.id] = { witness: fault.witness, suite: fault.dir + '-source' }
    console.log(fault.id, 'detected by source audit')
  }
  return report
}
