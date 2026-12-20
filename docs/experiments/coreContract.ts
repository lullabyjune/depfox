// DepFox M1 设计稿。只声明类型，无运行时依赖。编号在单份快照内有效。
declare const entity: unique symbol
type Id<T extends string> = number & { readonly [entity]: T }
export type FileId = Id<'file'>
export type SymbolId = Id<'symbol'>
export type LocationId = Id<'location'>
export type ReferenceId = Id<'reference'>
export type EdgeId = Id<'edge'>
export type RequestId = Id<'request'>
export type ImportId = Id<'import'>
export type ExportId = Id<'export'>
export type LinkId = Id<'link'>
export type FactId = Id<'fact'>
export type DiagnosticId = Id<'diagnostic'>
export type TargetId = string
type NonEmpty<T> = readonly [T, ...T[]]
type Scoped = { readonly targets?: NonEmpty<TargetId> }
type Space = 'value' | 'type'
type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json }

export type SnapshotMeta = Readonly<{
  schemaVersion: 1
  snapshotId: string
  revision: string
  configHash: string
  roots: readonly string[]
  excluded: readonly string[]
  targets: NonEmpty<TargetId>
  plugins: readonly Readonly<{ instanceId: string, version: string }>[]
}>

export type SourceFile = Readonly<{
  id: FileId
  path: string
  contentHash: string
  packageRoot?: string
}>

export type SourceRange = Readonly<{ fileId: FileId, startLine: number, endLine: number }>
export type SourceLocation = SourceRange & { readonly id: LocationId }

export type CodeSymbol = Readonly<{
  id: SymbolId
  name: string | null
} & (
  | { origin: 'declaration', kind: string, location: LocationId }
  | { origin: 'file-execution', fileId: FileId }
  | { origin: 'plugin', instanceId: string, scope: string, key: string, location?: LocationId }
  | { origin: 'external', requestId: RequestId, exported: string, context: string }
)>

// 声明自带定义位置。这里只保存构图时才能判定的额外归属，例如后续的顶层写入。
export type Anchor = Readonly<{
  location: LocationId
  symbolId: SymbolId
  member?: readonly string[]
}>

export type ModuleRequest = Readonly<{
  id: RequestId
  location: LocationId
  specifier: string | null
  kind: 'import' | 'reexport' | 'side-effect' | 'dynamic' | 'require'
}>

export type RequestTarget = Scoped & Readonly<{ requestId: RequestId } & (
  | { status: 'resolved', fileId: FileId }
  | { status: 'external' | 'unresolved' | 'excluded', diagnosticId: DiagnosticId }
)>

export type ImportBinding = Readonly<{
  id: ImportId
  requestId: RequestId
  location: LocationId
  local: string
  imported: string
  space: Space
}>

export type ExportEntry = Readonly<{
  id: ExportId
  location: LocationId
  space: Space
} & (
  | { kind: 'local', name: string, symbolId: SymbolId }
  | { kind: 'imported', name: string, via: ImportId }
  | { kind: 'forward', name: string, requestId: RequestId, imported: string }
  | { kind: 'star', requestId: RequestId }
  | { kind: 'namespace', name: string, requestId: RequestId }
)>

// 一个已请求的出口保留共享的下一跳，避免为每个使用点复制整条转发路径。
type ExportStep = Readonly<{ exportId: ExportId, next?: LinkId }>
type Missing = { status: 'unresolved' | 'ambiguous' | 'excluded', diagnosticId: DiagnosticId }
export type ExportLink = Scoped & Readonly<{
  id: LinkId
  fileId: FileId
  name: string
  space: Space
} & (
  | { status: 'resolved', source: SymbolId, steps: NonEmpty<ExportStep> }
  | (Missing & { steps: readonly ExportStep[] })
)>

export type ImportResolution = Scoped & Readonly<{ via: ImportId } & (
  | { status: 'linked', linkId: LinkId }
  | { status: 'external', source: SymbolId }
  | Missing
)>

// 一个语义使用点只有一个身份。跨文件时通过 via 找对应上下文中的解析结果。
export type Reference = Readonly<{
  id: ReferenceId
  owner: SymbolId
  location: LocationId
  usage: 'read' | 'write' | 'call' | 'jsx' | 'type' | 'execute'
  access?: readonly string[]
} & (
  | { source: SymbolId, via?: never }
  | { via: ImportId, source?: never }
)>

export type Rule = Scoped & Readonly<{
  mode: 'derive' | 'forward' | 'execute'
  input: readonly string[]
  output: readonly string[]
} & (
  | { basis: 'reference', evidence: NonEmpty<ReferenceId> }
  | { basis: 'syntax', location: LocationId, evidence: readonly ReferenceId[] }
  | { basis: 'plugin', instanceId: string, location?: LocationId, evidence: readonly ReferenceId[] }
)>

