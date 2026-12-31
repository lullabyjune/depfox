// Recompile one module per control and fault. A crash or an unrelated failed
// assertion never qualifies as evidence that an observation detects the defect.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compileFault } from './corpus/compile-fault.mjs'

const faults = [
  {
    test: 'source',
    name: 'G03',
    check: 'git.untracked',
    entry: 'build',
    file: 'packages/provider-git/src/workspace.ts',
    before: "'--others',",
    after: '',
  },
  {
    test: 'runtime',
    name: 'R01',
    check: 'runtime.explicit',
    entry: 'depfox',
    file: 'packages/runtime/src/args.ts',
    before: 'values[key] ?? opt.default',
    after: 'opt.default ?? values[key]',
  },
  {
    test: 'feature',
    name: 'F03 · cycle',
    check: 'feature.paths',
    entry: 'consumers/impact',
    file: 'packages/consumers/impact/src/index.ts',
    before: 'featurePathIds: matches.map',
    after: 'featurePathIds: matches.slice(0,1).map',
  },
  {
    test: 'report',
    name: 'H01 · shared',
    check: 'report.origins',
    entry: 'renderers',
    file: 'packages/renderers/src/text.ts',
    before: 'origin: i + 1, path:',
    after: 'origin: 1, path:',
  },
]
const evidence = { started: new Date().toISOString(), status: 'running', detected: [] }
const root = '.depfox/verification/workspace'
mkdirSync(root, { recursive: true })
const save = () => writeFileSync(join(root, 'm15-faults.json'), JSON.stringify(evidence, null, 2))
save()
for (const fault of faults) {
  const dir = mkdtempSync(join(tmpdir(), 'depfox-m15-fault-'))
  cpSync('packages/cli/dist', dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
  for (const mutated of [false, true]) {
    await compileFault(fault, dir, mutated)
    const result = spawnSync(
      process.execPath,
      [
        '--test',
        '--test-reporter=tap',
        '--test-name-pattern=^' + fault.name,
        'tests/m15/' + fault.test + '.test.mjs',
      ],
      { env: { ...process.env, DEPFOX_CLI: join(dir, 'depfox.js') }, encoding: 'utf8' },
    )
    assert.ifError(result.error)
    const log = result.stdout + result.stderr
    assert.equal(result.status, Number(mutated), log)
    assert.match(log, /^# tests 1$/m, log)
    assert(log.includes((mutated ? 'not ok' : 'ok') + ' 1 - ' + fault.name), log)
    if (!mutated) continue
    assert.match(log, /code: 'ERR_ASSERTION'/, log)
    assert(log.includes(fault.check), log)
  }
  console.log(fault.name, 'detected', fault.check)
  evidence.detected.push(fault.check)
  save()
}
evidence.status = 'passed'
save()
