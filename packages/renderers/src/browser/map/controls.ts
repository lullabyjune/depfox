import { el, box, button } from '../dom.ts'
import type { Network, Scope } from './network.ts'

// 优先展示业务名称。同名时才补充位置，再按声明、同一声明的挂载次序区分。
function distinguish(labels: string[], suffix: (index: number) => string) {
  const counts = new Map<string, number>()
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1)
  return labels.map((label, i) => (counts.get(label)! > 1 ? label + ' · ' + suffix(i) : label))
}
function selector(id: string, label: string, targets: Network['routes']) {
  const sel = el('select', '')
  sel.id = id
  sel.setAttribute('aria-label', label)
  const names = targets.map((t) => t.label)
  const locations = distinguish(names, (i) => targets[i]!.file + ':' + targets[i]!.line)
  const declarations = distinguish(locations, (i) => targets[i]!.declaration)
  const occurrence = new Map<string, number>()
  const options = distinguish(declarations, (i) => {
    const name = declarations[i]!
    const n = (occurrence.get(name) ?? 0) + 1
    occurrence.set(name, n)
    return '#' + n
  })
  sel.add(new Option('全部' + label, '-1'))
  for (const [i, text] of options.entries()) sel.add(new Option(text, String(i)))
  sel.disabled = !targets.length
  return sel
}
function tool(id: string, label: string) {
  const b = el('button', '', label)
  b.id = id
  return b
}
function filters(net: Network) {
  const feat = selector('feat', '功能', net.features),
    route = selector('route', '页面', net.routes)
  const search = el('input', '')
  search.id = 'search'
  search.type = 'search'
  search.placeholder = '搜索名称、声明或文件'
  search.setAttribute('aria-label', search.placeholder)
  const results = box('')
  results.id = 'results'
  results.hidden = true
  const reset = tool('reset', '重置')
  const tools = box(
    'tools',
    el('label', '', '功能', feat),
    el('label', '', '页面', route),
    box('find', search, results),
    reset,
  )
  return { tools, feat, route, search, results, reset }
}
export function controls(net: Network) {
  const { tools, feat, route, search, results, reset } = filters(net)
  const counts = el('b', '')
  counts.id = 'counts'
  const clear = tool('clear', '退出聚焦 ×'),
    undo = tool('undo', '撤销展开'),
    collapse = tool('collapse', '全部收起')
  const info = tool('focus-detail', '查看详情')
  const gaps = tool('exceptions', '')
  const hud = box('', counts, gaps, info, clear, undo, collapse)
  hud.id = 'hud'
  const fit = tool('fit', '适配全图'),
    one = tool('one', '100%'),
    minus = tool('minus', '−'),
    plus = tool('plus', '＋')
  one.title = '恢复 100%'
  const zoom = box('zoom', minus, one, plus, fit)
  const reach = el('span', 'reach', el('i', ''), '间接或聚合')
  const loop = el('span', 'loop', el('i', ''), '循环回边')
  const warn = el('span', 'warn', el('b', '', '!'), '保守传播')
  const legend = box('', el('span', '', el('i', ''), '直接影响'), reach, loop, warn)
  legend.id = 'legend'
  const world = box('')
  world.id = 'world'
  const notice = box('', '没有经过此功能到达所选页面的链路')
  notice.id = 'notice'
  const canvas = box('', hud, world, notice, zoom, legend)
  canvas.id = 'canvas'
  const body = box('map-body', canvas)
  const root = box('impact-map workspace', tools, body)
  return {
    root,
    body,
    info,
    gaps,
    canvas,
    world,
    feat,
    route,
    search,
    results,
    reset,
    counts,
    clear,
    undo,
    collapse,
    fit,
    one,
    minus,
    plus,
    reach,
    loop,
    warn,
    notice,
  }
}
export type Controls = ReturnType<typeof controls>

// 搜索只定位当前范围中的对象，不修改功能和页面条件。即使声明仍在折叠区域里也能找到。
export function lookup(ui: Controls, current: () => Scope, locate: (state: number) => void) {
  const { search, results } = ui
  const find = () => {
    const s = current(),
      net = s.net,
      q = search.value.trim().toLowerCase()
    results.replaceChildren()
    results.hidden = !q
    if (!q) return
    const rows: { id: number; label: string; where: string }[] = []
    for (const k of s.live) {
      if (rows.length >= 30) break
      for (const id of net.dag.members[k]!) {
        const sym = net.symbols[id],
          r = net.routes[id - net.symbols.length]
        const label = sym?.name ?? r!.label
        const where = (sym ?? r)!.file + ' · L' + (sym ?? r)!.line
        const names = (s.labels.get(k) ?? []).map((i) => net.features[i]!.label).join(' ')
        if (!(label + ' ' + where + ' ' + names).toLowerCase().includes(q)) continue
        rows.push({ id, label, where })
        if (rows.length >= 30) break
      }
    }
    for (const { id, label, where } of rows.slice(0, 30)) {
      const item = button(label, () => {
        results.hidden = true
        locate(id)
      })
      item.append(el('small', '', where))
      results.append(item)
    }
    if (!rows.length) results.append(box('part', '当前范围内无匹配项'))
  }
  search.oninput = find
  search.onfocus = find
  search.onkeydown = (e) => {
    if (e.key === 'Enter') results.querySelector('button')?.click()
  }
  ui.root.addEventListener('pointerdown', (e) => {
    if (!(e.target as Element).closest('.find')) results.hidden = true
  })
}
