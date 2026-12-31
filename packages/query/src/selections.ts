import type {
  Diagnostic,
  Location,
  ExportId,
  GraphReader,
  ReadBinding,
  ReadFact,
  ReadLink,
  ReadReference,
  ReferenceId,
  Selector,
  SymbolId,
} from '@depfox/core'
import { Writes } from './writes.ts'
import { registration, registrations } from './registrations.ts'

// 声明变化影响它的全部消费者，用符号 ID 即可标识。出口、挂载和写入则限制第一跳。
// 即便指向同一符号，也不能把这些状态按 ID 合并，否则会把绕开出口的页面算进去。
export type State =
  | SymbolId
  | {
      id: SymbolId
      kind: 'export' | 'mount' | 'write'
      allowed: ReadonlySet<ReferenceId>
      uses: readonly ReadReference[]
      bindings: readonly ReadBinding[]
      links: readonly ReadLink[]
    }
export type Selection = { input: Selector; states: State[]; diagnostics: Diagnostic[] }

export const symbolOf = (state: State) => (typeof state === 'number' ? state : state.id)
export const accepts = (state: State, ref: ReferenceId) =>
  typeof state === 'number' || state.allowed.has(ref)
export function isValueUse(ref: ReadReference) {
  return ref.usage !== 'type' && ref.usage !== 'plugin'
}
export function directUses(g: GraphReader, state: State) {
  return typeof state === 'number' ? g.references(state).filter(isValueUse) : state.uses
}

// 从选定的导出名逆向找导入和再导出。只有同源转发才继承这次改动。
// 遍历 Set 期间新发现的出口也会被处理，遇到环或同源菱形时同一出口只展开一次。
function exportState(g: GraphReader, link: ReadLink): State {
  const links = new Set([link])
  const bindings = new Set<ReadBinding>()
  for (const slot of links) {
    for (const b of g.importers(slot.file, slot.name)) if (b.source === link.source) bindings.add(b)
    for (const next of g.incomingLinks(slot.file, slot.name))
      if (next.source === link.source) links.add(next)
  }
  const uses = [...bindings]
    .flatMap((b) => g.via(b.id))
    .filter(isValueUse)
    .sort((a, b) => a.id - b.id)
  return {
    kind: 'export',
    id: link.source!,
    allowed: new Set(uses.map((r) => r.id)),
    uses,
    bindings: [...bindings],
    links: [...links],
  }
}

// 仅当修改与声明的交集完全被路由注册覆盖时，才排除外层声明。
// 例如同时修改标题和 Route，即使二者位于同一函数，也应保留对外层页面的影响。
function onlyRegistration(input: Location, owner: Location, parts: Location[] | undefined) {
  if (!parts) return false
  let start = Math.max(input.line, owner.line)
  const last = Math.min(input.end, owner.end)
  for (const part of parts.sort((a, b) => a.line - b.line)) {
    if (part.line > start) break
    start = Math.max(start, part.end + 1)
  }
  return start > last
}

// 缓存限定于一次查询。相同选择复用同一状态对象，供后续 Set 去重和按输入恢复归因。
class Locator {
  private readonly exits = new Map<ReadLink, State>()
  private readonly mounts = new Map<ReadFact, State>()
  private readonly g: GraphReader
  private readonly writes: Writes
  constructor(graph: GraphReader) {
    this.writes = new Writes(graph)
    this.g = graph
  }
  private exit(link: ReadLink) {
    if (!this.exits.has(link)) this.exits.set(link, exportState(this.g, link))
    return this.exits.get(link)!
  }
  private mount(fact: ReadFact, evidence: ReferenceId) {
    if (!this.mounts.has(fact)) {
      const ref = this.g.reference(evidence)
      const bindings = ref.via === null ? [] : [this.g.binding(ref.via)]
      this.mounts.set(fact, {
        kind: 'mount',
        id: fact.symbol,
        allowed: new Set([evidence]),
        uses: [ref],
        bindings,
        links: [],
      })
    }
    return this.mounts.get(fact)!
  }
  private byName(input: Extract<Selector, { name: string }>, issues: Diagnostic[]): State[] {
    const { file, name, mode } = input
    const declarations = this.g.declarations(file).filter((s) => s.name === name)
    const locals = declarations.filter((s) => s.space !== 'type')
    const link = this.g.link(file, name)
    const at = { file, line: 1, end: 1 }
    // 本地声明和公共出口可能同名却指向不同实现，不能凭名称替用户选择其中一个。
    if (!mode && locals.length && link && locals.every((s) => s.id !== link.source)) {
      const { line, end } = locals[0]!
      issues.push({
        file,
        line,
        end,
        code: 'ambiguous-symbol',
        message: name + ' has a different export. Specify --declaration or --export.',
      })
      return []
    }
    if (mode !== 'export' && locals.length) return locals.map((s) => s.id)
    if (mode !== 'declaration' && link?.source != null) return [this.exit(link)]
    if (mode !== 'export' && declarations.length) {
      issues.push({ ...at, code: 'type-only', message: name + ' has no runtime binding' })
      return declarations.map((d) => d.id)
    }
    const code = mode !== 'declaration' && link ? link.status : 'unknown-symbol'
    issues.push({ ...at, code, message: name || '""' })
    return []
  }
  private addBinding(binding: ReadBinding, selected: Set<State>, issues: Diagnostic[]) {
    for (const ref of this.g.via(binding.id)) {
      if (ref.usage === 'type') continue
      const entries = ref.source === null ? [] : registrations(this.g, ref.source, issues)
      const usedBy = entries.filter(
        (m) => m.evidence === ref.id || m.fact.related?.includes(ref.id),
      )
      if (!usedBy.length) selected.add(this.writes.owner(ref.owner, ref.id))
      for (const reg of usedBy) selected.add(this.mount(reg.fact, reg.evidence))
    }
  }

