import { challenges, probe, witnesses } from './corpus/challenges.mjs'
// Diagnostic experiment. Mutate a single source in esbuild's memory and run
// real external observers against a temporary distribution. Never edit the checkout.
import { compileFault } from './corpus/compile-fault.mjs'
import { mkdirSync, mkdtempSync, cpSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const base = resolve('packages/cli/dist')
// Use the unmodified engineering test and let ESLint discover each configuration
// from an isolated working directory under the existing node_modules tree.
function probeConfig(fault) {
  mkdirSync('.depfox', { recursive: true })
  const dir = mkdtempSync(resolve('.depfox/lint-control-'))
  const source = readFileSync(fault.file, 'utf8')
  assert.equal(source.split(fault.before).length, 2, fault.file)
  const config = join(dir, fault.file)
  writeFileSync(config, source)
  probe(fault, dir, false)
  writeFileSync(config, source.replace(fault.before, fault.after))
  probe(fault, dir, true)
}

async function challenge(fault) {
  if (fault.file === 'eslint.config.js') return probeConfig(fault)
  const dir = mkdtempSync(join(tmpdir(), 'depfox-observer-'))
  if (fault.entry) cpSync(base, dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
  for (const mutated of [false, true]) {
    await compileFault(fault, dir, mutated)
    for (const row of witnesses(fault)) probe({ ...fault, ...row }, dir, mutated)
  }
}
for (const fault of challenges) {
  await challenge(fault)
  for (const row of witnesses(fault))
    console.log(row.witness, 'rejected', fault.id, 'at', row.check)
}

if (process.env.DEPFOX_MUTATION_REPORT) {
  writeFileSync(
    process.env.DEPFOX_MUTATION_REPORT,
    JSON.stringify(Object.fromEntries(challenges.map((f) => [f.id, witnesses(f)]))),
    { flag: 'wx' },
  )
}
