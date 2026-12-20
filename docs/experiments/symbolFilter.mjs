// 独立合成实验。只模拟已链接的值依赖，各组的符号 ID 和直接引用完全相同。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpus } from 'node:os'
import { performance } from 'node:perf_hooks'

const [mode = 'full', count = '20000', ratio = '80'] = process.argv.slice(2)
const files = Number(count)
const linear = Number(ratio)
const width = 200
const symbols = files * width
const mib = bytes => +(bytes / 1024 ** 2).toFixed(2)
const elapsed = start => +(performance.now() - start).toFixed(2)
const privateCount = files * 100
const eligible = privateCount * linear / 100
const edgeCount = privateCount * 4 - eligible
const useCount = edgeCount + symbols

assert.ok(global.gc, 'Run node --expose-gc')
assert.ok(['full', 'early', 'late', 'reuse', 'lean', 'objects'].includes(mode))
assert.ok(Number.isInteger(files) && files >= 50 && files % 50 === 0 && files <= 20000)
assert.ok([20, 80].includes(linear))

// 每个文件 100 个具名导出、100 个私有声明。前 100 个槽是导出。
// 每个绑定有两次使用。每组 50 个文件形成环，槽 0 还共享全仓热点。
function createRecords() {
  const declarations = new Uint32Array(symbols * 4)
  const imports = new Uint32Array(symbols * 4)
  const exports = new Uint32Array(privateCount * 3)
  const refs = new Uint32Array(useCount * 5)
  let cursor = 0

  // 每条边的使用点连续存放，首条使用点 ID 同时标记该组证据。
  function add(source, owner, binding, line) {
    const offset = cursor * 5
    refs[offset] = source
    refs[offset + 1] = owner
    refs[offset + 2] = binding
    refs[offset + 3] = line
    refs[offset + 4] = binding === 0 ? 1 : 2
    cursor++
  }

  function attach(id, source, owner, line) {
    imports.set([Math.floor(id / width), source, id, line], id * 4)
    add(source, owner, id + 1, line)
    add(source, owner, id + 1, line + 1)
  }

  for (let file = 0; file < files; file++) {
    const base = width * file
    const group = file - file % 50
    const near = (group + (file + 1) % 50) * width
    const far = (group + (file + 7) % 50) * width
    for (let k = 0; k < 100; k++) {
      const out = base + k
      const local = out + 100
      const line = 201 + k * 10
      const sibling = k - k % 10 + (k + 1) % 10
      const isLinear = k % 5 < linear / 20
      declarations.set([file, out, line + 5, line + 9], out * 4)
      declarations.set([file, local, line, line + 4], local * 4)
      exports.set([file, k, out], (file * 100 + k) * 3)
      attach(base + 2 * k, k === 0 ? 0 : near + k, local, line)
      attach(base + 2 * k + 1, far + sibling, isLinear ? out : local, isLinear ? line + 5 : line + 2)
      add(local, out, 0, line + 7)
      if (!isLinear) add(local, base + sibling, 0, 209 + sibling * 10)
    }
  }
  assert.equal(cursor, useCount)
  return { declarations, imports, exports, refs }
}

function visitEdges(refs, visit) {
  for (let i = 0; i < refs.length; i += refs[i + 2] === 0 ? 5 : 10) {
    visit(refs[i], refs[i + 1], i / 5)
  }
}

// 样例的私有节点互不相邻，且没有挂载、动态条件和成员映射。
// 跳过一个节点仍需能从它起查，也要能找回第二段的原始证据。
function selectShortcuts(refs) {
  const incoming = new Uint8Array(symbols)
  const next = new Uint32Array(symbols)
  const multiple = 0xffffffff
  visitEdges(refs, (from, to, evidence) => {
    if (incoming[to] < 2) incoming[to]++
    next[from] = next[from] ? multiple : evidence + 1
  })
  let selected = 0
  for (let id = 0; id < symbols; id++) {
    if (id % width < 100 || incoming[id] !== 1 || next[id] === multiple) next[id] = 0
    if (next[id]) selected++
  }
  assert.equal(selected, eligible)
  return next
}

// 复用填充时的临时游标统计入度。只为传播预计算下一站，直接边仍按证据取 owner。
function attachJumps({ offsets, targets }, incoming) {
  incoming.fill(0)
  for (let i = 0; i < targets.length; i++) incoming[targets[i]]++
  let jumps = 0
  for (let i = 0; i < targets.length; i++) {
    const owner = targets[i]
    if (owner % width < 100 || incoming[owner] !== 1) continue
    if (offsets[owner + 1] - offsets[owner] !== 1) continue
    const successor = targets[offsets[owner]]
    assert.ok(successor % width < 100)
    targets[i] = successor
    jumps++
  }
  assert.equal(jumps, eligible)
}

// 正向邻接表。lean 组仅存首条证据 ID，通过引用读目标。真实的无引用边需另存目标。
function buildIndex(refs, next, layout = 'full') {
  const offsets = new Uint32Array(symbols + 1)
  visitEdges(refs, from => {
    if (!next?.[from]) offsets[from + 1]++
  })
  for (let i = 1; i <= symbols; i++) offsets[i] += offsets[i - 1]
  const evidence = new Uint32Array(offsets[symbols])
  const targets = layout === 'lean' ? null : new Uint32Array(evidence.length)
  const cursor = offsets.slice()
  visitEdges(refs, (from, to, ref) => {
    if (next?.[from]) return
    const pos = cursor[from]++
    if (targets) targets[pos] = next?.[to] ? refs[(next[to] - 1) * 5 + 1] : to
    evidence[pos] = ref
  })
  assert.equal(evidence.length, edgeCount - (next ? eligible : 0))
  if (layout === 'reuse') attachJumps({ offsets, targets }, cursor)
  return { offsets, targets, evidence, next }
}

