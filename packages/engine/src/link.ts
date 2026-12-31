import {
  precision,
  slot,
  type SnapshotDraft,
  type Edge,
  type ImportId,
  type SymbolId,
  type ReferenceId,
  type RequestId,
  type LinkContext,
  type Location,
  type ReadReference,
} from '@depfox/core'
import type { LinkedModule, LocalSummary } from '@depfox/core'

// 局部编号从零开始，合并时按各自表的起始位置重定位。分析插件也能提交
// 请求，因此 requestBase 与 importBase 必须分别计算。
export function merge(g: SnapshotDraft, s: LocalSummary): LinkedModule {
  const symbolBase = g.symbols.length
  const importBase = g.imports.length
  const requestBase = g.requests.length
  const referenceBase = g.references.length
  const symbol = (id: SymbolId) => (symbolBase + id) as SymbolId
  const binding = (id: ImportId) => (importBase + id) as ImportId
  const request = (id: RequestId) => (requestBase + id) as RequestId
  const reference = (id: ReferenceId) => (referenceBase + id) as ReferenceId
  const locals = new Map<string, SymbolId>()
  const bindings = new Map<string, ImportId>()
  const references = new Map<number, ReferenceId>()
  for (const row of s.symbols) {
    const id = symbol(row.id)
    g.symbols.push({ ...row, id })
    if (row.space !== 'type') locals.set(row.name, id)
  }
  for (const row of s.anchors) g.anchors.push({ ...row, symbol: symbol(row.symbol) })
  for (const row of s.requests) g.requests.push({ ...row })
  for (const row of s.imports) {
    const id = binding(row.id)
    g.imports.push({ ...row, id, request: request(row.request), source: null })
    if (row.space === 'value' || !bindings.has(row.local)) bindings.set(row.local, id)
  }
  for (const row of s.exports) {
    if (row.request === undefined) {
      g.exports.push({ ...row })
      continue
    }
    g.exports.push({ ...row, request: request(row.request) })
  }
  for (const row of s.references) {
    const local = row.source === null ? undefined : s.symbols[row.source]
    if (!s.symbols[row.owner] || row.file !== s.file)
      throw new Error('Invalid reference owner in ' + s.file)
    if (row.via === null && (!local || local.file !== s.file || local.name !== row.local))
      throw new Error('Inconsistent local reference in ' + s.file)
    if (row.via !== null && s.imports[row.via]?.local !== row.local)
      throw new Error('Invalid import binding in ' + s.file)
    g.references.push({
      ...row,
      id: reference(row.id),
      ...(row.aliasOf === undefined ? {} : { aliasOf: reference(row.aliasOf) }),
      owner: symbol(row.owner),
      via: row.via === null ? null : binding(row.via),
      source: row.source === null ? null : symbol(row.source),
    })
  }
  for (const [offset, id] of s.offsets) references.set(offset, reference(id))
  for (const row of s.diagnostics) g.diagnostics.push({ ...row })
  const declarations = { first: symbolBase, count: s.symbols.length }
  return { file: s.file, failed: s.failed, locals, bindings, references, declarations }
}

/** 相同端点只生成一条传播边。同一行的两次引用仍要保留两条独立证据。 */
export function linkEdges(graph: SnapshotDraft) {
  const pairs = new Map<string, Edge>()
  for (const ref of graph.references) {
    if (ref.source === null || ref.usage === 'type') continue
    const key = ref.source + ':' + ref.owner
    const edge: Edge = pairs.get(key) ?? { from: ref.source, to: ref.owner, rules: [] }
    edge.rules.push({ evidence: ref.id, precision: precision(ref), target: 'default' })
    pairs.set(key, edge)
  }
  graph.edges = [...pairs.values()]
}

// SDK 允许直接传入满足 Location 的声明，只保留位置，避免携带旧 ID 等字段。
function position({ file, line, end }: Location) {
  return { file, line, end }
}

// link 阶段的草稿仍可写。只冻结引用外层会把动态取值的位置泄漏给插件，
// 直接冻结原数组又会影响适配器持有的数据。只在插件读取时复制这组证据。
function readReference(row: SnapshotDraft['references'][number]): ReadReference {
  if (!row.dynamicReads) return Object.freeze({ ...row }) as ReadReference
  const dynamicReads = row.dynamicReads.map((site) => Object.freeze({ ...site }))
  return Object.freeze({ ...row, dynamicReads: Object.freeze(dynamicReads) }) as ReadReference
}

/** 通过任务内的位置索引找回引用。写操作由引擎分配 ID 并标记实际提交者。 */
export function linkContexts(g: SnapshotDraft, modules: ReadonlyMap<string, LinkedModule>) {
  const exports = new Map(g.links.map((link) => [slot(link.file, link.name), link.source]))
  return (plugin: string, check: () => void): LinkContext => ({
    reference(file, offset) {
      check()
      const id = modules.get(file)?.references.get(offset)
      if (id !== undefined) return readReference(g.references[id]!)
    },
    declaration(file, local) {
      check()
      const range = modules.get(file)?.declarations
      if (!range || !Number.isInteger(local) || local < 0 || local >= range.count) return
      const row = g.symbols[range.first + local]!
      return Object.freeze({ ...row })
    },
    declarations(file) {
      check()
      return g.symbols.filter((row) => row.file === file).map((row) => Object.freeze({ ...row }))
    },
    resolveExport(file, name) {
      check()
      return exports.get(slot(file, name)) ?? undefined
    },
    createSymbol(row) {
      check()
      const id = g.symbols.length as SymbolId
      g.symbols.push({ ...position(row), name: row.name, id, kind: 'plugin:' + plugin })
      return id
    },
    addEdge(from, to, at) {
      check()
      if (!g.symbols[from] || !g.symbols[to]) throw new Error('Invalid plugin edge endpoints')
      g.references.push({
        ...position(at),
        id: g.references.length as ReferenceId,
        owner: to,
        source: from,
        local: g.symbols[from].name,
        via: null,
        usage: 'plugin',
        plugin,
      })
    },
    addFact(fact) {
      check()
      g.facts.push({ ...structuredClone(fact), producer: plugin })
    },
    report(diagnostic) {
      check()
      g.diagnostics.push({
        ...position(diagnostic),
        code: diagnostic.code,
        message: diagnostic.message,
      })
    },
  })
}
