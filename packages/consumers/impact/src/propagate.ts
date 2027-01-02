import type { Diagnostic, GraphReader, ReadSymbol } from '@depfox/core'
import {
  evidence,
  symbolOf,
  walk,
  type State,
  type Transition,
  type KnownMount,
} from '@depfox/query'
import { activeTargets, featuresAt, type Feature } from './features.ts'
import type { Trace } from './trace.ts'

type Evidence = {
  incoming: Transition[]
  issues: Diagnostic[]
  mounts: KnownMount[]
  features: Feature[]
}
type Proofs = ReturnType<typeof trace>
type Outcome = Proofs & { issues: Diagnostic[] }

// 同一终点可能有多个标注或挂载，只展开一条代表链，保留每个事实的独立身份。
function trace(g: GraphReader, root: State, next: Map<State, Transition>, record: Evidence) {
  const { mounts, features } = record
  const path: { symbol: ReadSymbol; via: ReturnType<typeof evidence> | null }[] = []
  let node = root
  let via: ReturnType<typeof evidence> | null = null
  while (true) {
    path.push({ symbol: g.symbol(symbolOf(node)), via })
    const step = next.get(node)
    if (!step) break
    via = evidence(g, step.evidence)
    node = step.to
  }
  return {
    paths: mounts.map((mount) => ({ root: symbolOf(root), mount, path })),
    featurePaths: features.map((feature) => ({ root: symbolOf(root), feature, path })),
  }
}

// 正向遍历只存有效入边。即便汇合点已经展开，晚到的边也必须保留，
// 否则第二个起点会失去共享下游的页面和诊断。
function collect(g: GraphReader, roots: Set<State>, trace?: Trace) {
  const records = new Map<State, Evidence>()
  const targets = activeTargets(g)
  function record(s: State) {
    if (!records.has(s)) records.set(s, { incoming: [], issues: [], mounts: [], features: [] })
    return records.get(s)!
  }
  const { stats } = walk(g, roots, {
    ...(trace && { matched: trace.matched }),
    step(t) {
      record(t.to).incoming.push(t)
    },
    visit(state, entries, issues) {
      const row = record(state)
      row.issues = issues
      if (targets.features) row.features = featuresAt(g, state, issues)
      for (const { path, fact } of entries) {
        if (path !== null) {
          row.mounts.push(fact)
          continue
        }
        const { file, line, end } = fact
        // 复用构图时的诊断对象，以便汇总时把同一提示合并一次。
        const existing = g.diagnostics.find(
          (d) => d.code === 'unknown-route' && d.file === file && d.line === line,
        )
        issues.push(
          existing ?? {
            file,
            line,
            end,
            code: 'unknown-route',
            message: 'Registration has no proven path',
          },
        )
      }
      trace?.targets(state, row.mounts, row.features)
    },
  })
  return { records, stats, targets }
}

// 从有挂载或诊断的终点逐个反向搜索。每次搜索只保留首次发现的下一跳，
// 既能在环中终止，也无需枚举菱形路径。换终点时即可释放上一张下一跳表。
function explain(g: GraphReader, records: Map<State, Evidence>, roots: Set<State>) {
  const outcomes = new Map<State, Outcome>()
  for (const root of roots) outcomes.set(root, { paths: [], featurePaths: [], issues: [] })
  for (const [end, record] of records) {
    const target = record.mounts.length || record.features.length
    if (!target && !record.issues.length) continue
    const queue = new Set([end])
    const next = new Map<State, Transition>()
    for (const state of queue) {
      const outcome = outcomes.get(state)
      if (outcome) {
        outcome.issues.push(...record.issues)
        if (target) {
          const proofs = trace(g, state, next, record)
          for (const page of proofs.paths) outcome.paths.push(page)
          for (const feature of proofs.featurePaths) outcome.featurePaths.push(feature)
        }
      }
      // 命中一个起点后仍需向上游搜索，另一个起点可能经它到达同一终点。
      for (const step of records.get(state)!.incoming) {
        if (queue.has(step.from)) continue
        next.set(step.from, step)
        queue.add(step.from)
      }
    }
  }
  return outcomes
}

/** 联合结果按声明和 URL 去重。逐起点的路径仍对应具体的挂载事实。 */
export function propagate(
  g: GraphReader,
  roots: Set<State>,
  measure?: (stage: 'walk' | 'explain') => void,
  trace?: Trace,
) {
  const { records, stats, targets } = collect(g, roots, trace)
  measure?.('walk')
  const outcomes = explain(g, records, roots)
  measure?.('explain')
  const ids = new Set(Array.from(records.keys(), symbolOf))
  const symbols = Array.from(ids, (id) => g.symbol(id))
  const paths = [...outcomes.values()].flatMap((result) => result.paths)
  const featurePaths = [...outcomes.values()].flatMap((result) => result.featurePaths)
  const features = [...new Set(featurePaths.map((p) => p.feature.data.key))].sort()
  const pages = [...new Set(paths.map((p) => p.mount.data.path))].sort()
  const files = [
    ...new Set([...symbols.map((s) => s.file), ...paths.map((p) => p.mount.file)]),
  ].sort()
  const warnings = new Set<Diagnostic>()
  for (const record of records.values()) {
    for (const issue of record.issues) {
      if (issue.code === 'member-widened') warnings.add(issue)
    }
  }
  const widened = [...warnings]
  const result = { files, symbols, pages, paths, widened, stats: { ...stats, paths: paths.length } }
  return { outcomes, result: { ...result, targets, features, featurePaths } }
}
