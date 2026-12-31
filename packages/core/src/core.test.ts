import assert from 'node:assert/strict'
import { test, expectValue, expectFailure } from '../../../tests/contracts/scenario.mjs'
import { finalize, open, parse, type SymbolId, type ImportId } from './index.ts'

function data() {
  const at = { file: 'a.ts', line: 1, end: 1 }
  return {
    meta: {
      schemaVersion: 5,
      snapshotId: 'example',
      revision: null,
      source: { kind: 'workspace', head: null, prefix: '.', contentId: 'sample' },
      analysis: { analyzer: 'test', language: 'test', plugins: [] },
      target: 'default',
      roots: ['.'],
      excluded: [],
      plugins: [],
    },
    packages: [],
    files: [{ file: 'a.ts', lines: 1, hash: 'file', packageRoot: null }],
    anchors: [],
    symbols: [
      { ...at, id: 0, name: 'a', kind: 'variable' },
      { ...at, id: 1, name: 'b', kind: 'variable' },
    ],
    references: [{ ...at, id: 0, owner: 1, source: 0, local: 'a', via: null, usage: 'read' }],
    edges: [
      { from: 0, to: 1, rules: [{ evidence: 0, precision: 'declaration', target: 'default' }] },
    ],
    facts: [],
    requests: [],
    imports: [],
    exports: [],
    links: [],
    diagnostics: [],
  }
}
await test('Read-only indexes, round trip and caller isolation', () => {
  const input = data()
  const sealed = finalize(input)
  const g = open(sealed)
  assert(Object.isFrozen(sealed) && Object.isFrozen(sealed.symbols[0]))
  input.symbols[0]!.name = 'mutated'
  const first = g.declarations('a.ts')[0]!
  expectValue('codec.isolation', first.name, 'a')
  assert(Object.isFrozen(first) && Object.isFrozen(g.outbound(first.id)))
  const restored = parse(JSON.stringify(g.snapshot))
  expectValue(
    'codec.isolation',
    restored
      .references(first.id)
      .map((r) => [
        restored.symbol(r.source!).name,
        restored.symbol(r.owner).name,
        r.usage,
        r.line,
      ]),
    [['a', 'b', 'read', 1]],
  )
  assert.deepEqual(g.references(first.id), restored.references(first.id))
})
await test('Corrupt identities, ranges, evidence, targets and endpoints fail on both load paths', () => {
  const s = data()
  const reasons = [
    /rebuild/i,
    /rebuild/i,
    /non-canonical ID/,
    /location a\.ts:1/,
    /edge endpoints/,
    /rule evidence/,
    /target/,
  ]
  for (const [index, bad] of [
    { ...s, meta: { ...s.meta, schemaVersion: 1 } },
    { ...s, meta: { ...s.meta, schemaVersion: 6 } },
    { ...s, symbols: [s.symbols[0], s.symbols[0]] },
    { ...s, references: [{ ...s.references[0], end: 2 }] },
    { ...s, edges: [{ ...s.edges[0], from: 99 }] },
    {
      ...s,
      edges: [
        { ...s.edges[0], rules: [{ target: 'default', precision: 'declaration', evidence: 2 }] },
      ],
    },
    {
      ...s,
      edges: [
        { ...s.edges[0], rules: [{ target: 'other', precision: 'declaration', evidence: 0 }] },
      ],
    },
  ].entries()) {
    const reason = reasons[index]!
    expectFailure('codec.rejection', () => finalize(bad), reason)
    expectFailure('codec.rejection', () => open(bad), reason)
    expectFailure('codec.rejection', () => parse(JSON.stringify(bad)), reason)
  }
})

await test('Old payloads explicitly request a rebuild before schema decoding', () => {
  for (const version of [1, 2, 3, 4, 6]) {
    const unsupported = { meta: { schemaVersion: version } }
    expectFailure('codec.rejection', () => open(unsupported), /rebuild/i)
    expectFailure('codec.rejection', () => parse(JSON.stringify(unsupported)), /rebuild/i)
  }
})

