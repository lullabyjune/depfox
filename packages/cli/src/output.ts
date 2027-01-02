import { existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Execution } from '@depfox/runtime'
import type { ReportTask } from './runtime.ts'
import type { ImpactResult, Projection } from './renderers.ts'

type Delivery = { format: string; path?: string | undefined }
function outputs({ flags, custom, id }: Execution, tty: boolean) {
  const format = flags.format ?? (tty && !custom ? 'text' : 'json')
  const items: Delivery[] = [{ format, path: flags.output }]
  for (const kind of ['text', 'json', 'graph'] as const) {
    const path = flags[(kind + '-out') as 'text-out' | 'json-out' | 'graph-out']
    if (path) items.push({ format: kind, path })
  }
  if (id === 'snapshot') items[0] = { format: 'snapshot', path: flags.output }
  const seen = new Set<string>()
  for (const { path } of items) {
    if (!path) continue
    const file = resolve(path)
    if (seen.has(file) || existsSync(file))
      throw new Error('Output already exists or repeated: ' + file)
    seen.add(file)
  }
  return items
}
function concise(result: Record<string, unknown>) {
  const lines = ['DepFox · ' + (typeof result.status === 'string' ? result.status : 'project')]
  for (const [key, value] of Object.entries(result)) {
    if (Array.isArray(value)) {
      lines.push(key + ' (' + value.length + ')')
      for (const row of value.slice(0, 12) as Record<string, unknown>[])
        lines.push('  ' + describe(row))
      if (value.length > 12) lines.push('  … ' + (value.length - 12) + ' more, use --format json')
      continue
    }
    if (key !== 'status') lines.push(key + ' ' + JSON.stringify(value))
  }
  return lines.join('\n')
}
function describe(row: Record<string, unknown>) {
  if (typeof row !== 'object') return String(row)
  const details = [row.file, row.line, row.local, row.ownerName, row.code, row.message].filter(
    (x) => x !== undefined,
  )
  return details.length
    ? details.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')
    : JSON.stringify(row)
}
function renderer({ result, id, graph, flags, propagation }: ReportTask) {
  let projection: Projection | undefined
  if (id === 'graph') projection = result as Projection
  const hit = result as ImpactResult
  return async (format: string) => {
    if (format === 'snapshot') return JSON.stringify(graph.snapshot)
    if (format === 'json') {
      const json = JSON.stringify(result)
      if (!json) throw new Error('Consumer did not return JSON data')
      return json
    }
    if (id !== 'graph' && id !== 'impact') return concise(result as Record<string, unknown>)
    const view = await import('./renderers.js')
    if (format === 'text' && id === 'impact') return view.renderImpactText(hit, flags.verbose)
    projection ??= (await import('./consumers/graph.js')).graph(graph)
    if (format === 'text') return view.renderGraphText(projection)
    if (id === 'graph') return view.renderGraphHtml(projection)
    const report = propagation ? { ...hit, propagation } : hit
    if (format === 'graph') return view.renderGraphHtml(projection, report)
    return view.renderImpactHtml(report, projection)
  }
}
/** Only projections and rendering are shared here. Every output describes one query. */
export async function deliver(task: ReportTask, tty: boolean) {
  const render = renderer(task)
  const items = outputs(task, tty)
  let stdout: string | undefined
  for (const { format, path } of items) {
    const data = await render(format)
    if (!path) {
      stdout = data
      continue
    }
    writeFileSync(path, data, { flag: 'wx' })
    if (format === 'snapshot')
      stdout = JSON.stringify({
        ...(task.result as object),
        out: path,
        metrics: { ...task.metrics, bytes: Buffer.byteLength(data) },
      })
  }
  return stdout
}
