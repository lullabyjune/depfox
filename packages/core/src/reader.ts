import type {
  ReadSnapshot,
  ReadSymbol,
  ReadAnchor,
  ReadBinding,
  ReadReference,
  ReadRequest,
  ReadFile,
  ReadExportEntry,
  ReadLink,
  ReadEdge,
  ReadFact,
  SymbolId,
  RequestId,
  ReferenceId,
  ImportId,
  ExportId,
  SymbolHandle,
} from './model.ts'
import { exportTargets, slot } from './links.ts'
import { rangeIndex, type RangeEntries } from './range.ts'

/**
 * 单份快照上的只读观察接口。references 查谁使用了该声明，uses 查该声明
 * 使用了谁。直接出现次数看引用记录，传播关系看归并后的出入边及各条规则。
 * 业务上的命中范围和诊断归属由 Consumer 判定。
 */
export type GraphReader = Readonly<{
  snapshot: ReadSnapshot
  meta: ReadSnapshot['meta']
  diagnostics: ReadSnapshot['diagnostics']
  file: (path: string) => ReadFile | undefined
  hasFile: (path: string) => boolean
  symbol: (id: SymbolId) => ReadSymbol
  binding: (id: ImportId) => ReadBinding
  reference: (id: ReferenceId) => ReadReference
  request: (id: RequestId) => ReadRequest
  exportEntry: (id: ExportId) => ReadExportEntry
  handle: (id: SymbolId) => SymbolHandle
  resolveHandle: (handle: SymbolHandle) => ReadSymbol
  range: (file: string, line: number, end?: number) => RangeEntries
  link: (file: string, name: string) => ReadLink | undefined
  importers: (file: string, name: string) => readonly ReadBinding[]
  incomingLinks: (file: string, name: string) => readonly ReadLink[]
  forwardedBy: (id: ImportId) => readonly ExportId[]
  linksForExport: (id: ExportId) => readonly ReadLink[]
  declarations: (file: string) => readonly ReadSymbol[]
  bindingsIn: (file: string) => readonly ReadBinding[]
  exportsIn: (file: string) => readonly ReadExportEntry[]
  linksIn: (file: string) => readonly ReadLink[]
  writes: (id: SymbolId) => readonly ReadAnchor[]
  outbound: (id: SymbolId) => readonly ReadEdge[]
  inbound: (id: SymbolId) => readonly ReadEdge[]
  references: (id: SymbolId) => readonly ReadReference[]
  uses: (id: SymbolId) => readonly ReadReference[]
  aliasUses: (id: ReferenceId) => readonly ReadReference[]
  via: (id: ImportId) => readonly ReadReference[]
  bindings: (id: SymbolId) => readonly ReadBinding[]
  links: (id: SymbolId) => readonly ReadLink[]
  facts: (id: SymbolId) => readonly ReadFact[]
  factsByKind: (kind: string) => readonly ReadFact[]
}>

const empty = Object.freeze([])
function append<K, T>(map: Map<K, T[]>, key: K, value: T) {
  const list = map.get(key)
  if (list) {
    list.push(value)
    return
  }
  map.set(key, [value])
}

function lookup<K, T>(map: Map<K, T[]>) {
  // 数组由多个查询共享，统一冻结后再交给调用方，避免每次查询复制邻接表。
  for (const list of map.values()) Object.freeze(list)
  return (key: K): readonly T[] => map.get(key) ?? empty
}

function group<K, T>(rows: readonly T[], key: (row: T) => K) {
  const map = new Map<K, T[]>()
  for (const row of rows) append(map, key(row), row)
  return lookup(map)
}

