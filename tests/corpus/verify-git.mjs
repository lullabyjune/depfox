import { check, compare, finish } from './checks.mjs'
import assert from 'node:assert/strict'
import { readFileSync, cpSync, mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
const local = resolve(process.argv[2] ?? '.'),
  dist = resolve(process.argv[3])
const temp = mkdtempSync(join(tmpdir(), 'depfox-corpus-git-'))
const scratch = join(temp, 'isolated')
mkdirSync(scratch)
const cli = join(dist, 'depfox.js')
// Offline replay grants read access only to the query distribution and the two artifacts.
function run(cwd, args) {
  const allow =
    args[0] === 'impact'
      ? [
          '--permission',
          '--allow-fs-read=' + dist,
          ...args
            .filter((_, i) => ['--snapshot', '--changes'].includes(args[i - 1]))
            .map((f) => '--allow-fs-read=' + f),
        ]
      : []
  return JSON.parse(
    execFileSync(process.execPath, [...allow, cli, ...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 128 * 1024 * 1024,
      stdio: 'pipe',
      env: { ...process.env, NODE_OPTIONS: '' },
    }),
  )
}
const git = (cwd, ...args) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Corpus',
      '-c',
      'user.email=corpus@local.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  ).trim()
const commit = (root) => {
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'fixture')
  return git(root, 'rev-parse', 'HEAD')
}
const build = (root, id) => {
  const out = join(scratch, id + '.graph.json')
  run(scratch, ['build', '--root', root, '--out', out])
  return out
}
const select = (graph, file, name) =>
  run(scratch, ['impact', '--snapshot', graph, '--file', file, '--declaration', name])
const cases = JSON.parse(readFileSync(join(local, 'git-fixtures/model.json'), 'utf8'))
for (const c of cases) {
  check('git ' + c.id, () => {
    const root = join(temp, c.id)
    cpSync(join(local, 'git-fixtures/base'), root, { recursive: true })
    git(root, 'init', '-q', '-b', 'main')
    const base = commit(root)
    const old = build(root, c.id + '-base')
    git(root, 'apply', join(local, 'git-fixtures/patches', c.id + '.patch'))
    const head = commit(root)
    const graph = build(root, c.id + '-head'),
      changes = join(scratch, c.id + '.changes.json')
    const result = run(scratch, [
      'diff',
      '--snapshot',
      graph,
      '--root',
      root,
      '--base',
      base,
      '--out',
      changes,
    ])
    compare(
      'git.revisions',
      [result.changes.base, result.changes.mergeBase, result.changes.head],
      [base, base, head],
    )
    assert.deepEqual(result.pages, c.pages)
    assert.deepEqual(result.diagnostics.map((d) => d.code).sort(), c.diagnostics)
    if (c.history) assert(result.changes.history.some((h) => h.reason === c.history))
    // The query process cannot read the checkout or start Git.

    compare(
      'replay.answers',
      run(scratch, ['impact', '--snapshot', graph, '--changes', changes]),
      result,
    )
    assert.deepEqual(select(old, 'src/ui.tsx', 'Button').pages, ['/cart', '/home'])
    assert.deepEqual(select(graph, 'src/ui.tsx', 'Button').pages, c.buttonPages)
    assert.throws(
      () => run(scratch, ['impact', '--snapshot', old, '--changes', changes]),
      /Snapshot or revision mismatch/,
    )
  })
}
const meshModel = JSON.parse(readFileSync(join(local, 'mesh/model.json'), 'utf8'))
const adj = meshModel.nodes.map(() => [])
for (const [i, j] of meshModel.edges) adj[i].push(j)
const reach = meshModel.nodes.map(() => [])
for (const p of meshModel.pages) {
  const seen = new Set(),
    q = [p.id]
  while (q.length) {
    const i = q.pop()
    if (seen.has(i)) continue
    seen.add(i)
    q.push(...adj[i])
  }
  for (const i of seen) reach[i].push(p.path)
}
for (const pages of reach) pages.sort()
for (const c of JSON.parse(readFileSync(join(local, 'mesh-patches/model.json'), 'utf8'))) {
  check('mesh Git ' + c.id, () => {
    const root = join(temp, c.id)
    cpSync(join(local, 'mesh'), root, { recursive: true })
    git(root, 'init', '-q', '-b', 'main')
    const base = commit(root)
    git(root, 'apply', join(local, 'mesh-patches', c.id + '.patch'))
    const head = commit(root)
    const graph = build(root, c.id),
      changes = join(scratch, c.id + '.changes.json')
    const result = run(scratch, [
      'diff',
      '--snapshot',
      graph,
      '--root',
      root,
      '--base',
      base,
      '--out',
      changes,
    ])
    const expected = [...new Set(c.origins.flatMap((i) => reach[i]))].sort()
    compare(
      'git.revisions',
      [result.changes.base, result.changes.mergeBase, result.changes.head],
      [base, base, head],
    )
    assert.deepEqual(result.pages, expected)
    assert.deepEqual(result.diagnostics, [])
    assert.deepEqual(
      result.origins.map((o) => o.pages),
      [...c.origins].sort((a, b) => a - b).map((i) => reach[i]),
    )

    compare(
      'replay.answers',
      run(scratch, ['impact', '--snapshot', graph, '--changes', changes]),
      result,
    )
    for (const i of c.origins)
      assert.deepEqual(
        select(graph, meshModel.nodes[i].file, meshModel.nodes[i].name).pages,
        reach[i],
      )
  })
}
finish('git')
