import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { finalize, open } from '@depfox/core'
import { test, expectValue } from '../../../tests/contracts/scenario.mjs'
import { commit, git } from '../../../tests/integration/workspace-fixture.ts'
import { gitProvider, hunks } from './index.ts'

// Git 负责找变更区间。旧侧声明由调用者提供的语言适配器定位。
function checkBranchRanges() {
  const root = mkdtempSync(join(tmpdir(), 'depfox-git-ranges-'))
  const file = 'prices.js'
  const source = (value: number) =>
    `export const tax = ${value}\nexport const unchanged = 4\nexport const fee = ${value}\n`
  git(root, 'init', '-q', '-b', 'main/topic')
  writeFileSync(join(root, file), source(1))
  const base = commit(root)
  writeFileSync(join(root, file), source(2))
  const revision = commit(root)
  git(root, 'config', 'diff.interHunkContext', '4')
  const graph = open(
    finalize({
      meta: {
        schemaVersion: 5,
        source: { kind: 'commit', head: revision, prefix: '.', contentId: 'sample' },
        analysis: { analyzer: 'test', language: 'test', plugins: [] },
        snapshotId: 'pending',
        revision,
        roots: ['.'],
        excluded: [],
        plugins: [],
        target: 'default',
      },
      packages: [],
      files: [{ file, hash: 'prices', lines: 3, packageRoot: null }],
      anchors: [],
      symbols: [],
      references: [],
      edges: [],
      facts: [],
      requests: [],
      imports: [],
      exports: [],
      links: [],
      diagnostics: [],
    }),
  )
  const oldLines: number[] = []
  const provider = gitProvider(root, {
    accepts: (name) => name === file,
    previous(_graph, _changes, path, code, ranges) {
      assert.equal(path, file)
      assert.equal(code, source(1))
      oldLines.push(...ranges.map((r) => r.oldLine))
    },
  })
  // main/topic 不是 main。静默用它和自身比较会错误地得到零变更。
  assert.throws(() => provider.provide(graph, {}), /Specify --base/)
  const changes = provider.provide(graph, { base })
  assert.deepEqual(changes.selectors, [
    { file, line: 1, end: 1 },
    { file, line: 3, end: 3 },
  ])
  assert.deepEqual(oldLines, [1, 3])
}

await test('Replacement hunks keep both sides including an adjacent deletion', () => {
  expectValue('git.hunks', hunks('@@ -1,2 +1 @@\n-old\n-b\n+b'), [
    { oldLine: 1, oldEnd: 2, line: 1, end: 1 },
  ])
  checkBranchRanges()
})
