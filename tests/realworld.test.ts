import { test, expectValue } from './contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { cpus } from 'node:os'
import { spawnSync } from 'node:child_process'
import { readFileSync, cpSync, copyFileSync } from 'node:fs'
import { parse } from '@depfox/core'
import { build, diff, impact, isolated, refs, temporary, cli, replace } from './helpers.ts'
import expected from '../samples/real-world/expected.json' with { type: 'json' }

function checkSharedPreview(s: string) {
  const preview = 'src/components/ArticlePreview.js'
  assert.deepEqual(impact(s, preview, 'ArticlePreview').pages, expected.previewPages)
  assert.deepEqual(
    refs(s, preview, 'default').direct.map((r) => [r.file, r.line]),
    [expected.previewUsage],
  )
}

await test('RealWorld · registration label vs other mounts, shared preview, attribution and replay', () => {
  const root = resolve(process.env.DEPFOX_REALWORLD ?? '.realworld')
  const { file: s, summary } = build(root, '--scope', 'src')
  const out = join(temporary(), 'changes.json')
  const { base, head, file, line, symbol } = expected
  assert.equal(summary.meta.revision, head)
  const branch = diff(root, s, '--base', base, '--out', out)
  assert.equal(branch.changes.mergeBase, base)
  assert.deepEqual(branch.changes.selectors, [{ file, line, end: line }])
  expectValue('holdout.pages', branch.pages, expected.pages)
  assert.deepEqual(branch.paths, impact(s, file, line).paths)
  assert.deepEqual(branch.paths, impact(s, file, symbol).paths)
  assert.deepEqual(
    branch.paths[0]?.path.map((step) => step.symbol.name),
    expected.path,
  )
  assert.equal(branch.paths[0]?.path[1]?.via?.line, expected.wrapperLine)
  expectValue(
    'holdout.pages',
    branch.paths.map((p) => [
      p.mount.file,
      p.mount.line,
      p.mount.data.path,
      p.path.map((step) => step.symbol.name),
    ]),
    [['src/components/App.js', expected.mountLine, '/register', expected.path]],
  )
  const g = parse(readFileSync(s, 'utf8'))
  checkMounts(g)
  assert.deepEqual(isolated(s, out)('impact', '--changes', 'changes.json'), branch)
  expectValue(
    'holdout.gaps',
    summary.diagnostics.map((d) => [d.code, d.file, d.line]),
    [
      ['unresolved-import', 'src/reducers/articleList.js', 11],
      ['unresolved-import', 'src/reducers/articleList.js', 12],
      ['unresolved-import', 'src/reducers/common.js', 14],
    ],
  )
  assert.equal(branch.status, 'incomplete')
  checkSharedPreview(s)
  const measured = spawnSync(
    process.execPath,
    [cli, 'impact', '--snapshot', s, '--file', file, '--symbol', symbol, '--metrics'],
    { encoding: 'utf8' },
  )
  assert.equal(measured.status, 0, measured.stderr)
  assert.deepEqual(JSON.parse(measured.stdout), impact(s, file, symbol))
  console.log(
    JSON.stringify({
      node: process.version,
      cpu: cpus()[0]?.model,
      ...summary,
      query: JSON.parse(measured.stderr) as unknown,
      stats: branch.stats,
    }),
  )
})

await test('A4 · RealWorld changing only the URL to an expression never attributes Register to /', () => {
  const source = resolve(process.env.DEPFOX_REALWORLD ?? '.realworld')
  const root = temporary()
  cpSync(join(source, 'src'), join(root, 'src'), { recursive: true })
  copyFileSync(join(source, 'package.json'), join(root, 'package.json'))
  replace(root, 'src/components/App.js', 'path="/register"', 'path={registerPath}')
  const graph = build(root, '--scope', 'src').file
  const hit = impact(graph, expected.file, expected.line)
  expectValue('holdout.pages', hit.pages, [])
  assert.equal(hit.status, 'incomplete')
  expectValue(
    'holdout.gaps',
    hit.diagnostics.filter((d) => d.code === 'unknown-route').map((d) => [d.file, d.line]),
    [['src/components/App.js', expected.mountLine]],
  )
  const uses = refs(graph, expected.file, 'default')
  assert(
    uses.direct.some((r) => r.file === 'src/components/App.js' && r.line === expected.mountLine),
  )
})
function checkMounts(g: ReturnType<typeof parse>) {
  const mounts = g.factsByKind('web.mount')
  assert.deepEqual(
    [
      ...new Set(
        mounts.map((f) => {
          assert.equal(typeof f.data.path, 'string')
          return f.data.path
        }),
      ),
    ].sort(),
    [...expected.pages, ...expected.excluded].sort(),
  )
  assert.equal(mounts.filter((m) => m.data.path === '/').length, 2)
}
