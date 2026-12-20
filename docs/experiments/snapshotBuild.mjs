// node docs/experiments/snapshotBuild.mjs [50|500|20000] [轮数]
// 在已解析的使用点上，测试何时将无序的直接关系变为可查询的出边。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { freemem } from 'node:os'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

import { allocate, buildBySource, buildGraph, fingerprint, generate, schemas, starts } from './snapshotModel.mjs'

const files = Number(process.argv[2] ?? 50)
const rounds = Number(process.argv[3] ?? 1)
const mode = process.argv[4]
assert.ok([50, 500, 20000].includes(files))
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 3)
const symbols = files * 200
const edges = files * 319
const U32 = Uint32Array

// 这个生成器中，同一导入的使用点连续，同一边的本地使用点只有一条。
function emit(refs, consume) {
  for (let first = 0; first < refs.source.length;) {
    const via = refs.via[first]
    let end = first + 1
    while (via && refs.via[end] === via) end++
    if (refs.usage[first] !== 3) consume(refs.source[first], refs.owner[first], first, end - first)
    first = end
  }
}

function columns() {
  return { to: new U32(edges), first: new U32(edges), count: new Uint8Array(edges) }
}

function buffered(refs) {
  const raw = allocate(schemas.raw, edges)
  let p = 0
  emit(refs, (from, to, first, count) => {
    raw.from[p] = from
    raw.to[p] = to
    raw.first[p] = first
    raw.count[p++] = count
  })
  assert.equal(p, edges)
  return buildGraph(raw, symbols)
}

function linked(refs) {
  const head = new U32(symbols)
  const tail = new U32(symbols)
  const next = new U32(edges)
  const out = columns()
  let p = 0
  emit(refs, (from, to, first, count) => {
    const prev = tail[from]
    if (!prev) head[from] = p + 1
    if (prev) next[prev - 1] = p + 1
    tail[from] = p + 1
    out.to[p] = to
    out.first[p] = first
    out.count[p++] = count
  })
  assert.equal(p, edges)
  return { head, next, ...out }
}

function replay(refs) {
  const offsets = new U32(symbols + 1)
  emit(refs, from => { offsets[from + 1]++ })
  for (let i = 1; i <= symbols; i++) offsets[i] += offsets[i - 1]
  assert.equal(offsets[symbols], edges)
  const cursor = offsets.slice(0, symbols)
  const out = columns()
  emit(refs, (from, to, first, count) => {
    const p = cursor[from]++
    out.to[p] = to
    out.first[p] = first
    out.count[p] = count
  })
  return { offsets, ...out }
}

function visit(graph, from, use) {
  if (graph.head) {
    for (let p = graph.head[from] - 1; p >= 0; p = graph.next[p] - 1) use(p)
    return
  }
  for (let p = graph.offsets[from]; p < graph.offsets[from + 1]; p++) use(p)
}

// 计时后将链表整理到相同顺序，逐列核对。实际链表查询不做此转换。
function normalize(graph) {
  if (graph.offsets) return graph
  const offsets = new U32(symbols + 1)
  const out = columns()
  let pos = 0
  function copy(p) {
    out.to[pos] = graph.to[p]
    out.first[pos] = graph.first[p]
    out.count[pos++] = graph.count[p]
  }
  for (let id = 0; id < symbols; id++) {
    visit(graph, id, copy)
    offsets[id + 1] = pos
  }
  assert.equal(pos, edges)
  return { offsets, ...out }
}

function queries(graph) {
  const queue = new U32(symbols)
  const seen = new U32(symbols)
  let marker = 0
  let end = 0
  function enqueue(p) {
    const next = graph.to[p]
    if (seen[next] === marker) return
    seen[next] = marker
    queue[end++] = next
  }
  function run(start) {
    marker++
    seen[start] = marker
    queue[0] = start
    end = 1
    for (let i = 0; i < end; i++) visit(graph, queue[i], enqueue)
    return end
  }
  const hits = starts.map(run)
  for (let i = 0; i < 5; i++) run(starts[0])
  const times = []
  for (let i = 0; i < 21; i++) {
    const t = performance.now()
    const n = run(starts[0])
    times.push(performance.now() - t)
    assert.equal(n, hits[0])
  }
  return { hits, hotspotMs: +times.sort((a, b) => a - b)[10].toFixed(3) }
}

const variants = { linked, buffered, replay }
function bench() {
  const { refs } = generate(files, false)
  global.gc()
  const t = performance.now()
  const graph = variants[mode](refs)
  const buildMs = +(performance.now() - t).toFixed(3)
  const peakMiB = +(process.resourceUsage().maxRSS / 1024).toFixed(2)
  const bytes = Object.values(graph).reduce((sum, col) => sum + col.byteLength, 0)
  const result = queries(graph)
  const digest = fingerprint({ refs, graph: normalize(graph), bySource: buildBySource(refs, symbols) })
  return { mode, buildMs, peakMiB, bytes, ...result, digest }
}

function compare() {
  assert.ok(freemem() > 2 * 1024 ** 3)
  const results = []
  const modes = Object.keys(variants)
  for (let i = 0; i < rounds; i++) {
    for (const name of [...modes.slice(i), ...modes.slice(0, i)]) {
      const result = spawnSync(process.execPath, [
        '--expose-gc', fileURLToPath(import.meta.url), String(files), '1', name,
      ], { encoding: 'utf8', windowsHide: true })
      if (result.error) throw result.error
      if (result.status !== 0) throw new Error(result.stderr || 'Build worker failed')
      const row = JSON.parse(result.stdout)
      if (results.length) {
        assert.deepEqual(results[0].hits, row.hits)
        assert.equal(results[0].digest, row.digest)
      }
      results.push({ repeat: i + 1, ...row })
    }
  }
  return { files, rounds, results }
}

console.info(JSON.stringify(mode ? bench() : compare()))
