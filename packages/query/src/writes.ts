import type { GraphReader, ReadAnchor, ReadBinding, ReferenceId, SymbolId } from '@depfox/core'
import type { State } from './selections.ts'

// export default Button 在执行时捕获当时的值，export { Button as default } 保持实时绑定。
// 重新赋值不会更新先前捕获的值，依赖该出口的后续转发或再次捕获也应一并排除。
function writeState(g: GraphReader, anchor: ReadAnchor): State {
  const id = anchor.symbol
  const links = g.links(id)
  const frozen = new Set(
    links.filter((link) => {
      if (link.capture === undefined) return false
      const capture = g.exportEntry(link.capture)
      return capture.file === anchor.file && capture.end < anchor.line
    }),
  )
  if (!frozen.size) return id
  const excluded = new Set<ReadBinding>()
  for (const link of frozen) {
    for (const next of g.incomingLinks(link.file, link.name))
      if (next.source === id) frozen.add(next)
    for (const b of g.importers(link.file, link.name)) excluded.add(b)
  }
  const bindings = g.bindings(id).filter((b) => !excluded.has(b))
  const refs = g.references(id).filter((r) => r.via === null || !excluded.has(g.binding(r.via)))
  return {
    id,
    kind: 'write',
    bindings,
    links: links.filter((l) => !frozen.has(l)),
    uses: refs.filter((r) => r.usage !== 'type' && r.usage !== 'plugin'),
    allowed: new Set(refs.map((r) => r.id)),
  }
}

// 变更既能直接命中赋值行，也能从右侧依赖传入。统一复用受限状态，
// 否则同一次写入在环中每经过一次都会产生新对象，遍历无法收敛。
export class Writes {
  private readonly bySite = new Map<ReadAnchor, State>()
  private readonly restricted = new Map<SymbolId, State>()
  private readonly graph: GraphReader
  constructor(g: GraphReader, roots?: Set<State>) {
    this.graph = g
    for (const state of roots ?? [])
      if (typeof state !== 'number' && state.kind === 'write') this.restricted.set(state.id, state)
  }
  at(site: ReadAnchor) {
    const prior = this.bySite.get(site)
    if (prior !== undefined) return prior
    const candidate = writeState(this.graph, site)
    if (typeof candidate === 'number') {
      this.bySite.set(site, candidate)
      return candidate
    }
    // 同一模块只有一个默认出口，捕获之后对同一声明的各次写入排除的消费者相同。
    const state = this.restricted.get(site.symbol) ?? candidate
    this.restricted.set(site.symbol, state)
    this.bySite.set(site, state)
    return state
  }
  owner(id: SymbolId, evidence: ReferenceId) {
    const sites = this.graph.writes(id)
    if (!sites.length) return id
    const ref = this.graph.reference(evidence)
    if (ref.usage === 'plugin') return id
    const site = sites.find((row) => row.line <= ref.line && row.end >= ref.end)
    return site ? this.at(site) : id
  }
}
