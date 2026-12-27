import assert from 'node:assert/strict'

function spread(values) {
  const sorted = values.slice().sort()
  const at = (p) => sorted[Math.floor((sorted.length - 1) * p)]
  const buckets = [0, 0, 0, 0, 0, 0, 0]
  for (const x of sorted) {
    const i = [0, 1, 4, 16, 64, 256, Infinity].findIndex((limit) => x <= limit)
    buckets[i]++
  }
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), buckets }
}
const workspace = (file) => file.split('/').slice(0, 2).join('/')
function nodes(graph) {
  const files = new Map(
    graph.files.map((f) => [f.file, { name: workspace(f.file), symbols: 0, edges: 0 }]),
  )
  const kinds = {}
  const owner = []
  for (const [i, s] of graph.symbols.entries()) {
    assert.equal(s.id, i)
    kinds[s.kind] = (kinds[s.kind] ?? 0) + 1
    const f = files.get(s.file)
    f.symbols++
    owner.push(f)
  }
  return { files, owner, kinds }
}

// Traverse from page mounts against the direction of propagation. Do not count
// unused subgraphs as evidence of scale for calls that reach real screens.
function reachable(graph, incoming) {
  const start = new Uint32Array(incoming.length + 1)
  for (let i = 0; i < incoming.length; i++) start[i + 1] = start[i] + incoming[i]
  const next = start.slice()
  const arcs = new Uint32Array(graph.edges.length)
  for (const { from, to } of graph.edges) arcs[next[to]++] = from
  const seen = new Uint8Array(incoming.length)
  const queue = new Uint32Array(incoming.length)
  let length = 0,
    edges = 0,
    mounts = 0
  const visit = (id) => {
    if (seen[id]) return
    seen[id] = 1
    queue[length++] = id
  }
  for (const f of graph.facts) {
    if (f.kind !== 'web.mount') continue
    visit(f.symbol)
    mounts++
  }
  for (let k = 0; k < length; k++) {
    const id = queue[k]
    for (let j = start[id]; j < start[id + 1]; j++) {
      edges++
      visit(arcs[j])
    }
  }
  return { mounts, symbols: length, edges, total: edges + length }
}

export function distribution(graph) {
  const { files, owner, kinds } = nodes(graph)
  const symbols = owner.length
  assert(Number.isSafeInteger(symbols * symbols))
  const incoming = new Uint32Array(symbols),
    outgoing = new Uint32Array(symbols)
  const pairs = new Float64Array(graph.edges.length)
  let edges = 0,
    rules = 0,
    local = 0,
    crossPackage = 0
  for (const e of graph.edges) {
    const { from, to } = e
    pairs[edges++] = from * symbols + to
    incoming[to]++
    outgoing[from]++
    owner[to].edges++
    if (owner[from] === owner[to]) local++
    if (owner[from].name !== owner[to].name) crossPackage++
    assert(e.rules.length)
    for (const rule of e.rules) {
      const r = graph.references[rule.evidence]
      assert(r.source === from && r.owner === to && r.usage !== 'type')
      rules++
    }
  }
  pairs.sort()
  for (let i = 1; i < pairs.length; i++) assert(pairs[i] > pairs[i - 1], 'Duplicate endpoint pair')
  const workspaces = {}
  for (const f of files.values()) {
    const bucket = (workspaces[f.name] ??= { files: 0, symbols: 0, edges: 0 })
    bucket.files++
    bucket.symbols += f.symbols
    bucket.edges += f.edges
  }
  return {
    files: files.size,
    symbols,
    edges,
    total: symbols + edges,
    kinds,
    local,
    crossPackage,
    crossFileSamePackage: edges - local - crossPackage,
    references: graph.references.length,
    rules,
    diagnostics: graph.diagnostics.length,
    buckets: ['0', '1', '2-4', '5-16', '17-64', '65-256', '257+'],
    incoming: spread(incoming),
    outgoing: spread(outgoing),
    workspaces,
    reachable: reachable(graph, incoming),
  }
}
