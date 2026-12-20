import { constants } from 'node:buffer'
import { performance } from 'node:perf_hooks'
import { parentPort, workerData } from 'node:worker_threads'

import { load, save } from './snapshotLayout.mjs'
import { buildBySource, buildGraph, fingerprint, generate, verifyReferences, walk } from './snapshotModel.mjs'

const [task, mode, size, folder] = workerData
  ? [workerData.task, workerData.mode, workerData.files, workerData.parts]
  : process.argv.slice(2)
const elapsed = start => +(performance.now() - start).toFixed(3)
const peak = () => workerData ? null : +(process.resourceUsage().maxRSS / 1024).toFixed(2)

function probeStringLimit() {
  // 在独立进程中复用 1 MiB 输入，序列化后刚超过本机单字符串限制。
  const maxLength = constants.MAX_STRING_LENGTH
  const chunk = 'x'.repeat(1024 * 1024)
  const count = Math.ceil(maxLength / (chunk.length + 3))
  if (count > 512) throw new Error('Probe size exceeds the experiment budget')
  try {
    JSON.stringify(Array(count).fill(chunk))
  } catch (error) {
    return { maxLength, requested: count * (chunk.length + 3) + 1, error: error.name, message: error.message }
  }
  throw new Error('Expected the single-string limit')
}

function prepare(data, symbols, withGraph, withRefs) {
  let graphMs = 0
  let refsMs = 0
  if (withGraph && !data.graph) {
    const t = performance.now()
    data.graph = buildGraph(data.raw, symbols)
    delete data.raw
    graphMs = elapsed(t)
  }
  if (withRefs && !data.bySource) {
    const t = performance.now()
    data.bySource = buildBySource(data.refs, symbols)
    refsMs = elapsed(t)
  }
  return { graphMs, refsMs }
}

function writeCase() {
  const files = Number(size)
  const symbols = files * 200
  const data = generate(files)
  if (!workerData) global.gc()
  const t = performance.now()
  const costs = prepare(data, symbols, mode === 'csr' || mode === 'indexed', mode === 'indexed')
  const ts = performance.now()
  const storage = save(folder, mode, symbols, data)
  const result = { ...storage, ...costs, saveMs: elapsed(ts), totalMs: elapsed(t), peakMiB: peak() }
  // 在计时区间外生成对照指纹，写入时不强制建立没有持久化的索引。
  prepare(data, symbols, true, true)
  return { ...result, digest: fingerprint(data) }
}

function readCase() {
  const graphOnly = task === 'impact'
  const t = performance.now()
  const { symbols, data, bytes } = load(folder, graphOnly)
  const loadMs = elapsed(t)
  const costs = prepare(data, symbols, true, !graphOnly)
  const result = { loadMs, ...costs, readyMs: elapsed(t), peakMiB: peak() }
  const tq = performance.now()
  const hits = walk(data.graph)
  const queryMs = elapsed(tq)
  if (graphOnly) return { ...result, bytes, hits, queryMs }
  const probe = verifyReferences(data)
  return {
    ...result, hits, queryMs, probe, refs: data.refs.source.length, edges: data.graph.to.length,
    digest: fingerprint(data),
  }
}

function main() {
  if (task === 'limit') return probeStringLimit()
  if (task === 'write') return writeCase()
  if (task === 'read' || task === 'impact') return readCase()
  throw new Error('Run snapshotBench.mjs')
}

function report(summary) {
  if (!parentPort) return console.info(JSON.stringify(summary))
  if (task !== 'write') return parentPort.postMessage({ summary })
  const transfers = [...folder.values()].map(value => value.buffer)
  parentPort.postMessage({ summary, parts: folder }, transfers)
}

report(main())
