import type { Diagnostic, GraphReader, ReadSnapshot, SymbolId } from '@depfox/core'
import { context, status } from '@depfox/query'

/** 初始焦点和显示层数只影响探索界面。搜索、聚合与原始证据始终覆盖整个快照。 */
export type GraphInput = {
  file?: string | undefined
  name?: string | undefined
  depth?: number | undefined
}

function focus(g: GraphReader, { file, name, depth = 1 }: GraphInput) {
  if (!Number.isSafeInteger(depth) || depth < 1)
    throw new Error('Graph depth must be a positive integer')
  if (name !== undefined && !file) throw new Error('Graph --symbol requires --file')
  const ids: SymbolId[] = []
  const issues: Diagnostic[] = []
  if (file !== undefined) {
    const at = { file, line: 1, end: 1 }
    if (!g.hasFile(file))
      issues.push({ ...at, code: 'outside-snapshot', message: 'File not in snapshot' })
    for (const s of g.declarations(file)) if (name === undefined || s.name === name) ids.push(s.id)
    if (!issues.length && name !== undefined && !ids.length)
      issues.push({ ...at, code: 'unknown-symbol', message: 'No declaration named ' + name })
  }
  return { selection: { file, name, ids, depth }, issues }
}

// 保持 from → to（被引用方 → 使用者）方向。一个有序声明对只计一次，
// 即使有多个调用点或转发路径。包的身份取实际 manifest 根目录，重名不合并。
function aggregate<K>(pairs: Iterable<readonly [K, K]>) {
  const groups = new Map<K, Map<K, number>>()
  for (const [from, to] of pairs) {
    let row = groups.get(from)
    if (!row) {
      row = new Map()
      groups.set(from, row)
    }
    row.set(to, (row.get(to) ?? 0) + 1)
  }
  const result: { from: K; to: K; count: number }[] = []
  for (const [from, row] of groups) for (const [to, count] of row) result.push({ from, to, count })
  return result
}

function* endpoints<T>(s: ReadSnapshot, key: (file: string) => T) {
  for (const edge of s.edges)
    yield [key(s.symbols[edge.from]!.file), key(s.symbols[edge.to]!.file)] as const
}

function hierarchy(s: ReadSnapshot) {
  const counts = new Map<string, number>()
  for (const symbol of s.symbols) counts.set(symbol.file, (counts.get(symbol.file) ?? 0) + 1)
  const files = s.files.map(({ file, packageRoot, lines }) => ({
    file,
    packageRoot,
    lines,
    symbols: counts.get(file) ?? 0,
  }))
  const parents = new Map(files.map((row) => [row.file, row.packageRoot]))
  const owners = new Map(s.packages.map((row) => [row.root, { ...row, files: 0, symbols: 0 }]))
  for (const { packageRoot: root, symbols } of files) {
    if (root === null) continue
    const pkg = owners.get(root)!
    pkg.files++
    pkg.symbols += symbols
  }
  return {
    files,
    packages: [...owners.values()],
    fileEdges: aggregate(endpoints(s, (file) => file)),
    packageEdges: aggregate(endpoints(s, (file) => parents.get(file) ?? null)),
  }
}

/** @feat graph.explore 依赖图探索
 * 提供可检索的投影。按证据表内 ID 关联，过滤展示时仍能回到原始位置。
 * 未解析的请求独立保留，不能通过包级邻接推导出不存在的声明关系。
 */
export function graph(g: GraphReader, input: GraphInput = {}) {
  const { selection, issues } = focus(g, input)
  const s = g.snapshot
  const diagnostics = [...issues, ...s.diagnostics]
  const outside = issues.some((d) => d.code === 'outside-snapshot')
  return {
    ...context(g),
    source: s.meta.source,
    focus: selection,
    status: outside ? ('out-of-scope' as const) : status(diagnostics, s.files.length),
    diagnostics,
    ...hierarchy(s),
    symbols: s.symbols,
    references: s.references,
    edges: s.edges,
    requests: s.requests.map((item, id) => ({ ...item, id })),
    exports: s.exports.map((item, id) => ({ ...item, id })),
    links: s.links,
    imports: s.imports,
    anchors: s.anchors,
    facts: s.facts,
  }
}
export type GraphProjection = ReturnType<typeof graph>
