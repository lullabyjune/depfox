import {
  assertPage,
  assertPages,
  assertBatch,
  assertExplanations,
  assertReader,
  assertRefs,
  declaration,
} from './assertions.mjs'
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
import { execFileSync } from 'node:child_process'
const observer = resolve(import.meta.dirname, 'query-only.mjs')
const sdk = resolve(dist, 'index.js')
const permissions = [observer, sdk, graphPath].map((path) => '--allow-fs-read=' + path)
const custom = JSON.parse(
  execFileSync(process.execPath, ['--permission', ...permissions, observer, sdk, graphPath], {
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '' },
  }),
)
assert.deepEqual(Object.keys(custom).sort(), model.rows.map((r) => r.sourceFile).sort())
check('no diagnostics', () => compare('diagnostic.sites', g.diagnostics, []))
check('unmounted page', () => {
  const path = '/no-such-page'
  assertPage(g, components(g, path), path, [], [], 'unknown-page')
})
for (const row of model.rows) {
  const { id, usage, sourceFile, targetFile, owner, hops } = row
  const source = { file: sourceFile, name: 'Source', mode: 'declaration' },
    other = { file: sourceFile, name: 'Other', mode: 'declaration' }
  const runtime = ['jsx', 'jsx-twice', 'call', 'read'].includes(usage)
  const repeats = usage === 'jsx-twice' ? 2 : 1
  const num = runtime ? repeats : 0
  const kind = usage.startsWith('jsx') ? 'jsx' : usage
  const pages = runtime ? ['/' + id + '/target'] : []
  const sites = Array.from({ length: num }, () => [targetFile, owner, 4, kind])
  const sourceRow = { input: source, sites }
  const auditRow = { input: other, sites: [[targetFile, 'Audit', hops ? 7 : 5, 'jsx']] }
  const mounts = pages.map((path) => [path, declaration(targetFile, 'Target')])
  function position(s) {
    if (s.name === 'Audit') return [hops ? 7 : 5, 'jsx']
    if (s.name === owner) return [4, kind]
    return [s.name === 'Wrapper' ? 5 : 6, 'jsx']
  }
  check(id + ' reader evidence', () => assertReader(g, source, sites))
  check(id + ' impact', () => {
    const a = impact(g, [source])
    assertPages(g, a, [{ input: source, pages }])
    assertExplanations(g, a, source, mounts, position)
    assert.deepEqual(a.pages, pages)
    compare('space.visibility', a.status, runtime ? 'matched' : 'zero')
    assert.deepEqual(a.origins[0].pages, pages)
    assert.deepEqual(
      a.paths.map((p) => p.path.map((x) => x.symbol.name)),
      runtime ? [hops ? ['Source', 'Inner', 'Wrapper', 'Target'] : ['Source', 'Target']] : [],
    )
  })
  check(id + ' independent consumer', () => {
    compare(
      'offline.occurrences',
      custom[sourceFile],
      Array.from({ length: num }, () => [targetFile, owner, 4, kind]),
    )
  })
  check(id + ' refs positions', () => {
    const r = refs(g, [source])
    assertRefs(g, r, [sourceRow])
    assert.equal(r.direct.length, num)
    assert.equal(new Set(r.direct.map((x) => x.id)).size, num)
    compare(
      'binding.owners',
      r.direct.map((x) => [x.file, x.ownerName, x.line, x.usage]),
      Array.from({ length: num }, () => [targetFile, owner, 4, kind]),
    )
    assert.equal(r.status, runtime ? 'matched' : 'zero')
  })
  check(id + ' sibling negative + batches', () => {
    const r = impact(g, [source, other])
    assertPages(g, r, [
      { input: source, pages },
      { input: other, pages: ['/' + id + '/audit'] },
    ])
    assert.deepEqual(r.pages, ['/' + id + '/audit', ...pages].sort())
    assert.deepEqual(
      r.origins.map((x) => x.pages),
      [pages, ['/' + id + '/audit']],
    )
    assertBatch(
      g,
      r,
      [
        { input: source, mounts },
        { input: other, mounts: [['/' + id + '/audit', declaration(targetFile, 'Audit')]] },
      ],
      position,
    )
    const rr = refs(g, [source, other])
    assertRefs(g, rr, [sourceRow, auditRow])
    assert.equal(rr.origins.length, 2)
    assert.equal(rr.direct.length, num + 1)
    assert.equal(rr.direct.filter((x) => x.ownerName === 'Audit').length, 1)
  })
  check(id + ' repeated and missing refs', () => {
    const unknown = {
      input: declaration(sourceFile, 'Absent'),
      status: 'incomplete',
      issue: 'unknown-symbol',
      sites: [],
    }
    const outside = {
      input: declaration('absent.ts', 'Source'),
      status: 'out-of-scope',
      issue: 'outside-snapshot',
      sites: [],
    }
    const rows = [auditRow, sourceRow, unknown, auditRow, outside]
    for (const inputs of [rows, rows.toReversed()]) {
      const result = refs(
        g,
        inputs.map((row) => row.input),
      )
      assertRefs(g, result, inputs, 'incomplete')
      assert.deepEqual(result.diagnostics.map((d) => d.code).sort(), [
        'outside-snapshot',
        'unknown-symbol',
      ])
    }
  })
  check(id + ' page components', () => {
    const r = components(g, '/' + id + '/target')
    assert.equal(r.mounts.length, 1)
    const expected = hops
      ? ['Wrapper']
      : Array.from({ length: kind === 'jsx' ? num : 0 }, () => 'Source')
    assert.equal(new Set(r.direct.map((x) => x.id)).size, r.direct.length)
    const target = declaration(targetFile, 'Target')
    const uses = expected.map((name) => [
      target,
      name === 'Wrapper' ? declaration(targetFile, name) : source,
      hops ? 6 : 4,
    ])
    assertPage(g, r, '/' + id + '/target', [target], uses)
    // The parameter is local. It contributes no declaration-level reference (I02, UT19).
    compare(
      'binding.owners',
      r.direct.map((x) => x.component?.name),
      expected,
    )
  })
}
finish('semantic')
