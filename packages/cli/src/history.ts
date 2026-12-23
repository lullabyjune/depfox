import type { Locator, Range } from '@depfox/provider-git'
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

// Replacing a module specifier keeps the consumers of the surviving slots.
// Star exports have no finite local list of old names to compare.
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
    // An ordinary replacement is already represented by the new-side range.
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
      // The old declaration is already matched. An unrelated public alias can have its name.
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

export function history(language: LanguageAdapter): Locator {
  return {
    accepts: (file) => language.accepts(file),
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
