import {
  card,
  declaration,
  disclosure,
  fans,
  overview,
  partitions,
  range,
  type Card,
  type Disclosure,
  type Region,
  type Scene,
} from './cards.ts'
import { connect } from './segments.ts'
import type { Scope } from './network.ts'

// 每次把一组展开操作投影回同一张状态图。撤回时重新确定共享节点的可见来源，
// 避免直接删除一整块 DOM 时顺手删掉另一个分支还需要的端点。
export class ProjectionPlan {
  readonly wide
  readonly base
  constructor(readonly scope: Scope) {
    this.wide = fans(scope)
    this.base = overview(scope, this.wide)
  }
  project(open: Map<string, Disclosure>): Scene {
    const regions = new Map<string, Region>()
    const owners = new Map([...this.base].map((k) => [k, '']))
    const nodes = new Map<string, Card>()
    for (const [key, a] of open) {
      regions.set(key, { ...a, items: new Set() })
      for (const k of a.add) if (!owners.has(k)) owners.set(k, key)
    }
    for (const [exit, ports] of this.wide)
      if (owners.has(exit)) {
        this.fan(exit, ports, owners, open, nodes)
      }
    this.clusterRoots(owners, nodes)
    for (const [key, owner] of owners) this.member(key, owner, nodes, open)
    const aliases = new Map<number, string>()
    for (const n of nodes.values()) {
      for (const k of n.states) aliases.set(k, n.id)
      let region = regions.get(n.owner)
      while (region) {
        region.items.add(n.id)
        region = regions.get(region.parent)
      }
    }
    for (const [id, area] of regions) if (!area.items.size) regions.delete(id)
    const scene: Scene = { scope: this.scope, nodes, regions, edges: new Map() }
    connect(scene, aliases)
    return scene
  }
  private clusterRoots(owners: Map<number, string>, nodes: Map<string, Card>) {
    const s = this.scope,
      { net } = s
    for (const [i, roots] of net.roots.entries()) {
      const group = [...new Set(roots)].filter(
        (k) => owners.has(k) && !s.labels.has(k) && !s.prior(k).length && !net.cyclic(k),
      )
      if (group.length < 2) continue
      const file = net.result.origins[i]!.input.file
      const states = group.flatMap((k) => net.dag.members[k]!)
      const id = 'o' + i
      nodes.set(
        id,
        card(
          id,
          '',
          'start',
          file.split('/').slice(-2).join('/'),
          '起点 · ' + states.length + ' 声明',
          states,
        ),
      )
      for (const k of group) owners.delete(k)
    }
  }
  private member(
    k: number,
    owner: string,
    nodes: Map<string, Card>,
    open: Map<string, Disclosure>,
  ) {
    const s = this.scope,
      { net } = s
    const n = declaration(s, k, owner)
    if (!net.cyclic(k)) {
      nodes.set(n.id, n)
      return
    }
    if (open.has(n.id)) {
      for (const state of n.states) {
        const item = declaration(s, k, n.id, 'n' + state, [state])
        nodes.set(item.id, item)
      }
      return
    }
    const label = n.states.length + ' 个声明'
    n.type = 'cycle'
    if (!n.start && !n.features.length) {
      n.name = label
      n.sub = '循环依赖'
    }
    if (n.start || n.features.length) n.sub = '循环 · ' + label
    n.action = disclosure(n.id, owner, '循环 · ' + label)
    nodes.set(n.id, n)
  }
  private fan(
    exit: number,
    ports: number[],
    owners: Map<number, string>,
    open: Map<string, Disclosure>,
    nodes: Map<string, Card>,
  ) {
    const s = this.scope
    const id = 'b' + exit
    for (const k of ports) owners.delete(k)
    if (!open.has(id)) {
      const label = ports.length + ' 个上游声明'
      const states = ports.flatMap((k) => s.net.dag.members[k]!)
      const n = card(id, owners.get(exit)!, 'block', label, '汇入 ' + s.net.name(exit), states)
      n.action = disclosure(id, n.owner, label)
      nodes.set(id, n)
      return
    }
    for (const group of partitions(s, ports)) {
      const key = id + 'g' + group[0]!
      if (group.length > 1 && !open.has(key)) {
        const label = range(s, group)
        const states = group.flatMap((k) => s.net.dag.members[k]!)
        const n = card(key, id, 'group', label, group.length + ' 个声明', states)
        n.action = disclosure(key, id, label)
        nodes.set(key, n)
        continue
      }
      const parent = group.length > 1 ? key : id
      for (const k of group) {
        owners.set(k, parent)
        for (const a of s.prior(k)) if (!owners.has(a) && !s.anchors.has(a)) owners.set(a, parent)
      }
    }
  }
}
