import { createHash } from 'node:crypto'
import type { Provider } from '@depfox/core'
import { git, commit, compare } from './repository.ts'
import { CommitView } from './tree.ts'
import { provideChanges, type Locator } from './changes.ts'
export type { Locator } from './changes.ts'
export type { SourceOptions, SourcePlan } from './plan.ts'
export { viewProvider } from './changes.ts'
export { planSource } from './plan.ts'
export { discoverGitRoot } from './repository.ts'
export { hunks, type Range } from './ranges.ts'
export type GitInput = { base?: string | undefined; head?: string | undefined }

// 没有可验证的提交时仍允许构图。只有基于提交的 diff 需要拒绝空版本。
function cleanRevision(root: string) {
  try {
    if (git(root, 'rev-parse', '--show-prefix').trim()) return null
    if (git(root, 'status', '--porcelain', '--untracked-files=normal').trim()) return null
    return commit(root, 'HEAD')
  } catch {
    return null
  }
}

/**
 * 把快照绑定到构图期间实际读到的内容。工作树干净仍可能包含被忽略的源码或清单，
 * 因此逐个核对提交里的 blob，并在结束时检查 HEAD 是否在扫描期间切换过。
 * Windows 检出可能将 LF 转为 CRLF，只额外接受这一种换行转换。
 */
export function gitRevision(root: string) {
  const head = cleanRevision(root)
  const ids = new Map<string, string>()
  if (head) {
    for (const line of git(root, 'ls-tree', '-rz', head).split('\0')) {
      const match = /^100[0-7]{3} blob (\w+)\t([\s\S]+)$/.exec(line)
      if (match) ids.set(match[2]!, match[1]!)
    }
  }
  let clean = !!head
  return {
    observe(file: string, code: string) {
      if (!clean) return
      const id = ids.get(file)
      const blob = (text: string) =>
        createHash(id?.length === 64 ? 'sha256' : 'sha1')
          .update('blob ' + Buffer.byteLength(text) + '\0')
          .update(text)
          .digest('hex')
      clean = !!id && (blob(code) === id || blob(code.replaceAll('\r\n', '\n')) === id)
    },
    finish() {
      return clean && cleanRevision(root) === head ? head : null
    },
  }
}

function defaultBase(root: string) {
  const upstream = git(
    root,
    'for-each-ref',
    '--format=%(symref)',
    'refs/remotes/origin/HEAD',
  ).trim()
  if (upstream) return upstream
  // for-each-ref 也匹配子路径。把 main/topic 当作 main 会把整个分支的修改漏掉。
  const defaults = ['refs/heads/main', 'refs/heads/master']
  const branches = git(root, 'for-each-ref', '--format=%(refname)', ...defaults)
    .trim()
    .split('\n')
    .filter((branch) => defaults.includes(branch))
  if (branches.length !== 1) throw new Error('Cannot identify default branch. Specify --base')
  return branches[0]!
}

/** SDK entry for an existing commit snapshot. Runtime comparisons use planSource,
 * which has already pinned the refs before building and never guesses a baseline.
 * @feat git.changes 归一化变更
 */
export function gitProvider(root: string, locator: Locator): Provider<GitInput> {
  return {
    provide(graph, input) {
      const head = commit(root, input.head ?? 'HEAD')
      if (graph.meta.revision !== head)
        throw new Error('Snapshot revision mismatch. Build a snapshot of the requested commit.')
      const endpoints = compare(root, head, input.base ?? defaultBase(root))
      return provideChanges(root, new CommitView(root, head), graph, locator, endpoints)
    },
  }
}
