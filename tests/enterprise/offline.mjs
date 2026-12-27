import { resolve, dirname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { audit } from './source.mjs'

export function offline(dir, dist, model) {
  const graph = join(dir, 'graph.json')
  const entry = resolve('tests/enterprise/queries.mjs')
  const files = [
    entry,
    resolve('tests/enterprise/amount-contract.mjs'),
    resolve('tests/contracts/evidence.mjs'),
    graph,
    ...['index', 'consumers/impact', 'consumers/refs', 'consumers/components'].map((p) =>
      join(dist, p + '.js'),
    ),
  ]
  const gold = JSON.parse(readFileSync('samples/react-enterprise/expected.json', 'utf8'))
  const wide = model.stats.books === 32
  gold.fields = model.groups
  gold.extraChannels = wide ? ['partner', 'wholesale', 'overseas'] : []
  const text = execFileSync(
    process.execPath,
    [
      '--max-old-space-size=10240',
      '--permission',
      ...files.map((p) => '--allow-fs-read=' + p),
      entry,
      dist,
      graph,
    ],
    {
      cwd: dir,
      stdio: 'pipe',
      env: { ...process.env, NODE_OPTIONS: '' },
      input: JSON.stringify(gold),
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    },
  )
  const report = JSON.parse(text)
  assert.equal(report.contracts.length, wide ? 4096 : 1024)
  assert.equal(report.fields.diamonds, model.stats.fieldDiamonds)
  assert.equal(report.fields.origins, model.stats.modules * 2)
  writeFileSync(join(dir, 'offline.json'), JSON.stringify(report, null, 2) + '\n')
  const { contracts, ...stats } = report
  console.log('Checked', contracts.length, 'workflows', stats)
  return report
}
if (process.argv[1] === import.meta.filename) {
  const dir = resolve(process.argv[2])
  const dist = dirname(resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js'))
  const { root } = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
  const model = audit(root, process.argv[3])
  const report = offline(dir, dist, model)
  if (process.argv.includes('--precision')) assert.deepEqual(report.precisionGaps, [])
}
