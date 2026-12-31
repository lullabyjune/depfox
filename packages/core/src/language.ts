import type { ImportId, Location, ReferenceId, SnapshotDraft, SymbolId } from './model.ts'

/** 文档块保留原始行数。局部编号仅在当前源文件有效，缺少合法归属时仍分发，供插件报告。 */
export type DeclarationDoc = Location & {
  text: string
  declaration: { local: number; name: string } | null
}

// 提取阶段的编号仅在当前文件内有效。offsets 让插件在链接阶段凭语法位置
// 找回对应引用，避免通过同名文本猜测具体使用点。
export type LocalSummary = Pick<
  SnapshotDraft,
  'symbols' | 'imports' | 'exports' | 'requests' | 'references' | 'diagnostics' | 'anchors'
> & {
  file: string
  failed: boolean
  offsets: ReadonlyMap<number, ReferenceId>
}

// 合并后统一使用快照内编号，跨文件链接不再引用适配器的局部表。
export interface LinkedModule {
  file: string
  failed: boolean
  locals: ReadonlyMap<string, SymbolId>
  bindings: ReadonlyMap<string, ImportId>
  references: ReadonlyMap<number, ReferenceId>
  /** 合并时保存区间，避免每条声明标注都扫描整个项目。 */
  declarations?: { first: number; count: number }
}

export type LinkInput = Pick<
  SnapshotDraft,
  'imports' | 'exports' | 'requests' | 'links' | 'diagnostics' | 'references' | 'symbols'
>

/** 适配器解释词法绑定和语言的名称解析规则，文件访问与插件调度留给引擎。 */
export interface LanguageAdapter<Event> {
  accepts(file: string): boolean
  analyzeFile(
    file: string,
    code: string,
    emit: (event: Event) => void,
    document?: (doc: DeclarationDoc) => void,
  ): LocalSummary
  link(graph: LinkInput, modules: ReadonlyMap<string, LinkedModule>): void
}
