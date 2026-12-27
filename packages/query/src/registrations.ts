import type { Diagnostic, GraphReader, ReadFact, ReferenceId, SymbolId } from '@depfox/core'

export type KnownMount = ReadFact & { readonly data: ReadFact['data'] & { readonly path: string } }
export type Registration =
  | { fact: ReadFact; evidence: ReferenceId; path: null }
  | { fact: KnownMount; evidence: ReferenceId; path: string }

function isMount(fact: ReadFact): fact is KnownMount {
  return typeof fact.data.path === 'string' && fact.data.path.startsWith('/')
}

// 生产者标明证据来自哪里，契约版本决定如何解释。兼容的业务插件同样可以提交路由。
// web.registration 表明注册已发生但 URL 未知，传播仍须在此停止，避免误报外层页面。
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
