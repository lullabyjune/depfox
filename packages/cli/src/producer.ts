import { build, reactRoutes, type BuildPlugin } from '@depfox/engine'
import { features } from '@depfox/plugin-feature'
import { gitProvider, viewProvider, type SourcePlan, type GitInput } from '@depfox/provider-git'
export {
  planSource,
  discoverGitRoot,
  type SourcePlan,
  type SourceOptions,
} from '@depfox/provider-git'
import { javascript } from '@depfox/language-javascript'
import { history } from './history.ts'
import { open, type GraphReader, type Changes } from '@depfox/core'
import { provide } from './index.ts'

/** Git 负责计算差异，语言适配器补充旧侧归属。输出中保留无法恢复的历史关系。 */
export function changesSince(root: string, graph: GraphReader, base?: string, head?: string) {
  return provide<GitInput>(
    graph,
    [
      {
        id: 'git',
        source: '@depfox/provider-git',
        create: () => gitProvider(root, history(javascript)),
      },
    ],
    'git',
    { base, head },
  )
}

export type SourceResult = {
  graph: GraphReader
  changes?: Changes
  parseMs: number
  linkMs: number
}

/** Only the selected built-in plugins run. A config file is data and never an import path.
 */
export function executeSource(
  plan: SourcePlan,
  options: { features?: boolean | undefined; routes?: boolean | undefined } = {},
): SourceResult {
  const plugins: BuildPlugin[] = []
  if (options.routes !== false) plugins.push(reactRoutes())
  if (options.features) plugins.push(features())
  const { snapshot, parseMs, linkMs } = build(plan.view, plan.scope, null, plugins)
  const graph = open(snapshot)
  const result: SourceResult = { graph, parseMs, linkMs }
  if (!plan.comparison) return result
  result.changes = provide(
    graph,
    [
      {
        id: 'git',
        source: '@depfox/provider-git',
        create: () => viewProvider(plan, history(javascript)),
      },
    ],
    'git',
    undefined,
  )
  return result
}
