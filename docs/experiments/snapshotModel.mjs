// 数字投影仅覆盖一种已解析的单目标值关系。ID 是所在数组的下标。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const U32 = Uint32Array
const U8 = Uint8Array
export const schemas = {
  refs: { source: U32, owner: U32, fileId: U32, startLine: U32, endLine: U32, usage: U8, via: U32 },
  raw: { from: U32, to: U32, first: U32, count: U8 },
  graph: { offsets: U32, to: U32, first: U32, count: U8 },
  bySource: { offsets: U32, ids: U32 },
}
export const starts = [0, 20, 120, 99]

export function allocate(schema, count) {
  return Object.fromEntries(Object.entries(schema).map(([key, Type]) => [key, new Type(count)]))
}

// 每文件 100 个导出、100 个局部声明。组内有环，0 是跨组热点，99 只有类型使用。
export function generate(files, withEdges = true) {
  const refs = allocate(schemas.refs, files * 520)
  const raw = withEdges ? allocate(schemas.raw, files * 319) : null
  let r = 0
  let e = 0
  function attach(source, owner, line, usage, via = 0) {
    const count = via ? 2 : 1
    if (raw && usage !== 3) {
      raw.from[e] = source
      raw.to[e] = owner
      raw.first[e] = r
      raw.count[e++] = count
    }
    for (let j = 0; j < count; j++) {
      refs.source[r] = source
      refs.owner[r] = owner
      refs.fileId[r] = Math.floor(owner / 200)
      refs.startLine[r] = line
      refs.endLine[r] = line
      refs.usage[r] = usage
      refs.via[r++] = via
    }
  }

  for (let file = 0; file < files; file++) {
    const base = file * 200
    const group = file - file % 50
    const near = (group + (file + 1) % 50) * 200
    const far = (group + (file + 7) % 50) * 200
    for (let k = 0; k < 100; k++) {
      const out = base + k
      const local = out + 100
      const sibling = k - k % 10 + (k + 1) % 10
      const imported = sibling === 99 ? 90 : Math.max(1, sibling)
      const line = 201 + k * 10
      const isLinear = k % 5 < 4
      attach(k === 0 ? 0 : near + k, local, line, k === 99 ? 3 : 2, base + k * 2 + 1)
      attach(far + imported, isLinear ? out : local, isLinear ? line + 6 : line + 2, 1, base + k * 2 + 2)
      attach(local, out, line + 7, 1)
      if (!isLinear) attach(local, base + sibling, 209 + sibling * 10, 1)
    }
  }
  assert.equal(r, refs.source.length)
  if (raw) assert.equal(e, raw.from.length)
  return { refs, raw }
}

// 顺序计数、前缀和、按游标填入。保留同一来源下原本的相对顺序。
function partition(keys, symbols, put) {
  const offsets = new U32(symbols + 1)
  for (let i = 0; i < keys.length; i++) offsets[keys[i] + 1]++
  for (let i = 1; i <= symbols; i++) offsets[i] += offsets[i - 1]
  const cursor = offsets.slice(0, symbols)
  for (let i = 0; i < keys.length; i++) put(i, cursor[keys[i]]++)
  return offsets
}

export function buildGraph(raw, symbols) {
  const to = new U32(raw.to.length)
  const first = new U32(to.length)
  const count = new U8(to.length)
  const offsets = partition(raw.from, symbols, (i, slot) => {
    to[slot] = raw.to[i]
    first[slot] = raw.first[i]
    count[slot] = raw.count[i]
  })
  return { offsets, to, first, count }
}

export function buildBySource(refs, symbols) {
  const ids = new U32(refs.source.length)
  const offsets = partition(refs.source, symbols, (i, slot) => { ids[slot] = i })
  return { offsets, ids }
}

// 校验所有列的完整内容，独立于物理文件、分块与 JSON 表示。
export function fingerprint({ refs, graph, bySource }) {
  const hash = createHash('sha256')
  for (const [name, table] of Object.entries({ refs, graph, bySource })) {
    for (const key of Object.keys(schemas[name])) hash.update(table[key])
  }
  return hash.digest('hex')
}

export function walk(graph) {
  const { offsets, to } = graph
  const queue = new U32(offsets.length - 1)
  const seen = new U8(queue.length)
  return starts.map((start, i) => {
    const mark = i + 1
    let end = 1
    queue[0] = start
    seen[start] = mark
    for (let j = 0; j < end; j++) {
      const id = queue[j]
      for (let p = offsets[id]; p < offsets[id + 1]; p++) {
        const next = to[p]
        if (seen[next] === mark) continue
        seen[next] = mark
        queue[end++] = next
      }
    }
    return end
  })
}

export function verifyReferences({ refs, graph, bySource }) {
  const { offsets, ids } = bySource
  for (let source = 0; source + 1 < offsets.length; source++) {
    for (let p = offsets[source]; p < offsets[source + 1]; p++) {
      assert.equal(refs.source[ids[p]], source)
    }
    for (let p = graph.offsets[source]; p < graph.offsets[source + 1]; p++) {
      const first = graph.first[p]
      for (let r = first; r < first + graph.count[p]; r++) {
        assert.equal(refs.source[r], source)
        assert.equal(refs.owner[r], graph.to[p])
        assert.notEqual(refs.usage[r], 3)
      }
    }
  }
  // 两处相同 JSX 共享同一行，但查询仍须返回两个不同 ID。
  assert.notEqual(ids[0], ids[1])
  assert.equal(refs.usage[ids[0]], 2)
  assert.equal(refs.startLine[ids[0]], refs.startLine[ids[1]])
  return starts.map(start => offsets[start + 1] - offsets[start])
}
