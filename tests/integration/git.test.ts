import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expectFailure, expectValue, test } from '../contracts/scenario.mjs'
import { build, diff, invoke, temporary } from '../helpers.ts'
import { commit, git } from './workspace-fixture.ts'

await test('R17 · Git options cannot invent a base or extend a change into a sibling page', () => {
  const root = temporary()
  const file = 'billing.tsx'
  function save(rate: number) {
    writeFileSync(
      join(root, file),
      `function Tax() { return <span>{${rate}}</span> }
function Audit() { return <span>Archived</span> }
function Fee() { return <span>{${rate}}</span> }
export const routes = <>
  <Route path="/tax" element={<Tax/>}/>
  <Route path="/audit" element={<Audit/>}/>
  <Route path="/fee" element={<Fee/>}/>
</>`,
    )
    return commit(root)
  }
  git(root, 'init', '-q', '-b', 'main/topic')
  const base = save(1)
  save(2)
  git(root, 'config', 'diff.interHunkContext', '4')
  const snapshot = build(root).file
  expectFailure(
    'git.mergeBase',
    () => invoke('impact', '--root', root, '--base', 'main'),
    /main|revision|commit|Git|branch/i,
  )
  const hit = diff(root, snapshot, base)
  expectValue('git.mergeBase', hit.changes.selectors, [
    { file, line: 1, end: 1 },
    { file, line: 3, end: 3 },
  ])
  expectValue('git.mergeBase', hit.pages, ['/fee', '/tax'])
  assert.deepEqual(hit.diagnostics, [])
  assert.throws(
    () =>
      invoke('components', '--snapshot', snapshot, '--page', '/tax', '--changes', 'ignored.json'),
    /--changes/,
  )
})
