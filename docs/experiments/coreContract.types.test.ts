import type {
  CodeSymbol, Edge, Fact, FileId, GraphReader, ImportId, Reference, Snapshot, SymbolId,
} from './coreContract.ts'

// 仅供 tsc 检查，函数不执行。删除限制后，对应的 @ts-expect-error 应失效。
function verifyReadBoundary(graph: GraphReader, file: FileId, id: SymbolId, snapshot: Snapshot) {
  const symbol: CodeSymbol | null = graph.getSymbol(id)
  const usages: Iterable<Reference> = graph.getReferences(id)
  const facts: Iterable<Fact> = graph.getFacts({ symbolId: id })
  const edges: Iterable<Edge> = graph.getOutgoingEdges(id)
  const incoming: Iterable<Edge> = graph.getIncomingEdges(id)
  // @ts-expect-error 同一筛选条件不能同时指向文件和声明
  graph.getFacts({ fileId: file, symbolId: id })

  // @ts-expect-error 文件不能充当图节点
  graph.getIncomingEdges(file)
  // @ts-expect-error 快照不能被查询方改写
  snapshot.symbols.pop()
  // @ts-expect-error 引用筛选属于 Refs Consumer
  void graph.findReferences
  // @ts-expect-error Core 不决定影响面
  void graph.impact
  // @ts-expect-error Core 不解释页面归属
  void graph.findPages
  // @ts-expect-error Core 不提供多跳依赖查询
  void graph.findDependencies
  return { symbol, usages, facts, edges, incoming }
}

function verifyRecords(edge: Edge, file: FileId, id: SymbolId, ref: Reference, via: ImportId) {
  const { owner, location, usage } = ref
  const local: Reference = { owner, location, usage, id: ref.id, source: id }
  const imported: Reference = { owner, location, usage, id: ref.id, via }
  // @ts-expect-error 不能同时省略两种来源
  const orphan: Reference = { owner, location, usage, id: ref.id }
  // @ts-expect-error Edge.to 必须是 SymbolId
  const invalidEdge: Edge = { ...edge, to: file }
  // @ts-expect-error 不能把同一个使用点同时记成本地声明引用和导入绑定
  const invalidRef: Reference = { ...local, via }
  // @ts-expect-error 规则证据不能在查询过程中被修改
  edge.rules[0].evidence.pop()
  // @ts-expect-error 业务事实不保存回调
  const invalidData: Fact['data'] = { resolve: () => id }
  return { local, imported, orphan, invalidEdge, invalidRef, invalidData }
}

function verifyFactSubject(fact: Fact, fileId: FileId, symbolId: SymbolId) {
  const { id, kind, version, instanceId, data } = fact
  const metadata = { id, kind, version, instanceId, data }
  const fileFact: Fact = { ...metadata, fileId }
  const symbolFact: Fact = { ...metadata, symbolId }
  // @ts-expect-error 位置或插件来源不能代替事实的主体
  const missing: Fact = metadata
  // @ts-expect-error 两个主体含义不清，证据所在文件由 location 给出
  const mixed: Fact = { ...metadata, fileId, symbolId }
  return { fileFact, symbolFact, missing, mixed }
}

void verifyReadBoundary
void verifyRecords
void verifyFactSubject
