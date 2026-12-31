import { diffArrays } from 'diff'

/** Legacy Git patch reader. An absent count means one, while zero denotes an
 * empty interval. A pure deletion must never select its surviving neighbour. */
export function hunks(diff: string) {
  const ranges = []
  for (const match of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    const [oldLine, count, line, size] = [
      Number(match[1]),
      Number(match[2] ?? 1),
      Number(match[3]),
      Number(match[4] ?? 1),
    ]
    ranges.push({ oldLine, oldEnd: oldLine + count - 1, line, end: line + size - 1 })
  }
  return ranges
}
export type Range = ReturnType<typeof hunks>[number]

/** Babel counts CR, LF, CRLF, U+2028 and U+2029. Use precisely those coordinates
 * on the two captured inputs. A terminal newline does not introduce a new owner. */
function lines(code: string) {
  if (!code) return []
  const parts = code.split(/\r\n|[\n\r\u2028\u2029]/)
  if (parts.at(-1) === '') parts.pop()
  return parts
}

// Compare the code independently of annotations, then map the surviving
// intervals back to Babel coordinates. Deleted lines have an empty new span.
function project(source: string, replacements: ReadonlyMap<number, string>) {
  const content: string[] = []
  const positions: number[] = []
  const input = lines(source)
  for (const [i, text] of input.entries()) {
    const replacement = replacements.get(i + 1)
    if (replacement !== undefined && !replacement.trim()) continue
    content.push(replacement ?? text)
    positions.push(i + 1)
  }
  const lineAt = (index: number) => positions[index - 1] ?? input.length + 1
  const endAt = (start: number, end: number) => (end < start ? lineAt(start) - 1 : lineAt(end))
  return { content, lineAt, endAt }
}

export function compareLines(
  before: string,
  after: string,
  projection?: {
    before: ReadonlyMap<number, string>
    after: ReadonlyMap<number, string>
  },
) {
  if (!projection) return compare(lines(before), lines(after))
  const old = project(before, projection.before)
  const current = project(after, projection.after)
  return compare(old.content, current.content)?.map(({ oldLine, oldEnd, line, end }) => ({
    oldLine: old.lineAt(oldLine),
    oldEnd: old.endAt(oldLine, oldEnd),
    line: current.lineAt(line),
    end: current.endAt(line, end),
  }))
}

function compare(old: string[], current: string[]) {
  // A very large replacement must not spend unbounded work or be reported as zero.
  if (!old.length || !current.length)
    return [{ oldLine: 1, oldEnd: old.length, line: 1, end: current.length }]
  const edits = diffArrays(old, current, { maxEditLength: 4096 })
  if (!edits) return undefined
  const ranges: Range[] = []
  let oldLine = 1
  let line = 1
  let block: Range | undefined
  for (const edit of edits) {
    if (!edit.added && !edit.removed) {
      block = undefined
      oldLine += edit.count
      line += edit.count
      continue
    }
    if (!block) {
      block = { oldLine, oldEnd: oldLine - 1, line, end: line - 1 }
      ranges.push(block)
    }
    if (edit.added) line += edit.count
    if (edit.removed) oldLine += edit.count
    block.end = line - 1
    block.oldEnd = oldLine - 1
  }
  return ranges
}
