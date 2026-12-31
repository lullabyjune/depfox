import { check, compare, finish } from './checks.mjs'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
const root = resolve(process.argv[2] ?? 'mesh'),
  dist = resolve(process.argv[3])
const load = (p) => import(pathToFileURL(resolve(dist, p)).href)
const { parse } = await load('index.js'),
  { impact } = await load('consumers/impact.js'),
  { refs } = await load('consumers/refs.js')
const model = JSON.parse(readFileSync(join(root, 'model.json'), 'utf8'))
const t = mkdtempSync(join(tmpdir(), 'corpus-scope-'))
const file = join(t, 'isolated.json')
const run = (args) =>
  JSON.parse(
    execFileSync(process.execPath, [join(dist, 'depfox.js'), ...args], {
      cwd: t,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    }),
  )
run([
  'snapshot',
  '--root',
  root,
  '--scope',
  join(root, 'apps/app5'),
  '--scope',
  join(root, 'packages/p5'),
  '-o',
  file,
])
const graph = parse(readFileSync(file, 'utf8'))
const adj = model.nodes.map(() => [])
for (const [i, j] of model.edges) adj[i].push(j)
const exp = model.nodes.map(() => [])
for (const p of model.pages.filter((p) => p.id >= 1000)) {
  const seen = new Set(),
    q = [p.id]
  while (q.length) {
    const i = q.pop()
    if (seen.has(i)) continue
    seen.add(i)
    q.push(...adj[i])
  }
  for (const i of seen) exp[i].push(p.path)
}
const sel = (i) => ({ file: model.nodes[i].file, name: model.nodes[i].name, mode: 'declaration' })
check('limited graph no diagnostics', () => compare('scope.states', graph.diagnostics, []))
for (let i = 1000; i < 1200; i++)
  check('in scope ' + i, () => {
    const r = impact(graph, [sel(i)])
    assert.deepEqual(r.pages, exp[i].sort())
    compare(
      'scope.states',
      r.origins.map((o) => [o.input, o.pages]),
      [[sel(i), exp[i]]],
    )
  })
for (const i of [0, 150, 300, 500, 999])
  check('excluded ' + i, () => {
    for (const query of [impact, refs]) {
      const result = query(graph, [sel(i)])
      compare(
        'scope.states',
        [
          result.status,
          result.direct,
          result.origins.map((o) => [o.input, o.ids, o.status, o.diagnostics.map((d) => d.code)]),
        ],
        ['out-of-scope', [], [[sel(i), [], 'out-of-scope', ['outside-snapshot']]]],
      )
    }
    assert.equal(refs(graph, [sel(i)]).status, 'out-of-scope')
  })
check('mixed scope + origin', () => {
  const r = impact(graph, [sel(1000), sel(0)])
  assert.equal(r.status, 'incomplete')
  assert.deepEqual(r.pages, exp[1000])
  compare(
    'scope.states',
    r.origins.map((o) => [o.input, o.status, o.pages]),
    [
      [sel(1000), 'matched', exp[1000]],
      [sel(0), 'out-of-scope', []],
    ],
  )
})
finish('scope')
