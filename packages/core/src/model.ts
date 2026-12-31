/** v5 的来源与分析身份是验证工作区重放的依据。旧图没有这些证据。 */
export const SCHEMA_VERSION = 5

// 数字 ID 仅是当前快照中某张表的偏移。跨快照传递声明时还要核对 snapshotId。
declare const table: unique symbol
type Id<T extends string> = number & { readonly [table]: T }
export type SymbolId = Id<'symbol'>
export type ImportId = Id<'import'>
export type ReferenceId = Id<'reference'>
export type RequestId = Id<'request'>
export type ExportId = Id<'export'>
export type SymbolHandle = Readonly<{ snapshotId: string; symbolId: SymbolId }>

/** 仓库相对路径，行号从 1 开始，首尾行均包含在内。 */
export type Location = { file: string; line: number; end: number }
export type Diagnostic = Location & { code: string; message: string }
export type Selector =
  | Location
  | { file: string; mode: 'file' }
  | { file: string; name: string; mode?: 'export' | 'declaration' | undefined }
export type FeatureLabel = {
  key: string
  name: string
  line: number
  end: number
  declaration: string
}
export type MetadataChange = {
  file: string
  before: FeatureLabel[]
  after: FeatureLabel[]
  only: boolean
}
/** 一次 Git 差异定位的结果。重放需同时匹配 HEAD 和构图产物。 */
export type Changes = {
  schemaVersion: typeof SCHEMA_VERSION
  snapshotId: string
  base: string
  mergeBase: string
  head: string
  worktree: boolean
  sourceId?: string | undefined
  metadata?: MetadataChange[] | undefined
  selectors: Selector[]
  diagnostics: Diagnostic[]
  history?: HistoryEntry[] | undefined
}
export type HistoryEntry = Location & {
  name: string
  kind: string
  declaration: { line: number; end: number }
} & (
    | { mapped: true; reason: 'surviving-declaration'; symbol: SymbolId }
    | {
        mapped: false
        reason: 'missing-declaration' | 'ambiguous-declaration' | 'removed-declaration'
      }
  )
/** 工作区的 head 只表明比较锚点。即使文件都没改，也以实际读取内容为准。 */
export type SourceIdentity = {
  kind: 'workspace' | 'commit'
  head: string | null
  prefix: string
  contentId: string
}
/** 仅提供相对路径下的条目和源码。预取批次必须经过 Engine 的访问策略。 */
export type SourceEntry = { name: string; kind: 'file' | 'directory' | 'symlink' | 'submodule' }
export interface SourceView {
  readonly identity: Readonly<Omit<SourceIdentity, 'contentId'>>
  entries(dir: string): readonly SourceEntry[]
  read(path: string): string
  prefetch?(paths: readonly string[]): void
  verify?(): void
}
export type SnapshotMeta = {
  schemaVersion: typeof SCHEMA_VERSION
  snapshotId: string
  revision: string | null
  source: SourceIdentity
  analysis: { analyzer: string; language: string; plugins: string[] }
  roots: string[]
  excluded: string[]
  plugins: string[]
  target: 'default'
}
export type SourceFile = { file: string; hash: string; lines: number; packageRoot: string | null }
type Space = 'type' | 'value'
export type CodeSymbol = Location & {
  id: SymbolId
  name: string
  kind: string
  space?: Space | undefined
}
export type Anchor = Location & { symbol: SymbolId }

type RequestSyntax = Location & {
  specifier: string
  specifierRange?: { line: number; end: number } | undefined
  kind: 'import' | 'reexport' | 'side-effect'
  packageRoot?: string | undefined
  entryField?: string | undefined
  reason?: string | undefined
  resolvedSpecifier?: string | undefined
}
export type ModuleRequest = RequestSyntax &
  (
    | { status: 'resolved'; target: string }
    | { status: 'external' | 'unresolved' | 'excluded'; target: null }
  )
/** 导入的本地名字和目标声明分开存储，保留仅导入未使用和未解析的情况。 */
export type Binding = Location & {
  id: ImportId
  local: string
  imported: string
  // A string-named "*" export and a namespace import have distinct syntax.
  namespace?: boolean | undefined
  request: RequestId
  space: Space
  source: SymbolId | null
}
type ExportSyntax = Location & {
  name: string
  space: Space
  form?: 'declaration' | 'alias' | 'capture' | undefined
}
export type ExportEntry = ExportSyntax &
  (
    | { local: string; request?: never; imported?: never; star?: never }
    | { local?: never; request: RequestId; imported: string; star?: false | undefined }
    | { local?: never; request: RequestId; name: '*'; imported: '*'; star: true }
  )
