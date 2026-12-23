import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import type { Changes, GraphReader } from '@depfox/core'
import type { Provider } from '@depfox/core'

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

function cleanRevision(root: string) {
  try {
    if (git(root, 'rev-parse', '--show-prefix').trim()) return null
    if (git(root, 'status', '--porcelain', '--untracked-files=normal').trim()) return null
    return commit(root, 'HEAD')
  } catch {
    return null
  }
}

// Verify the actual bytes read, including ignored inputs and workspace manifests.
// Git can materialize LF blobs as CRLF on Windows. Other checkout filters are not trusted.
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
  const branches = git(
    root,
    'for-each-ref',
    '--format=%(refname)',
    'refs/heads/main',
    'refs/heads/master',
  )
    .trim()
    .split('\n')
    .filter(Boolean)
  if (branches.length !== 1) throw new Error('Cannot identify default branch. Specify --base')
  return branches[0]!
}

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
  const deleted = ranges.filter((r) => r.oldLine <= r.oldEnd)
  if (!deleted.length) return
  const oldCode = git(root, 'show', mergeBase + ':' + file)
  locator.previous(g, changes, file, oldCode, deleted)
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
  const mergeBase = git(root, 'merge-base', base, head).trim()
  const changes: Changes = {
    schemaVersion: 3,
    snapshotId: g.snapshot.meta.snapshotId,
    base,
    mergeBase,
    head,
    worktree: false,
    selectors: [],
    diagnostics: [],
  }
  const fields = git(root, 'diff', '--name-status', '-z', '--find-renames', mergeBase, head).split(
    '\0',
  )
  for (let i = 0; i < fields.length - 1;) {
    const kind = fields[i++]!
    const file = fields[i++]!
    if (kind.startsWith('R')) {
      const next = fields[i++]!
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
export function gitProvider(root: string, locator: Locator): Provider<GitInput> {
  return {
    provide(graph, input) {
      return changesSince(root, locator, graph, input)
    },
  }
}
