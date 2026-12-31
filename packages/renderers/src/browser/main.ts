import { versions, type Report } from '../model.ts'
import { box, button, chip, el, fold, mono, note, title } from './dom.ts'
import { Explorer } from './explorer.ts'
import { Impact } from './impact.ts'

function heading(data: Report) {
  const id = data.graph.snapshotId
  const source = data.graph.source
  const ref = source.head?.slice(0, 8) ?? source.contentId.slice(0, 8)
  const origin = box('origin', chip(source.kind), mono(ref))
  const mark = el('span', 'fox')
  const brand = box('brand', mark, 'DepFox')
  const details = box('lineage')
  const subject = data.impact ?? data.graph
  for (const { name, value } of versions(subject))
    details.append(box('property', name, mono(value)))
  if (data.graph.scope.excluded.length)
    details.append(box('property', 'Excluded', mono(data.graph.scope.excluded.join(', '))))
  const provenance = fold('快照 ' + id.slice(0, 10), details)
  const nav = el('nav', 'bar', brand, origin, provenance)
  return nav
}

function section(label: string, status: string) {
  const marks: Record<string, string> = {
    matched: '已匹配',
    incomplete: '证据不完整',
    zero: '未命中配置终点',
    'out-of-scope': '范围外',
  }
  return box('section', title(label), chip((marks[status] ?? '') + ' · ' + status, status))
}

function launch(data: Report) {
  const app = document.querySelector('#app')!
  const content = box('content')
  const nav = heading(data)
  const explorer = new Explorer(data.graph, data.impact)
  const graph = box('workspace', section('依赖图', data.graph.status))
  const graphTab = button('依赖图', () => show('graph'), 'tab')
  const impactTab = button('影响报告', () => show('impact'), 'tab')
  const report = box('workspace')
  if (data.impact) {
    const impact = new Impact(data.impact, (id, ref, trail) => {
      show('graph')
      explorer.inspect(id, ref, trail)
    })
    report.append(section('变更影响', data.impact.status), impact.root)
    nav.insertBefore(impactTab, nav.children[1]!)
  }
  nav.insertBefore(graphTab, nav.children[data.impact ? 2 : 1]!)
  if (data.local) {
    graph.append(
      note(
        '局部证据 · 已命中声明及其直接上下游。包和文件的聚合数量沿用全图统计，完整关系请打开同一快照的依赖图。全图共 ' +
          data.local.symbols +
          ' 个声明、' +
          data.local.edges +
          ' 条边。',
      ),
    )
  }
  app.append(nav, content)
  function show(mode: Report['mode']) {
    graphTab.setAttribute('aria-pressed', String(mode === 'graph'))
    impactTab.setAttribute('aria-pressed', String(mode === 'impact'))
    if (mode === 'graph' && !graph.contains(explorer.root)) graph.append(explorer.mount())
    content.replaceChildren(mode === 'graph' ? graph : report)
  }
  show(data.mode)
}

const payload = JSON.parse(document.getElementById('report')!.textContent) as Report
if (payload.impact && payload.impact.snapshotId !== payload.graph.snapshotId)
  throw new Error('Snapshot mismatch')
launch(payload)
