import { assertPage, assertPages, assertPath, declaration } from './assertions.mjs'
// One controlled edit connects the otherwise isolated sixth app to the shared library.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { check, finish } from './checks.mjs'
import { range } from './plan.mjs'
import { relation } from './relations.mjs'

const [base, file, dist] = process.argv.slice(2)
const load = (p) => import(pathToFileURL(resolve(dist, p + '.js')).href)
const { parse } = await load('index')
const { impact } = await load('consumers/impact')
const { refs } = await load('consumers/refs')
const { components } = await load('consumers/components')
const before = parse(readFileSync(base, 'utf8'))
const after = parse(readFileSync(file, 'utf8'))
const a = { file: 'packages/p0/src/N0000.ts', name: 'N0000', mode: 'declaration' }
const b = { file: 'packages/p5/src/N1000.ts', name: 'N1000', mode: 'declaration' }
const shared = '/app5/N1000'
const pageFile = 'apps/app5/Page1000.tsx'
const pages = range(48).map(
  (i) => '/app' + Math.floor(i / 8) + '/N' + String(i * 25).padStart(4, '0'),
)
const left = pages.slice(0, 40)
const right = pages.slice(40)
const extended = [...left, shared]

check('before and after', () => {
  assert.deepEqual(before.diagnostics, [])
  assert.deepEqual(after.diagnostics, [])
  const original = impact(before, [a, b])
  assertPages(before, original, [
    { input: a, pages: left },
    { input: b, pages: right },
  ])
  assert.deepEqual(
    original.origins.map((o) => o.pages),
    [left, right],
  )
  assert.equal(relation(new Set(left), new Set(right)), 'disjoint')
  assert.equal(relation(new Set(extended), new Set(right)), 'partial')
  assert.deepEqual(impact(after, [a]).pages, extended)
  assert.deepEqual(impact(after, [b]).pages, right)
})
for (const [name, selectors] of [
  ['ab', [a, b]],
  ['ba', [b, a]],
  ['aba', [a, b, a]],
]) {
  check('partial ' + name, () => {
    const result = impact(after, selectors)
    assertPages(
      after,
      result,
      selectors.map((input) => ({ input, pages: input === a ? extended : right })),
    )
    assert.equal(result.status, 'matched')
    assert.deepEqual(result.pages, pages)
    assert.deepEqual(
      result.origins.map((o) => [o.input, o.pages]),
      selectors.map((s) => [s, s === a ? extended : right]),
    )
    const paths = result.paths.filter((p) => p.mount.data.path === shared)
    assert.deepEqual(paths.map((p) => p.path.map((step) => step.symbol.name)).sort(), [
      ['N0000', 'Page1000'],
      ['N1000', 'Page1000'],
    ])
    for (const p of paths) {
      assertPath(after, p, p.path[0].symbol.name === 'N0000' ? a : b, () => [3, 'call'])
      assert.equal(p.path[1].via.file, pageFile)
      assert.equal(p.path[1].via.line, 3)
      assert.equal(p.mount.symbol, p.path[1].symbol.id)
    }
  })
}
check('uses and renders', () => {
  const sites = (g) =>
    refs(g, [a, b])
      .direct.filter((r) => r.file === pageFile)
      .map((r) => [r.local, r.usage, r.line])
      .sort()
  assert.deepEqual(sites(before), [['N1000', 'call', 2]])
  assert.deepEqual(sites(after), [
    ['N1000', 'call', 3],
    ['shared', 'call', 3],
  ])
  const page = components(after, shared)
  assertPage(after, page, shared, [declaration(pageFile, 'Page1000')], [])
  assert.deepEqual(page.direct, [])
})
finish('overlap')
