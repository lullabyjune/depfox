import {
  SCHEMA_VERSION,
  changeSchema,
  type GraphReader,
  type Selector,
  type Changes,
  type Diagnostic,
} from '@depfox/core'
import { directEvidence, directUses, locate, origin, summary, symbolOf } from '@depfox/query'
import { propagate } from './propagate.ts'
import { Trace } from './trace.ts'
export type { Propagation } from './trace.ts'

/**
 * 联合遍历所有变更，为每次输入分别归因。issues 用于传入历史变更缺口。
 * @feat query.impact 查询改动影响
 */
export function impact(
  g: GraphReader,
  selectors: readonly Selector[],
  issues: readonly Diagnostic[] = [],
) {
  return analyze(g, selectors, issues)
}

function analyze(
  g: GraphReader,
  selectors: readonly Selector[],
  issues: readonly Diagnostic[],
  trace?: Trace,
) {
  const { selections, roots } = locate(g, selectors)
  if (trace) for (const s of selections) trace.origin(s.states)
  const { result, outcomes } = propagate(g, roots, undefined, trace)
  // 启用静态页面分析但没有挂载时仍需提示。纯 TS 工程无需假设存在 React 路由。
  for (const [root, outcome] of outcomes) {
    if (!result.targets.pages || outcome.paths.length || !directUses(g, root).length) continue
    const { file, line, end } = g.symbol(symbolOf(root))
    outcome.issues.push({
      file,
      line,
      end,
      code: 'unknown-page',
      message: 'Consumers found without a confirmed static mount',
    })
  }
  // pathIds 和 featurePathIds 仅在此批次有效。出口与实现即使共享声明编号，
  // 也可能拥有不同的合法路径。用状态的实际结果关联，不能按 SymbolId 反推。
  const pageIds = new Map(result.paths.map((p, id) => [p, id]))
  const featureIds = new Map(result.featurePaths.map((p, id) => [p, id]))
  const origins = selections.map((s) => {
    const details = s.states.map((state) => outcomes.get(state)!)
    const pages = [...new Set(details.flatMap((d) => d.paths.map((p) => p.mount.data.path)))].sort()
    const matches = details.flatMap((d) => d.featurePaths)
    const features = [...new Set(matches.map((p) => p.feature.data.key))].sort()
    const issues = [...new Set(details.flatMap((d) => d.issues))]
    return {
      ...origin(s, pages.length + features.length, issues),
      pages,
      features,
      pathIds: details.flatMap((d) => d.paths.map((p) => pageIds.get(p)!)),
      featurePathIds: matches.map((p) => featureIds.get(p)!),
    }
  })
  return { ...summary(g, origins, issues), ...result, direct: directEvidence(g, roots) }
}

function validateMetadata(g: GraphReader, changes: Changes) {
  for (const change of changes.metadata ?? []) {
    if (
      (!g.hasFile(change.file) && (change.only || change.after.length > 0)) ||
      (change.only && changes.selectors.some((s) => s.file === change.file))
    )
      throw new Error('Feature metadata mismatch')
    for (const label of change.after) {
      const matches = g.declarations(change.file).filter((s) => s.name === label.declaration)
      const found = matches.some((s) =>
        g
          .facts(s.id)
          .some(
            (f) =>
              f.kind === 'feature' &&
              f.contract === 'feature@1' &&
              f.data.key === label.key &&
              f.data.name === label.name &&
              f.line === label.line &&
              f.end === label.end,
          ),
      )
      if (!found) throw new Error('Feature declaration mismatch')
    }
  }
}

/**
 * 离线重放只接收目标快照和外部变更文件。两个构图任务即便提交相同，
 * 分析范围也可能不同，因此需要同时核对快照身份、版本和历史声明映射。
 * @feat query.impact 查询改动影响
 */
export function replay(g: GraphReader, input: unknown) {
  return replayChanges(g, input)
}

function replayChanges(g: GraphReader, input: unknown, trace?: Trace) {
  if (
    !input ||
    typeof input !== 'object' ||
    !('schemaVersion' in input) ||
    input.schemaVersion !== SCHEMA_VERSION
  )
    throw new Error(
      'Unsupported changes version. Rebuild the snapshot and regenerate changes using schema v' +
        SCHEMA_VERSION,
    )
  const changes = changeSchema.parse(input)
  const { source } = g.meta
  const matchesView = changes.worktree
    ? source.kind === 'workspace' &&
      changes.head === source.head &&
      changes.sourceId === source.contentId
    : source.kind === 'commit' && changes.head === g.meta.revision
  if (changes.snapshotId !== g.meta.snapshotId || !matchesView)
    throw new Error('Snapshot or revision mismatch')
  validateMetadata(g, changes)
  for (const entry of changes.history ?? []) {
    if (!entry.mapped) continue
    const symbol = g.symbol(entry.symbol)
    if (
      symbol.file !== entry.file ||
      symbol.name !== entry.name ||
      symbol.kind !== entry.kind ||
      !changes.selectors.some(
        (s) =>
          'name' in s && s.mode === 'declaration' && s.file === entry.file && s.name === entry.name,
      )
    )
      throw new Error('Historical declaration mismatch')
  }
  return { ...analyze(g, changes.selectors, changes.diagnostics, trace), changes }
}

/** HTML 专用入口。一次传播同时产出普通结果和可展开的证据，无需重读源码或再次遍历。 */
export function impactForReport(
  g: GraphReader,
  input: { selectors: readonly Selector[] } | { changes: unknown },
) {
  const trace = new Trace()
  const result =
    'changes' in input
      ? replayChanges(g, input.changes, trace)
      : analyze(g, input.selectors, [], trace)
  return { ...result, propagation: trace.data }
}
