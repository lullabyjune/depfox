import {
  assertPage,
  assertRefs,
  assertPages,
  assertExplanations,
  assertBatch,
} from './assertions.mjs'
import { distribution } from './relations.mjs'
import { check, finish } from './checks.mjs'
// The frozen input model specifies every possible four-node directed graph without self-loops.
// No source generation; construct only small in-memory records following the public v5 schema.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const repo = resolve('.')
const dist = resolve(process.argv[3])
const load = (p) => import(pathToFileURL(resolve(dist, p)).href)
const { open } = await load('index.js')
const { finalize } = await import(pathToFileURL(resolve(repo, 'packages/core/src/index.ts')).href)
const { impact } = await load('consumers/impact.js'),
  { refs } = await load('consumers/refs.js'),
  { components } = await load('consumers/components.js')
const pairs = distribution()
const model = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const ns = [0, 1, 2, 3],
  file = 'mesh.tsx',
  route = 4
assert.deepEqual(
  model.masks,
  Array.from({ length: 4096 }, (_, i) => i),
)
assert.deepEqual(
  model.arcs,
  ns.flatMap((i) => ns.filter((j) => i !== j).map((j) => [i, j])),
)
for (const m of model.masks) {
  const links = model.arcs.filter((_, i) => m & (1 << i))
  const references = [],
    edges = [],
    facts = []
  const pair = (from, to, usage = 'jsx') => {
    const id = references.length
    references.push({
      file,
      line: to + 1,
      end: to + 1,
      id,
      owner: to,
      source: from,
      local: 'N' + from,
      via: null,
      usage,
    })
    const e = edges.find((e) => e.from === from && e.to === to)
    const rule = { evidence: id, precision: 'declaration', target: 'default' }
    if (e) e.rules.push(rule)
    if (!e) edges.push({ from, to, rules: [rule] })
    return id
  }
  for (const [owner, source] of links) pair(source, owner)
  for (const n of ns) {
    for (const path of ['/p' + n, ...(n < 2 ? ['/shared'] : [])]) {
      const evidence = pair(n, route)
      facts.push({
        file,
        line: route + 1,
        end: route + 1,
        kind: 'web.mount',
        contract: 'web.mount@1',
        producer: 'fixture@1',
        symbol: n,
        evidence,
        data: { path },
      })
    }
  }
  const g = open(
    finalize({
      packages: [],
      meta: {
        schemaVersion: 5,
        source: { kind: 'workspace', head: null, prefix: '.', contentId: 'fixture' },
        analysis: { analyzer: 'fixture', language: 'test', plugins: [] },
        snapshotId: 'pending',
        revision: null,
        target: 'default',
        roots: ['.'],
        excluded: [],
        plugins: ['fixture@1'],
      },
      files: [{ file, lines: 5, packageRoot: null, hash: 'fixture' }],
      symbols: [...ns, route].map((i) => ({
        file,
        line: i + 1,
        end: i + 1,
        id: i,
        name: 'N' + i,
        kind: 'function',
      })),
      references,
      edges,
      facts,
      requests: [],
      imports: [],
      exports: [],
      anchors: [],
      links: [],
      diagnostics: [],
    }),
  )

  // Independent transitive closure from specified consumer -> dependency links, not GraphReader.
  const reach = ns.map((i) => ns.map((j) => i === j))
  for (const [i, j] of links) reach[i][j] = true
  for (const k of ns)
    for (const i of ns) for (const j of ns) reach[i][j] ||= reach[i][k] && reach[k][j]
  const expected = (n) =>
    [
      ...ns.filter((i) => reach[i][n]).map((i) => '/p' + i),
      ...(reach[0][n] || reach[1][n] ? ['/shared'] : []),
    ].sort()
  for (const i of ns) for (const j of ns.filter((n) => n > i)) pairs.add(expected(i), expected(j))
  const sel = (i) => ({ file, name: 'N' + i, mode: 'declaration' })
  const direct = (n) =>
    [
      ...links.filter(([, src]) => src === n).map(([i]) => 'N' + i),
      ...Array.from({ length: n < 2 ? 2 : 1 }, () => 'N4'),
    ].sort()
  const uses = (n) => ({
    input: sel(n),
    sites: direct(n).map((owner) => [file, owner, Number(owner.slice(1)) + 1, 'jsx']),
  })
  const position = (s, prev) => {
    const owner = Number(s.name.slice(1))
    assert(links.some(([i, j]) => owner === i && prev.name === 'N' + j))
    return [owner + 1, 'jsx']
  }
  function routes(i) {
    const mounts = []
    for (const owner of ns.filter((n) => reach[n][i])) {
      mounts.push(['/p' + owner, sel(owner)])
      if (owner < 2) mounts.push(['/shared', sel(owner)])
    }
    return mounts
  }
  for (const i of ns) {
    check(m + ' single ' + i, () => {
      const a = impact(g, [sel(i)])
      assertPages(g, a, [{ input: sel(i), pages: expected(i) }])
      assertExplanations(g, a, sel(i), routes(i), position)
      assert.deepEqual(a.pages, expected(i))
      assert.deepEqual(a.origins[0].pages, expected(i))
      const r = refs(g, [sel(i)])
      assertRefs(g, r, [uses(i)])
      assert.deepEqual(r.direct.map((r) => r.ownerName).sort(), direct(i))
    })
    for (const j of ns.filter((j) => j > i))
      check(m + ' batch ' + i + ' ' + j, () => {
        const a = impact(g, [sel(i), sel(j)])
        assert.deepEqual(a.pages, [...new Set([...expected(i), ...expected(j)])].sort())
        assert.deepEqual(
          a.origins.map((o) => o.pages),
          [expected(i), expected(j)],
        )
        assertBatch(
          g,
          a,
          [i, j].map((n) => ({ input: sel(n), mounts: routes(n) })),
          position,
        )
        const r = refs(g, [sel(i), sel(j)])
        assertRefs(g, r, [uses(i), uses(j)])
        assertPages(
          g,
          a,
          [i, j].map((n) => ({ input: sel(n), pages: expected(n) })),
        )
        assert.equal(r.origins.length, 2)
        assert.deepEqual(
          r.direct.map((x) => x.ownerName).sort(),
          [...direct(i), ...direct(j)].sort(),
        )
      })
  }
  check(m + ' shared components', () => {
    const c = components(g, '/shared')
    const rendered = links
      .filter(([owner]) => owner < 2)
      .map(([owner, target]) => [sel(owner), sel(target), owner + 1])
    assertPage(g, c, '/shared', [sel(0), sel(1)], rendered)
    assert.equal(c.mounts.length, 2)
    assert.deepEqual(
      c.direct.map((x) => x.component.name).sort(),
      links
        .filter(([owner]) => owner < 2)
        .map(([, src]) => 'N' + src)
        .sort(),
    )
  })
}
assert.deepEqual(pairs.counts, { same: 13836, nested: 9192, disjoint: 784, partial: 764, empty: 0 })
finish('graph', { queries: pairs.counts })
