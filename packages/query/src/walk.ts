import type { Diagnostic, GraphReader, ReferenceId } from '@depfox/core'
import { Writes } from './writes.ts'
import { accepts, symbolOf, type State } from './selections.ts'
import { registrations, type Registration } from './registrations.ts'

export type Transition = { from: State; to: State; evidence: ReferenceId }
interface Observer {
  step?(event: Transition): void
  visit?(state: State, registrations: Registration[], issues: Diagnostic[]): void
}

// Walk each downstream state once. Consumers requesting only indirect
// uses need neither predecessor storage nor route path generation.
export function walk(g: GraphReader, roots: Set<State>, observer: Observer = {}) {
  const states = new Set(roots)
  const writes = new Writes(g, roots)
  const stats = { states: 0, edges: 0, rules: 0 }
  for (const state of states) {
    const id = symbolOf(state)
    stats.states++
    const issues: Diagnostic[] = []
    const entries = registrations(g, id, issues).filter((r) => accepts(state, r.evidence))
    const stops = new Set(entries.flatMap((m) => [m.evidence, ...(m.fact.related ?? [])]))
    for (const edge of g.outbound(id)) {
      stats.edges++
      let evidence: ReferenceId | undefined
      let to: State = edge.to
      for (const rule of edge.rules) {
        stats.rules++
        if (!accepts(state, rule.evidence) || stops.has(rule.evidence)) continue
        // A normal use reaches every consumer. A use inside a later
        // reassignment may reach only live bindings on this same edge.
        if (evidence === undefined || typeof to !== 'number') {
          to = writes.owner(edge.to, rule.evidence)
          evidence = rule.evidence
        }
        if (rule.precision !== 'widened') continue
        const { file, line, end } = g.reference(rule.evidence)
        issues.push({
          file,
          line,
          end,
          code: 'member-widened',
          message: 'Tracked the whole declaration',
        })
      }
      if (evidence === undefined) continue
      observer.step?.({ from: state, to, evidence })
      states.add(to)
    }
    observer.visit?.(state, entries, issues)
  }
  return { states, stats }
}
