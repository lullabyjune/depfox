import type { Diagnostic, GraphReader, ReadFact, ReferenceId, SymbolId } from '@depfox/core'

export type KnownMount = ReadFact & { readonly data: ReadFact['data'] & { readonly path: string } }
export type Registration =
  | { fact: ReadFact; evidence: ReferenceId; path: null }
  | { fact: KnownMount; evidence: ReferenceId; path: string }

function isMount(fact: ReadFact): fact is KnownMount {
  return typeof fact.data.path === 'string' && fact.data.path.startsWith('/')
}

// Producer IDs describe provenance. Interpretation depends on the agreed fact contract.
export function registration(fact: ReadFact, issues: Diagnostic[]): Registration | undefined {
  if (fact.kind !== 'web.mount' && fact.kind !== 'web.registration') return
  const { file, line, end, evidence } = fact
  if (fact.contract !== fact.kind + '@1') {
    issues.push({
      file,
      line,
      end,
      code: 'unknown-contract',
      message: 'Unrecognized ' + fact.kind + ' contract from ' + fact.producer,
    })
    return
  }
  if (evidence === undefined) throw new Error('Missing registration evidence in ' + file)
  if (fact.kind === 'web.registration') return { fact, evidence, path: null }
  if (!isMount(fact)) throw new Error('Invalid web.mount path in ' + file)
  return { fact, evidence, path: fact.data.path }
}

export function registrations(g: GraphReader, id: SymbolId, issues: Diagnostic[]) {
  const results: Registration[] = []
  for (const fact of g.facts(id)) {
    const reg = registration(fact, issues)
    if (reg) results.push(reg)
  }
  return results
}
