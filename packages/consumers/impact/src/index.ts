import {
  SCHEMA_VERSION,
  changeSchema,
  type GraphReader,
  type Selector,
  type Diagnostic,
} from '@depfox/core'
import { directEvidence, directUses, locate, origin, summary, symbolOf } from '@depfox/query'
import { propagate } from './propagate.ts'

/** 联合遍历所有变更，但为每次输入分别给出页面和诊断。issues 用于传入历史变更缺口。 */
export function impact(
  g: GraphReader,
  selectors: readonly Selector[],
  issues: readonly Diagnostic[] = [],
) {
  const { selections, roots } = locate(g, selectors)
  const { result, outcomes } = propagate(g, roots)
  // 已知有人使用却无法确认任何页面，不能向调用者承诺“没有影响”。
  for (const [root, outcome] of outcomes) {
    if (outcome.paths.length || !directUses(g, root).length) continue
    const { file, line, end } = g.symbol(symbolOf(root))
    outcome.issues.push({
      file,
      line,
      end,
      code: 'unknown-page',
      message: 'Consumers found without a confirmed static mount',
    })
  }
  // 同一行可能命中多个声明，同一声明也可能被选择多次。按输入顺序合并各自的证据。
  const origins = selections.map((s) => {
    const details = s.states.map((state) => outcomes.get(state)!)
    const pages = [...new Set(details.flatMap((d) => d.paths.map((p) => p.mount.data.path)))].sort()
    return {
      ...origin(s, pages.length, [...new Set(details.flatMap((d) => d.issues))]),
      pages,
    }
  })
  return { ...summary(g, origins, issues), ...result, direct: directEvidence(g, roots) }
}

/**
 * 离线重放只接收目标快照和外部变更文件。两个构图任务即便提交相同，
 * 分析范围也可能不同，因此需要同时核对快照身份、版本和历史声明映射。
 */
export function replay(g: GraphReader, input: unknown) {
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
  if (changes.snapshotId !== g.meta.snapshotId || changes.head !== g.meta.revision)
    throw new Error('Snapshot or revision mismatch')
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
  return { ...impact(g, changes.selectors, changes.diagnostics), changes }
}