export type Edge = Readonly<{
  id: EdgeId
  from: SymbolId
  to: SymbolId
  rules: NonEmpty<Rule>
}>

// 一个事实描述一个主体。路由挂载可以描述页面符号，证据却在路由配置文件。
type FactSubject =
  | { readonly symbolId: SymbolId, readonly fileId?: never }
  | { readonly fileId: FileId, readonly symbolId?: never }

export type Fact = Scoped & FactSubject & Readonly<{
  id: FactId
  kind: string
  version: number
  instanceId: string
  location?: LocationId
  data: { readonly [key: string]: Json }
}>

export type Diagnostic = Scoped & Readonly<{
  id: DiagnosticId
  code: string
  stage: 'plan' | 'collect' | 'link' | 'graphReady'
  message: string
  location?: LocationId
  instanceId?: string
}>

// JSON 逻辑表。表内按 id 连接，不持久化运行时索引或分析过程。
export type Snapshot = Readonly<{
  meta: SnapshotMeta
  files: readonly SourceFile[]
  locations: readonly SourceLocation[]
  symbols: readonly CodeSymbol[]
  anchors: readonly Anchor[]
  requests: readonly ModuleRequest[]
  requestTargets: readonly RequestTarget[]
  imports: readonly ImportBinding[]
  exports: readonly ExportEntry[]
  links: readonly ExportLink[]
  resolutions: readonly ImportResolution[]
  references: readonly Reference[]
  edges: readonly Edge[]
  facts: readonly Fact[]
  diagnostics: readonly Diagnostic[]
}>

export type RangeEntry = Readonly<{ location: LocationId } & (
  | { kind: 'symbol', symbolId: SymbolId, member?: readonly string[] }
  | { kind: 'request', requestId: RequestId }
  | { kind: 'import', importId: ImportId }
  | { kind: 'export', exportId: ExportId }
  | { kind: 'reference', referenceId: ReferenceId }
  | { kind: 'fact', factId: FactId }
)>

type FactKey = Readonly<{ kind?: string }> & (
  | FactSubject
  | { readonly symbolId?: never, readonly fileId?: never }
)

// 只读视图。所有复数方法访问记录或索引，不执行多跳传播。
export type GraphReader = Readonly<{
  meta: SnapshotMeta
  getFile(id: FileId): SourceFile | null
  getFileByPath(path: string): SourceFile | null
  getFiles(): Iterable<SourceFile>
  getLocation(id: LocationId): SourceLocation | null
  getRangeEntries(range: SourceRange): Iterable<RangeEntry>
  getSymbol(id: SymbolId): CodeSymbol | null
  getSymbols(fileId?: FileId): Iterable<CodeSymbol>
  getRequest(id: RequestId): ModuleRequest | null
  getRequests(fileId: FileId): Iterable<ModuleRequest>
  getRequestTargets(id: RequestId): Iterable<RequestTarget>
  getImport(id: ImportId): ImportBinding | null
  getImports(fileId: FileId): Iterable<ImportBinding>
  getResolutions(id: ImportId): Iterable<ImportResolution>
  getExport(id: ExportId): ExportEntry | null
  getExports(fileId: FileId): Iterable<ExportEntry>
  getLink(id: LinkId): ExportLink | null
  getLinks(fileId: FileId): Iterable<ExportLink>
  getResolutionsByLink(id: LinkId): Iterable<ImportResolution>
  getIncomingLinks(id: LinkId): Iterable<ExportLink>
  getReference(id: ReferenceId): Reference | null
  getReferences(source: SymbolId): Iterable<Reference>
  getReferencesByOwner(owner: SymbolId): Iterable<Reference>
  getReferencesByImport(via: ImportId): Iterable<Reference>
  getEdge(id: EdgeId): Edge | null
  getOutgoingEdges(from: SymbolId): Iterable<Edge>
  getIncomingEdges(to: SymbolId): Iterable<Edge>
  getFact(id: FactId): Fact | null
  getFacts(key: FactKey): Iterable<Fact>
  getDiagnostic(id: DiagnosticId): Diagnostic | null
  getDiagnostics(): Iterable<Diagnostic>
}>

// 仅供引擎在链接完成后交付，构图插件仍通过各生命周期的受控 API 提交数据。
export type SnapshotCodec = Readonly<{
  open(snapshot: Snapshot): GraphReader
  parse(json: string): Snapshot
  stringify(snapshot: Snapshot): string
}>
