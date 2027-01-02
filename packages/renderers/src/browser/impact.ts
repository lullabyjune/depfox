import type { ReadDiagnostic } from '@depfox/core'
import {
  factOf,
  inputFiles,
  location,
  selector,
  targetOf,
  type ImpactResult,
  type Trail,
} from '../model.ts'
import { box, chip, el, fold, mono, note, pages, path, title, warning } from './dom.ts'
import type { Catalog } from './catalog.ts'
import { impactReference } from './inspector.ts'

// 代表路径只说明对应起点到挂载的一个例子。画布的分支和循环来自实际传播记录。
export function pathExample(trail: Trail, catalog: Catalog) {
  const steps = box('trail-steps')
  for (const { symbol, via } of trail.path) {
    if (via) steps.append(fold(via.local + ' · ' + location(via), impactReference(catalog, via.id)))
    steps.append(box('trail-step', el('strong', '', symbol.name), path(location(symbol))))
  }
  return steps
}

export function queryInfo(r: ImpactResult) {
  const inputs = inputFiles(r)
  const files = box('source-files', fold(inputs.length + ' 个输入文件', pages(inputs, path)))
  if (r.files.length) files.append(fold(r.files.length + ' 个涉及文件', pages(r.files, path)))
  const history = r.changes?.history
  if (history?.length)
    files.append(
      fold(
        '旧侧位置',
        pages(history, (h) => box('record', mono(h.name), path(location(h)), note(h.reason))),
      ),
    )
  return files
}

// 仅无法附着于某条传播边的诊断需要提示。缺失终点的起点也不能因筛选消失。
function collectIssues(r: ImpactResult) {
  const issues = new Map<string, { item: ReadDiagnostic; sources: Set<string> }>()
  function add(rows: readonly ReadDiagnostic[], source: string) {
    for (const item of rows) {
      if (item.code === 'member-widened' && (r.paths.length || r.featurePaths.length)) continue
      const key = JSON.stringify(item)
      const issue = issues.get(key) ?? { item, sources: new Set<string>() }
      if (source || !issue.sources.size) issue.sources.add(source || '本次查询')
      issues.set(key, issue)
    }
  }
  add(r.graphDiagnostics, '构图')
  for (const origin of r.origins) add(origin.diagnostics, selector(origin.input))
  add(r.changes?.diagnostics ?? [], '变更来源')
  add(r.diagnostics, '')
  return issues
}

function noticeLabel(issues: number, missing: number, changes: number) {
  if (issues) return '分析提示 · ' + issues
  if (missing) return '未到达功能或页面 · ' + missing
  return '标注变化 · ' + changes
}

export function exceptions(r: ImpactResult) {
  const missing = r.origins.filter((o) => !o.pathIds.length && !o.featurePathIds.length)
  const changes = r.changes?.metadata ?? []
  const issues = collectIssues(r)
  const label = noticeLabel(issues.size, missing.length, changes.length)
  const body = box('exception-list')
  if (missing.length)
    body.append(
      title('未到达功能或页面'),
      pages(missing, (o) =>
        box(
          'record',
          chip(o.status, o.status),
          mono(selector(o.input)),
          note(o.status === 'out-of-scope' ? '起点不在分析范围内' : '未发现已确认的业务终点'),
        ),
      ),
    )
  if (changes.length)
    body.append(
      title('标注变化'),
      pages(changes, (m) => {
        const section = box(
          'record',
          path(m.file),
          note(m.only ? '仅功能标注变化' : '功能标注与源码混合变化'),
        )
        for (const [action, rows] of [
          ['移除', m.before],
          ['新增', m.after],
        ] as const)
          for (const t of rows)
            section.append(
              box(
                'change',
                chip(action),
                mono(t.key + ' · ' + t.name),
                path(t.declaration + ' · L' + t.line),
              ),
            )
        return section
      }),
    )
  if (issues.size)
    body.append(
      title('诊断'),
      pages([...issues.values()], ({ item, sources }) =>
        box('issue', note([...sources].join('、')), warning(item)),
      ),
    )
  return { label, body, count: issues.size + missing.length + changes.length }
}

// 没有业务终点或 SDK 只提供了旧式代表路径时，不从全图关系推测一张影响图。
export function summaryOnly(r: ImpactResult, catalog: Catalog) {
  const rows = [...r.paths, ...r.featurePaths]
  const result = box('workspace summary-only', chip(r.status, r.status))
  if (rows.length) {
    result.append(
      title('代表路径'),
      pages(rows, (t) => fold(targetOf(t) + ' · ' + location(factOf(t)), pathExample(t, catalog))),
    )
  }
  if (!rows.length) {
    let message = '没有命中已确认的功能或页面'
    if (!r.targets.features && !r.targets.pages) message = '当前快照未启用功能或页面分析'
    if (r.status === 'incomplete') message = '现有证据不足以确认受影响的功能或页面'
    if (r.status === 'out-of-scope') message = '起点不在分析范围内'
    if (r.changes?.metadata?.length && !r.origins.length)
      message = '仅有标注变化，未发现运行逻辑变更'
    result.append(title(message))
  }
  result.append(exceptions(r).body)
  return result
}
