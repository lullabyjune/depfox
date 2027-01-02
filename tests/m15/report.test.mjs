import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import {
  entry,
  page,
  cycle,
  route,
  fixture,
  invoke,
  reports,
  read,
  json,
  dist,
  verifyImpact,
  payload,
} from './report-fixture.mjs'

// Inspect the data passed to the browser, then exercise the rendered controls in report-browser.mjs.
function embedded(file) {
  const html = read(file)
  const data = html.match(/<script type="application\/json" id="report">([\s\S]*?)<\/script>/)
  assert(data)
  assert(!html.includes(payload))
  assert(!/<script[^>]*\ssrc=/i.test(html))
  return JSON.parse(data[1])
}

test('H01 · one real query preserves all origins, diagnostics, mounts and references across outputs', () => {
  const { root, work } = fixture()
  const files = reports(root, work, '--file', entry, '--symbol', 'tax')
  const result = json(files['impact.json'])
  verifyImpact(result)
  const local = embedded(files['impact.html'])
  const complete = embedded(files['graph.html'])
  for (const data of [local, complete]) {
    assert.deepEqual(data.impact, result)
    assert(!('propagation' in result))
    const { edges, symbols, mounts } = data.propagation
    const name = (i) => data.graph.symbols.find((s) => s.id === symbols[i]).name
    const calls = edges.filter(([a, b]) => name(a) === 'tax' && name(b) === 'submit')
    assert.equal(calls.length, 1)
    assert.equal(new Set(calls[0].slice(2)).size, 2)
    assert.deepEqual(mounts.map(([k, m]) => [name(k), m.line]).sort(), [
      ['Cart', 3],
      ['Review', 4],
    ])
    assert.equal(data.graph.snapshotId, result.snapshotId)
    for (const { path } of [...result.paths, ...result.featurePaths]) {
      for (const { symbol, via } of path) {
        assert.deepEqual(
          data.graph.symbols.find((s) => s.id === symbol.id),
          symbol,
        )
        if (!via) continue
        const ref = data.graph.references.find((r) => r.id === via.id)
        assert.deepEqual(
          [ref.source, ref.owner, ref.file, ref.line],
          [via.source, via.owner, via.file, via.line],
        )
      }
    }
  }
  assert(!local.graph.symbols.some((s) => s.file === cycle))
  assert(complete.graph.symbols.some((s) => s.file === cycle))
  const text = read(files['impact.txt'])
  for (const line of [
    result.snapshotId,
    result.query.id,
    'order.submit · 提交 订单',
    'unresolved-request',
    entry + ':1',
    route + ':3',
    route + ':4',
    'incomplete',
    'matched',
  ]) {
    assert(text.includes(line), line)
  }
  assert(!text.includes('退款申请'))
  assert.equal(text.split('/checkout · ' + route).length - 1, 2)
})

