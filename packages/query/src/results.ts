import type { Diagnostic, GraphReader, ReferenceId } from '@depfox/core'
import { directUses, symbolOf, type Selection, type State } from './selections.ts'

export function evidence(g: GraphReader, id: ReferenceId) {
  const ref = g.reference(id)
  const binding = ref.via === null ? null : g.binding(ref.via)
  return { ...ref, ownerName: g.symbol(ref.owner).name, binding }
}
export function directEvidence(g: GraphReader, roots: Set<State>) {
  const ids = new Set<ReferenceId>()
  for (const state of roots) for (const ref of directUses(g, state)) ids.add(ref.id)
  return Array.from(ids, (id) => evidence(g, id))
}
export function context(g: GraphReader) {
  const { snapshotId, roots, excluded, revision } = g.meta
  return { snapshotId, revision, scope: { roots, excluded } }
}
export type Status = 'matched' | 'zero' | 'incomplete' | 'out-of-scope'
export function status(diagnostics: readonly Diagnostic[], count: number): Status {
  if (diagnostics.length && diagnostics.every((d) => d.code === 'outside-snapshot'))
    return 'out-of-scope'
  if (diagnostics.length) return 'incomplete'
  return count ? 'matched' : 'zero'
}
export function origin(s: Selection, count: number, issues: Diagnostic[] = []) {
  const diagnostics = [...s.diagnostics, ...issues]
  return {
    input: s.input,
    ids: [...new Set(s.states.map(symbolOf))],
    status: status(diagnostics, count),
    diagnostics,
  }
}
export function summary<T extends ReturnType<typeof origin>>(
  g: GraphReader,
  origins: T[],
  issues: readonly Diagnostic[] = [],
) {
  const outside = origins.length > 0 && origins.every((o) => o.status === 'out-of-scope')
  const graphDiagnostics = outside ? [] : g.diagnostics
  const selectionDiagnostics = origins.flatMap((o) => o.diagnostics)
  const diagnostics = [...new Set([...issues, ...selectionDiagnostics, ...graphDiagnostics])]
  let result: Status = origins.some((o) => o.status === 'matched') ? 'matched' : 'zero'
  if (diagnostics.length) result = 'incomplete'
  if (outside && !issues.length) result = 'out-of-scope'
  return { ...context(g), origins, diagnostics, graphDiagnostics, status: result }
}
