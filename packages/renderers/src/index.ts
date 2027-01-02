import { createHash } from 'node:crypto'
import { reportAssets } from '../inline.mjs'
import { localEvidence } from './local.ts'
import type { ImpactResult, Projection, Report } from './model.ts'

export { renderGraphText, renderImpactText } from './text.ts'
export type { ImpactResult, Projection } from './model.ts'

function verify(impact: ImpactResult, graph: Projection) {
  if (impact.snapshotId !== graph.snapshotId)
    throw new Error('Snapshot mismatch between Impact and Graph')
}

// 只有发行包内固定的脚本可执行。保持 JSON 作为独立数据，不让文件名或
// 注释中的 </script> 提前关闭标签。浏览器只用 textContent/DOM 创建数据节点。
function html(data: Report) {
  if (data.impact?.propagation) {
    const { propagation, ...impact } = data.impact
    data = { ...data, impact, propagation }
  }
  const { js, css } = reportAssets()
  const stamp = createHash('sha256').update(js).digest('base64')
  const safe = JSON.stringify(data).replaceAll('<', '\\u003c')
  const title = data.mode === 'impact' ? '影响报告' : '依赖图'
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'sha256-${stamp}'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DepFox · ${title}</title><style>${css}</style></head>
<body><main id="app"></main><noscript>离线报告需要启用 JavaScript。</noscript>
<script type="application/json" id="report">${safe}</script><script>${js}</script>
</body></html>`
}

/** @feat output.impact 影响报告
 * 报告只渲染本次分析结果，并从同一张图取回局部证据。
 */
export function renderImpactHtml(impact: ImpactResult, projection: Projection) {
  verify(impact, projection)
  const { symbols, edges, files } = projection
  const local = { symbols: symbols.length, edges: edges.length, files: files.length }
  return html({ mode: 'impact', impact, local, graph: localEvidence(impact, projection) })
}

export function renderGraphHtml(graph: Projection, impact?: ImpactResult) {
  if (!impact) return html({ mode: 'graph', graph })
  verify(impact, graph)
  return html({ mode: 'graph', graph, impact })
}
