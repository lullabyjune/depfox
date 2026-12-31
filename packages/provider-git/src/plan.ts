import type { SourceView } from '@depfox/core'
import { resolve } from 'node:path'
import { commit, compare, discoverGitRoot, type Comparison } from './repository.ts'
import { CommitView } from './tree.ts'
import { WorkspaceView } from './workspace.ts'

export type SourceOptions = {
  root: string
  scope?: readonly string[] | undefined
  ref?: string | undefined
  git?:
    | {
        base?: string | undefined
        head?: string | undefined
        worktree?: boolean | undefined
      }
    | undefined
}
export interface SourcePlan {
  readonly root: string
  readonly scope: readonly string[]
  readonly view: SourceView
  readonly config: string | undefined
  readonly comparison: Comparison | undefined
}

/** Pin both endpoints before looking at project configuration. A bare comparison
 * uses the current checkout's HEAD, never the default branch or the first parent. */
export function planSource(options: SourceOptions): SourcePlan {
  const root = resolve(options.root)
  const { git, ref } = options
  if (git && ref !== undefined) throw new Error('Cannot combine --ref and Git comparison')
  if (git?.head && !git.base) throw new Error('--head requires --base')
  if (git?.head && git.worktree) throw new Error('--head conflicts with --worktree')
  const repo = discoverGitRoot(root)
  if (!repo && (git || ref !== undefined))
    throw new Error('A Git repository is required for this query: ' + root)
  const revision = ref ?? (git?.base && !git.worktree ? (git.head ?? 'HEAD') : undefined)
  const view =
    revision !== undefined
      ? new CommitView(root, commit(root, revision))
      : new WorkspaceView(root, !!repo)
  const head = view.identity.head
  if (git && !head) throw new Error('Cannot compare changes without a Git HEAD commit')
  const comparison = git && head ? compare(root, head, git.base) : undefined
  const file = 'depfox.config.json'
  const entry = view.entries('.').find((e) => e.name === file)
  if (entry && entry.kind !== 'file') throw new Error('Expected a regular file: ' + file)
  const config = entry ? view.read(file) : undefined
  return Object.freeze({
    root,
    view,
    scope: Object.freeze([...(options.scope ?? ['.'])]),
    comparison,
    config,
  })
}
