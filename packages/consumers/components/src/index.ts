import type { GraphReader, Selector, ReadFact, Diagnostic } from '@depfox/core'
import { context, evidence, locate, registration, status, symbolOf } from '@depfox/query'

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
  const graphDiagnostics = owners.size || typeof input === 'string' ? g.diagnostics : []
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
