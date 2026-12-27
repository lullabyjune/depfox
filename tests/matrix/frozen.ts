import assert from 'node:assert/strict'
import type { Example } from '../../samples/esm-matrix/case.ts'
import { archive } from '../corpus/assets.ts'
import { expectedIds } from '../../samples/esm-matrix/manifest.ts'

type Batch = { name: string; cases: Omit<Example, 'files'>[] }
const files = archive('esm')
const manifest = JSON.parse(files.get('manifest.json')!) as {
  batches: Batch[]
  expectedIds: string[]
}
assert.deepEqual(manifest.expectedIds, expectedIds)
assert.equal(manifest.batches.length, 138)

export const examples: Example[] = []
export const probes = new Map<string, string>()
export const packages = new Map<string, string>()
const sources = new Map<string, Record<string, string>>()
for (const [path, text] of files) {
  const [batch, id, name] = path.split('/')
  if (batch === 'probes' || !name) continue
  const key = batch + '/' + id
  const group = sources.get(key) ?? {}
  group[name] = text
  sources.set(key, group)
}
for (const batch of manifest.batches) {
  for (const row of batch.cases) {
    const input = sources.get(batch.name + '/' + row.id)
    assert(input?.['screen.tsx'], row.id)
    const pkg = files.get(batch.name + '/package.json')
    assert(pkg)
    packages.set(row.id, pkg)
    examples.push({ ...row, files: input })
    if (row.issues?.length) continue
    const probe = files.get('probes/' + batch.name + '/' + row.id + '.mjs')
    assert(probe, row.id)
    probes.set(row.id, probe)
  }
}
assert.equal(probes.size, 1580)