test('H01 · shared roots and repeated input retain separate attribution in text', async () => {
  const { root, work } = fixture()
  const snapshot = join(work, 'graph.json')
  invoke(root, 'snapshot', '-o', snapshot)
  const { parse } = await dist('index')
  const { impact } = await dist('consumers/impact')
  const { renderImpactText } = await dist('renderers')
  const tax = { file: entry, name: 'tax' }
  const result = impact(parse(read(snapshot)), [
    tax,
    { file: page, name: 'submit' },
    tax,
    { file: 'outside.ts' },
  ])
  assert.deepEqual(
    result.origins.map((o) => o.status),
    ['matched', 'matched', 'matched', 'out-of-scope'],
  )
  const lines = renderImpactText(result, true).split('\n')
  for (const endpoint of [route + ':3', route + ':4', 'order.submit · 提交 订单']) {
    const matches = lines.filter((line) => line.includes(endpoint))
    assert.deepEqual(
      matches.map((line) => line.match(/^\s*#(\d+)\s+/)?.[1]),
      ['1', '2', '3'],
      'report.origins',
    )
    assert(matches[0].includes(entry + ':1'))
    assert(!matches[1].includes(entry))
    assert(matches[2].includes(entry + ':1'))
  }
  assert(lines.some((line) => line.includes('outside.ts · out-of-scope')))
})

function checkRollups(g) {
  const cross = (rows) => rows.filter((e) => e.from !== e.to)
  assert.deepEqual(cross(g.packageEdges), [
    { from: 'packages/pricing', to: 'packages/kiosk', count: 1 },
  ])
  const named = g.packages.find((p) => p.root === 'packages/pricing')
  assert.deepEqual([named.name, named.files, named.symbols], ['@shop/pricing', 3, 3])
  assert.deepEqual(
    g.fileEdges.filter((e) => e.from === entry),
    [{ from: entry, to: page, count: 1 }],
  )
  const tax = g.symbols.find((s) => s.file === entry && s.name === 'tax')
  const submit = g.symbols.find((s) => s.file === page && s.name === 'submit')
  const uses = g.edges.filter((e) => e.from === tax.id)
  assert.deepEqual(
    uses.map((e) => [e.to, e.rules.length]),
    [[submit.id, 2]],
  )
  const refs = uses[0].rules.map((rule) => g.references.find((r) => r.id === rule.evidence))
  assert.deepEqual(
    refs.map((r) => [r.local, r.line, r.usage]),
    [
      ['total', 3, 'call'],
      ['total', 3, 'call'],
    ],
  )
  assert.notEqual(refs[0].id, refs[1].id)
  const sides = g.symbols.filter((s) => s.file === cycle)
  for (const pair of [
    [0, 1],
    [1, 0],
  ])
    assert(g.edges.some((e) => e.from === sides[pair[0]].id && e.to === sides[pair[1]].id))
  assert.equal(g.facts.filter((f) => f.data.key === 'order.submit').length, 2)
  assert.equal(g.facts.filter((f) => f.data.path === '/checkout').length, 2)
  const missing = g.requests.find((r) => r.specifier.includes(payload))
  assert.deepEqual([missing.status, missing.target], ['unresolved', null])
  assert(
    !g.edges.some(
      (e) => g.symbols[e.from].file === missing.file || g.symbols[e.to].file === missing.file,
    ),
  )
}

test('H03 · graph direction, aggregate counts, cycles, same-name declarations and snapshot identity', async () => {
  const { root, work } = fixture()
  const snapshot = join(work, 'graph.json')
  invoke(root, 'snapshot', '-o', snapshot)
  const query = (...args) =>
    JSON.parse(invoke(work, 'consume', 'graph', '--snapshot', snapshot, ...args))
  const graph = query()
  checkRollups(graph)
  const focus = query('--file', entry, '--symbol', 'tax', '--depth', '2')
  assert.deepEqual(focus.focus, {
    file: entry,
    name: 'tax',
    depth: 2,
    ids: [graph.symbols.find((s) => s.file === entry).id],
  })
  for (const key of [
    'packages',
    'fileEdges',
    'packageEdges',
    'symbols',
    'references',
    'edges',
    'facts',
  ])
    assert.deepEqual(focus[key], graph[key])
  assert.equal(query('--file', 'outside.ts').status, 'out-of-scope')
  assert(
    query('--file', page, '--symbol', 'missing').diagnostics.some(
      (d) => d.code === 'unknown-symbol',
    ),
  )
  const different = JSON.parse(invoke(root, 'consume', 'graph', '--scope', 'packages/kiosk'))
  const impact = JSON.parse(
    invoke(work, 'consume', 'impact', '--snapshot', snapshot, '--file', entry, '--symbol', 'tax'),
  )
  const sdk = await dist('renderers')
  assert.notEqual(different.snapshotId, impact.snapshotId)
  assert.throws(() => sdk.renderImpactHtml(impact, different), /Snapshot mismatch/)
  assert.throws(() => sdk.renderGraphHtml(different, impact), /Snapshot mismatch/)
})

test('H04 · scripts in unresolved requests and control codes stay inert in HTML and text', async () => {
  const { root } = fixture()
  const result = JSON.parse(invoke(root, 'consume', 'impact', '--file', entry, '--symbol', 'tax'))
  const renderer = await dist('renderers')
  const escaped = '\\u001b'
  const error = {
    file: 'hostile.ts',
    line: 1,
    end: 1,
    code: 'untrusted',
    message: payload + '\x1b[2J',
  }
  const text = renderer.renderImpactText({ ...result, diagnostics: [error] })
  assert(text.includes(escaped + '[2J'))
  assert(!text.includes('\x1b'))
  for (const [consumer, ...args] of [['impact', '--file', entry, '--symbol', 'tax'], ['graph']]) {
    const html = invoke(root, 'consume', consumer, ...args, '--format', 'html')
    assert(!html.includes(payload))
    assert(html.includes('\\u003c/script>'))
    assert(html.includes("default-src 'none'"))
  }
})
