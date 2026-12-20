// 测试用的文件格式。只读写本次运行生成的文件，二进制列约定小端。
import assert from 'node:assert/strict'
import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { endianness } from 'node:os'
import { join } from 'node:path'

import { allocate, schemas } from './snapshotModel.mjs'

const block = 32768

function readText(folder, name) {
  if (folder instanceof Map) {
    const bytes = folder.get(name)
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8')
  }
  return readFileSync(join(folder, name), 'utf8')
}
const rowTables = ['refs', 'raw']

function expand(name, t, start, end) {
  const rows = new Array(end - start)
  if (name === 'raw') {
    for (let i = start; i < end; i++) {
      rows[i - start] = { from: t.from[i], to: t.to[i], first: t.first[i], count: t.count[i] }
    }
    return rows
  }
  for (let i = start; i < end; i++) {
    rows[i - start] = {
      source: t.source[i], owner: t.owner[i], fileId: t.fileId[i], startLine: t.startLine[i],
      endLine: t.endLine[i], usage: t.usage[i], via: t.via[i],
    }
  }
  return rows
}

function packRows(name, t, rows, start) {
  if (name === 'raw') {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const j = i + start
      t.from[j] = row.from
      t.to[j] = row.to
      t.first[j] = row.first
      t.count[j] = row.count
    }
    return
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const j = i + start
    t.source[j] = row.source
    t.owner[j] = row.owner
    t.fileId[j] = row.fileId
    t.startLine[j] = row.startLine
    t.endLine[j] = row.endLine
    t.usage[j] = row.usage
    t.via[j] = row.via
  }
}

function saveBlocks(mode, data, put) {
  // 数字和 ASCII 字段名使字符数等于 UTF-8 字节数。按块去除括号并补逗号。
  let asSingle = JSON.stringify({ refs: [], raw: [] }).length
  let refsAsSingle = 0
  for (const name of rowTables) {
    const table = data[name]
    const size = name === 'refs' ? table.source.length : table.from.length
    for (let start = 0; start < size; start += block) {
      const end = Math.min(start + block, size)
      let chunk
      if (mode === 'rows') {
        chunk = JSON.stringify(expand(name, table, start, end))
        asSingle += chunk.length - 2 + Number(start > 0)
      }
      if (mode === 'columns') {
        const columns = Object.entries(table).map(([k, col]) => [k, Array.from(col.subarray(start, end))])
        chunk = JSON.stringify(Object.fromEntries(columns))
      }
      put(name + '.' + start + '.json', chunk)
    }
    if (name === 'refs') refsAsSingle = asSingle - JSON.stringify({ refs: [], raw: [] }).length + 2
  }
  if (mode === 'rows') return { asSingle, refsAsSingle }
  return {}
}

export function save(folder, mode, symbols, data) {
  assert.equal(endianness(), 'LE')
  let bytes = 0
  const put = (name, value) => {
    bytes += value.byteLength ?? Buffer.byteLength(value)
    if (!(folder instanceof Map)) {
      writeFileSync(join(folder, name), value, { flag: 'wx' })
      return
    }
    if (typeof value === 'string') {
      folder.set(name, new TextEncoder().encode(value))
      return
    }
    folder.set(name, new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice())
  }
  const refs = data.refs.source.length
  const edges = (data.raw ?? data.graph).to.length
  put('manifest.json', JSON.stringify({ version: 1, mode, symbols, refs, edges, block }))
  const header = bytes
  if (mode === 'single') {
    put('all.json', JSON.stringify({
      refs: expand('refs', data.refs, 0, refs),
      raw: expand('raw', data.raw, 0, edges),
    }))
    return { bytes, header }
  }
  if (mode === 'rows' || mode === 'columns') {
    const lengths = saveBlocks(mode, data, put)
    return { bytes, ...lengths }
  }
  for (const [name, table] of Object.entries(data)) {
    for (const [column, values] of Object.entries(table)) put(name + '.' + column + '.bin', values)
  }
  return { bytes }
}

function loadColumn(folder, name, Type, length) {
  const dest = new Type(length)
  if (folder instanceof Map) {
    const bytes = folder.get(name)
    assert.equal(bytes.length, dest.byteLength)
    new Uint8Array(dest.buffer).set(bytes)
    return dest
  }
  const path = join(folder, name)
  assert.equal(statSync(path).size, dest.byteLength)
  const buffer = Buffer.from(dest.buffer)
  const fd = openSync(path, 'r')
  try {
    let offset = 0
    while (offset < buffer.length) {
      const n = readSync(fd, buffer, offset, buffer.length - offset, null)
      assert.ok(n > 0)
      offset += n
    }
  } finally {
    closeSync(fd)
  }
  return dest
}

function readRows(folder, meta) {
  const read = name => JSON.parse(readText(folder, name))
  const single = meta.mode === 'single' ? read('all.json') : null
  const data = {}
  for (const name of rowTables) {
    const size = name === 'refs' ? meta.refs : meta.edges
    const table = allocate(schemas[name], size)
    data[name] = table
    if (single) {
      packRows(name, table, single[name], 0)
      continue
    }
    for (let i = 0; i < size; i += meta.block) {
      const chunk = read(name + '.' + i + '.json')
      if (meta.mode === 'rows') packRows(name, table, chunk, i)
      if (meta.mode === 'columns') {
        for (const key of Object.keys(table)) table[key].set(chunk[key], i)
      }
    }
  }
  return data
}

export function load(folder, graphOnly) {
  assert.equal(endianness(), 'LE')
  const manifest = readText(folder, 'manifest.json')
  const meta = JSON.parse(manifest)
  assert.equal(meta.version, 1)
  const { mode, symbols } = meta
  if (['single', 'rows', 'columns'].includes(mode)) return { symbols, data: readRows(folder, meta) }
  const names = ['refs', mode === 'binary' ? 'raw' : 'graph']
  if (mode === 'indexed') names.push('bySource')
  const data = {}
  let bytes = Buffer.byteLength(manifest)
  for (const name of graphOnly ? ['graph'] : names) {
    const table = {}
    const size = name === 'refs' || name === 'bySource' ? meta.refs : meta.edges
    for (const [key, Type] of Object.entries(schemas[name])) {
      if (graphOnly && key !== 'offsets' && key !== 'to') continue
      const length = key === 'offsets' ? symbols + 1 : size
      table[key] = loadColumn(folder, name + '.' + key + '.bin', Type, length)
      bytes += table[key].byteLength
    }
    data[name] = table
  }
  return { symbols, data, bytes }
}
