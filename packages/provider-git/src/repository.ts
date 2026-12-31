import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

// Read operations cannot consult hooks, fetch missing objects or rewrite the index.
// Treat every path as literal, including brackets and leading pathspec magic.
// Keep the public declaration independent of Node's ambient NonSharedBuffer type.
export function runGit(root: string, args: string[], input?: string): Uint8Array {
  return execFileSync(
    'git',
    [
      '--no-optional-locks',
      '--literal-pathspecs',
      '--no-replace-objects',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'core.untrackedCache=false',
      ...args,
    ],
    {
      cwd: root,
      env: { ...process.env, LC_ALL: 'C', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
      input,
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 128 * 1024 * 1024,
    },
  )
}
export function git(root: string, ...args: string[]) {
  const bytes = runGit(root, args)
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8')
}
export function discoverGitRoot(cwd: string) {
  try {
    return resolve(git(cwd, 'rev-parse', '--show-toplevel').replace(/\r?\n$/, ''))
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('not a git repository') ||
        ('code' in error && error.code === 'ENOENT'))
    )
      return undefined
    throw error
  }
}
export function prefix(root: string) {
  return git(root, 'rev-parse', '--show-prefix').replace(/\/?\r?\n$/, '') || '.'
}
export function commit(root: string, ref: string) {
  const id = git(root, 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim()
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id)) throw new Error('Invalid Git revision: ' + ref)
  return id
}
export function workspaceHead(root: string) {
  // A repository before its first commit can still be analyzed as a source tree.
  const heads = git(root, 'rev-parse', '--revs-only', 'HEAD').trim()
  if (!heads) return null
  return commit(root, 'HEAD')
}
export type Comparison = { base: string; mergeBase: string; head: string }
export function compare(root: string, head: string, baseRef?: string): Comparison {
  if (baseRef === undefined) return { base: head, mergeBase: head, head }
  const base = commit(root, baseRef)
  const ancestors = git(root, 'merge-base', '--all', base, head).trim().split('\n')
  if (ancestors.length !== 1) throw new Error('Ambiguous merge base. Specify an explicit ancestor')
  return { base, mergeBase: ancestors[0]!, head }
}
