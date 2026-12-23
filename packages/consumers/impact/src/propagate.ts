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

// Keep every incoming hit, even after a state was expanded. A late root may
// reach an already visited page or be downstream of another changed root.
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
      for (const step of records.get(state)!.incoming) {
        if (queue.has(step.from)) continue
        next.set(step.from, step)
        queue.add(step.from)
      }
    }
  }
  return outcomes
}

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
  const widened = [...records.values()].flatMap((record) =>
    record.issues.filter((i) => i.code === 'member-widened'),
  )
  return {
    outcomes,
    result: { files, symbols, pages, paths, widened, stats: { ...stats, paths: paths.length } },
  }
}
