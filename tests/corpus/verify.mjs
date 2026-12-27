import {
  assertPage,
  assertBatch,
  assertExplanations,
  assertRefs,
  assertPages,
  declaration,
} from './assertions.mjs'
import { distribution } from './relations.mjs'
import { check, compare, finish } from './checks.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expectations, nodeFile, pageFile } from './oracle.mjs'
const [premodel, pregraph, dist] = process.argv.slice(2)
const pairs = distribution()
const model = JSON.parse(readFileSync(premodel, 'utf8'))
const load = (path) => import(pathToFileURL(resolve(dist, path)).href)
const { parse } = await load('index.js')
const { impact } = await load('consumers/impact.js')
const { refs } = await load('consumers/refs.js')
const { components } = await load('consumers/components.js')
const graph = parse(readFileSync(pregraph, 'utf8'))
const selector = (c, i) => ({ file: nodeFile(c, i), name: 'N' + i, mode: 'declaration' })
const signature = (rs) => rs.map((r) => `${r.file}:${r.ownerName}:${r.usage}`).sort()
const set = (x) => [...new Set(x)].sort()
check('no graph diagnostics', () => compare('diagnostic.sites', graph.diagnostics, []))
for (const c of model.cases) {
  const page = (i) => declaration(pageFile(c, i), 'Page' + i)
  const ownerLine = (i) => 2 + c.links.filter(([owner]) => owner === i).length
  function references(n) {
    const sites = [[pageFile(c, n), 'Page' + n, 2, 'jsx']]
    for (const [i, target] of c.links)
      if (target === n) sites.push([nodeFile(c, i), 'N' + i, ownerLine(i), 'jsx'])
    return { input: selector(c, n), sites }
  }
  function position(symbol, prev) {
    const source = Number(prev.name.slice(1))
    assert.equal(prev.file, nodeFile(c, source))
    if (symbol.name.startsWith('Page')) {
      assert.equal(symbol.file, pageFile(c, source))
      return [2, 'jsx']
    }
    const owner = Number(symbol.name.slice(1))
    assert.equal(symbol.file, nodeFile(c, owner))
    assert(c.links.some(([i, j]) => i === owner && j === source))
    return [ownerLine(owner), 'jsx']
  }
  function routes(expected) {
    const mounts = []
    for (const i of [0, 1, 2]) {
      const path = '/' + c.id + '/' + i
      if (!expected.pages.includes(path)) continue
      mounts.push([path, page(i)])
      if (i < 2) mounts.push(['/' + c.id + '/shared', page(i)])
    }
    return mounts
  }
  for (let n = 0; n < 3; n++) {
    const expected = expectations(c, n),
      sel = selector(c, n)
    check(c.id + ' impact ' + n, () => {
      const actual = impact(graph, [sel])
      assert.equal(actual.status, 'matched')
      assert.deepEqual(actual.pages, expected.pages)
      assert.deepEqual(actual.origins[0].pages, expected.pages)
      // Every returned path must begin at the selected node and every intermediate edge
      // must correspond to the input model (not a particular traversal order).
      assert.deepEqual(set(actual.paths.map((p) => p.mount.data.path)), expected.pages)
      assertExplanations(graph, actual, sel, routes(expected), position)
    })
    check(c.id + ' refs ' + n, () => {
      const result = refs(graph, [sel])
      assertRefs(graph, result, [references(n)])
      assert.deepEqual(signature(result.direct), expected.direct)
    })
  }
  const e0 = expectations(c, 0)
  const e1 = expectations(c, 1)
  pairs.add(e0.pages, e1.pages)
  check(c.id + ' multi-origin impact', () => {
    const actual = impact(graph, [selector(c, 0), selector(c, 1)])
    assertPages(graph, actual, [
      { input: selector(c, 0), pages: e0.pages },
      { input: selector(c, 1), pages: e1.pages },
    ])
    assertBatch(
      graph,
      actual,
      [e0, e1].map((e, i) => ({ input: selector(c, i), mounts: routes(e) })),
      position,
    )
    assert.deepEqual(actual.pages, set([...e0.pages, ...e1.pages]))
    assert.deepEqual(
      actual.origins.map((o) => o.pages),
      [e0.pages, e1.pages],
    )
  })
  check(c.id + ' multi-origin refs', () => {
    const actual = refs(graph, [selector(c, 0), selector(c, 1)])
    assertRefs(graph, actual, [references(0), references(1)])
    assert.equal(actual.origins.length, 2)
    assert.deepEqual(
      signature(actual.direct),
      [...expectations(c, 0).direct, ...expectations(c, 1).direct].sort(),
    )
  })
  check(c.id + ' shared mount components', () => {
    const actual = components(graph, '/' + c.id + '/shared')
    assert.equal(actual.status, 'matched')
    assertPage(
      graph,
      actual,
      '/' + c.id + '/shared',
      [page(0), page(1)],
      [0, 1].map((n) => [page(n), selector(c, n), 2]),
    )
    assert.equal(actual.mounts.length, 2)
    assert.deepEqual(actual.direct.map((r) => r.component?.file).sort(), [
      nodeFile(c, 0),
      nodeFile(c, 1),
    ])
  })
}
// A real high fan-out anchor connects and exercises the entire corpus.
check('shared Hub impact', () => {
  const input = declaration('src/Hub.tsx', 'Hub')
  const result = impact(graph, [input])
  const expected = model.cases
    .flatMap((c) => [0, 1, 2, 'shared'].map((i) => '/' + c.id + '/' + i))
    .sort()
  assert.deepEqual(result.pages, expected)
  assertPages(graph, result, [{ input, pages: expected }])
})
assert.equal(pairs.counts.partial, 27)
finish('positive-corpus', { queries: pairs.counts })
