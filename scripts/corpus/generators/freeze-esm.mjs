// One-time migration of the existing DepFox 1876-grid matrix. No new expected values recorded from DepFox output.
import { resolve, join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
const repo = resolve(process.argv[2] ?? '.'),
  root = resolve(process.argv[3] ?? 'esm')
if (existsSync(root)) throw Error('refuse to overwrite corpus')
const get = (p) => import(pathToFileURL(resolve(repo, p)).href)
const { diamonds, triples } = await get('samples/esm-matrix/stars.ts')
const { relays } = await get('samples/esm-matrix/relay.ts')
const { nativeCases } = await get('samples/esm-matrix/native.ts')
const { screen } = await get('samples/esm-matrix/case.ts')
const { expectedIds } = await get('samples/esm-matrix/manifest.ts')
const examples = [...diamonds(), ...relays(), ...nativeCases, ...triples]
assert.deepEqual([...examples.map((c) => c.id)].sort(), [...expectedIds].sort())
const shared = examples.filter((c) => !c.isolated)
const batches = []
for (let i = 0; i < shared.length; i += 36) batches.push(shared.slice(i, i + 36))
for (const c of examples) if (c.isolated) batches.push([c])
const index = []
const write = (p, s) => {
  const f = join(root, p)
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f, s)
}
for (let i = 0; i < batches.length; i++) {
  const name = 'batch-' + String(i).padStart(3, '0')
  write(
    name + '/package.json',
    JSON.stringify({ type: 'module', dependencies: { 'react-router-dom': '6.0.0' } }),
  )
  const cases = []
  for (const c of batches[i]) {
    for (const [file, text] of Object.entries(screen(c)))
      write(name + '/' + c.id + '/' + file, text)
    const { files, ...model } = c
    assert(files)
    cases.push(model)
    if (!c.issues?.length)
      write(
        'probes/' + name + '/' + c.id + '.mjs',
        c.read + '; export const value=' + (c.tag ?? 'Render'),
      )
  }
  index.push({ name, cases })
}
write('manifest.json', JSON.stringify({ version: 1, expectedIds, batches: index }, null, 2))
console.log({ batches: batches.length, cases: examples.length })
