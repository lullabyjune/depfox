import type { Diagnostic, GraphReader, ReferenceId } from '@depfox/core'
import { directUses, symbolOf, type Selection, type State } from './selections.ts'

/** 沿快照中的引用 ID 还原使用者和导入绑定。不同模块可以使用同一个局部名字。 */
export function evidence(g: GraphReader, id: ReferenceId) {
  const ref = g.reference(id)
  const binding = ref.via === null ? null : g.binding(ref.via)
  return { ...ref, ownerName: g.symbol(ref.owner).name, binding }
}
export function directEvidence(g: GraphReader, roots: Set<State>) {
  // 同一行可渲染多次，只合并多个选择器命中的同一条引用。
  const ids = new Set<ReferenceId>()
  for (const state of roots) for (const ref of directUses(g, state)) ids.add(ref.id)
  return Array.from(ids, (id) => evidence(g, id))
}
export function context(g: GraphReader) {
  const { snapshotId, roots, excluded, revision, source, analysis } = g.meta
  return { snapshotId, revision, source, analysis, scope: { roots, excluded } }
}
export type Status = 'matched' | 'zero' | 'incomplete' | 'out-of-scope'
export function status(diagnostics: readonly Diagnostic[], count: number): Status {
  if (diagnostics.length && diagnostics.every((d) => d.code === 'outside-snapshot'))
    return 'out-of-scope'
  if (diagnostics.length) return 'incomplete'
  return count ? 'matched' : 'zero'
}
/** 起点只解释本次定位和从它可达的缺口。全图缺口留给批次汇总。 */
export function origin(s: Selection, count: number, issues: Diagnostic[] = []) {
  const diagnostics = [...s.diagnostics, ...issues]
  return {
    input: s.input,
    ids: [...new Set(s.states.map(symbolOf))],
    status: status(diagnostics, count),
    diagnostics,
  }
}
/** 全部输入都在范围外时，无关的图诊断不应遮盖范围信息。部分在范围内时保留全部已知结果。 */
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
