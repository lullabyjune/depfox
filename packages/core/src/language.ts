import type { ImportId, ReferenceId, SnapshotDraft, SymbolId } from './model.ts'

// Handles are local to a single source until the engine assigns global identities.
export type LocalSummary = Pick<
  SnapshotDraft,
  'symbols' | 'imports' | 'exports' | 'requests' | 'references' | 'diagnostics' | 'anchors'
> & {
  file: string
  failed: boolean
  offsets: ReadonlyMap<number, ReferenceId>
}

// These indexes refer to the global tables after merging the local summaries.
export interface LinkedModule {
  file: string
  failed: boolean
  locals: ReadonlyMap<string, SymbolId>
  bindings: ReadonlyMap<string, ImportId>
  references: ReadonlyMap<number, ReferenceId>
}

export type LinkInput = Pick<
  SnapshotDraft,
  'imports' | 'exports' | 'requests' | 'links' | 'diagnostics' | 'references' | 'symbols'
>

export interface LanguageAdapter<Event> {
  accepts(file: string): boolean
  analyzeFile(file: string, code: string, emit: (event: Event) => void): LocalSummary
  link(graph: LinkInput, modules: ReadonlyMap<string, LinkedModule>): void
}