// 以公开名称所在的模块为键。两个入口可能最终指向同一声明，但只改其中
// 一个入口时，仍须能找回经过这一入口的导入者和转发者。
function linkIndex(s: ReadSnapshot) {
  const links = new Map<string, ReadLink>()
  const incoming = new Map<string, ReadLink[]>()
  const steps = new Map<ExportId, ReadLink[]>()
  const importers = new Map<string, ReadBinding[]>()
  const target = exportTargets(s)
  const locals = new Map<string, ImportId>()
  const forwards = new Map<ImportId, ExportId[]>()
  for (const b of s.imports) {
    const path = s.requests[b.request]!.target
    if (b.space === 'type' || b.namespace) continue
    locals.set(slot(b.file, b.local), b.id)
    if (path !== null) append(importers, slot(path, b.imported), b)
  }
  for (const [id, entry] of s.exports.entries()) {
    if (entry.local === undefined || entry.space === 'type') continue
    const binding = locals.get(slot(entry.file, entry.local))
    if (binding !== undefined) append(forwards, binding, id as ExportId)
  }
  for (const link of s.links) {
    links.set(slot(link.file, link.name), link)
    const origins = new Set<string>()
    for (const index of link.steps) {
      append(steps, index, link)
      const key = target(s.exports[index]!, link.name)
      if (key !== undefined) origins.add(key)
    }
    for (const key of origins) append(incoming, key, link)
  }
  const reverse = lookup(incoming)
  const bindings = lookup(importers)
  return {
    link: (file: string, name: string) => links.get(slot(file, name)),
    importers: (file: string, name: string) => bindings(slot(file, name)),
    incomingLinks: (file: string, name: string) => reverse(slot(file, name)),
    linksForExport: indexed(s.exports, 'export', lookup(steps)),
    forwardedBy: indexed(s.imports, 'import', lookup(forwards)),
  }
}

function at<T>(rows: readonly T[], kind: string) {
  return (id: number): T => {
    if (!Number.isSafeInteger(id) || id < 0 || id >= rows.length)
      throw new RangeError('Invalid ' + kind + ' ID')
    return rows[id]!
  }
}

// 无效 ID 必须拒绝，不能与「有这个声明，尚无使用者」混为同一种空结果。
function indexed<K extends number, T>(
  rows: readonly unknown[],
  kind: string,
  get: (key: K) => readonly T[],
) {
  const requireRow = at(rows, kind)
  return (id: K) => {
    requireRow(id)
    return get(id)
  }
}

function handles(s: ReadSnapshot) {
  // 只有带快照身份的句柄才允许跨调用方传递，裸编号仅在当前表内有意义。
  const symbol = at(s.symbols, 'symbol')
  const { snapshotId } = s.meta
  return {
    symbol,
    handle: (id: SymbolId): SymbolHandle => Object.freeze({ snapshotId, symbolId: symbol(id).id }),
    resolveHandle: (handle: SymbolHandle) => {
      if (handle?.snapshotId !== snapshotId) throw new Error('Snapshot identity mismatch')
      return symbol(handle.symbolId)
    },
  }
}

export function createReader(snapshot: ReadSnapshot): GraphReader {
  const { files, symbols, edges, references, imports, links, facts, meta, diagnostics } = snapshot
  const paths = new Map(files.map((f) => [f.file, f]))
  const bySymbol = <T>(get: (id: SymbolId) => readonly T[]) => indexed(symbols, 'symbol', get)
  return Object.freeze({
    snapshot,
    meta,
    diagnostics,
    ...handles(snapshot),
    ...linkIndex(snapshot),
    hasFile: (path: string) => paths.has(path),
    file: (path: string) => paths.get(path),
    binding: at(imports, 'import'),
    reference: at(references, 'reference'),
    request: at(snapshot.requests, 'request'),
    exportEntry: at(snapshot.exports, 'export'),
    range: rangeIndex(snapshot),
    declarations: group(symbols, (s) => s.file),
    bindingsIn: group(imports, (b) => b.file),
    exportsIn: group(snapshot.exports, (e) => e.file),
    linksIn: group(links, (l) => l.file),
    writes: bySymbol(group(snapshot.anchors, (a) => a.symbol)),
    outbound: bySymbol(group(edges, (e) => e.from)),
    inbound: bySymbol(group(edges, (e) => e.to)),
    references: bySymbol(group(references, (r) => r.source)),
    uses: bySymbol(group(references, (r) => r.owner)),
    aliasUses: indexed<ReferenceId, ReadReference>(
      references,
      'reference',
      group(references, (r) => r.aliasOf),
    ),
    via: indexed<ImportId, ReadReference>(
      imports,
      'import',
      group(references, (r) => r.via),
    ),
    bindings: bySymbol(group(imports, (b) => b.source)),
    links: bySymbol(group(links, (l) => l.source)),
    facts: bySymbol(group(facts, (f) => f.symbol)),
    factsByKind: group(facts, (f) => f.kind),
  })
}
