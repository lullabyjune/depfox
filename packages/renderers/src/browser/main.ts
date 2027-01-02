import { versions, type Report } from '../model.ts'
import { box, chip, el, fold, mono, title } from './dom.ts'
import { Explorer } from './explorer.ts'
import { queryInfo, summaryOnly } from './impact.ts'
import { Catalog } from './catalog.ts'
import { ImpactMap } from './map/index.ts'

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
  if (data.impact)
    details.append(box('property', '查询状态', mono(data.impact.status)), queryInfo(data.impact))
  const provenance = fold('快照 ' + id.slice(0, 10), details)
  const nav = el(
    'nav',
    'bar',
    brand,
    el('span', 'report-name', data.mode === 'impact' ? '影响分析' : '依赖图'),
    origin,
    provenance,
  )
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
  app.append(nav, content)
  if (data.mode === 'graph') {
    const explorer = new Explorer(data.graph, data.impact)
    content.append(box('workspace', section('依赖图', data.graph.status), explorer.mount()))
    return
  }
  const result = data.impact!
  const catalog = new Catalog(data.graph, result)
  if (data.propagation && (data.propagation.mounts.length || data.propagation.features.length)) {
    const map = new ImpactMap(data, catalog)
    content.append(map.ui.root)
    return
  }
  content.append(summaryOnly(result, catalog))
}

const payload = JSON.parse(document.getElementById('report')!.textContent) as Report
if (payload.impact && payload.impact.snapshotId !== payload.graph.snapshotId)
  throw new Error('Snapshot mismatch')
launch(payload)