await test('Dynamic read evidence must agree with the call and its propagation rule', () => {
  const base = data()
  const reference = { ...base.references[0]!, usage: 'call', dynamicReads: [{ line: 1, end: 1 }] }
  const rule = { ...base.edges[0]!.rules[0]!, precision: 'widened' }
  const valid = { ...base, references: [reference], edges: [{ ...base.edges[0]!, rules: [rule] }] }
  const graph = parse(JSON.stringify(finalize(valid)))
  assert(Object.isFrozen(graph.snapshot.references[0]!.dynamicReads![0]))
  for (const [patch, reason] of [
    [{ usage: 'read' }, /dynamic reads require a call/],
    [{ dynamicReads: [{ line: 1, end: 2 }] }, /dynamic read location/],
    [{ dynamicReads: [{ line: 2, end: 1 }] }, /dynamic read location/],
    [{ dynamicReads: undefined }, /rule precision/],
  ] as const) {
    const payload = { ...valid, references: [{ ...reference, ...patch }] }
    expectFailure('codec.rejection', () => open(payload), reason)
    expectFailure('codec.rejection', () => parse(JSON.stringify(payload)), reason)
  }
  expectFailure(
    'codec.rejection',
    () => finalize({ ...valid, edges: base.edges }),
    /rule precision/,
  )
})

await test('Content identity tolerates key order but rejects stale handles and stale data', () => {
  const s = data()
  const at = { file: 'a.ts', line: 1, end: 1 }
  const meta = { ...s.meta, plugins: ['example'] }
  const fact = { ...at, kind: 'test', producer: 'example', symbol: 0 }
  const first = finalize({ ...s, meta, facts: [{ ...fact, data: { a: 1, b: 2 } }] })
  const same = finalize({ ...s, meta, facts: [{ ...fact, data: { b: 2, a: 1 } }] })
  assert.equal(same.meta.snapshotId, first.meta.snapshotId)
  const modified = { ...same, facts: [{ ...fact, data: { a: 2, b: 1 } }] }
  expectFailure('codec.rejection', () => open(modified), /identity/)
  const next = finalize(modified)
  const g = open(first)
  const handle = g.handle(g.declarations('a.ts')[0]!.id)
  assert.equal(open(same).resolveHandle(handle).name, 'a')
  assert.throws(() => open(next).resolveHandle(handle), /mismatch/)
  assert.throws(() => g.symbol(10000 as SymbolId), /Invalid symbol ID/)
  assert.throws(() => g.binding(-1 as ImportId), /Invalid import ID/)
})

await test('Plugin evidence is provenance-bound and may connect symbols in distinct files', () => {
  const s = data()
  const file = 'b.ts'
  const plugin = 'company'
  const input = {
    ...s,
    meta: { ...s.meta, plugins: [plugin] },
    files: [...s.files, { file, lines: 1, hash: 'b', packageRoot: null }],
    symbols: [s.symbols[0], { ...s.symbols[1], file, kind: 'plugin:virtual' }],
    references: [{ ...s.references[0], usage: 'plugin', plugin }],
  }
  const g = open(finalize(input))
  const from = g.declarations('a.ts')[0]!
  expectValue(
    'reader.endpoints',
    g
      .outbound(from.id)
      .map((edge) => [
        g.symbol(edge.from).file,
        g.symbol(edge.to).file,
        g.reference(edge.rules[0]!.evidence).plugin,
      ]),
    [['a.ts', 'b.ts', 'company']],
  )
  assert.equal(g.outbound(from.id)[0]?.to, g.declarations(file)[0]?.id)
  expectFailure('fact.provenance', () => finalize({ ...input, meta: s.meta }), /reference producer/)
  assert.throws(() => finalize({ ...input, references: s.references }), /reference owner/)
})

await test('Lookups include overlapping intervals and written symbols, excluding siblings', () => {
  const input = data()
  const s = finalize({
    ...input,
    files: [{ ...input.files[0], lines: 10 }],
    symbols: [
      { ...input.symbols[0], end: 8 },
      { ...input.symbols[1], line: 3, end: 4 },
    ],
    anchors: [{ file: 'a.ts', line: 7, end: 9, symbol: 1 }],
  })
  const g = open(s)
  expectValue(
    'range.inclusive',
    g.range('a.ts', 4, 5).symbols.map((row) => row.name),
    ['a', 'b'],
  )
  const rows = g.range('a.ts', 8)
  assert.deepEqual(
    rows.symbols.map((row) => row.name),
    ['a'],
  )
  assert.equal(g.symbol(rows.anchors[0]!.symbol).name, 'b')
  assert.deepEqual(g.range('a.ts', 10).anchors, [])
  assert.throws(() => g.range('a.ts', 4, 3), /line range/)
  assert.throws(() => finalize({ ...s, anchors: [{ ...s.anchors[0], symbol: 2 }] }), /anchor/)
})

