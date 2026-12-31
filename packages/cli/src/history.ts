import type { Locator, Range } from '@depfox/provider-git'
import { featureChanges } from '@depfox/plugin-feature'
import type { LanguageAdapter } from '@depfox/language-javascript'
import type {
  CodeSymbol,
  GraphReader,
  Changes,
  LocalSummary,
  RangeEntries,
  Location,
} from '@depfox/core'

function contains(site: Location, line: number, end: number) {
  return site.line <= line && site.end >= end
}

// 只替换模块路径时，若前后每个绑定或具名出口一一对应，新侧已包含受影响的消费者。
// 星号转发在本文件里没有完整的旧名称列表，无法证明旧消费者都还看得见。
function sameSlots(graph: GraphReader, old: LocalSummary, range: Range, now: RangeEntries) {
  const before = old.requests.filter(
    (r) =>
      r.specifierRange &&
      r.specifierRange.line <= range.oldEnd &&
      r.specifierRange.end >= range.oldLine,
  )
  if (before.length !== 1 || now.sources.length !== 1) return false
  const prev = before[0]!
  const next = now.sources[0]!
  if (prev.kind !== next.kind || next.status !== 'resolved') return false
  if (!contains(prev, range.oldLine, range.oldEnd) || !contains(next, range.line, range.end))
    return false
  const request = old.requests.indexOf(prev)
  if (prev.kind === 'import') {
    const removed = old.imports.filter((b) => b.request === request)
    const added = now.imports.filter((b) => graph.request(b.request) === next)
    return (
      removed.length > 0 &&
      removed.length === added.length &&
      removed.every(
        (b) =>
          !b.namespace &&
          added.some(
            (a) =>
              a.source !== null &&
              !a.namespace &&
              a.space === b.space &&
              a.local === b.local &&
              a.imported === b.imported,
          ),
      )
    )
  }
  const removed = old.exports.filter((e) => e.request === request)
  const added = now.exports.filter(
    (e) => e.request !== undefined && graph.request(e.request) === next,
  )
  return (
    removed.length > 0 &&
    removed.length === added.length &&
    removed.every(
      (e) =>
        !e.star &&
        graph.link(next.file, e.name)?.status === 'linked' &&
        added.some(
          (a) => !a.star && a.space === e.space && a.name === e.name && a.imported === e.imported,
        ),
    )
  )
}

// 声明之外的顶层写入也能定位变更。前后必须是同一目标，且覆盖整个差异块，
// 否则块中可能还移除了另一个使用点，必须保留历史缺口。
function survivingSite(graph: GraphReader, old: LocalSummary, range: Range) {
  if (range.line > range.end || !graph.hasFile(old.file)) return false
  const now = graph.range(old.file, range.line, range.end)
  const writes = old.anchors.filter((a) => a.line <= range.oldEnd && a.end >= range.oldLine)
  if (!writes.length) return sameSlots(graph, old, range, now)
  if (writes.length !== 1 || now.anchors.length !== 1) return false
  const before = writes[0]!
  const after = now.anchors[0]!
  if (!contains(before, range.oldLine, range.oldEnd) || !contains(after, range.line, range.end))
    return false
  const prev = old.symbols[before.symbol]!
  const next = graph.symbol(after.symbol)
  return prev.name === next.name && prev.kind === next.kind && prev.space === next.space
}

/** 将被删除的行归给旧声明。仅有唯一存活的声明才能作为当前快照的查询起点。 */
function matchOwners(
  graph: GraphReader,
  changes: Changes,
  file: string,
  symbols: CodeSymbol[],
  range: Range,
) {
  const { oldLine: line, oldEnd: end } = range
  const owners = symbols.filter((row) => row.line <= end && row.end >= line)
  const current = graph.declarations(file)
  const missing: string[] = []
  for (const owner of owners) {
    const matches = current.filter(
      (row) => row.name === owner.name && row.kind === owner.kind && row.space === owner.space,
    )
    const same = matches.length === 1 ? matches[0] : undefined
    // 新侧行区间已覆盖普通替换。重复追加声明选择器会把一次编辑解释成两个起点。
    if (same && range.line <= range.end && same.line <= range.end && same.end >= range.line)
      continue
    const entry = {
      file,
      line,
      end,
      name: owner.name,
      kind: owner.kind,
      declaration: { line: owner.line, end: owner.end },
    }
    changes.history ??= []
    if (same && (line > owner.line || end < owner.end)) {
      changes.history.push({
        ...entry,
        mapped: true,
        reason: 'surviving-declaration',
        symbol: same.id,
      })
      // 同名公共出口可能指向别的声明。这里只能选择已核对过的本地声明。
      changes.selectors.push({ file, name: owner.name, mode: 'declaration' })
      continue
    }
    const absent = matches.length ? 'ambiguous-declaration' : 'missing-declaration'
    changes.history.push({ ...entry, mapped: false, reason: same ? 'removed-declaration' : absent })
    missing.push(owner.name)
  }
  if (missing.length || !owners.length)
    changes.diagnostics.push({
      file,
      line,
      end,
      code: 'missing-history',
      message: 'Old consumers unavailable: ' + (missing.join(', ') || 'unknown declaration'),
    })
}

/**
 * 在 Git 和语言适配器之间衔接旧侧定位。旧文件只解析一次，同一文件的差异块
 * 共用局部摘要。旧侧编号仅用于摘要内部查找，不能带到当前图里查询。
 */
export function history(language: LanguageAdapter): Locator {
  return {
    accepts: (file) => language.accepts(file),
    metadata(graph, file, before, after) {
      if (!graph.meta.plugins.includes('feature@1')) return
      return featureChanges(file, before, after)
    },
    previous(graph, changes, file, code, ranges) {
      const old = language.analyzeFile(file, code, () => {})
      if (old.failed) {
        for (const diagnostic of old.diagnostics)
          changes.diagnostics.push({ ...diagnostic, code: 'old-' + diagnostic.code })
        return
      }
      for (const range of ranges) {
        const declared = old.symbols.some((s) => s.line <= range.oldEnd && s.end >= range.oldLine)
        if (!declared && survivingSite(graph, old, range)) continue
        matchOwners(graph, changes, file, old.symbols, range)
      }
    },
  }
}
