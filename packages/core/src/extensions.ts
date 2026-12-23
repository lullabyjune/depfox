import type { GraphReader } from './index.ts'
import type {
  Changes,
  Diagnostic,
  Fact,
  Location,
  ReadReference,
  ReadSymbol,
  SymbolId,
} from './model.ts'

export interface Provider<Input> {
  provide(graph: GraphReader, input: Input): Changes
}
export interface Consumer<Input, Output> {
  run(graph: GraphReader, input: Input): Output
}

export type PlanContext = {
  readonly roots: readonly string[]
  exclude: (path: string) => void
}
export type AnalyzeContext = Readonly<{
  file: string
  request: (specifier: string, line: number, end?: number) => void
  report: (diagnostic: Omit<Diagnostic, 'file'>) => void
}>
export type AccessContext = Readonly<{ file: string; kind: 'source' | 'manifest' }>
export type ResolveContext = Readonly<{ file: string; specifier: string; current: string }>
export type Resolution = { rewrite: string } | { target: string } | { block: string }

export interface LinkContext {
  reference(this: void, file: string, offset: number): ReadReference | undefined
  declarations(this: void, file: string): readonly ReadSymbol[]
  resolveExport(this: void, file: string, name: string): SymbolId | undefined
  createSymbol(this: void, symbol: Location & { name: string }): SymbolId
  addEdge(this: void, from: SymbolId, to: SymbolId, evidence: Location): void
  addFact(this: void, fact: Omit<Fact, 'producer'>): void
  report(this: void, diagnostic: Diagnostic): void
}

export interface Hooks<Event> {
  plan: (context: PlanContext) => void
  access: (context: AccessContext) => boolean | void
  analyze: (event: Event, context: AnalyzeContext) => void
  resolve: (context: ResolveContext) => Resolution | void
  link: (context: LinkContext) => void
  graphReady: (graph: GraphReader) => void
  dispose: () => void
}
export type Subscriptions<Event> = {
  readonly [K in keyof Hooks<Event>]: (handler: Hooks<Event>[K]) => void
}
export interface Plugin<Event = never> {
  readonly id: string
  readonly source?: string
  setup(on: Subscriptions<Event>): void
}
