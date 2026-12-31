import assert from 'node:assert/strict'
import { m15Plan } from './m15-plan.mjs'
import { readCases } from '../tests/contracts/ledger.mjs'
// A successful test process alone does not prove that every expected case ran.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, mkdtempSync, copyFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { verifyCoverage } from './coverage.mjs'

const patterns = {
  m15: 'tests/m15/*.test.mjs',
  behavior: 'tests/behavior/*.test.mjs',
  integration: 'tests/integration/*.test.ts',
  unit: 'packages/**/src/*.test.ts',
  realworld: 'tests/realworld.test.ts',
  matrix: 'tests/matrix/index.test.ts',
}
const suite = process.argv[2]
if (!Object.hasOwn(patterns, suite)) throw new Error('Unknown suite ' + suite)
if (process.env.DEPFOX_MATRIX_CASE)
  throw new Error('Single-case filters are only allowed with pnpm test:matrix')
const run = process.env.DEPFOX_CLI ? 'installed' : 'workspace'
const dir = resolve('.depfox', 'verification', run)
mkdirSync(dir, { recursive: true })
const prefix = resolve(dir, suite)
// An interrupted run must be distinguishable from the last completed inventory.
const started = new Date().toISOString()
function record(status) {
  writeFileSync(prefix + '.status.json', JSON.stringify({ suite, run, started, status }))
}
record('running')
process.on('exit', (code) => record(code === 0 ? 'passed' : 'failed'))
const report =
  suite === 'matrix' ? resolve(mkdtempSync(resolve(dir, 'matrix-')), 'cases.json') : undefined
const observations = mkdtempSync(resolve(dir, suite + '-observations-'))
const args = ['--test', '--test-reporter=tap', patterns[suite]]
if (suite !== 'behavior') args.unshift('--import', 'tsx')
const result = spawnSync(process.execPath, args, {
  env: { ...process.env, DEPFOX_OBSERVATIONS: observations, DEPFOX_MATRIX_REPORT: report },
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
if (result.error) throw result.error
writeFileSync(prefix + '.tap', result.stdout + '\n' + result.stderr)
if (report && existsSync(report)) copyFileSync(report, prefix + '.json')
const names = [...result.stdout.matchAll(/^ok \d+ - (.*)$/gm)].map((m) => m[1])
console.log(run, suite, names.length + ' passing tests', prefix + '.tap')
if (
  result.status !== 0 ||
  !names.length ||
  /^# (?:fail|skipped|todo|cancelled) [1-9]/m.test(result.stdout)
) {
  for (const failure of result.stdout.matchAll(/^not ok [\s\S]*?^ {2}\.\.\./gm))
    console.error(failure[0])
  console.error(result.stderr)
  throw new Error('Failed, missing, cancelled or skipped tests. See ' + prefix + '.tap')
}
if (report && !existsSync(report)) throw new Error('Missing matrix execution report')
if (suite === 'm15') {
  assert.deepEqual([...names].sort(), m15Plan())
  writeFileSync(prefix + '.json', JSON.stringify(names, null, 2))
  process.exit(0)
}
verifyCoverage(suite, names)
const checked = readCases(observations, suite, names)
writeFileSync(prefix + '.observations.json', JSON.stringify(checked, null, 2))
if (suite !== 'matrix') writeFileSync(prefix + '.json', JSON.stringify(names, null, 2))
