import type { ReferenceId } from '@depfox/core'
import type { Scope } from './network.ts'

export type Disclosure = { key: string; parent: string; label: string; add: number[] }
export type Region = Disclosure & { items: Set<string> }
export type Card = {
  id: string
  owner: string
  name: string
  sub: string
  states: number[]
  start: boolean
  features: number[]
  type: 'normal' | 'feature' | 'cycle' | 'start' | 'route' | 'group' | 'block'
  action?: Disclosure
  route?: number
}
export type Link = {
  from: string
  to: string
  partial: boolean
  back: boolean
  warn: boolean
  refs: ReferenceId[]
  action?: Disclosure
}
export type Scene = {
  nodes: Map<string, Card>
  edges: Map<string, Link>
  regions: Map<string, Region>
  scope: Scope
}
export function disclosure(key: string, parent: string, label: string, add: number[] = []) {
  return { key, parent, label, add }
}
export function card(
  id: string,
  owner: string,
  type: Card['type'],
  name: string,
  sub: string,
  states: number[],
): Card {
  return { id, owner, type, name, sub, states, start: type === 'start', features: [] }
}
export function declaration(
  s: Scope,
  k: number,
  owner: string,
  id = 's' + k,
  states = s.net.dag.members[k]!,
) {
  const { net } = s
  const route = s.pages.get(k)
  if (route !== undefined) {
    const r = net.routes[route]!
    const detail = r.detail === r.label ? net.symbols[r.states[0]!]!.name : r.detail
    const n = card(id, owner, 'route', r.label, detail + ' · L' + r.line, states)
    n.route = route
    return n
  }
  const features = (s.labels.get(k) ?? []).filter((i) =>
    net.features[i]!.states.some((a) => states.includes(a)),
  )
  const entry = states.find((a) => net.origins.has(a) && s.start.has(k))
  const sym = net.symbols[entry ?? states[0]!]!
  const n = card(id, owner, 'normal', sym.name, sym.file.split('/').at(-1)!, states)
  if (entry !== undefined) {
    n.start = true
    n.type = 'start'
    n.sub = '起点 · ' + n.sub
  }
  if (features.length) {
    n.features = features
    const selected = features.includes(s.feature) ? s.feature : features[0]!
    const feat = net.features[selected]!
    n.name = feat.label
    n.type = 'feature'
    n.sub = (n.start ? '起点 · ' : '') + feat.detail
    if (features.length > 1) n.sub += ' +' + (features.length - 1)
  }
  return n
}
export function fold(open: Map<string, Disclosure>, id: string) {
  const removed = new Set([id])
  for (const a of open.values()) if (removed.has(a.parent)) removed.add(a.key)
  return new Map([...open].filter(([k]) => !removed.has(k)))
}

// 每个端口只有同一出口，才能合并为一个可展开的分支。跨出口的共享声明保持独立。
export function fans(s: Scope) {
  const result = new Map<number, number[]>()
  for (const k of s.live) {
    if (s.net.dag.inc[k]!.length <= 8) continue
    const ports = s
      .prior(k)
      .filter((a) => !s.anchors.has(a) && s.next(a).length === 1 && !s.net.cyclic(a))
    if (ports.length > 8) result.set(k, ports)
  }
  return result
}
export function partitions(s: Scope, ports: number[]) {
  const bins = new Map<string, number[]>()
  for (const k of ports) {
    const key = s
      .prior(k)
      .sort((a, b) => a - b)
      .join('/')
    const group = bins.get(key) ?? []
    group.push(k)
    bins.set(key, group)
  }
  return [...bins.values()].map((a) =>
    a.sort((x, y) => s.net.dag.members[x]![0]! - s.net.dag.members[y]![0]!),
  )
}
export function range(s: Scope, ports: number[]) {
  const names = ports.map((k) => s.net.name(k))
  const first = names[0]!,
    m = first.match(/^(.*?)(\d+)$/)
  if (!m) return first + ' 等'
  const sequential = names.every(
    (t, i) => t === m[1] + String(Number(m[2]) + i).padStart(m[2]!.length, '0'),
  )
  return sequential ? first + '–' + names.at(-1)!.slice(m[1]!.length) : first + ' 等'
}
export function overview(s: Scope, wide: Map<number, number[]>) {
  const base = new Set(s.anchors)
  if (s.route < 0) return base
  // 页面细节保留汇合、分叉、循环和页面组件。只折叠连续的普通中间声明。
  const pending = new Set([...s.pages.keys(), ...s.labels.keys()])
  const inline = new Set<number>()
  for (const k of pending) {
    if (wide.has(k)) continue
    for (const a of s.prior(k)) {
      if (pending.size > 90 && !base.has(a)) continue
      pending.add(a)
      if (s.pages.has(k) || s.next(a).length !== 1 || s.prior(a).length !== 1 || s.net.cyclic(a))
        base.add(a)
      inline.add(a)
    }
  }
  for (const k of inline)
    if (s.prior(k).every((p) => base.has(p)) && s.next(k).every((t) => base.has(t))) base.add(k)
  return base
}
