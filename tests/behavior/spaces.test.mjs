import assert from 'node:assert/strict'
import { test, expectValue } from '../contracts/scenario.mjs'
import { fixture } from './project.mjs'
import {
  relaySyntax,
  importSyntax,
  sideEffects,
  consumers,
  mount,
  namespaces,
  reads,
} from '../../samples/esm-edits/types.mjs'

const button = { file: 'lib.tsx', name: 'Button' }
const source = 'export const Button=()=>null\nexport default function Main(){return null}'
const router = "import {Route} from 'react-router-dom'"

function diagnose(hit) {
  return hit.diagnostics.map((issue) => [issue.file, issue.line, issue.code])
}

// Runtime visibility is decided by the two syntax boundaries, independently
// of the production resolver. A local value can coexist with an erased import.
function verifySpace(relay, entry, use, statement) {
  const files = {
    'lib.tsx': source,
    'screen.tsx': [router, statement, consumers[use], mount].join('\n'),
  }
  if (relay !== 'side') files['bar.ts'] = relaySyntax[relay]
  const g = fixture(files).graph()
  const hit = g.hit(button)
  const local = ['bare', 'empty', 'typeLocal', 'inlineLocal'].includes(entry)
  const noValue = !['named', 'star'].includes(relay)
  const issues = []
  if (entry === 'named' && noValue) issues.push(['screen.tsx', 2, 'unresolved-import'])
  if (use === 'runtime' && ['inline', 'type'].includes(entry))
    issues.push(['screen.tsx', 3, 'type-only-value'])
  const renders = use === 'runtime' && entry === 'named' && !noValue
  const expected = renders ? ['/p'] : []
  expectValue('space.pages', hit.pages, expected)
  assert.deepEqual(
    hit.paths.map((p) => p.mount.data.path),
    expected,
  )
  assert.deepEqual(g.direct(button), renders ? [['screen.tsx', 3, 'Page', 'jsx']] : [])
  expectValue('space.diagnostics', diagnose(hit), issues)
  const state = renders ? 'matched' : 'zero'
  assert.equal(hit.status, issues.length ? 'incomplete' : state)
  assert.equal(hit.origins[0].status, renders ? 'matched' : 'zero')
  if (!local) return
  const localButton = { file: 'screen.tsx', name: 'Button', mode: 'declaration' }
  assert.deepEqual(g.hit(localButton).pages, use === 'runtime' ? ['/p'] : [])
  assert.deepEqual(
    g.direct(localButton),
    use === 'runtime' ? [['screen.tsx', 4, 'Page', 'jsx']] : [],
  )
}

for (const relay of [...Object.keys(relaySyntax), 'side']) {
  const inputs = relay === 'side' ? sideEffects : importSyntax
  for (const [entry, statement] of Object.entries(inputs)) {
    for (const use of Object.keys(consumers)) {
      test(['TS', relay, entry, use].join('-') + ' · value flow through type boundaries', () => {
        verifySpace(relay, entry, use, statement)
      })
    }
  }
}

for (const [entry, statement] of Object.entries(namespaces)) {
  for (const [use, read] of Object.entries(reads)) {
    test(
      ['NS', entry, use].join('-') + ' · unsupported namespace preserves default sibling',
      () => {
        const page = entry === 'mixed' ? 'const Page=()=> <Main/>' : 'const Page=()=>null'
        const g = fixture({
          'lib.tsx': source,
          'screen.tsx': [router, statement, 'const value=' + read, page, mount].join('\n'),
        }).graph()
        const gap = g.hit(button)
        expectValue('unknown.locations', diagnose(gap), [
          ['screen.tsx', 2, 'unsupported-namespace'],
        ])
        assert.equal(gap.status, 'incomplete')
        assert.deepEqual(gap.pages, [])
        assert.deepEqual(g.direct(button), [])
        const main = { file: 'lib.tsx', name: 'Main' }
        assert.deepEqual(g.hit(main).pages, entry === 'mixed' ? ['/p'] : [])
        assert.deepEqual(
          g.direct(main),
          entry === 'mixed' ? [['screen.tsx', 4, 'Page', 'jsx']] : [],
        )
      },
    )
  }
}
