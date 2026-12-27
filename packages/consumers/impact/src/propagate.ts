import type { Diagnostic, GraphReader } from '@depfox/core'
import {
  evidence,
  symbolOf,
  walk,
  type State,
  type Transition,
  type KnownMount,
} from '@depfox/query'

type Evidence = {
  incoming: Transition[]
  issues: Diagnostic[]
  mounts: KnownMount[]
}
type Path = ReturnType<typeof trace>
type Outcome = { paths: Path[]; issues: Diagnostic[] }

// 仅在起点确实能到达该挂载时展开路径。via 记录进入当前声明的使用点，起点没有入边。
function trace(g: GraphReader, root: State, next: Map<State, Transition>, mount: KnownMount) {
  const path = []
  let node = root
  let via: ReturnType<typeof evidence> | null = null
  while (true) {
    path.push({ symbol: g.symbol(symbolOf(node)), via })
    const step = next.get(node)
    if (!step) return { root: symbolOf(root), mount, path }
    via = evidence(g, step.evidence)
    node = step.to
  }
}

// 正向遍历只存有效入边。即便汇合点已经展开，晚到的边也必须保留，
// 否则第二个起点会失去共享下游的页面和诊断。
function collect(g: GraphReader, roots: Set<State>) {
  const records = new Map<State, Evidence>()
  function record(s: State) {
    if (!records.has(s)) records.set(s, { incoming: [], issues: [], mounts: [] })
    return records.get(s)!
  }
  const { stats } = walk(g, roots, {
    step(t) {
      record(t.to).incoming.push(t)
    },
    visit(state, entries, issues) {
      const row = record(state)
      row.issues = issues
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
    },
  })
  return { records, stats }
}

// 从有挂载或诊断的终点逐个反向搜索。每次搜索只保留首次发现的下一跳，
// 既能在环中终止，也无需枚举菱形路径。换终点时即可释放上一张下一跳表。
function explain(g: GraphReader, records: Map<State, Evidence>, roots: Set<State>) {
  const outcomes = new Map<State, Outcome>()
  for (const root of roots) outcomes.set(root, { paths: [], issues: [] })
  for (const [end, record] of records) {
    if (!record.mounts.length && !record.issues.length) continue
    const queue = new Set([end])
    const next = new Map<State, Transition>()
    for (const state of queue) {
      const outcome = outcomes.get(state)
      if (outcome) {
        outcome.issues.push(...record.issues)
        for (const mount of record.mounts) outcome.paths.push(trace(g, state, next, mount))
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
) {
  const { records, stats } = collect(g, roots)
  measure?.('walk')
  const outcomes = explain(g, records, roots)
  measure?.('explain')
  const ids = new Set(Array.from(records.keys(), symbolOf))
  const symbols = Array.from(ids, (id) => g.symbol(id))
  const paths = [...outcomes.values()].flatMap((result) => result.paths)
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
  return {
    outcomes,
    result: { files, symbols, pages, paths, widened, stats: { ...stats, paths: paths.length } },
  }
}
