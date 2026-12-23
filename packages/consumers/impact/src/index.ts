import { changeSchema, type GraphReader, type Selector, type Diagnostic } from '@depfox/core'
import { directEvidence, directUses, locate, origin, summary, symbolOf } from '@depfox/query'
import { propagate } from './propagate.ts'

export function impact(
  g: GraphReader,
  selectors: readonly Selector[],
  issues: readonly Diagnostic[] = [],
) {
  const { selections, roots } = locate(g, selectors)
  const { result, outcomes } = propagate(g, roots)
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
  const origins = selections.map((s) => {
    const details = s.states.map((state) => outcomes.get(state)!)
    const pages = [...new Set(details.flatMap((d) => d.paths.map((p) => p.mount.data.path)))].sort()
    return {
      ...origin(
        s,
        pages.length,
        details.flatMap((d) => d.issues),
      ),
      pages,
    }
  })
  return { ...summary(g, origins, issues), ...result, direct: directEvidence(g, roots) }
}

export function replay(g: GraphReader, input: unknown) {
  if (
    !input ||
    typeof input !== 'object' ||
    !('schemaVersion' in input) ||
    input.schemaVersion !== 3
  )
    throw new Error(
      'Unsupported changes version. Rebuild the snapshot and regenerate changes using schema v3',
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
