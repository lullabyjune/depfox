import type { Link, Scene } from './cards.ts'
import type { Point, Rect } from './layout.ts'
type Lane = { a: number; b: number; y: number }
export type Line = { p: Point; q: Point; path: string }

function ports(edges: Link[], rects: Map<string, Rect>) {
  const center = (r: Rect) => r.y + r.h / 2
  const orders = new Map<string, Link[]>()
  for (const e of edges)
    for (const side of ['from', 'to'] as const) {
      const id = e[side] + side
      if (!orders.has(id)) orders.set(id, [])
      orders.get(id)!.push(e)
    }
  for (const [id, arr] of orders) {
    const col = id.endsWith('from') ? 'to' : 'from'
    arr.sort((a, b) => center(rects.get(a[col])!) - center(rects.get(b[col])!))
  }
  return (e: Link, side: 'from' | 'to') => {
    const r = rects.get(e[side])!,
      arr = orders.get(e[side] + side)!
    const dy = Math.min(8, (r.h - 12) / arr.length)
    return {
      x: r.x + (side === 'from' ? r.w : 0),
      y: center(r) + (arr.indexOf(e) - (arr.length - 1) / 2) * dy,
    }
  }
}

// 回边走列间的空隙和所属区域的下边缘，避免穿过同一列内的其他成员。
function returning(a: Point, b: Point, area: Rect | undefined, height: number) {
  const y = area ? area.y + area.h - 10 : height + 5
  return 'M' + a.x + ',' + a.y + ' h10 V' + y + ' H' + (b.x - 10) + ' V' + b.y + ' H' + b.x
}
function path(a: Point, b: Point, e: Link, blocks: Rect[], lanes: Lane[]) {
  const dx = b.x - a.x
  const clear = blocks.filter(
    (r) => r.id !== e.from && r.id !== e.to && r.x + r.w > a.x + 1 && r.x < b.x - 1,
  )
  const cubic = `M${a.x},${a.y} C${a.x + dx * 0.42},${a.y} ${b.x - dx * 0.42},${b.y} ${b.x},${b.y}`
  if (!clear.length) return cubic
  // 仅当曲线实际穿过其他卡片时才需要绕行。
  const collide = (x: number, y: number) =>
    clear.some((t) => x > t.x - 3 && x < t.x + t.w + 3 && y > t.y - 3 && y < t.y + t.h + 3)
  let hit = false
  for (let s = 0; s <= 48; s++) {
    const v = s / 48,
      u = 1 - v
    if (
      collide(
        a.x + dx * (3 * u * u * v * 0.42 + 3 * u * v * v * 0.58 + v * v * v),
        a.y + (b.y - a.y) * (3 * u * v * v + v * v * v),
      )
    ) {
      hit = true
      break
    }
  }
  if (!hit) return cubic
  // 避开其他卡片的水平通道，两个竖直段也需要检查。
  const horizontal = (x: number, z: number, y: number) =>
    !clear.some((r) => r.x < z + 2 && r.x + r.w > x - 2 && y > r.y - 3 && y < r.y + r.h + 3)
  const vertical = (x: number, y: number, z: number) =>
    !clear.some(
      (r) =>
        r.y < Math.max(y, z) + 2 &&
        r.y + r.h > Math.min(y, z) - 2 &&
        x > r.x - 3 &&
        x < r.x + r.w + 3,
    )
  const candidates = [
    ...new Set([a.y, b.y, (a.y + b.y) / 2, ...clear.flatMap((r) => [r.y - 4.5, r.y + r.h + 4.5])]),
  ]
  const cost = (y: number) =>
    Math.abs(a.y - y) +
    Math.abs(y - b.y) +
    Math.abs(y - b.y) * 0.14 +
    lanes.filter((l) => l.a < b.x && l.b > a.x && Math.abs(l.y - y) < 3).length * 23
  const xs = [...new Set([a.x + 14, b.x - 14, ...clear.flatMap((r) => [r.x - 9, r.x + r.w + 9])])]
    .filter((x) => x >= a.x + 5 && x <= b.x - 5)
    .sort((a, b) => a - b)
  const reverse = xs.slice().reverse()
  for (const y of candidates.sort((p, q) => cost(p) - cost(q))) {
    const out = xs.find((x) => horizontal(a.x, x, a.y) && vertical(x, a.y, y))
    const inlet = reverse.find((x) => horizontal(x, b.x, b.y) && vertical(x, b.y, y))
    if (out === undefined || inlet === undefined || out > inlet || !horizontal(out, inlet, y))
      continue
    lanes.push({ a: a.x, b: b.x, y })
    return 'M' + a.x + ',' + a.y + ' H' + out + ' V' + y + ' H' + inlet + ' V' + b.y + ' H' + b.x
  }
  return cubic
}

export function routeLinks(scene: Scene, rects: Map<string, Rect>, areas: Map<string, Rect>) {
  const port = ports([...scene.edges.values()], rects)
  const links = new Map<string, Line>(),
    lanes: Lane[] = []
  const blocks = [...rects.values(), ...[...areas.values()].map((a) => ({ ...a, h: 40 }))]
  const height = blocks.reduce((n, r) => Math.max(n, r.y + r.h), 0)
  for (const [key, e] of scene.edges) {
    const p = port(e, 'from'),
      q = port(e, 'to')
    const area = areas.get(scene.nodes.get(e.from)!.owner)
    const line = e.back ? returning(p, q, area, height) : path(p, q, e, blocks, lanes)
    links.set(key, { p, q, path: line })
  }
  return links
}
