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

// Each unconstrained state has a symbol ID. An export or a registration
// constrains the first hop only, so it must have a distinct identity.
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

// Only slots forwarding the selected export depend on its continued presence.
// A direct import of the source bypasses the public barrel.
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

// A registration only shadows its own lines. Contiguous edits can also change
// ordinary content of the component that owns the Route.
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

  // Only follow reads derived from the edited initializer. Another alias
  // of the same component can have completely different ordinary consumers.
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

  private byRange(input: Extract<Selector, { line: number }>, issues: Diagnostic[]): State[] {
    const { file, line, end } = input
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
      if (s.space === 'type')
        issues.push({ ...input, code: 'type-only', message: s.name + ' has no runtime binding' })
      selected.add(s.id)
    }
    for (const anchor of rows.anchors) {
      if (!selected.has(anchor.symbol)) selected.add(this.writes.at(anchor))
    }
    const entries = new Set(rows.exportIds)
    for (const binding of rows.imports) {
      if (binding.space === 'type') continue
      this.addBinding(binding, selected, issues)
      for (const id of this.g.forwardedBy(binding.id)) entries.add(id)
    }
    for (const id of entries) this.addExport(id, input, selected, enclosing, issues)
    const known = rows.imports.length || entries.size || rows.sources.length
    if (!known && !selected.size && !issues.length)
      issues.push({
        ...input,
        code: 'unknown-range',
        message: 'No matching declaration, write, binding, export or registration',
      })
    // A single binding or star can intentionally feed more than one page.
    // Only independent owners of the edited lines warrant a warning.
    if (selected.size > 1 && (!known || rows.symbols.length > 1))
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
      'name' in input ? this.byName(input, diagnostics) : this.byRange(input, diagnostics)
    return { input, states, diagnostics }
  }
}
export function locate(g: GraphReader, selectors: readonly Selector[]) {
  const locator = new Locator(g)
  const selections = selectors.map((input) => locator.locate(input))
  const roots = new Set(selections.flatMap((s) => s.states))
  return { selections, roots }
}
