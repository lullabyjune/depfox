import { readFileSync } from 'node:fs'
import { parse, type Changes } from '@depfox/core'
import { execute, type BuiltinInput, type Extension, type Host } from '@depfox/runtime'
// The installed CLI also runs in isolated directories without a package manifest.
declare const __DEPFOX_VERSION__: string
const version = typeof __DEPFOX_VERSION__ === 'string' ? __DEPFOX_VERSION__ : 'development'
export type { Descriptor, Option, Execution, Extension } from '@depfox/runtime'
type SourcePlan = ReturnType<typeof import('./producer.js').planSource>

// Keep all four official modules behind the same lazy registration boundary.
// Custom consumers go through the same task registry without needing this switch.
function official(id: string, q: BuiltinInput, changes?: Changes): Extension {
  return {
    async run(g) {
      if (id === 'graph') return (await import('./consumers/graph.js')).graph(g, q.graph)
      if (id === 'components')
        return (await import('./consumers/components.js')).components(g, q.page ?? q.selector!)
      if (id === 'refs') return (await import('./consumers/refs.js')).refs(g, [q.selector!])
      const { impact, replay } = await import('./consumers/impact.js')
      if (changes) return replay(g, changes)
      return impact(g, [q.selector!])
    },
  }
}
export function runQuery(
  argv: readonly string[],
  cwd = process.cwd(),
): Promise<import('@depfox/runtime').Execution | string> {
  const host: Host<SourcePlan> = {
    version,
    query: official,
    root: async (dir) => (await import('./producer.js')).discoverGitRoot(dir),
    open: (path) => parse(readFileSync(path, 'utf8')),
    prepare: async (options) => (await import('./producer.js')).planSource(options),
    build: async (plan, plugins) => (await import('./producer.js')).executeSource(plan, plugins),
  }
  return execute(host, argv, cwd)
}
