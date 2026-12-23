// Every identity belongs to one immutable snapshot. A numeric offset alone is
// never a portable handle, even between snapshots of the same Git revision.
declare const table: unique symbol
type Id<T extends string> = number & { readonly [table]: T }
export type SymbolId = Id<'symbol'>
export type ImportId = Id<'import'>
export type ReferenceId = Id<'reference'>
export type RequestId = Id<'request'>
export type ExportId = Id<'export'>
export type SymbolHandle = Readonly<{ snapshotId: string; symbolId: SymbolId }>

export type Location = { file: string; line: number; end: number }
export type Diagnostic = Location & { code: string; message: string }
export type Selector =
  Location | { file: string; name: string; mode?: 'export' | 'declaration' | undefined }
export type Changes = {
  schemaVersion: 3
  snapshotId: string
  base: string
  mergeBase: string
  head: string
  worktree: false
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
export type SnapshotMeta = {
  schemaVersion: 3
  snapshotId: string
  revision: string | null
  roots: string[]
  excluded: string[]
  plugins: string[]
  target: 'default'
}
export type SourceFile = { file: string; hash: string; lines: number }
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
  id: ReferenceId
  owner: SymbolId
  local: string
  spelling?: string | undefined
  // Immediate lexical alias initializer, if any. Keep the chain linear, even for many uses.
  aliasOf?: ReferenceId | undefined
}
type Use = Occurrence & { usage: 'jsx' | 'read' | 'call' | 'type' | 'member'; plugin?: never }
// Imported uses cache the result selected by their binding. Validation checks
// that both records agree, including the unresolved case.
export type Reference =
  | (Use & ({ via: null; source: SymbolId } | { via: ImportId; source: SymbolId | null }))
  | (Occurrence & { usage: 'plugin'; plugin: string; via: null; source: SymbolId })
export type Rule = {
  evidence: ReferenceId
  precision: 'declaration' | 'widened'
  target: 'default'
}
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

export type Snapshot = {
  meta: SnapshotMeta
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
