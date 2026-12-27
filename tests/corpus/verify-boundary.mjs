import { assertPage, assertRefs, declaration } from './assertions.mjs'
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
const diag = (ds) => ds.map((d) => [d.file, d.line, d.code].join(':')).sort()
check('all graph diagnostics', () =>
  compare(
    'diagnostic.sites',
    diag(g.diagnostics),
    model.rows.flatMap((r) => r.diagnostics.map((d) => d.join(':'))).sort(),
  ),
)
for (const r of model.rows) {
  const source = { file: r.source, name: 'Source', mode: 'declaration' },
    other = { file: r.source, name: 'Other', mode: 'declaration' }
  check(r.id + ' source false positive and evidence', () => {
    const a = impact(g, [source])
    assert.deepEqual(a.pages, [])
    assert.equal(a.status, 'incomplete') // Whole corpus has known gaps.
    assert.equal(a.origins[0].status, r.direct ? 'incomplete' : 'zero')
    compare(
      'unknown.sites',
      a.direct.map((ref) => [ref.file, ref.line, ref.ownerName, ref.usage]),
      r.direct ? [[r.app, 4, 'Target', 'jsx']] : [],
    )
    const relevant = a.diagnostics.filter((d) => d.file.startsWith('src/' + r.id + '/'))
    const expected = r.diagnostics.map((d) => d.join(':'))
    if (r.direct) expected.push(r.source + ':1:unknown-page')
    compare('unknown.sites', diag(relevant), expected.sort())
  })
  check(r.id + ' sibling unaffected by gap', () => {
    const a = impact(g, [source, other])
    assert.deepEqual(a.pages, ['/' + r.id + '/audit'])
    assert.deepEqual(
      a.origins.map((x) => x.pages),
      [[], ['/' + r.id + '/audit']],
    )
    const batch = refs(g, [source, other])
    const direct = batch.direct
    const target = r.direct ? [[r.app, 'Target', 4, 'jsx']] : []
    assertRefs(
      g,
      batch,
      [
        { input: source, sites: target },
        { input: other, sites: [[r.app, 'Audit', 5, 'jsx']] },
      ],
      'incomplete',
    )
    assert.equal(direct.length, r.direct + 1)
    assert.equal(direct.filter((x) => x.ownerName === 'Audit' && x.usage === 'jsx').length, 1)
  })
  check(r.id + ' confirmed sibling mount', () => {
    const a = components(g, '/' + r.id + '/audit')
    const owner = declaration(r.app, 'Audit')
    assertPage(g, a, '/' + r.id + '/audit', [owner], [[owner, other, 5]], 'incomplete')
    assert.equal(a.mounts.length, 1)
    assert.deepEqual(
      a.direct.map((x) => x.component?.name),
      ['Other'],
    )
  })
}
check('ambiguity diagnosed at export selector', () => {
  const a = impact(g, [{ file: 'src/ambiguous-star/barrel.ts', name: 'Source', mode: 'export' }])
  assert.equal(a.origins[0].status, 'incomplete')
  assert.deepEqual(a.pages, [])
  compare('link.ambiguity', diag(a.origins[0].diagnostics), [
    'src/ambiguous-star/barrel.ts:1:ambiguous',
  ])
})
check('unknown symbol vs outside scope', () => {
  const a = impact(g, [
    { file: 'src/missing-file/source.tsx', name: 'Absent' },
    { file: 'not-in-snapshot.ts', name: 'Source' },
  ])
  compare(
    'scope.states',
    a.origins.map((o) => o.status),
    ['incomplete', 'out-of-scope'],
  )
  assert.deepEqual(
    a.origins.map((o) => o.diagnostics.map((d) => d.code)),
    [['unknown-symbol'], ['outside-snapshot']],
  )
})
finish('boundary')
