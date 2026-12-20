// node docs/experiments/snapshotBench.mjs [50|500|20000] [轮数]
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { cpus, freemem, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

const worker = fileURLToPath(new URL('./snapshotWorker.mjs', import.meta.url))
const files = Number(process.argv[2] ?? 50)
const repeats = Number(process.argv[3] ?? 1)
assert.ok([50, 500, 20000].includes(files))
assert.ok(Number.isInteger(repeats) && repeats >= 1 && repeats <= 3)
assert.ok(freemem() > (files === 20000 ? 6 : 2) * 1024 ** 3)

function run(...args) {
  const result = spawnSync(process.execPath, [
    '--max-old-space-size=2048', '--expose-gc', worker, ...args.map(String),
  ], { encoding: 'utf8', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr || 'Worker failed')
  return JSON.parse(result.stdout)
}

// 小样例用独立进程落盘。大样例转交字节缓冲区，在全新的 V8 实例里读取。
function memoryJob(task, mode, parts) {
  return new Promise((resolveJob, reject) => {
    const workerData = { task, mode, files, parts }
    const transferList = task === 'read' ? [...parts.values()].map(value => value.buffer) : []
    const instance = new Worker(worker, { workerData, transferList })
    let result
    instance.on('message', value => { result = value })
    instance.on('error', reject)
    instance.on('exit', code => {
      if (code || !result) return reject(new Error('Storage worker exited ' + code))
      resolveJob(result)
    })
  })
}

const memory = files === 20000
const root = resolve(tmpdir())
const destination = memory ? null : mkdtempSync(join(root, 'depfox-snapshot-'))

async function compare(mode, repeat) {
  const folder = memory ? null : mkdtempSync(join(destination, mode + '-'))
  const { summary: write, parts } = memory
    ? await memoryJob('write', mode, new Map())
    : { summary: run('write', mode, files, folder) }
  const result = { mode, repeat, write }
  if (mode === 'indexed') {
    const selected = memory ? new Map([...parts].filter(([name]) =>
      ['manifest.json', 'graph.offsets.bin', 'graph.to.bin'].includes(name))) : null
    result.impact = memory
      ? (await memoryJob('impact', mode, selected)).summary
      : run('impact', mode, files, folder)
    assert.ok(result.impact.bytes < write.bytes)
  }
  result.read = memory
    ? (await memoryJob('read', mode, parts)).summary
    : run('read', mode, files, folder)
  if (result.impact) assert.deepEqual(result.impact.hits, result.read.hits)
  assert.equal(write.digest, result.read.digest, 'Raw fields or index differ after reopening')
  return result
}

const limit = run('limit')
assert.equal(limit.error, 'RangeError')
const modes = ['rows', 'columns', 'binary', 'csr', 'indexed']
if (files < 20000) modes.unshift('single')
const results = []
for (let i = 0; i < repeats; i++) {
  for (const mode of [...modes.slice(i), ...modes.slice(0, i)]) {
    const row = await compare(mode, i + 1)
    const { read } = row
    assert.equal(read.refs, files * 520)
    assert.equal(read.edges, files * 319)
    assert.equal(read.probe.length, 4)
    assert.equal(read.probe[0], files * 2)
    assert.equal(read.probe[3], 2)
    assert.equal(read.hits[3], 1, 'Type-only use produced a propagation edge')
    if (results.length) {
      const first = results[0].read
      assert.equal(read.digest, first.digest)
      assert.deepEqual(read.hits, first.hits)
      assert.deepEqual(read.probe, first.probe)
    }
    results.push(row)
  }
}
const rows = results.find(item => item.mode === 'rows')
const single = results.find(item => item.mode === 'single')
if (single) assert.equal(rows.write.asSingle, single.write.bytes - single.write.header)
if (files === 20000) assert.ok(rows.write.asSingle > limit.maxLength)
console.info(JSON.stringify({
  node: process.version, platform: process.platform, cpu: cpus()[0].model,
  files, repeats, limit, destination, results,
}))
