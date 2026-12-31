import {
  factOf,
  inputFiles,
  location,
  selector,
  targetOf,
  versions,
  type ImpactResult,
  type Projection,
  type Trail,
} from './model.ts'
import type { ReadDiagnostic } from '@depfox/core'

// 文件名和注释来自待分析项目。控制字符只能按文本展示，不能改变终端颜色或光标位置。
function plain(lines: string[]) {
  return lines
    .map((s) => s.replace(/\p{Cc}/gu, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')))
    .join('\n')
}

function section<T>(
  title: string,
  items: readonly T[],
  render: (item: T, i: number) => string,
  verbose: boolean,
) {
  if (!items.length) return []
  const visible = verbose ? items : items.slice(0, 12)
  const lines = ['', title + ' (' + items.length + ')', ...visible.map(render)]
  if (visible.length < items.length)
    lines.push('  … ' + (items.length - visible.length) + ' more · see --verbose or --format json')
  return lines
}

function issue(d: ReadDiagnostic) {
  return '  ' + d.code + ' · ' + location(d) + ' · ' + d.message
}

function trail(row: Trail) {
  const chain = row.path
    .map(({ symbol, via }) => symbol.name + ' (' + location(via ?? symbol) + ')')
    .join(' → ')
  return '  ' + targetOf(row) + ' · ' + location(factOf(row)) + '    ' + chain
}

function attributed(r: ImpactResult, kind: 'pathIds' | 'featurePathIds') {
  const rows = kind === 'pathIds' ? r.paths : r.featurePaths
  // Preserve separate attribution even when an export and a declaration
  // have the same root symbol and reach different downstream consumers.
  return r.origins.flatMap((o, i) => o[kind].map((id) => ({ origin: i + 1, path: rows[id]! })))
}
function line(row: { origin: number; path: Trail }) {
  return '  #' + row.origin + trail(row.path)
}

/** 终端仅摘要显示长列表。HTML 与 JSON 不依赖摘要字符串恢复结果。 */
export function renderImpactText(r: ImpactResult, verbose = false) {
  const origins = r.origins.map((o, i) => {
    const hits = [...o.features, ...o.pages].join(', ')
    const gaps = o.diagnostics.map((d) => d.code).join(', ')
    return ['  ' + (i + 1) + '. ' + selector(o.input), o.status, hits, gaps]
      .filter(Boolean)
      .join(' · ')
  })
  return plain([
    'DepFox · Impact · ' + r.status,
    ...versions(r).map(({ name, value }) => name.padEnd(14) + value),
    inputFiles(r).length + ' input files · ' + r.symbols.length + ' affected symbols',
    r.origins.length +
      ' origins · ' +
      r.features.length +
      ' features · ' +
      r.pages.length +
      ' pages · ' +
      r.files.length +
      ' files · ' +
      r.diagnostics.length +
      ' diagnostics',
    ...section('Origins', origins, (s) => s, verbose),
    ...section('Features · representative paths', attributed(r, 'featurePathIds'), line, verbose),
    ...section('Pages · representative paths', attributed(r, 'pathIds'), line, verbose),
    ...section(
      'Feature metadata',
      r.changes?.metadata ?? [],
      (m) => {
        const label = (labels: typeof m.before) =>
          labels
            .map((t) => t.key + ' ' + t.name + ' (' + t.declaration + ' @ ' + t.line + ')')
            .join(', ') || '—'
        return (
          m.file +
          ' · ' +
          (m.only ? 'metadata only' : 'mixed') +
          ' · ' +
          label(m.before) +
          ' → ' +
          label(m.after)
        )
      },
      verbose,
    ),
    ...section('Diagnostics', r.diagnostics, issue, verbose),
  ])
}

export function renderGraphText(r: Projection, verbose = false) {
  const ids = new Set(r.focus.ids)
  return plain([
    'DepFox · Graph · ' + r.status,
    ...versions(r).map(({ name, value }) => name.padEnd(14) + value),
    r.packages.length +
      ' packages · ' +
      r.files.length +
      ' files · ' +
      r.symbols.length +
      ' symbols · ' +
      r.edges.length +
      ' edges',
    ...section(
      'Packages',
      r.packages,
      (p) => '  ' + (p.name ?? p.root) + ' · ' + p.files + ' files · ' + p.symbols + ' symbols',
      verbose,
    ),
    ...section(
      'Focus',
      r.symbols.filter((s) => ids.has(s.id)),
      (s) => '  ' + s.name + ' · ' + location(s),
      verbose,
    ),
    ...section('Diagnostics', r.diagnostics, issue, verbose),
  ])
}
