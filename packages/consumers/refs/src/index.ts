import type {
  GraphReader,
  Reference,
  Selector,
  SymbolId,
  ReadBinding,
  ReadExportEntry,
  Diagnostic,
} from '@depfox/core'
import {
  directEvidence,
  directUses,
  isValueUse,
  locate,
  origin,
  summary,
  symbolOf,
  walk,
  type State,
} from '@depfox/query'

/** 缺省只列值使用。要检查类型引用或插件证据，可显式指定 usage。 */
export function findReferences(g: GraphReader, id: SymbolId, usage?: Reference['usage']) {
  return g.references(id).filter((r) => (usage ? r.usage === usage : isValueUse(r)))
}

// 未使用的导入也关系到接口下线。按所选出口收集绑定和转发，不从使用点反推导入清单。
function importsAndForwards(g: GraphReader, roots: Set<State>) {
  const via = new Set<ReadBinding>()
  const forwards = new Set<ReadExportEntry>()
  for (const root of roots) {
    const bindings = typeof root === 'number' ? g.bindings(root) : root.bindings
    for (const b of bindings) via.add(b)
    const links = typeof root === 'number' ? g.links(root) : root.links
    for (const link of links) {
      for (const step of link.steps) {
        const entry = g.exportEntry(step)
        if (entry.request !== undefined || entry.form === 'alias' || entry.form === 'capture')
          forwards.add(entry)
      }
    }
  }
  const bindings = Array.from(via, (b) => ({
    ...b,
    used: g.via(b.id).some(isValueUse),
  }))
  return { bindings, forwards: [...forwards] }
}

/**
 * 按引用位置返回直接使用，按声明返回间接使用。间接可达性不需要构建页面解释路径。
 * @feat query.refs 查询引用
 */
export function refs(g: GraphReader, selectors: readonly Selector[]) {
  const { selections, roots } = locate(g, selectors)
  const direct = directEvidence(g, roots)
  const origins = selections.map((s) =>
    origin(s, s.states.some((state) => directUses(g, state).length) ? 1 : 0),
  )
  const issues: Diagnostic[] = []
  const { states } = walk(g, roots, {
    visit(_state, _registrations, warnings) {
      for (const d of warnings) if (d.code === 'unknown-contract') issues.push(d)
    },
  })
  // 环会再次经过起点，菱形也可能绕路抵达直接使用者，两者都不重复列入间接结果。
  const omit = new Set([...Array.from(roots, symbolOf), ...direct.map((r) => r.owner)])
  const indirect = [...new Set(Array.from(states, symbolOf))]
    .filter((id) => !omit.has(id))
    .map((id) => g.symbol(id))
  return { ...summary(g, origins, issues), direct, ...importsAndForwards(g, roots), indirect }
}
