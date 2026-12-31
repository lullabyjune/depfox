// Same pages and graph size, wrong business dependency. Only change a private
// temporary copy after obtaining the model from the original frozen project.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { unpack } from '../../tests/corpus/assets.ts'
import { audit } from '../../tests/enterprise/source.mjs'
import { offline } from '../../tests/enterprise/offline.mjs'

const cli = resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js')
const work = mkdtempSync(join(tmpdir(), 'depfox-field-control-'))
const project = join(work, 'system')
const fixture = resolve('samples/react-enterprise')
unpack('workflows', project, join(fixture, 'workflow-v1'))
cpSync(join(fixture, 'system'), project, { recursive: true, force: false, errorOnExist: true })
const model = audit(project, 'daily')
const file = 'packages/sales/direct/review000.js'
const declaration = 'releaseInvoice0'

function invoke(...args) {
  return JSON.parse(execFileSync(process.execPath, [cli, ...args], { cwd: work, encoding: 'utf8' }))
}
function observe(dir) {
  mkdirSync(dir)
  const snapshot = join(dir, 'graph.json')
  const { symbols, edges, references, diagnostics } = invoke(
    'snapshot',
    '--root',
    project,
    '-o',
    snapshot,
  )
  assert.deepEqual(diagnostics, [])
  const { pages } = invoke(
    'consume',
    'impact',
    '--snapshot',
    snapshot,
    '--file',
    file,
    '--declaration',
    declaration,
  )
  return { symbols, edges, references, pages }
}

const original = join(work, 'original')
const before = observe(original)
offline(original, dirname(cli), model)
const path = join(project, file)
const text = readFileSync(path, 'utf8')
const prior = 'Math.min(hold(doc), withheld(doc))'
assert.equal(text.split(prior).length, 2)
writeFileSync(path, text.replace(prior, 'Math.min(hold(doc), disputed(doc))'))
const changed = join(work, 'changed')
assert.deepEqual(observe(changed), before)
assert.throws(
  () => offline(changed, dirname(cli), model),
  (error) => {
    const reason = String(error.stderr)
    return (
      error.status === 1 &&
      reason.includes('ERR_ASSERTION') &&
      reason.includes(file + '#' + declaration) &&
      reason.includes('@ops/workflow:withheld') &&
      reason.includes('@ops/workflow:disputed')
    )
  },
)
console.log('Detected the changed deduction at', file, declaration, 'despite identical', before)
