import type { GraphReader } from './index.ts'
import type { DeclarationDoc } from './language.ts'
import type {
  Changes,
  Diagnostic,
  Fact,
  Location,
  ReadReference,
  ReadSymbol,
  SymbolId,
} from './model.ts'

/** 把外部输入转换为与当前快照绑定的变更，供离线查询重放。 */
export interface Provider<Input> {
  provide(graph: GraphReader, input: Input): Changes
}
/** 实现查询语义，只依赖只读图和本次输入。 */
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
/** rewrite 允许后续插件继续改写，target 与 block 终止改写，不能越过访问策略。 */
export type Resolution = { rewrite: string } | { target: string } | { block: string }

/** 引用偏移量属于原始源码。声明和引用只读，新增记录的身份及来源由引擎填写。 */
export interface LinkContext {
  reference(this: void, file: string, offset: number): ReadReference | undefined
  declaration(this: void, file: string, local: number): ReadSymbol | undefined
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
  documentation: (doc: DeclarationDoc, context: AnalyzeContext) => void
  resolve: (context: ResolveContext) => Resolution | void
  link: (context: LinkContext) => void
  graphReady: (graph: GraphReader) => void
  dispose: () => void
}
export type Subscriptions<Event> = {
  readonly [K in keyof Hooks<Event>]: (handler: Hooks<Event>[K]) => void
}
/** 每次任务执行一次 setup。任务状态宜保存在 setup 闭包中，避免复用时串入旧数据。 */
export interface Plugin<Event = never> {
  readonly id: string
  readonly source?: string
  setup(on: Subscriptions<Event>): void
}
