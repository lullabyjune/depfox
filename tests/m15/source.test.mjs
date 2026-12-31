import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'

const dist = dirname(resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js'))
const sdk = (file) => import(pathToFileURL(join(dist, file)).href)
const { planSource, executeSource, discoverGitRoot } = await sdk('build.js')
const { parse } = await sdk('index.js')
const { replay } = await sdk('consumers/impact.js')
const temp = () => mkdtempSync(join(tmpdir(), 'depfox-source-'))
function save(root, path, code) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), code)
}
function git(root, ...args) {
  return execFileSync(
    'git',
    [
      '--no-optional-locks',
      '-c',
      'core.autocrlf=false',
      '-c',
      'user.name=Tests',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgSign=false',
      ...args,
    ],
    { cwd: root, encoding: 'utf8' },
  ).trim()
}
function commit(root, message) {
  git(root, 'add', '.')
  git(root, 'commit', '-qm', message)
  return git(root, 'rev-parse', 'HEAD')
}

const file = 'packages/pricing/src/[中国].ts'
const app = 'packages/cart/index.tsx'
const manifest = 'packages/pricing/package.json'
const moduleCode = (a, b, c) => `export const price = ${a}
export const fee = ${b}
export const tax = ${c}
`
// A public package entry forwards three unrelated values. Each line has
// one identifiable consumer and the adjacent audit page uses none.
function fixture() {
  const root = temp()
  git(root, 'init', '-q', '-b', 'master')
  save(root, '.gitignore', 'generated/\n')
  save(root, 'package.json', '{"workspaces":["packages/*"]}')
  save(root, manifest, '{"name":"@shop/pricing","exports":"./index.ts"}')
  save(root, 'packages/pricing/index.ts', "export * from './src/[中国]'\n")
  save(root, file, moduleCode(1, 2, 3))
  save(
    root,
    app,
    `import {price,fee,tax} from '@shop/pricing'
const Cart=()=> <p>{price}</p>
const Shipping=()=> <p>{fee}</p>
const Billing=()=> <p>{tax}</p>
const Audit=()=> <p>Done</p>
export const routes=<>
  <Route path="/cart" element={<Cart/>}/>
  <Route path="/shipping" element={<Shipping/>}/>
  <Route path="/billing" element={<Billing/>}/>
  <Route path="/audit" element={<Audit/>}/>
</>
`,
  )
  save(root, 'depfox.config.json', '{"features":true}')
  const fork = commit(root, 'base')
  save(root, file, moduleCode(1, 2, 30))
  const master = commit(root, 'upstream billing')
  git(root, 'switch', '-qc', 'featA', fork)
  save(root, file, moduleCode(10, 20, 3))
  commit(root, 'price and fee')
  save(root, file, moduleCode(10, 2, 3))
  const head = commit(root, 'restore fee')
  return { root, fork, master, head }
}
function result(root, options, scope) {
  const { graph, changes } = executeSource(planSource({ root, git: options, scope }))
  assert(changes)
  const fresh = parse(JSON.stringify(graph.snapshot))
  assert.deepEqual(replay(graph, changes), replay(fresh, JSON.parse(JSON.stringify(changes))))
  return { graph, changes, answer: replay(graph, changes) }
}
const branch = { base: 'master' }
const state = (root) => [
  git(root, 'rev-parse', 'HEAD'),
  git(root, 'branch', '--show-current'),
  git(root, 'status', '-z', '--porcelain', '--untracked-files=all'),
  git(root, 'worktree', 'list', '--porcelain'),
  readFileSync(join(root, '.git/index')),
  readFileSync(join(root, file)),
]
test('G01 G02 G05 G08 · committed view ignores checkout, uses tree manifests and preserves Git state', () => {
  const { root, fork, master, head } = fixture()
  const nested = join(root, 'packages/cart')
  const clean = result(root, branch)
  assert.equal(clean.changes.base, master)
  assert.equal(clean.changes.head, head)
  assert.equal(clean.changes.mergeBase, fork)
  assert.deepEqual(clean.answer.pages, ['/cart'])
  assert.deepEqual(clean.answer.diagnostics, [])
  assert.equal(
    clean.graph.snapshot.files.find((f) => f.file === file).packageRoot,
    'packages/pricing',
  )
  assert(
    clean.graph.snapshot.packages.some(
      (p) => p.root === 'packages/pricing' && p.name === '@shop/pricing',
    ),
  )
  save(root, file, moduleCode(1, 20, 3))
  save(root, 'graph.json', '{}')
  save(root, 'generated/bad.ts', 'not (valid')
  save(root, '.claude/worktrees/copy/package.json', '{')
  save(root, 'depfox.config.json', '{"features":false}')
  save(root, manifest, '{')
  const original = state(root)
  assert.equal(discoverGitRoot(nested), root)
  // Git resolves aliases even on machines without Windows short paths.
  // The caller must still be able to address a sibling from the aliased cwd.
  const alias = join(temp(), 'checkout')
  symlinkSync(root, alias, 'junction')
  const child = join(alias, 'packages/cart')
  assert.equal(discoverGitRoot(child), alias)
  const cli = join(dist, 'depfox.js')
  const query = (...args) =>
    execFileSync(
      process.execPath,
      [cli, 'consume', 'impact', '--base', 'master', '--scope', '.', '--scope', ...args],
      { cwd: child, encoding: 'utf8', stdio: 'pipe' },
    )
  assert.deepEqual(JSON.parse(query('../pricing')).pages, ['/cart'])
  assert.throws(() => query('../../../outside'), /outside project/i)
  const fromChild = result(discoverGitRoot(nested), branch)
  assert.deepEqual(fromChild.answer, clean.answer)
  assert.equal(planSource({ root, ref: head }).config, '{"features":true}')
  assert.equal(planSource({ root }).config, '{"features":false}')
  assert.deepEqual(state(root), original)
})
test('G03 · staged overwrite, undo, ignored and untracked are compared by final contents', () => {
  const { root, head } = fixture()
  save(root, file, moduleCode(1, 20, 30))
  git(root, 'add', '.')
  save(root, file, moduleCode(1, 20, 3))
  save(root, 'generated/package.json', '{')
  save(root, '.claude/worktrees/copy/bad.ts', 'bad {')
  save(
    root,
    'packages/cart/new.tsx',
    `const New=()=> <p>New</p>
export const routes=<Route path="/new" element={<New/>}/>
`,
  )
  const initial = state(root)
  const bare = result(root, {})
  const combined = result(root, { ...branch, worktree: true })
  assert.equal(bare.graph.meta.source.kind, 'workspace')
  assert.equal(bare.graph.meta.revision, null)
  assert.equal(bare.changes.head, head)
  assert.equal(bare.changes.worktree, true)
  assert.deepEqual(bare.answer.pages, ['/cart', '/new', '/shipping'], 'git.untracked')
  assert.deepEqual(combined.answer.pages, ['/new', '/shipping'])
  assert.equal(combined.graph.meta.snapshotId, bare.graph.meta.snapshotId)
  assert.deepEqual(result(root, branch).answer.pages, ['/cart'])
  assert.throws(() => replay(bare.graph, { ...bare.changes, sourceId: 'other' }), /mismatch/i)
  assert.throws(() => replay(bare.graph, { ...bare.changes, head: 'other' }), /mismatch/i)
  assert.deepEqual(state(root), initial)
})
test('G04 · non-current commit and explicit subproject have correct coordinates', () => {
  const { root, head } = fixture()
  git(root, 'switch', '-q', 'master')
  const before = state(root)
  const opts = { ...branch, head: 'featA' }
  assert.deepEqual(result(root, opts).answer.pages, ['/cart'])
  const other = result(join(root, 'packages/pricing'), opts)
  assert.equal(other.graph.meta.revision, head)
  assert.equal(other.graph.meta.source.prefix, 'packages/pricing')
  assert.deepEqual(other.changes.selectors, [{ file: 'src/[中国].ts', line: 1, end: 1 }])
  assert.deepEqual(state(root), before)
})
test('G06 · rename, unsupported, outside scope, source movement cannot return clean zeros', () => {
  const { root } = fixture()
  renameSync(join(root, app), join(root, 'packages/cart/other.tsx'))
  save(root, 'README.md', 'changed')
  const next = commit(root, 'move cart')
  const moved = result(root, { base: next + '~1' })
  assert(moved.answer.diagnostics.some((d) => d.code === 'renamed' && d.file === app))
  assert(
    moved.answer.diagnostics.some((d) => d.code === 'unsupported-file' && d.file === 'README.md'),
  )
  const scoped = result(root, branch, ['packages/cart'])
  assert(scoped.answer.diagnostics.some((d) => d.file === file && d.code === 'outside-snapshot'))
  const plan = planSource({ root, git: {} })
  save(root, 'extra.ts', 'export const added = 1')
  assert.throws(() => executeSource(plan), /changed/i)
  const pending = planSource({ root, git: {} })
  commit(root, 'added')
  assert.throws(() => executeSource(pending), /changed/i)
})
test('G07 · a plain folder has a workspace identity and no implicit base', () => {
  const root = temp()
  save(root, 'a.ts', 'export const price = 1')
  assert.equal(discoverGitRoot(root), undefined)
  const run = () => executeSource(planSource({ root })).graph.meta
  const first = run()
  assert.equal(first.source.kind, 'workspace')
  assert.equal(first.source.head, null)
  save(root, 'a.ts', 'export const price = 2')
  assert.notEqual(run().source.contentId, first.source.contentId)
  assert.throws(() => executeSource(planSource({ root, git: {} })), /git/i)
})