  // 同一个别名既能用于注册，也能作为普通属性传递。沿本次改动涉及的初始化链找后者，
  // 避免沿整个符号展开而纳入其他别名独有的消费者。
  private ordinaryAliasUses(
    refs: readonly ReadReference[],
    selected: Set<State>,
    issues: Diagnostic[],
  ) {
    const touched = new Set(refs)
    for (const ref of touched) {
      for (const child of this.g.aliasUses(ref.id)) {
        touched.add(child)
        if (child.usage === 'type' || child.source === null) continue
        const routes = registrations(this.g, child.source, issues)
        if (routes.some((r) => r.evidence === child.id || r.fact.related?.includes(child.id)))
          continue
        selected.add(this.writes.owner(child.owner, child.id))
      }
    }
  }

  // 文件选择显式要求全部运行时归属。仍须遵守挂载和转发的首跳限制，
  // 不能只枚举本地声明，也不能把多个有意选定的声明解释为定位歧义。
  private bySites(site: Exclude<Selector, { name: string }>, issues: Diagnostic[]): State[] {
    const { file } = site
    const whole = !('line' in site)
    const input = whole ? { file, line: 1, end: this.g.file(file)!.lines } : site
    const { line, end } = input
    const rows = this.g.range(file, line, end)
    const selected = new Set<State>()
    const covered = new Map<SymbolId, Location[]>()
    for (const fact of new Set([...rows.facts, ...rows.relatedFacts])) {
      const reg = registration(fact, issues)
      if (!reg) continue
      selected.add(this.mount(fact, reg.evidence))
      const owner = this.g.reference(reg.evidence).owner
      const parts = covered.get(owner) ?? []
      parts.push(fact, ...(fact.related ?? []).map((id) => this.g.reference(id)))
      covered.set(owner, parts)
    }
    if (rows.relatedFacts.length) this.ordinaryAliasUses(rows.references, selected, issues)
    const enclosing = new Set<SymbolId>()
    for (const s of rows.symbols) {
      if (onlyRegistration(input, s, covered.get(s.id))) {
        enclosing.add(s.id)
        continue
      }
      if (whole && s.space === 'type') continue
      if (s.space === 'type')
        issues.push({ ...input, code: 'type-only', message: s.name + ' has no runtime binding' })
      selected.add(s.id)
    }
    for (const anchor of rows.anchors) {
      if (!selected.has(anchor.symbol)) selected.add(this.writes.at(anchor))
    }
    // 导入可以只用于转发，此时没有本地运行时引用，仍须追踪它支撑的公共出口。
    const entries = new Set(rows.exportIds)
    for (const binding of rows.imports) {
      if (binding.space === 'type') continue
      this.addBinding(binding, selected, issues)
      for (const id of this.g.forwardedBy(binding.id)) entries.add(id)
    }
    for (const id of entries) this.addExport(id, input, selected, enclosing, issues)
    const known = rows.imports.length || entries.size || rows.sources.length
    if (!whole && !known && !selected.size && !issues.length)
      issues.push({
        ...input,
        code: 'unknown-range',
        message: 'No matching declaration, write, binding, export or registration',
      })
    // 一个绑定或星号转发可以合法地通往多个页面。仅对区间涉及多个独立归属的情况提示。
    if (!whole && selected.size > 1 && (!known || rows.symbols.length > 1))
      issues.push({
        ...input,
        code: 'multiple-owners',
        message: 'All overlapping candidates included',
      })
    return [...selected]
  }

  private addExport(
    index: ExportId,
    input: Location,
    selected: Set<State>,
    enclosing: Set<SymbolId>,
    issues: Diagnostic[],
  ) {
    const entry = this.g.exportEntry(index)
    if (entry.space === 'type') return
    const links = this.g.linksForExport(index)
    if (!links.length && !entry.star)
      issues.push({
        ...input,
        code: 'unknown-export',
        message: 'No linked origin for ' + entry.name,
      })
    for (const link of links) {
      if (link.source === null) {
        issues.push({ ...input, code: link.status + '-export', message: link.name || '""' })
        continue
      }
      if (!selected.has(link.source) && !enclosing.has(link.source)) selected.add(this.exit(link))
    }
  }
  locate(input: Selector): Selection {
    const diagnostics: Diagnostic[] = []
    if (!this.g.hasFile(input.file)) {
      const { file } = input
      const at =
        'line' in input ? { file, line: input.line, end: input.end } : { file, line: 1, end: 1 }
      diagnostics.push({ ...at, code: 'outside-snapshot', message: 'File not in snapshot' })
      return { input, diagnostics, states: [] }
    }
    const states =
      'name' in input ? this.byName(input, diagnostics) : this.bySites(input, diagnostics)
    return { input, states, diagnostics }
  }
}
/** selections 与调用方的输入一一对应，roots 则是联合查询实际需要遍历的状态。 */
export function locate(g: GraphReader, selectors: readonly Selector[]) {
  const locator = new Locator(g)
  const selections = selectors.map((input) => locator.locate(input))
  const roots = new Set(selections.flatMap((s) => s.states))
  return { selections, roots }
}
