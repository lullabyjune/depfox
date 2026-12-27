// Migration audit only. Compare frozen files to the reviewed, pre-migration templates.
import assert from 'node:assert/strict'
import { archive } from '../../tests/corpus/assets.ts'
import { screen } from '../../samples/esm-matrix/case.ts'
import { expectedIds } from '../../samples/esm-matrix/manifest.ts'
import { nativeCases } from '../../samples/esm-matrix/native.ts'
import { relays } from '../../samples/esm-matrix/relay.ts'
import { diamonds, triples } from '../../samples/esm-matrix/stars.ts'
const files = archive('esm')
const { batches, expectedIds: ids } = JSON.parse(files.get('manifest.json'))
files.delete('manifest.json')
assert.deepEqual(ids, expectedIds)
const cases = new Map(
  [...diamonds(), ...relays(), ...nativeCases, ...triples].map((c) => [c.id, c]),
)
function compare(path, text) {
  assert.equal(files.get(path), text, path)
  files.delete(path)
}
for (const { name, cases: rows } of batches) {
  compare(
    name + '/package.json',
    JSON.stringify({ type: 'module', dependencies: { 'react-router-dom': '6.0.0' } }),
  )
  for (const row of rows) {
    const original = cases.get(row.id)
    const { files: input, ...metadata } = original
    assert(input)
    assert.deepEqual(metadata, row)
    cases.delete(row.id)
    for (const [file, text] of Object.entries(screen(original)))
      compare(name + '/' + row.id + '/' + file, text)
    if (!row.issues?.length)
      compare(
        'probes/' + name + '/' + row.id + '.mjs',
        row.read + '; export const value=' + (row.tag ?? 'Render'),
      )
  }
}
assert.equal(files.size, 0)
assert.equal(cases.size, 0)
console.log(ids.length, 'ESM cases match, including all files, expectations and native probes')
