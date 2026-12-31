import { createHash } from 'node:crypto'
import type { GraphReader } from '@depfox/core'
import { git } from './repository.ts'
import type { CommitView } from './tree.ts'
import type { WorkspaceView } from './workspace.ts'

export type Delta = { file: string; before: boolean; after: boolean; renamed?: string }

/** Git's commit-to-commit rename detector retains the old path of edited moves.
 * Neither name is interpreted as a pattern. No working copy diff driver is run. */
export function committed(root: string, base: string, head: string) {
  const fields = git(
    root,
    'diff',
    '--name-status',
    '-z',
    '--find-renames',
    '--relative',
    '--no-ext-diff',
    '--no-textconv',
    '--ignore-submodules=none',
    base,
    head,
    '--',
    '.',
  ).split('\0')
  const items: Delta[] = []
  for (let i = 0; i < fields.length - 1;) {
    const kind = fields[i++]!
    const file = fields[i++]!
    const item: Delta = { file, before: kind !== 'A', after: kind !== 'D' }
    if (kind.startsWith('R')) item.renamed = fields[i++]!
    items.push(item)
  }
  return items
}

function blob(code: string, width: number) {
  return createHash(width === 64 ? 'sha256' : 'sha1')
    .update('blob ' + Buffer.byteLength(code) + '\0')
    .update(code)
    .digest('hex')
}
function unchanged(id: string, code: string) {
  if (blob(code, id.length) === id) return true
  return code.includes('\r\n') && blob(code.replaceAll('\r\n', '\n'), id.length) === id
}

// Match exact moves only when the content determines a unique pair. Otherwise
// retain deletion and addition evidence rather than choosing among copies.
function moves(deltas: Delta[], ids: Map<string, string>) {
  const groups = new Map<string, Delta[]>()
  for (const item of deltas) {
    const id = ids.get(item.file)
    if (!id || item.before === item.after) continue
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(item)
  }
  const matched = new Set<Delta>()
  for (const group of groups.values()) {
    if (group.length !== 2) continue
    const from = group.find((x) => x.before)
    const to = group.find((x) => x.after)
    if (!from || !to) continue
    from.renamed = to.file
    from.after = true
    matched.add(to)
  }
  return deltas.filter((item) => !matched.has(item))
}

function omitted(path: string) {
  return /(^|\/)(?:\.claude\/worktrees|node_modules|\.depfox|dist|\.realworld|build|coverage)(?:\/|$)/.test(
    path,
  )
}

/** The index is not an endpoint. Compare each analyzed file with the ancestor's
 * object ID using the bytes we parsed, even after a staged edit was reverted.
 * For excluded paths Git only supplies names for reporting analysis gaps. */
export function working(root: string, base: CommitView, current: WorkspaceView, g: GraphReader) {
  const outside = new Set(
    git(
      root,
      'diff-index',
      '--relative',
      '--name-only',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      '--ignore-submodules=all',
      '-z',
      base.identity.head,
      '--',
      '.',
    ).split('\0'),
  )
  const now = current.files()
  const names = Array.from(new Set([...base.objects.keys(), ...now])).sort()
  const width = base.identity.head.length
  const deltas: Delta[] = []
  const ids = new Map<string, string>()
  for (const file of names) {
    if (omitted(file)) continue
    const old = base.objects.get(file)
    const after = now.has(file)
    if (after && g.hasFile(file)) {
      const code = current.read(file)
      if (old && unchanged(old.id, code)) continue
      if (!old) ids.set(file, blob(code.replaceAll('\r\n', '\n'), width))
    }
    if (after && !g.hasFile(file) && old && !outside.has(file)) continue
    if (old && !after) ids.set(file, old.id)
    deltas.push({ file, before: !!old, after })
  }
  return moves(deltas, ids)
}
