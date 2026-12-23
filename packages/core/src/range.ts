import type {
  ExportId,
  Location,
  ReadAnchor,
  ReadBinding,
  ReadExportEntry,
  ReadFact,
  ReadReference,
  ReadRequest,
  ReadSnapshot,
  ReadSymbol,
} from './model.ts'

export type RangeEntries = Readonly<{
  symbols: readonly ReadSymbol[]
  anchors: readonly ReadAnchor[]
  requests: readonly ReadRequest[]
  sources: readonly ReadRequest[]
  relatedFacts: readonly ReadFact[]
  imports: readonly ReadBinding[]
  exports: readonly ReadExportEntry[]
  exportIds: readonly ExportId[]
  references: readonly ReadReference[]
  facts: readonly ReadFact[]
}>

// The prefix maximum handles overlapping declarations and multiline evidence.
// Looking up the first possible overlap never walks unrelated files or
// allocates one index item per covered line.
function fileRanges<T extends Location>(rows: readonly T[]) {
  const files = new Map<string, T[]>()
  for (const row of rows) {
    const group = files.get(row.file)
    if (group) {
      group.push(row)
      continue
    }
    files.set(row.file, [row])
  }
  const ends = new Map<string, number[]>()
  for (const [file, group] of files) {
    group.sort((a, b) => a.line - b.line)
    let end = 0
    ends.set(
      file,
      group.map((row) => {
        end = Math.max(end, row.end)
        return end
      }),
    )
  }
  return (file: string, line: number, end: number): readonly T[] => {
    const group = files.get(file)
    if (!group) return Object.freeze([])
    const prefix = ends.get(file)!
    let low = 0,
      high = prefix.length
    while (low < high) {
      const mid = Math.floor((low + high) / 2)
      if (prefix[mid]! >= line) {
        high = mid
        continue
      }
      low = mid + 1
    }
    const result: T[] = []
    for (let i = low; i < group.length; i++) {
      const item = group[i]!
      if (item.line > end) break
      if (item.end >= line) result.push(item)
    }
    return Object.freeze(result)
  }
}

function groupItem<T>(map: Map<ReadRequest, T[]>, request: ReadRequest, item: T) {
  const list = map.get(request) ?? []
  list.push(item)
  map.set(request, list)
}

export function rangeIndex(s: ReadSnapshot) {
  const symbols = fileRanges(s.symbols)
  const anchors = fileRanges(s.anchors)
  const requests = fileRanges(s.requests)
  const importsByRequest = new Map<ReadRequest, ReadBinding[]>()
  const exportsByRequest = new Map<ReadRequest, ReadExportEntry[]>()
  for (const b of s.imports) groupItem(importsByRequest, s.requests[b.request]!, b)
  for (const e of s.exports)
    if (e.request !== undefined) groupItem(exportsByRequest, s.requests[e.request]!, e)
  const sources = fileRanges(
    s.requests.flatMap((request) =>
      request.specifierRange ? [{ file: request.file, ...request.specifierRange, request }] : [],
    ),
  )
  const related = fileRanges(
    s.facts.flatMap((fact) =>
      (fact.related ?? []).map((id) => ({
        ...s.references[id]!,
        fact,
      })),
    ),
  )
  const bindings = fileRanges(s.imports)
  const entries = fileRanges(s.exports)
  const ids = new Map(s.exports.map((entry, i) => [entry, i as ExportId]))
  const references = fileRanges(s.references)
  const facts = fileRanges(s.facts)
  return (file: string, line: number, end = line): RangeEntries => {
    if (!Number.isSafeInteger(line) || !Number.isSafeInteger(end) || line < 1 || end < line)
      throw new RangeError('Invalid line range')
    const changed = sources(file, line, end).map((row) => row.request)
    const exports = Object.freeze([
      ...new Set([
        ...entries(file, line, end),
        ...changed.flatMap((r) => exportsByRequest.get(r) ?? []),
      ]),
    ])
    const imports = Object.freeze([
      ...new Set([
        ...bindings(file, line, end),
        ...changed.flatMap((r) => importsByRequest.get(r) ?? []),
      ]),
    ])
    return Object.freeze({
      symbols: symbols(file, line, end),
      anchors: anchors(file, line, end),
      requests: requests(file, line, end),
      sources: Object.freeze(changed),
      relatedFacts: Object.freeze(related(file, line, end).map((row) => row.fact)),
      imports,
      exports,
      exportIds: Object.freeze(exports.map((row) => ids.get(row)!)),
      references: references(file, line, end),
      facts: facts(file, line, end),
    })
  }
}
