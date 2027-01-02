import { el, box } from '../dom.ts'
import type { Scene, Card, Link } from './cards.ts'
import type { Layout, Rect } from './layout.ts'
import type { Line } from './lines.ts'

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
  return node
}
function arrows() {
  const defs = svg('defs', {})
  for (const [id, fill] of [
    ['arrow', '#37887f'],
    ['pink', '#bd4078'],
    ['orange', '#c66a25'],
    ['blue', '#2772cb'],
  ] as const) {
    const m = svg('marker', {
      id,
      markerWidth: '9',
      markerHeight: '9',
      refX: '8',
      refY: '4.5',
      orient: 'auto',
      markerUnits: 'userSpaceOnUse',
    })
    m.append(svg('path', { d: 'M0 0L9 4.5L0 9L2 4.5Z', fill }))
    defs.append(m)
  }
  return defs
}
const px = (n: number) => n + 'px'
function place(el: HTMLElement, r: Rect) {
  Object.assign(el.style, { left: px(r.x), top: px(r.y), width: px(r.w), height: px(r.h) })
}
function bands(scene: Scene, l: Layout, world: HTMLElement) {
  for (const [key, r] of l.areas) {
    const info = scene.regions.get(key)!
    const parent = [...scene.regions.values()].some((a) => a.parent === key)
    const css = [
      'd' + ((r.depth - 1) % 3),
      key.startsWith('s') ? 'cyclic' : '',
      parent ? 'ancestor' : 'leaf',
    ].join(' ')
    const area = box('box ' + css)
    area.dataset.box = key
    place(area, r)
    const fold = el('button', 'cap ' + css, el('span', '', info.label), el('i', '', '收起 －'))
    fold.dataset.fold = key
    fold.setAttribute('aria-label', '收起 ' + info.label)
    Object.assign(fold.style, { left: px(r.x + 10), top: px(r.y + 9), maxWidth: px(r.w - 20) })
    world.append(area, fold)
  }
}
function vertex(n: Card, r: Rect, scene: Scene) {
  const match = n.features.includes(scene.scope.feature) || n.route === scene.scope.route
  const v = el('button', 'vertex ' + n.type)
  v.classList.toggle('match', match)
  v.classList.toggle('branch', !!n.action)
  v.classList.toggle('slim', r.h < 40)
  v.setAttribute('aria-label', (n.action ? '展开 ' : '聚焦 ') + n.name + ' ' + n.sub)
  v.setAttribute('aria-keyshortcuts', 'i')
  v.dataset.id = n.id
  place(v, r)
  if (r.h >= 40) v.append(el('small', '', (match ? '✓ ' : '') + n.sub))
  v.append(el('b', '', n.name))
  return v
}

function lineLayer(id: string, e: Link, line: Line, scene: Scene, layer: SVGSVGElement) {
  const label =
    (e.action ? '展开 ' : '聚焦 ') +
    scene.nodes.get(e.from)!.name +
    ' → ' +
    scene.nodes.get(e.to)!.name
  const attrs = { 'data-edge': id, d: line.path }
  const pick = svg('path', {
    ...attrs,
    class: 'pick',
    tabindex: '0',
    role: 'button',
    'aria-label': label,
    'aria-keyshortcuts': 'i',
  })
  const path = svg('path', { ...attrs, class: 'real' })
  path.classList.toggle('reach', e.partial)
  path.classList.toggle('back', e.back)
  layer.append(pick, path)
  if (e.action && scene.scope.pages.size <= 5) {
    const more = el('button', 'extra', '+ ' + e.action.add.length)
    if (e.warn) more.append(el('b', '', '!'))
    more.dataset.edge = id
    more.setAttribute('aria-label', label)
    const p = path.getPointAtLength(path.getTotalLength() * 0.5)
    Object.assign(more.style, { left: px(p.x), top: px(p.y) })
    return more
  }
  if (!e.warn) return
  const risk = el('span', 'risk', '!')
  risk.dataset.edge = id
  Object.assign(risk.style, { left: px(line.q.x - 12), top: px(line.q.y) })
  return risk
}

export function paint(world: HTMLElement, scene: Scene, l: Layout) {
  world.replaceChildren()
  Object.assign(world.style, { width: px(l.w), height: px(l.h) })
  bands(scene, l, world)
  const layer = svg('svg', { width: String(l.w), height: String(l.h) })
  layer.append(arrows())
  world.append(layer)
  for (const [id, r] of l.rects) world.append(vertex(scene.nodes.get(id)!, r, scene))
  for (const [id, line] of l.links) {
    const hint = lineLayer(id, scene.edges.get(id)!, line, scene, layer)
    if (hint) world.append(hint)
  }
}

function walk(origin: string, scene: Scene, side: 'from' | 'to') {
  const next = side === 'from' ? 'to' : 'from'
  const neighbors = new Map<string, string[]>()
  for (const e of scene.edges.values()) {
    if (e.back) continue
    const list = neighbors.get(e[side]) ?? []
    list.push(e[next])
    neighbors.set(e[side], list)
  }
  const result = new Set([origin])
  for (const k of result) for (const n of neighbors.get(k) ?? []) result.add(n)
  return result
}
export function highlight(world: HTMLElement, scene: Scene, focus: string, found: string) {
  const e = scene.edges.get(focus)
  const up = walk(e?.from ?? focus, scene, 'to'),
    down = walk(e?.to ?? focus, scene, 'from')
  for (const el of world.querySelectorAll<HTMLElement>('[data-id]')) {
    const id = el.dataset.id!
    el.classList.toggle('faint', !!focus && !up.has(id) && !down.has(id))
    el.classList.toggle('hot', id === focus || e?.from === id || e?.to === id)
    el.classList.toggle('found', id === found)
  }
  for (const el of world.querySelectorAll<HTMLElement>('[data-edge]:not(.pick)')) {
    const id = el.dataset.edge!,
      edge = scene.edges.get(id)!
    el.classList.toggle('hot', id === focus)
    el.classList.toggle(
      'faint',
      !!focus && id !== focus && !up.has(edge.to) && !down.has(edge.from),
    )
  }
}
