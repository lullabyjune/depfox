import type { ReadEdge, ReferenceId, SymbolId } from '@depfox/core'
import type { Projection, ImpactResult, Trail } from '../model.ts'

export type PickSymbol = (id: SymbolId, ref?: ReferenceId, trail?: Trail) => void

function group<T, K>(rows: readonly T[], key: (row: T) => K) {
  const map = new Map<K, T[]>()
  for (const row of rows) {
    const value = key(row)
    const list = map.get(value)
    if (list) {
      list.push(row)
      continue
    }
    map.set(value, [row])
  }
  return map
}

// 局部报告仍使用全图的原始 ID。按 ID 查找，不按筛选后的数组下标取记录。
export class Catalog {
  readonly graph: Projection
  readonly symbols
  readonly refs
  readonly requests
  readonly exports
  readonly imports
  readonly incoming
  readonly outgoing
  readonly facts
  readonly uses
  readonly aliases
  readonly byFile
  readonly requestsIn
  readonly exportsIn
  readonly issues
  readonly exits
  readonly rules = new Map<ReferenceId, ReadEdge>()
  readonly origins = new Set<SymbolId>()
  readonly targets = new Set<SymbolId>()
  readonly affected = new Set<SymbolId>()
  readonly representative = new Set<ReferenceId>()
  constructor(g: Projection, impact?: ImpactResult) {
    this.graph = g
    this.symbols = new Map(g.symbols.map((s) => [s.id, s]))
    this.refs = new Map(g.references.map((r) => [r.id, r]))
    this.requests = new Map(g.requests.map((r) => [r.id, r]))
    this.imports = new Map(g.imports.map((r) => [r.id, r]))
    this.exports = new Map(g.exports.map((e) => [e.id, e]))
    this.incoming = group(g.edges, (e) => e.to)
    this.outgoing = group(g.edges, (e) => e.from)
    this.facts = group(g.facts, (f) => f.symbol)
    this.uses = group(g.references, (r) => r.owner)
    this.aliases = group(g.imports, (i) => i.file)
    this.byFile = group(g.symbols, (s) => s.file)
    this.requestsIn = group(g.requests, (r) => r.file)
    this.exportsIn = group(g.exports, (e) => e.file)
    this.issues = group(g.diagnostics, (d) => d.file)
    this.exits = group(g.links, (l) => l.source)
    for (const edge of g.edges) for (const rule of edge.rules) this.rules.set(rule.evidence, edge)
    if (!impact) return
    for (const origin of impact.origins) for (const id of origin.ids) this.origins.add(id)
    for (const s of impact.symbols) this.affected.add(s.id)
    for (const trail of [...impact.featurePaths, ...impact.paths]) {
      const fact = 'feature' in trail ? trail.feature : trail.mount
      this.targets.add(fact.symbol)
      for (const step of trail.path) if (step.via) this.representative.add(step.via.id)
    }
  }
  label(id: SymbolId) {
    const s = this.symbols.get(id)
    return s?.name ?? '#' + id
  }
  mark(id: SymbolId) {
    const labels = []
    if (this.origins.has(id)) labels.push('起点')
    if (this.targets.has(id)) labels.push('目标')
    if (!labels.length && this.affected.has(id)) labels.push('受影响')
    return labels.join(' · ')
  }
}
