import { verifyExecution } from '../../tests/corpus/proofs.mjs'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { archive, unpack } from '../../tests/corpus/assets.ts'
import { exact, planned, semantics } from '../../tests/corpus/plan.mjs'

const mode = process.argv[2] ?? 'verify'
assert(['verify', 'audit', 'mutations', 'acceptance'].includes(mode))
const cli = resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js')
const dist = dirname(cli)
const work = mkdtempSync(join(tmpdir(), 'depfox-v2-'))
const target = process.env.DEPFOX_CLI ? 'installed' : 'workspace'
const report = resolve('.depfox/verification', target, 'corpus-' + mode + '.json')
mkdirSync(dirname(report), { recursive: true })
const sources = ['positive-corpus', 'semantic', 'mesh', 'boundary']
const plan = planned()
const log = {
  mode,
  work,
  cli,
  platform: process.platform,
  node: process.version,
  started: new Date().toISOString(),
  status: 'running',
  audit: {},
  results: {},
  excluded: semantics().excluded,
}
const save = () => writeFileSync(report, JSON.stringify(log))
const path = (name) => join(work, name)
const graph = (name) => path(name + '.json')
const model = (name) => join(path(name), 'model.json')
const verifier = (name) =>
  resolve('tests/corpus/verify' + (name === 'positive-corpus' ? '' : '-' + name) + '.mjs')

function run(args, env = {}) {
  return execFileSync(process.execPath, args, {
    encoding: 'utf8',
    stdio: 'pipe',
    maxBuffer: 128 * 1024 * 1024,
    env: { ...process.env, ...env },
  })
}
function audit() {
  for (const name of [...sources, 'graph', 'git-fixtures', 'mesh-patches']) unpack(name, path(name))
  for (const name of ['positive-corpus', 'semantic', 'mesh']) {
    const auditFile = name === 'positive-corpus' ? 'source' : name + '-source'
    const observed = JSON.parse(run([verifier(auditFile), path(name)]))
    console.log(name, 'source audit', observed)
    log.audit[name] = observed
  }
  unpack('mesh', path('overlap'))
  cpSync(resolve('samples/corpus/overlap'), path('overlap'), { recursive: true })
  log.audit.overlap = JSON.parse(run([verifier('mesh-source'), path('overlap'), 'overlap']))
  const esm = archive('esm')
  assert.equal(esm.size, 22248)
  log.audit.esm = { files: esm.size, verification: 'native probes in test:matrix' }
}
function build() {
  for (const name of [...sources, 'overlap']) {
    const stats = JSON.parse(run([cli, 'build', '--root', path(name), '--out', graph(name)]))
    log.audit[name] = {
      ...log.audit[name],
      files: stats.files,
      edges: stats.edges,
      references: stats.references,
    }
  }
}
function query(name, distribution = dist, id = name) {
  const result = path(id + '.results.json')
  let args = [verifier(name), model(name), graph(name), distribution]
  if (name === 'graph') args = ['--import', 'tsx', verifier(name), model(name), distribution]
  if (name === 'git') args = [verifier(name), work, distribution]
  if (name === 'overlap') args = [verifier(name), graph('mesh'), graph('overlap'), distribution]
  if (name === 'scope') args = [verifier(name), path('mesh'), distribution]
  let error
  try {
    run(args, { DEPFOX_CORPUS_RESULT: result })
  } catch (e) {
    error = e
  }
  if (error && (!error.stdout || error.status !== 1)) throw error
  const ledger = JSON.parse(readFileSync(result, 'utf8'))
  assert.equal(ledger.name, name)
  exact(
    plan[name],
    ledger.results.map((r) => r.id),
    name,
  )
  const failures = ledger.results.filter((r) => !r.passed)
  assert.equal(!!error, failures.length > 0)
  console.log(id, ledger.results.length, 'observations,', failures.length, 'failures')
  if (distribution !== dist) return failures
  log.results[name] = ledger.results
  log.audit[name] = { ...log.audit[name], ...ledger.metrics }
  if (error) throw error
  log.audit[name].contracts = verifyExecution(name, ledger.results)
}
save()
try {
  audit()
  if (mode !== 'audit') {
    build()
    const suites =
      mode !== 'mutations'
        ? Object.keys(plan)
        : ['positive-corpus', 'semantic', 'mesh', 'graph', 'boundary', 'overlap']
    for (const name of suites) query(name)
    if (mode === 'mutations' || mode === 'acceptance') {
      const { mutate } = await import('./mutations.mjs')
      log.mutations = mutate({ work, dist, query, verifier, run, baseline: log.results })
    }
  }
  log.status = 'passed'
} catch (e) {
  log.status = 'failed'
  log.error = String(e)
  if (e.stderr) console.error(e.stderr)
  throw e
} finally {
  save()
  console.log(report)
}