type LinkSyntax = {
  file: string
  name: string
  steps: ExportId[]
  // The nearest capture identifies the export binding. Source still identifies its value.
  capture?: ExportId | undefined
}
export type ExportLink = LinkSyntax &
  ({ status: 'linked'; source: SymbolId } | { status: 'unresolved' | 'ambiguous'; source: null })
type Occurrence = Location & {
  /** 调用结果经局部绑定后按动态键读取的位置，与调用同文件。保留每一次读取。 */
  dynamicReads?: { line: number; end: number }[] | undefined
  id: ReferenceId
  owner: SymbolId
  local: string
  spelling?: string | undefined
  // Immediate lexical alias initializer, if any. Keep the chain linear, even for many uses.
  aliasOf?: ReferenceId | undefined
}
type Use = Occurrence & { usage: 'jsx' | 'read' | 'call' | 'type' | 'member'; plugin?: never }
/** 一条直接使用证据。via 指向导入绑定，source 是链接后的声明，未解析时为 null。 */
export type Reference =
  | (Use & ({ via: null; source: SymbolId } | { via: ImportId; source: SymbolId | null }))
  | (Occurrence & { usage: 'plugin'; plugin: string; via: null; source: SymbolId })
/** 每个实际使用点有独立规则。端点相同的调用可能只有其中一个需要扩大范围。 */
export type Rule = {
  evidence: ReferenceId
  precision: 'declaration' | 'widened'
  target: 'default'
}
/** 从被依赖声明指向使用者，每个有序端点对仅有一条边。 */
export type Edge = { from: SymbolId; to: SymbolId; rules: Rule[] }
export type JsonValue =
  null | string | number | boolean | JsonValue[] | { [key: string]: JsonValue }
export type Fact = Location & {
  kind: string
  producer: string
  contract?: string | undefined
  symbol: SymbolId
  evidence?: ReferenceId | undefined
  related?: ReferenceId[] | undefined
  data: Record<string, JsonValue>
}

/** 完成链接的离线数据。外部输入先经 open 或 parse 校验，再通过 GraphReader 查询。 */
export type Snapshot = {
  meta: SnapshotMeta
  packages: { root: string; name: string | null }[]
  files: SourceFile[]
  symbols: CodeSymbol[]
  anchors: Anchor[]
  requests: ModuleRequest[]
  imports: Binding[]
  exports: ExportEntry[]
  links: ExportLink[]
  references: Reference[]
  edges: Edge[]
  facts: Fact[]
  diagnostics: Diagnostic[]
}

// Drafts can contain requests that have yet to receive a target and links
// being solved as a group. They cannot be passed off as a finished Snapshot.
export type SnapshotDraft = Omit<Snapshot, 'requests' | 'links' | 'references' | 'exports'> & {
  requests: (RequestSyntax & { status: ModuleRequest['status']; target: string | null })[]
  links: (LinkSyntax & { status: ExportLink['status']; source: SymbolId | null })[]
  references: (Occurrence & {
    usage: Reference['usage']
    plugin?: string
    via: ImportId | null
    source: SymbolId | null
  })[]
  exports: (ExportSyntax & {
    local?: string
    request?: RequestId
    imported?: string
    star?: boolean
  })[]
}

export type ReadJson =
  null | string | number | boolean | readonly ReadJson[] | { readonly [key: string]: ReadJson }
type Immutable<T> = T extends number
  ? T
  : T extends Fact
    ? ReadFact
    : T extends object
      ? { readonly [K in keyof T]: Immutable<T[K]> }
      : T
export type ReadSnapshot = Immutable<Snapshot>
export type ReadFile = Immutable<SourceFile>
export type ReadSymbol = Immutable<CodeSymbol>
export type ReadRequest = Immutable<ModuleRequest>
export type ReadAnchor = Immutable<Anchor>
export type ReadReference = Immutable<Reference>
export type ReadExportEntry = Immutable<ExportEntry>
export type ReadLink = Immutable<ExportLink>
export type ReadBinding = Immutable<Binding>
export type ReadEdge = Immutable<Edge>
export type ReadFact = Readonly<Omit<Fact, 'data'> & { data: Readonly<Record<string, ReadJson>> }>
export type ReadDiagnostic = Immutable<Diagnostic>