function verifyIndex(refs, graph) {
  const { targets, evidence, next, offsets } = graph
  let recovered = 0
  for (let from = 0; from < symbols; from++) {
    for (let p = offsets[from]; p < offsets[from + 1]; p++) {
      const id = evidence[p] * 5
      const owner = refs[id + 1]
      assert.equal(refs[id], from)
      recovered++
      if (!targets || targets[p] === owner) continue
      if (mode === 'reuse') {
        assert.equal(offsets[owner + 1] - offsets[owner], 1)
        assert.equal(refs[evidence[offsets[owner]] * 5 + 1], targets[p])
        continue
      }
      assert.ok(next?.[owner])
      const second = (next[owner] - 1) * 5
      assert.equal(refs[second], owner)
      assert.equal(refs[second + 1], targets[p])
      recovered++
    }
  }
  assert.equal(recovered, edgeCount)
}

function measureQueries(graph, refs) {
  const queue = new Uint32Array(symbols)
  const seen = new Uint32Array(symbols)
  let stamp = 0
  function run(start) {
    stamp++
    const { offsets, targets, evidence, next } = graph
    const first = next?.[start] ? refs[(next[start] - 1) * 5 + 1] : start
    queue[0] = first
    seen[first] = stamp
    let end = 1
    let scanned = 0
    for (let i = 0; i < end; i++) {
      const from = queue[i]
      for (let p = offsets[from]; p < offsets[from + 1]; p++) {
        scanned++
        const to = targets ? targets[p] : refs[evidence[p] * 5 + 1]
        if (seen[to] === stamp) continue
        seen[to] = stamp
        queue[end++] = to
      }
    }
    return { visited: end, scanned }
  }
  function measure(start) {
    const counts = run(start)
    const hits = queue.slice(0, counts.visited).filter(id => id % width < 100).sort()
    const hash = createHash('sha256').update(hits).digest('hex')
    for (let i = 0; i < 5; i++) run(start)
    const times = []
    for (let i = 0; i < 31; i++) {
      const t = performance.now()
      run(start)
      times.push(performance.now() - t)
    }
    times.sort((a, b) => a - b)
    return { ...counts, exports: hits.length, hash, medianMs: +times[15].toFixed(4), p95Ms: +times[29].toFixed(4) }
  }
  return { hot: measure(0), local: measure(20), private: measure(120) }
}

function measureBuild(refs) {
  const start = performance.now()
  const original = mode === 'early' ? null : buildIndex(refs, null, mode)
  const fullMs = elapsed(start)
  const selectStart = performance.now()
  const next = mode === 'early' || mode === 'late' ? selectShortcuts(refs) : null
  const selectMs = elapsed(selectStart)
  const projectStart = performance.now()
  const graph = next ? buildIndex(refs, next) : original
  const projectMs = elapsed(projectStart)
  const indexMs = elapsed(start)
  const peakBuildMiB = mib(process.resourceUsage().maxRSS * 1024)
  // late 组在第二份索引完工前保留第一份，模拟完整图交付给优化插件。
  if (original) assert.equal(original.evidence.length, edgeCount)
  return { graph, fullMs, selectMs, projectMs, indexMs, peakBuildMiB }
}

function sizeOf(rows) {
  return mib(Object.values(rows).reduce((bytes, array) => bytes + (array?.byteLength ?? 0), 0))
}

// 独立的存储对照。仅替换邻接索引，声明和引用仍使用同一批数字列。
function measureObjects(refs) {
  const before = process.memoryUsage().heapUsed
  const start = performance.now()
  const outgoing = new Map()
  visitEdges(refs, (from, to, evidence) => {
    let list = outgoing.get(from)
    if (!list) {
      list = []
      outgoing.set(from, list)
    }
    list.push({ to, evidence })
  })
  const indexMs = elapsed(start)
  const peakBuildMiB = mib(process.resourceUsage().maxRSS * 1024)
  global.gc()
  const { rss, heapUsed } = process.memoryUsage()
  let edges = 0
  for (const [from, list] of outgoing) {
    for (const { to, evidence } of list) {
      assert.equal(refs[evidence * 5], from)
      assert.equal(refs[evidence * 5 + 1], to)
      edges++
    }
  }
  assert.equal(edges, edgeCount)
  return { edges, heapDeltaMiB: mib(heapUsed - before), indexMs, peakBuildMiB, rssMiB: mib(rss) }
}

function measureLayout(refs) {
  if (mode === 'objects') return measureObjects(refs)
  const { graph, ...build } = measureBuild(refs)
  global.gc()
  const rssMiB = mib(process.memoryUsage().rss)
  verifyIndex(refs, graph)
  const queries = measureQueries(graph, refs)
  return { edges: graph.evidence.length, indexMiB: sizeOf(graph), ...build, rssMiB, queries }
}

const start = performance.now()
const records = createRecords()
const recordMs = elapsed(start)
global.gc()
const result = measureLayout(records.refs)
console.info(JSON.stringify({
  mode, files, linear, symbols, eligible, refs: useCount, recordMs, ...result,
  recordsMiB: sizeOf(records), node: process.version, platform: process.platform, cpu: cpus()[0].model,
}))
