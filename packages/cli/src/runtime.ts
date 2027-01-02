import { readFileSync } from 'node:fs'
import type { Propagation } from './consumers/impact.ts'
import { parse, type Changes } from '@depfox/core'
import { execute, type BuiltinInput, type Extension, type Host } from '@depfox/runtime'
// The installed CLI also runs in isolated directories without a package manifest.
declare const __DEPFOX_VERSION__: string
const version = typeof __DEPFOX_VERSION__ === 'string' ? __DEPFOX_VERSION__ : 'development'
export type { Descriptor, Option, Execution, Extension } from '@depfox/runtime'
type SourcePlan = ReturnType<typeof import('./producer.js').planSource>

// Keep all four official modules behind the same lazy registration boundary.
// Custom consumers go through the same task registry without needing this switch.
function official(
  id: string,
  q: BuiltinInput,
  changes?: Changes,
  capture?: (trace: Propagation) => void,
): Extension {
  return {
    async run(g) {
      if (id === 'graph') return (await import('./consumers/graph.js')).graph(g, q.graph)
      if (id === 'components')
        return (await import('./consumers/components.js')).components(g, q.page ?? q.selector!)
      if (id === 'refs') return (await import('./consumers/refs.js')).refs(g, [q.selector!])
      const { impact, replay, impactForReport } = await import('./consumers/impact.js')
      if (capture) {
        const { propagation, ...result } = impactForReport(
          g,
          changes ? { changes } : { selectors: [q.selector!] },
        )
        capture(propagation)
        return result
      }
      if (changes) return replay(g, changes)
      return impact(g, [q.selector!])
    },
  }
}
export type ReportTask = import('@depfox/runtime').Execution & { propagation?: Propagation }
export async function runQuery(
  argv: readonly string[],
  cwd = process.cwd(),
): Promise<ReportTask | string> {
  // 图数据跟随此次任务，不能混入联合输出中的 JSON、文本或查询指纹。
  let propagation: Propagation | undefined
  const capture = (trace: Propagation) => {
    propagation = trace
  }
  const host: Host<SourcePlan> = {
    version,
    query: (id, q, changes, report) => official(id, q, changes, report ? capture : undefined),
    root: async (dir) => (await import('./producer.js')).discoverGitRoot(dir),
    open: (path) => parse(readFileSync(path, 'utf8')),
    prepare: async (options) => (await import('./producer.js')).planSource(options),
    build: async (plan, plugins) => (await import('./producer.js')).executeSource(plan, plugins),
  }
  const task = await execute(host, argv, cwd)
  if (typeof task === 'string' || !propagation) return task
  return { ...task, propagation }
}
