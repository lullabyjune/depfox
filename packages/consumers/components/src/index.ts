import type { GraphReader, Selector, ReadFact, Diagnostic } from '@depfox/core'
import { context, evidence, locate, registration, status, symbolOf } from '@depfox/query'

/**
 * 从 URL 对应的所有挂载或选定声明反查一层 JSX。包装组件内部的渲染需另行查询。
 * @feat query.components 查询组件
 */
export function components(g: GraphReader, input: string | Selector) {
  const diagnostics: Diagnostic[] = []
  const mounts: ReadFact[] = []
  if (typeof input === 'string') {
    for (const fact of g.factsByKind('web.mount')) {
      const reg = registration(fact, diagnostics)
      if (reg?.path === input) mounts.push(fact)
    }
  }
  const selections = typeof input === 'string' ? [] : locate(g, [input]).selections
  for (const s of selections) diagnostics.push(...s.diagnostics)
  // 同一组件可以有多条挂载记录。保留每个挂载，但每个 JSX 使用点只输出一次。
  const owners = new Set([
    ...mounts.map((m) => m.symbol),
    ...selections.flatMap((s) => s.states.map(symbolOf)),
  ])
  const direct = [...owners].flatMap((id) =>
    g
      .uses(id)
      .filter((r) => r.usage === 'jsx')
      .map((r) => ({
        ...evidence(g, r.id),
        component: r.source === null ? null : g.symbol(r.source),
      })),
  )
  // 解析失败的文件也在快照内，找不到声明时尤其需要保留失败位置。
  // 只有明确指定范围外文件时，才不附带这份图的诊断。
  const inScope = typeof input === 'string' || g.hasFile(input.file)
  const graphDiagnostics = inScope ? g.diagnostics : []
  diagnostics.push(...graphDiagnostics)
  const missing = typeof input === 'string' && !mounts.length
  return {
    ...context(g),
    mounts,
    direct,
    graphDiagnostics,
    diagnostics,
    status: missing ? ('unknown-page' as const) : status(diagnostics, direct.length),
  }
}
