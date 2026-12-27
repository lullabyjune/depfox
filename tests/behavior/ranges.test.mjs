import { test, expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { fixture } from './project.mjs'
import { project } from '../../samples/esm-edits/branches.mjs'

// Edit positions are hand-labelled. Do not derive them from parsed DepFox records.
const expected = {
  local: [['/local-a'], ['/local-b']],
  forward: [['/public-a'], ['/public-b']],
  both: [
    ['/local-a', '/public-a'],
    ['/local-b', '/public-b'],
  ],
  unused: [[], []],
  named: [['/public-a'], ['/public-b']],
  star: [['/public-a'], ['/public-b']],
}
function edits(mode, format) {
  const [first, second] = expected[mode]
  const all = [...first, ...second].sort()
  if (format === 'inline') return [['line', 1, 1, all]]
  if (mode === 'star')
    return [
      ['star', 1, 1, all],
      ['source', 2, 2, all],
      ['whole', 1, 2, all],
    ]
  return [
    ['first', 2, 2, first],
    ['second', 3, 3, second],
    ['source', 4, 4, all],
    ['whole', 1, 4, all],
  ]
}
for (const mode of Object.keys(expected)) {
  for (const format of ['inline', 'split']) {
    let graph
    for (const [edit, line, end, pages] of edits(mode, format)) {
      test(
        ['D', mode, format, edit].join('-') + ' · exact branch selection and bypass exclusion',
        () => {
          graph ??= fixture(project(mode, format)).graph()
          const hit = graph.hit({ file: 'bridge.js', line, end })
          expectValue('range.changed', hit.pages, pages)
          assert.deepEqual(hit.origins[0].pages, pages)
          const mounted = hit.paths.map((path) => path.mount.data.path)
          expectValue('range.changedPath', [...new Set(mounted)].sort(), pages)
          assert.deepEqual(hit.diagnostics, [])
          assert.equal(hit.status, pages.length ? 'matched' : 'zero')
          for (const explanation of hit.paths) {
            const last = explanation.path.at(-1)
            assert.equal(last.symbol.file, explanation.mount.file)
            assert(last.via && last.via.usage === 'jsx')
            assert.equal(last.via.line, explanation.mount.data.path.endsWith('-a') ? 3 : 4)
          }
        },
      )
    }
  }
}
