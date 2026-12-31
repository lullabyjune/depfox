import type { GraphReader, ReadFact, Diagnostic } from '@depfox/core'
import { symbolOf, type State } from '@depfox/query'

export type Feature = ReadFact & {
  readonly data: ReadFact['data'] & { readonly key: string; readonly name: string }
}

function recognized(fact: ReadFact): fact is Feature {
  const { key, name } = fact.data
  return typeof key === 'string' && !!key.trim() && typeof name === 'string' && !!name.trim()
}

/** 到达声明才观察其功能。仅出口或路由注册发生变化时，原始实现是
 * 限定首跳所借用的身份，不能当作已改变的功能直接报告。 */
export function featuresAt(g: GraphReader, state: State, issues: Diagnostic[]) {
  const targets: Feature[] = []
  if (typeof state !== 'number' && state.kind !== 'write') return targets
  const id = symbolOf(state)
  for (const fact of g.facts(id)) {
    if (fact.kind !== 'feature') continue
    const { file, line, end } = fact
    if (fact.contract !== 'feature@1') {
      issues.push({
        file,
        line,
        end,
        code: 'unknown-contract',
        message: 'Unrecognized feature contract from ' + fact.producer,
      })
      continue
    }
    if (!recognized(fact) || g.symbol(id).file !== file)
      throw new Error('Invalid feature declaration in ' + file)
    targets.push(fact)
  }
  return targets
}

/** 某类终点没有任何命中与根本未启用该终点是两个状态。
 * 离线业务图中由其他插件提供的同契约事实同样可以参与查询。 */
export function activeTargets(g: GraphReader) {
  const enabled = g.meta.plugins
  return {
    features: enabled.includes('feature@1') || g.factsByKind('feature').length > 0,
    pages:
      enabled.includes('react-routes@1') ||
      g.factsByKind('web.mount').length > 0 ||
      g.factsByKind('web.registration').length > 0,
  }
}