await test('Reverse indexes follow named exports, star forwarding and exported local aliases', () => {
  const input = data()
  const barrel = { file: 'barrel.ts', line: 1, end: 1 }
  const star = { ...barrel, file: 'star.ts' }
  const alias = { ...barrel, file: 'alias.ts' }
  const extra = [barrel, star, alias].map(({ file }) => ({
    file,
    lines: 1,
    hash: file,
    packageRoot: null,
  }))
  const graph = {
    ...input,
    files: [...input.files, ...extra],
    requests: [
      { ...barrel, kind: 'reexport', specifier: './a', target: 'a.ts', status: 'resolved' },
      { ...star, kind: 'reexport', specifier: './barrel', target: barrel.file, status: 'resolved' },
      { ...alias, kind: 'import', specifier: './star', target: star.file, status: 'resolved' },
    ],
    imports: [
      { ...alias, id: 0, local: 'B', imported: 'Action', space: 'value', request: 2, source: 0 },
    ],
    exports: [
      { ...barrel, file: 'a.ts', name: 'a', local: 'a', space: 'value' },
      { ...barrel, name: 'Action', request: 0, imported: 'a', space: 'value' },
      { ...star, name: '*', request: 1, imported: '*', star: true, space: 'value' },
      { ...alias, name: 'Save', local: 'B', space: 'value' },
    ],
    links: [
      { file: 'a.ts', name: 'a', steps: [0], source: 0, status: 'linked' },
      { file: barrel.file, name: 'Action', steps: [1], source: 0, status: 'linked' },
      { file: star.file, name: 'Action', steps: [2], source: 0, status: 'linked' },
      { file: alias.file, name: 'Save', steps: [3], source: 0, status: 'linked' },
    ],
  }
  const g = open(finalize(graph))
  expectValue('link.reverse', g.incomingLinks('a.ts', 'a'), [g.link(barrel.file, 'Action')])
  expectValue('link.reverse', g.incomingLinks(barrel.file, 'Action'), [g.link(star.file, 'Action')])
  expectValue('link.reverse', g.incomingLinks(star.file, 'Action'), [g.link(alias.file, 'Save')])
  const [binding] = g.importers(star.file, 'Action')
  assert.equal(g.binding(binding!.id).local, 'B')
  assert.equal(g.request(binding!.request).target, star.file)
  const [id] = g.range(star.file, 1).exportIds
  assert.equal(g.exportEntry(id!).star, true)
  assert.deepEqual(g.linksForExport(id!), [g.link(star.file, 'Action')])
  graph.links[1]!.source = 1
  assert.throws(() => finalize(graph), /link step source/)
  graph.links[1]!.source = 0
  graph.requests[1]!.target = star.file
  assert.throws(() => finalize(graph), /link step cycle/)
})

await test('One edge retains both occurrences and their individual precision', () => {
  const input = data()
  const second = { ...input.references[0], id: 1, usage: 'member' }
  const rules = [input.edges[0]!.rules[0], { evidence: 1, target: 'default', precision: 'widened' }]
  const graph = {
    ...input,
    references: [...input.references, second],
    edges: [{ from: 0, to: 1, rules }],
  }
  const g = open(finalize(graph))
  const edge = g.outbound(g.declarations('a.ts')[0]!.id)[0]!
  expectValue(
    'reader.rules',
    edge.rules.map((rule) => g.reference(rule.evidence).usage),
    ['read', 'member'],
  )
  assert.equal(g.inbound(edge.to)[0], edge)
  assert.throws(() => finalize({ ...graph, edges: input.edges }), /missing propagation rule/)
  assert.throws(
    () => finalize({ ...graph, edges: [...graph.edges, ...input.edges] }),
    /edge endpoints/,
  )
  assert.throws(
    () =>
      finalize({
        ...graph,
        edges: [{ ...edge, rules: rules.map((rule) => ({ ...rule, precision: 'declaration' })) }],
      }),
    /precision/,
  )
})
