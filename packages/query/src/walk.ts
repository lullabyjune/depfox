import type { Diagnostic, GraphReader, ReferenceId } from '@depfox/core'
import { Writes } from './writes.ts'
import { accepts, symbolOf, type State } from './selections.ts'
import { registrations, type Registration } from './registrations.ts'

export type Transition = { from: State; to: State; evidence: ReferenceId }
interface Observer {
  step?(event: Transition): void
  matched?(from: State, to: State, references: ReferenceId[]): void
  visit?(state: State, registrations: Registration[], issues: Diagnostic[]): void
}

// 对普通成员引用，证据就在读取处。调用结果经局部变量再被动态索引时，
// 调用行仍是路径的直接证据，诊断则应指向每次无法确定键的实际读取。
function wideningIssues(g: GraphReader, id: ReferenceId): Diagnostic[] {
  const ref = g.reference(id)
  return (ref.dynamicReads ?? [ref]).map(({ line, end }) => ({
    file: ref.file,
    line,
    end,
    code: 'member-widened',
    message: ref.dynamicReads
      ? 'Dynamic key on a call result. Tracked the whole declaration'
      : 'Tracked the whole declaration',
  }))
}

/** 每个下游状态只展开一次。是否保存前驱、如何解释业务路径由 Consumer 决定。 */
export function walk(g: GraphReader, roots: Set<State>, observer: Observer = {}) {
  const states = new Set(roots)
  const writes = new Writes(g, roots)
  // 声明与导出名可以用不同状态走到同一条规则。按引用复用诊断对象，
  // 让 Consumer 可以合并重复到达的证据，同时保留同一行的两次真实读取。
  const widenedByRef = new Map<ReferenceId, Diagnostic[]>()
  const stats = { states: 0, edges: 0, rules: 0 }
  for (const state of states) {
    const id = symbolOf(state)
    stats.states++
    const issues: Diagnostic[] = []
    const entries = registrations(g, id, issues).filter((r) => accepts(state, r.evidence))
    // 挂载只截断它认领的使用点。相同端点下的普通引用仍需继续传播。
    const stops = new Set(entries.flatMap((m) => [m.evidence, ...(m.fact.related ?? [])]))
    for (const edge of g.outbound(id)) {
      stats.edges++
      // 代表路径只需一项证据。仅绘图时收集这一跳通过出口和挂载检查的全部引用。
      const matches: ReferenceId[] | undefined = observer.matched ? [] : undefined
      let evidence: ReferenceId | undefined
      let to: State = edge.to
      for (const rule of edge.rules) {
        stats.rules++
        if (!accepts(state, rule.evidence) || stops.has(rule.evidence)) continue
        matches?.push(rule.evidence)
        // A normal use reaches every consumer. A use inside a later
        // reassignment may reach only live bindings on this same edge.
        if (evidence === undefined || typeof to !== 'number') {
          to = writes.owner(edge.to, rule.evidence)
          evidence = rule.evidence
        }
        if (rule.precision !== 'widened') continue
        let warnings = widenedByRef.get(rule.evidence)
        if (!warnings) {
          warnings = wideningIssues(g, rule.evidence)
          widenedByRef.set(rule.evidence, warnings)
        }
        for (const warning of warnings) issues.push(warning)
      }
      if (evidence === undefined) continue
      observer.step?.({ from: state, to, evidence })
      if (matches) observer.matched?.(state, to, matches)
      states.add(to)
    }
    observer.visit?.(state, entries, issues)
  }
  return { states, stats }
}
