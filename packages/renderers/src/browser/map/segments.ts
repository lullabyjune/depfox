import { disclosure, type Scene, type Link, type Card } from './cards.ts'
import type { Scope } from './network.ts'

function cycleDepths(scene: Scene) {
  const { net } = scene.scope
  const depth = new Map<number, number>()
  for (const key of scene.regions.keys()) {
    if (!key.startsWith('s')) continue
    const component = Number(key.slice(1)),
      members = net.dag.members[component]!
    const entry = members.find((x) => net.origins.has(x)) ?? members[0]!
    const queue = [entry]
    depth.set(entry, 0)
    for (const k of queue)
      for (const t of net.arcs.out[k]!) {
        if (net.group(t) !== component || depth.has(t)) continue
        depth.set(t, depth.get(k)! + 1)
        queue.push(t)
      }
  }
  return depth
}
function accepts(s: Scope, a: number, b: number) {
  const x = s.net.group(a),
    y = s.net.group(b)
  if (x === y) return s.live.has(x)
  return s.accepts(x, y)
}

type Destination = { edge: Link; tails: Set<number> }
function visit(
  scene: Scene,
  source: Card,
  aliases: Map<number, string>,
  rank: Map<number, number>,
) {
  const { scope: s } = scene,
    { net } = s
  const seen = new Set(source.states),
    ends = new Map<string, Destination>()
  for (const a of seen)
    for (const b of net.arcs.out[a]!) {
      if (!accepts(s, a, b)) continue
      const to = aliases.get(b)
      if (!to) {
        seen.add(b)
        continue
      }
      if (to === source.id && !(a === b && rank.has(a))) continue
      const id = source.id + '|' + to
      let dst = ends.get(id)
      if (!dst) {
        const back = rank.has(a) && net.group(a) === net.group(b) && rank.get(a)! >= rank.get(b)!
        const edge: Link = { from: source.id, to, refs: [], back, partial: false, warn: false }
        dst = { edge, tails: new Set() }
        ends.set(id, dst)
        scene.edges.set(id, edge)
      }
      const refs = net.references.get(net.pair(a, b)) ?? []
      if (refs.some((i) => net.warnings.has(i))) dst.edge.warn = true
      if (aliases.has(a)) dst.edge.refs.push(...refs)
      if (!aliases.has(a)) dst.tails.add(a)
    }
  return { seen, ends }
}

// 先从可见节点向前走，遇下一个可见端点即止。再从各端点向回找这段
// 范围里的中间节点。菱形保留两臂，不枚举路径，也不跨过可见功能串线。
function corridor(s: Scope, dst: Destination, seen: Set<number>, aliases: Map<number, string>) {
  const { net } = s,
    hidden = new Set<number>()
  for (const b of dst.tails) {
    hidden.add(net.group(b))
    for (const a of net.arcs.inc[b]!) {
      if (!seen.has(a) || !accepts(s, a, b)) continue
      if (!aliases.has(a)) dst.tails.add(a)
      if (net.references.get(net.pair(a, b))?.some((i) => net.warnings.has(i))) dst.edge.warn = true
    }
  }
  return hidden
}

function reveal(s: Scope, hidden: Set<number>, dest: Card) {
  // 宽汇入由上游组负责展开。长链分段插入，让剩余部分仍可点击。
  const queue = new Set(dest.states.map((k) => s.net.group(k)))
  const add: number[] = []
  for (const k of queue) {
    const prev = s.prior(k).filter((i) => hidden.has(i) && !queue.has(i))
    if (prev.length > 8 && add.length) continue
    for (const a of prev) {
      queue.add(a)
      add.push(a)
      if (add.length === 16) return add
    }
  }
  return add
}
export function connect(scene: Scene, aliases: Map<number, string>) {
  const rank = cycleDepths(scene)
  for (const n of scene.nodes.values()) {
    const { seen, ends } = visit(scene, n, aliases, rank)
    for (const [id, dst] of ends) {
      const { edge } = dst,
        b = scene.nodes.get(edge.to)!
      edge.partial =
        !!dst.tails.size || [n, b].some((x) => x.type === 'block' || x.type === 'group')
      if (!dst.tails.size) continue
      const hidden = corridor(scene.scope, dst, seen, aliases)
      if (b.type === 'block' || b.type === 'group') continue
      const add = reveal(scene.scope, hidden, b)
      if (!add.length) continue
      const parent = b.owner || n.owner
      edge.action = disclosure('e' + id, parent, n.name + ' → ' + b.name, add)
    }
  }
}
