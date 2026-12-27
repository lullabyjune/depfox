import {
  assertPage,
  assertPages,
  assertReader,
  assertRefs,
  assertBatch,
  assertExplanations,
  declaration,
} from './assertions.mjs'
import { meshRelations } from './relations.mjs'
import { check, compare, finish } from './checks.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const [modelPath, graphPath, dist] = process.argv.slice(2)
const model = JSON.parse(readFileSync(modelPath, 'utf8'))
const load = (p) => import(pathToFileURL(resolve(dist, p)).href)
const { parse } = await load('index.js'),
  { impact } = await load('consumers/impact.js'),
  { refs } = await load('consumers/refs.js'),
  { components } = await load('consumers/components.js')
const g = parse(readFileSync(graphPath, 'utf8'))
const adj = model.nodes.map(() => []),
  incoming = model.nodes.map(() => [])
for (const [i, j] of model.edges) {
  adj[i].push(j)
  incoming[j].push(i)
}
// Walk from each mounted consumer in the opposite direction to DepFox's impact query.
const expected = model.nodes.map(() => [])
for (const p of model.pages) {
  const seen = new Set(),
    stack = [p.id]
  while (stack.length) {
    const i = stack.pop()
    if (seen.has(i)) continue
    seen.add(i)
    stack.push(...adj[i])
  }
  for (const i of seen) expected[i].push(p.path)
}
for (const pages of expected) pages.sort()
const selector = (i) => ({
  file: model.nodes[i].file,
  name: model.nodes[i].name,
  mode: 'declaration',
})
const pageFile = (i) => 'apps/app' + Math.floor(i / 200) + '/Page' + i + '.tsx'
// In this fixture every dependency has one import line before the single-line body.
const callLine = (id) => adj[id].length + 1
function routes(i) {
  return model.pages
    .filter((p) => expected[i].includes(p.path))
    .map((p) => [p.path, declaration(pageFile(p.id), 'Page' + p.id)])
}
function position(symbol, prev) {
  const source = Number(prev.name.slice(1))
  assert.equal(prev.file, model.nodes[source].file)
  if (symbol.name.startsWith('Page')) {
    assert.equal(symbol.file, pageFile(source))
    return [2, 'call']
  }
  const owner = Number(symbol.name.slice(1))
  assert(adj[owner].includes(source))
  assert.equal(symbol.file, model.nodes[owner].file)
  return [callLine(owner), 'call']
}
// Relative imports point to a module. Workspace imports first enter the
// public barrel. assertRefs independently checks the final declaration.
function entry(file, node) {
  const pkg = 'p' + Math.floor(node.i / 200)
  if (file.startsWith('packages/' + pkg + '/')) return [file, './' + node.name, node.file]
  return [file, '@corp/' + pkg, 'packages/' + pkg + '/src/index.ts']
}
const sig = (rs) => rs.map((r) => [r.file, r.ownerName, r.usage].join(':')).sort()
check('no diagnostics', () => compare('diagnostic.sites', g.diagnostics, []))
for (const n of model.nodes) {
  const i = n.i,
    sel = selector(i)
  check('impact ' + i, () => {
    const a = impact(g, [sel])
    assertExplanations(g, a, sel, routes(i), position)
    assert.deepEqual(a.pages, expected[i])
    assert.deepEqual(a.origins[0].pages, expected[i])
    const noPage = incoming[i].length ? 'incomplete' : 'zero'
    assert.equal(a.status, expected[i].length ? 'matched' : noPage)
    const pset = [...new Set(a.paths.map((p) => p.mount.data.path))].sort()
    assert.deepEqual(pset, expected[i])
  })
  check('refs ' + i, () => {
    const exp = incoming[i].map((k) => [model.nodes[k].file, model.nodes[k].name, 'call'].join(':'))
    if (model.pages.some((p) => p.id === i)) exp.push([pageFile(i), 'Page' + i, 'call'].join(':'))
    const sites = incoming[i].map((k) => [
      model.nodes[k].file,
      model.nodes[k].name,
      callLine(k),
      'call',
    ])
    if (model.pages.some((p) => p.id === i)) sites.push([pageFile(i), 'Page' + i, 2, 'call'])
    const result = refs(g, [sel])
    assertReader(g, sel, sites)
    assertRefs(g, result, [{ input: sel, sites }])
    assert.deepEqual(sig(result.direct), exp.sort())
    compare(
      'resolve.targets',
      result.direct
        .map((r) => {
          const request = g.request(r.binding.request)
          return [r.file, request.specifier, request.target]
        })
        .sort(),
      sites.map(([file]) => entry(file, n)).sort(),
    )
  })
}
for (let i = 0; i < model.nodes.length; i += 25)
  check('batch ' + i, () => {
    const ids = [i, (i + 150) % model.nodes.length, (i + 1001) % model.nodes.length]
    const r = impact(g, ids.map(selector))
    assertBatch(
      g,
      r,
      ids.map((n) => ({ input: selector(n), mounts: routes(n) })),
      position,
    )
    assertPages(
      g,
      r,
      ids.map((n) => ({ input: selector(n), pages: expected[n] })),
    )
    assert.deepEqual(r.pages, [...new Set(ids.flatMap((i) => expected[i]))].sort())
    assert.deepEqual(
      r.origins.map((o) => o.pages),
      ids.map((i) => expected[i]),
    )
  })
for (const p of model.pages)
  check('components excludes non-JSX calls ' + p.id, () => {
    const a = components(g, p.path)
    assertPage(g, a, p.path, [declaration(pageFile(p.id), 'Page' + p.id)], [])
    assert.equal(a.mounts.length, 1)
    assert.deepEqual(a.direct, [])
  })
finish('mesh', meshRelations(expected))
