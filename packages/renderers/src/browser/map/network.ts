import type { Propagation } from '@depfox/consumer-impact'
import type { ReadFact, ReadSymbol, ReferenceId } from '@depfox/core'
import type { ImpactResult, Projection } from '../../model.ts'

export type Relation = { out: number[][]; inc: number[][] }

export function relation(size: number): Relation {
  const rows = (): number[][] => Array.from({ length: size }, () => [])
  return { out: rows(), inc: rows() }
}

export function reach(seed: Iterable<number>, arcs: number[][], stop?: (id: number) => boolean) {
  const seen = new Set(seed)
  for (const a of seen) {
    if (stop?.(a)) continue
    for (const b of arcs[a]!) seen.add(b)
  }
  return seen
}

// 迭代求强连通分量，避免长转发链耗尽浏览器调用栈。回边仍留在原图供原位展开。
function components({ out, inc }: Relation) {
  const done = new Uint8Array(out.length),
    order: number[] = []
  for (let i = 0; i < out.length; i++) {
    if (done[i]) continue
    const stack = [i]
    while (stack.length) {
      const a = stack.pop()!
      if (a < 0) {
        order.push(~a)
        continue
      }
      if (done[a]) continue
      done[a] = 1
      stack.push(~a)
      for (const b of out[a]!) if (!done[b]) stack.push(b)
    }
  }
  const owner = new Int32Array(out.length).fill(-1)
  const members: number[][] = []
  for (const a of order.reverse()) {
    if (owner[a] !== -1) continue
    const group = [a],
      k = members.length
    members.push(group)
    owner[a] = k
    for (const b of group)
      for (const c of inc[b]!)
        if (owner[c] === -1) {
          owner[c] = k
          group.push(c)
        }
    group.sort((a, b) => a - b)
  }
  const dag = relation(members.length)
  for (const [k, ids] of members.entries()) {
    const next = new Set(ids.flatMap((i) => out[i]!.map((t) => owner[t]!)))
    next.delete(k)
    for (const to of next) {
      dag.out[k]!.push(to)
      dag.inc[to]!.push(k)
    }
  }
  return { owner, members, ...dag }
}

type Target = {
  fact: ReadFact
  label: string
  detail: string
  declaration: string
  file: string
  line: number
  states: number[]
}
function targets<T extends ReadFact>(
  rows: [number, T][],
  symbols: ReadSymbol[],
  identity: (fact: T) => string,
) {
  const byIdentity = new Map<string, Target>()
  for (const [state, f] of rows) {
    const { data, file, line } = f
    // 同一事实能被不同传播状态命中。只合并同一声明上的同一事实，行号并不唯一。
    const key = JSON.stringify([f.symbol, f.producer, file, line, f.end, f.evidence, data])
    const detail = identity(f)
    const label = typeof data.name === 'string' && data.name.trim() ? data.name : detail
    const declaration =
      typeof data.component === 'string' && data.component.trim()
        ? data.component
        : symbols[state]!.name
    const item = byIdentity.get(key) ?? {
      fact: f,
      label,
      detail,
      declaration,
      file,
      line,
      states: [] as number[],
    }
    item.states.push(state)
    byIdentity.set(key, item)
  }
  return [...byIdentity.values()]
}

export class Network {
  readonly arcs: Relation
  readonly dag
  readonly routes
  readonly features
  readonly symbols: ReadSymbol[]
  readonly origins
  readonly warnings = new Set<ReferenceId>()
  readonly references = new Map<number, ReferenceId[]>()
  readonly ports
  readonly endpoints
  readonly roots
  constructor(
    public trace: Propagation,
    public result: ImpactResult,
    graph: Projection,
  ) {
    const byId = new Map(result.symbols.map((s) => [s.id, s]))
    this.symbols = trace.symbols.map((id) => byId.get(id)!)
    this.routes = targets(trace.mounts, this.symbols, (mount) => mount.data.path)
    this.features = targets(trace.features, this.symbols, (feature) => feature.data.key)
    // 同一 URL 可挂载多次。每个事实单独建终点，不能按路径字符串拼接。
    const arcs = (this.arcs = relation(trace.symbols.length + this.routes.length))
    const wire = (a: number, b: number) => {
      arcs.out[a]!.push(b)
      arcs.inc[b]!.push(a)
    }
    for (const [a, b, ...refs] of trace.edges) {
      wire(a, b)
      this.references.set(this.pair(a, b), refs)
    }
    this.ports = this.routes.map((r, i) => {
      const id = trace.symbols.length + i
      for (const k of r.states) {
        wire(k, id)
        // 注册会截断常规传播。终点连接仍有自身的挂载引用，可独立核对。
        if (r.fact.evidence !== undefined) this.references.set(this.pair(k, id), [r.fact.evidence])
      }
      return id
    })
    this.dag = components(arcs)
    this.endpoints = this.features.map((f) => f.states.map((k) => this.group(k)))
    this.roots = trace.roots.map((ids) => ids.map((k) => this.group(k)))
    this.origins = new Set(trace.roots.flat())
    for (const edge of graph.edges)
      for (const rule of edge.rules)
        if (rule.precision === 'widened') this.warnings.add(rule.evidence)
  }
  group(id: number) {
    return this.dag.owner[id]!
  }
  pair(a: number, b: number) {
    return a * this.arcs.out.length + b
  }
  cyclic(k: number) {
    const ids = this.dag.members[k]!
    return ids.length > 1 || this.arcs.out[ids[0]!]!.includes(ids[0]!)
  }
  name(k: number) {
    const id = this.dag.members[k]![0]!
    return this.symbols[id]?.name ?? this.routes[id - this.symbols.length]!.label
  }
}
export type Scope = ReturnType<typeof selectScope>

// 在分量图上先求同一链上的功能与页面，再把条件施加到边。仅取节点交集会
// 把从功能之前直接跨到功能之后的旁路误画成命中路径。
export function selectScope(net: Network, route: number, feature: number) {
  const dag = net.dag,
    targets = net.endpoints[feature]
  const routes = net.ports.map((p) => net.group(p))
  const end = route < 0 ? [...routes, ...net.endpoints.flat()] : [routes[route]!]
  const available = reach(end, dag.inc)
  const selected = targets?.filter((k) => available.has(k))
  const up = selected && reach(selected, dag.inc),
    down = selected && reach(selected, dag.out)
  const live = new Set([...available].filter((k) => !up || up.has(k) || down!.has(k)))
  const accepts = (a: number, b: number) =>
    live.has(a) && live.has(b) && (!up || up.has(b) || down!.has(a))
  const prior = (k: number) => dag.inc[k]!.filter((a) => accepts(a, k))
  const next = (k: number) => dag.out[k]!.filter((b) => accepts(k, b))
  const start = new Set(net.roots.flat().filter((k) => live.has(k) && (!up || up.has(k))))
  const labels = new Map<number, number[]>()
  for (const [i, keys] of net.endpoints.entries())
    for (const k of keys)
      if (live.has(k)) {
        const arr = labels.get(k) ?? []
        if (!arr.includes(i)) arr.push(i)
        labels.set(k, arr)
      }
  const pages = new Map<number, number>()
  routes.forEach((k, i) => {
    if (live.has(k)) pages.set(k, i)
  })
  const anchors = new Set([...start, ...labels.keys(), ...pages.keys()])
  return { net, route, feature, live, prior, next, start, labels, pages, anchors, accepts }
}
