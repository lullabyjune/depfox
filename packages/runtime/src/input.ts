import { posix } from 'node:path'
import { selection, type Values } from './args.ts'
import type { BuiltinInput } from './index.ts'
export function inputFor(
  id: string,
  input: Values,
  normalize: (p: string) => string,
  offline: boolean,
): BuiltinInput {
  const { base, head, worktree, file, page, symbol, depth } = input as {
    base?: string
    head?: string
    worktree?: boolean
    file?: string
    page?: string
    symbol?: string
    depth?: number
  }
  const git = base !== undefined || head !== undefined || worktree !== undefined
  const selected = ['file', 'symbol', 'declaration', 'line', 'export'].some(
    (k) => input[k] !== undefined,
  )
  if (head && !base) throw new Error('--head requires --base')
  if (head && worktree) throw new Error('--head conflicts with --worktree')
  if (git && selected) throw new Error('Choose Git changes or a selector')
  if (page && selected) throw new Error('Choose a page or a selector')
  if (page) return { page }
  if (id === 'graph') {
    const graph: NonNullable<BuiltinInput['graph']> = {}
    if (file) graph.file = normalize(file)
    if (symbol && !file) throw new Error('--symbol requires --file')
    if (symbol) graph.name = symbol
    if (depth !== undefined) {
      if (!Number.isSafeInteger(depth) || depth < 1) throw new Error('Invalid --depth')
      graph.depth = depth
    }
    return { graph }
  }
  if (id === 'impact' && !selected) {
    if (offline) throw new Error('--snapshot requires a selector and cannot use Git')
    return { comparison: { base, head, worktree: !!worktree } }
  }
  if (!file) throw new Error('Missing --file selector')
  return { selector: selection(input, normalize(file), id === 'impact') }
}
export function offlinePath(file: string) {
  const path = posix.normalize(file.replaceAll('\\', '/'))
  if (path === '..' || path.startsWith('../') || /^(\/|[A-Za-z]:)/.test(path))
    throw new Error('Path outside snapshot: ' + file)
  return path
}
