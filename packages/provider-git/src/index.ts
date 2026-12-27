import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { SCHEMA_VERSION, type Changes, type GraphReader, type Provider } from '@depfox/core'

// 路径来自仓库，可能含有方括号等 Git 通配符。传独立参数并按字面路径匹配，
// 可以确保读取的差异只属于当前文件。分析过程也不需要触发业务的 fsmonitor。
function git(root: string, ...args: string[]) {
  return execFileSync(
    'git',
    ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args],
    {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    },
  )
}

function commit(root: string, ref: string) {
  return git(root, 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim()
}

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

/**
 * 把统一差异中的起点和行数转成两侧各自的闭区间。省略行数代表一行，
 * 显式 0 则保留空区间（end < line），避免纯删除被归到下一条声明。
 */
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
export type GitInput = { base?: string | undefined; head?: string | undefined }
/** 由语言适配器判断旧侧声明是否存活。Git 只提供共同祖先的原文和变更区间。 */
export interface Locator {
  accepts(file: string): boolean
  previous(graph: GraphReader, changes: Changes, file: string, code: string, ranges: Range[]): void
}

function changedFile(
  locator: Locator,
  root: string,
  g: GraphReader,
  changes: Changes,
  file: string,
) {
  const { mergeBase, head } = changes
  const diff = git(
    root,
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '-U0',
    // -U0 只消除首尾上下文。仓库的 diff.interHunkContext 仍可能合并两段修改，
    // 把中间未改动的声明算成第三个变更起点。
    '--inter-hunk-context=0',
    mergeBase,
    head,
    '--',
    file,
  )
  const ranges = hunks(diff)
  for (const { line, end } of ranges) if (line <= end) changes.selectors.push({ file, line, end })
  if (!ranges.length)
    changes.diagnostics.push({
      file,
      line: 1,
      end: 1,
      code: 'unknown-diff',
      message: 'No textual hunks',
    })
  // 替换也会移除旧侧内容，例如同一行把旧导出改成另一个名字。
  const oldRanges = ranges.filter((r) => r.oldLine <= r.oldEnd)
  if (!oldRanges.length) return
  const oldCode = git(root, 'show', mergeBase + ':' + file)
  locator.previous(g, changes, file, oldCode, oldRanges)
}

function changesSince(
  root: string,
  locator: Locator,
  g: GraphReader,
  { base: baseRef, head: headRef = 'HEAD' }: GitInput,
) {
  const isSource = (file: string) => locator.accepts(file)
  const head = commit(root, headRef)
  if (g.snapshot.meta.revision !== head)
    throw new Error('Snapshot revision mismatch. Build at a clean Git root for the specified head')
  const base = commit(root, baseRef ?? defaultBase(root))
  // 基线分支在分叉后新增的提交不属于本次回归范围。
  const mergeBase = git(root, 'merge-base', base, head).trim()
  const changes: Changes = {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: g.snapshot.meta.snapshotId,
    base,
    mergeBase,
    head,
    worktree: false,
    selectors: [],
    diagnostics: [],
  }
  // 用 NUL 分隔才能保留制表符、换行和非 ASCII 路径。重命名有两个路径字段。
  const fields = git(root, 'diff', '--name-status', '-z', '--find-renames', mergeBase, head).split(
    '\0',
  )
  for (let i = 0; i < fields.length - 1;) {
    const kind = fields[i++]!
    const file = fields[i++]!
    if (kind.startsWith('R')) {
      const next = fields[i++]!
      // 当前快照没有旧路径下的消费者。明确留下缺口，不能把改名当作零影响。
      if (isSource(file) || isSource(next))
        changes.diagnostics.push({
          file,
          line: 1,
          end: 1,
          code: 'renamed',
          message: 'Old consumers unavailable after rename to ' + next,
        })
      continue
    }
    if (!isSource(file)) {
      changes.diagnostics.push({
        file,
        line: 1,
        end: 1,
        code: 'unsupported-file',
        message: 'Outside JS/TS analysis',
      })
      continue
    }
    changedFile(locator, root, g, changes, file)
  }
  return changes
}
/** 将一次已提交的分支差异归一化。生成的 Changes 可随快照离线重放。 */
export function gitProvider(root: string, locator: Locator): Provider<GitInput> {
  return {
    provide(graph, input) {
      return changesSince(root, locator, graph, input)
    },
  }
}
