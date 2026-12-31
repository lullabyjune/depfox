import {
  SCHEMA_VERSION,
  type GraphReader,
  type Changes,
  type Provider,
  type SourceView,
  type MetadataChange,
} from '@depfox/core'
import type { SourcePlan } from './plan.ts'
import type { Comparison } from './repository.ts'
import { CommitView } from './tree.ts'
import { WorkspaceView } from './workspace.ts'
import { working, committed, type Delta } from './delta.ts'
import { compareLines, type Range } from './ranges.ts'

/** The Git provider never infers a JavaScript declaration from a line of text. */
export interface Locator {
  accepts(file: string): boolean
  previous(graph: GraphReader, changes: Changes, file: string, code: string, ranges: Range[]): void
  metadata?(
    graph: GraphReader,
    file: string,
    before: string,
    after: string,
  ):
    | {
        change: MetadataChange
        before: ReadonlyMap<number, string>
        after: ReadonlyMap<number, string>
      }
    | undefined
}

function issue(changes: Changes, file: string, code: string, message: string) {
  changes.diagnostics.push({ file, line: 1, end: 1, code, message })
}

function selected(g: GraphReader, path: string) {
  const contains = (dir: string) => dir === '.' || path === dir || path.startsWith(dir + '/')
  return g.meta.roots.some(contains) && !g.meta.excluded.some(contains)
}

/** Keep unsupported and omitted changes in results, without reading their contents. */
function eligible(g: GraphReader, changes: Changes, locator: Locator, delta: Delta) {
  const { file, renamed, after } = delta
  const target = renamed ?? file
  if (renamed)
    issue(changes, file, 'renamed', 'Old consumers unavailable after rename to ' + renamed)
  if (!locator.accepts(target)) {
    issue(changes, target, 'unsupported-file', 'Outside JS/TS analysis')
    return false
  }
  if (!selected(g, file) || !selected(g, target) || (after && !g.hasFile(target))) {
    issue(changes, target, 'outside-snapshot', 'Change outside the analyzed source scope')
    return false
  }
  return true
}

function attribute(
  g: GraphReader,
  changes: Changes,
  locator: Locator,
  file: string,
  before: string,
  after: string,
) {
  const metadata = locator.metadata?.(g, file, before, after)
  if (metadata) {
    changes.metadata ??= []
    changes.metadata.push(metadata.change)
    if (metadata.change.only) return
  }
  const ranges = compareLines(before, after, metadata)
  if (!ranges) {
    issue(changes, file, 'unknown-diff', 'Textual diff exceeded the edit budget')
    return
  }
  for (const { line, end } of ranges) if (line <= end) changes.selectors.push({ file, line, end })
  const old = ranges.filter((r) => r.oldLine <= r.oldEnd)
  if (old.length) locator.previous(g, changes, file, before, old)
}

function checkView(g: GraphReader, view: SourceView, head: string) {
  const meta = g.meta.source
  if (
    meta.head !== head ||
    view.identity.head !== head ||
    meta.kind !== view.identity.kind ||
    meta.prefix !== view.identity.prefix
  )
    throw new Error('Snapshot revision mismatch. Use the same source view and commit.')
}

export function provideChanges(
  root: string,
  view: SourceView,
  g: GraphReader,
  locator: Locator,
  input: Comparison,
): Changes {
  checkView(g, view, input.head)
  const before = new CommitView(root, input.mergeBase)
  const workspace = view instanceof WorkspaceView
  const changes: Changes = {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: g.meta.snapshotId,
    ...input,
    worktree: workspace,
    selectors: [],
    diagnostics: [],
  }
  if (workspace) changes.sourceId = g.meta.source.contentId
  const files = workspace
    ? working(root, before, view, g)
    : committed(root, input.mergeBase, input.head)
  const deltas = files.filter((delta) => eligible(g, changes, locator, delta))
  before.prefetch(deltas.filter((d) => d.before).map((d) => d.file))
  view.prefetch?.(deltas.filter((d) => d.after).map((d) => d.renamed ?? d.file))
  for (const delta of deltas) {
    const { file, renamed } = delta
    const old = delta.before ? before.read(file) : ''
    const target = renamed ?? file
    const next = delta.after ? view.read(target) : ''
    if (old === next) continue
    attribute(g, changes, locator, target, old, next)
  }
  view.verify?.()
  return changes
}

/** @feat git.changes 归一化变更 */
export function viewProvider(plan: SourcePlan, locator: Locator): Provider<undefined> {
  const { root, view, comparison } = plan
  if (!comparison) throw new Error('Missing Git comparison in source plan')
  return {
    provide(graph) {
      return provideChanges(root, view, graph, locator, comparison)
    },
  }
}
