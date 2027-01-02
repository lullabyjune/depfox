import type { Card, Scene } from './cards.ts'
import { routeLinks } from './lines.ts'

export type Size = { w: number; h: number }
export type Point = { x: number; y: number }
export type Rect = Size & Point & { id: string; depth: number }
type Item = Size & {
  id: string
  cx: number
  cy: number
  rank: number
  children: Item[]
  node?: Card
}
type Rank = Map<Item, Set<Item>>
const item = (id: string, w: number, h: number): Item => ({
  id,
  w,
  h,
  cx: 0,
  cy: 0,
  rank: 0,
  children: [],
})

function measure(n: Card, v: Scene, ctx: CanvasRenderingContext2D) {
  ctx.font = '600 15px "Segoe UI","Microsoft YaHei"'
  const width = ctx.measureText(n.name).width
  ctx.font = '12px "Segoe UI","Microsoft YaHei"'
  const sub = ctx.measureText(n.sub).width
  if (n.type === 'normal' && (v.regions.get(n.owner)?.items.size ?? 0) >= 8)
    return { w: Math.max(109, Math.ceil(width + 33)), h: 32 }
  if (v.scope.pages.size >= 12 && n.type === 'route')
    return { w: Math.max(190, Math.min(320, Math.ceil(width * 1.1 + 37))), h: 29 }
  return {
    w: Math.max(
      130,
      Math.min(260, Math.ceil(Math.max(width * 1.07, sub) + 45 + (n.action ? 21 : 0))),
    ),
    h: 55,
  }
}

function ranks(scene: Scene, items: Item[], byNode: Map<string, Item>) {
  const incoming: Rank = new Map(items.map((x) => [x, new Set()]))
  const outgoing: Rank = new Map(items.map((x) => [x, new Set()]))
  for (const e of scene.edges.values()) {
    const a = byNode.get(e.from),
      b = byNode.get(e.to)
    if (!a || !b || a === b || e.back) continue
    outgoing.get(a)!.add(b)
    incoming.get(b)!.add(a)
  }
  const counts = new Map(items.map((x) => [x, incoming.get(x)!.size]))
  const queue = items.filter((x) => !counts.get(x))
  for (const a of queue)
    for (const b of outgoing.get(a)!) {
      b.rank = Math.max(b.rank, a.rank + 1)
      counts.set(b, counts.get(b)! - 1)
      if (!counts.get(b)) queue.push(b)
    }
  if (queue.length !== items.length) return
  const last = items.reduce((k, x) => Math.max(k, x.rank), 0)
  const columns: Item[][] = Array.from({ length: last + 1 }, () => [])
  for (const x of items) columns[x.node?.type === 'route' ? last : x.rank]!.push(x)
  return { incoming, outgoing, columns }
}

function average(x: Item, neighbors: Set<Item>) {
  if (!neighbors.size) return x.cy
  let sum = 0
  for (const n of neighbors) sum += n.cy
  return sum / neighbors.size
}

// 相邻列反复按连接重心排序，再做双向限位。相同分数保持原顺序，减少跳动。
function align(col: Item[], arcs: Rank, gap: number, top: number, bottom: number) {
  const ideals = new Map(col.map((x) => [x, average(x, arcs.get(x)!)]))
  col.sort((a, b) => ideals.get(a)! - ideals.get(b)!)
  for (const x of col) {
    x.cy = Math.max(top + x.h / 2, ideals.get(x)!)
    top = x.cy + x.h / 2 + gap
  }
  for (const x of col.slice().reverse()) {
    x.cy = Math.min(bottom - x.h / 2, x.cy)
    bottom = x.cy - x.h / 2 - gap
  }
}
type Layers = NonNullable<ReturnType<typeof ranks>>
function pack(owner: string, l: Layers, scene: Scene) {
  const { columns, incoming, outgoing } = l
  const along = owner
    ? 38
    : Math.max(55, Math.min(180, Math.round(470 / Math.max(1, columns.length - 1))))
  const pad = owner ? 22 : 10
  const header = owner ? Math.min(75, 33 + scene.regions.size * 21) : 10
  function gap(col: Item[]) {
    if (owner) return col.length > 7 ? 9 : 15
    if (scene.scope.pages.size < 12) return 39
    return col.some((x) => x.node?.type === 'route') ? 6 : 27
  }
  const height = (c: Item[]) => c.reduce((h, b) => h + b.h, 0) + Math.max(0, c.length - 1) * gap(c)
  const h = Math.max(...columns.map(height))
  let left = pad
  for (const col of columns) {
    const width = Math.max(0, ...col.map((x) => x.w))
    let y = header + (h - height(col)) / 2
    for (const x of col) {
      x.cx = left + width / 2
      x.cy = y + x.h / 2
      y += x.h + gap(col)
    }
    left += width + along
  }
  for (let i = 0; i < 3; i++) {
    for (const c of columns) align(c, incoming, gap(c), header, header + h)
    for (const c of columns.slice().reverse()) align(c, outgoing, gap(c), header, header + h)
  }
  const region = item(owner, Math.max(215, left - along + pad), header + h + pad)
  region.children = columns.flat()
  return region
}

// 自底向上测量展开区域。若两个非连续区域收缩后产生伪环，展开其布局
// 边界，按真正的节点重新分层。不能把真实前向传播改画成循环回边。
function tree(scene: Scene, ctx: CanvasRenderingContext2D, owner = '', flat = false): Item {
  const lookup = new Map<string, Item>(),
    items: Item[] = []
  if (!flat)
    for (const [id, r] of scene.regions)
      if (r.parent === owner) {
        const sub = tree(scene, ctx, id)
        items.push(sub)
        for (const key of r.items) lookup.set(key, sub)
      }
  const region = scene.regions.get(owner)
  for (const [id, n] of scene.nodes) {
    if (flat && region && !region.items.has(id)) continue
    if (!flat && n.owner !== owner) continue
    const { w, h } = measure(n, scene, ctx)
    const child = { ...item(id, w, h), node: n }
    items.push(child)
    lookup.set(id, child)
  }
  const layers = ranks(scene, items, lookup)
  if (layers) return pack(owner, layers, scene)
  if (!flat) return tree(scene, ctx, owner, true)
  throw Error('无法确定传播方向')
}

export function layout(scene: Scene) {
  const ctx = document.createElement('canvas').getContext('2d')!
  const root = tree(scene, ctx)
  const rects = new Map<string, Rect>(),
    areas = new Map<string, Rect>()
  function place(t: Item, x: number, y: number, depth: number) {
    const rect = { x, y, w: t.w, h: t.h, id: t.id, depth }
    if (t.node) {
      rects.set(t.id, rect)
      return
    }
    if (t.id) areas.set(t.id, rect)
    for (const c of t.children) place(c, x + c.cx - c.w / 2, y + c.cy - c.h / 2, depth + 1)
  }
  place(root, 0, 0, 0)
  const links = routeLinks(scene, rects, areas)
  return { rects, areas, links, w: root.w, h: root.h }
}
export type Layout = ReturnType<typeof layout>
