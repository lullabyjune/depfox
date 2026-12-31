import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { verifyDistribution, verifyQuickStart } from './verify-distribution.mjs'

const dir = resolve(process.argv[2])
const node = (...args) => execFileSync(process.execPath, args, { cwd: dir, stdio: 'inherit' })
const name = JSON.parse(readFileSync('packages/cli/package.json', 'utf8')).name
const root = join(dir, 'node_modules', name)
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
assert.deepEqual(manifest.dependencies ?? {}, {})
verifyDistribution(root, manifest)
verifyQuickStart(dir, root, manifest)
const examples = ['build.mts', 'query.mts', 'evidence.mts', 'runtime.mts']
for (const file of examples) copyFileSync(resolve('samples/installed-sdk', file), join(dir, file))
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
node(
  tsc,
  '--module',
  'NodeNext',
  '--target',
  'ES2022',
  '--strict',
  '--noUncheckedIndexedAccess',
  '--exactOptionalPropertyTypes',
  ...examples,
)
mkdirSync(join(dir, 'business'))
writeFileSync(join(dir, 'business/orders.ts'), 'export const Price=1\nexport const Order=2\n')
node('evidence.mjs')
writeFileSync(
  join(dir, 'create.mjs'),
  `import {create} from './build.mjs'
import {writeFileSync} from 'node:fs'
writeFileSync('graph.json',create(process.argv[2]),{flag:'wx'})`,
)
node('create.mjs', resolve('samples/react-orders'))
writeFileSync(
  join(dir, 'check.mjs'),
  `import {check} from './query.mjs'
import {readFileSync} from 'node:fs'
check(readFileSync('graph.json','utf8'))`,
)
node('--permission', '--allow-fs-read=' + dir, 'check.mjs')
// The application and its config still exist next to shop.json. Grant access
// only to the SDK, this entry point and the snapshot, with no Git subprocess.
node(
  '--permission',
  '--allow-fs-read=' + join(dir, 'node_modules'),
  '--allow-fs-read=' + join(dir, 'runtime.mjs'),
  '--allow-fs-read=' + join(dir, 'quick-start/shop.json'),
  'runtime.mjs',
)
console.log('Installed SDK checks passed for ' + manifest.name + '@' + manifest.version)
