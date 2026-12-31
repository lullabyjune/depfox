import { posix } from 'node:path'
import type { SourceEntry, SourceView } from '@depfox/core'
import { git, prefix, runGit } from './repository.ts'

type ObjectInfo = { id: string; size: number; kind: SourceEntry['kind'] }

/** Shared trees are addressed only by project-relative paths. Build their directory
 * index once so discovery does not scan the whole tree per directory. */
export class Paths {
  private readonly directories = new Map<string, Map<string, SourceEntry>>()
  entries(dir: string) {
    return Array.from(this.directories.get(dir)?.values() ?? [])
  }
  add(path: string, kind: SourceEntry['kind']) {
    const dir = posix.dirname(path)
    if (!this.directories.has(dir)) {
      this.directories.set(dir, new Map())
      if (dir !== '.') this.add(dir, 'directory')
    }
    const name = posix.basename(path)
    this.directories.get(dir)!.set(name, { name, kind })
  }
}

function objectKind(mode: string) {
  if (mode === '160000') return 'submodule'
  if (mode === '120000') return 'symlink'
  return 'file'
}
export function textOf(file: string, data: Buffer) {
  if (data.includes(0)) throw new Error('Binary input in source view: ' + file)
  const code = data.toString('utf8')
  if (code.startsWith('version https://git-lfs.github.com/spec/'))
    throw new Error('Git LFS pointer without source: ' + file)
  if (!Buffer.from(code).equals(data)) throw new Error('Source is not UTF-8: ' + file)
  return code
}

/** List object identities eagerly, but read only authorized blobs in bounded batches.
 * The tree contains tab/newline paths, so ls-tree and path sorting cannot use lines. */
export class CommitView implements SourceView {
  readonly identity
  readonly objects = new Map<string, ObjectInfo>()
  private readonly paths = new Paths()
  private readonly cache = new Map<string, string>()
  constructor(
    private readonly root: string,
    head: string,
  ) {
    this.identity = { kind: 'commit' as const, head, prefix: prefix(root) }
    const entries = git(root, 'ls-tree', '-rlz', head, '--', '.')
    for (const row of entries.split('\0')) {
      if (!row) continue
      const match = /^(\d+) (?:blob|commit) (\w+) +(\d+|-)\t([\s\S]+)$/.exec(row)
      if (!match) throw new Error('Malformed Git tree entry')
      const file = match[4]!
      const kind = objectKind(match[1]!)
      this.objects.set(file, { id: match[2]!, size: Number(match[3]), kind })
      this.paths.add(file, kind)
    }
  }
  entries(dir: string) {
    return this.paths.entries(dir)
  }
  read(file: string) {
    if (!this.cache.has(file)) this.prefetch([file])
    return this.cache.get(file)!
  }
  prefetch(files: readonly string[]) {
    const batch: string[] = []
    let bytes = 0
    for (const file of files) {
      if (this.cache.has(file)) continue
      const item = this.objects.get(file)
      if (!item || item.kind !== 'file') throw new Error('Expected Git blob: ' + file)
      if (batch.length && bytes + item.size > 8 * 1024 * 1024) {
        this.load(batch)
        batch.length = 0
        bytes = 0
      }
      batch.push(file)
      bytes += item.size + 96
    }
    if (batch.length) this.load(batch)
  }
  private load(files: string[]) {
    const ids = files.map((file) => this.objects.get(file)!.id)
    const bytes = runGit(this.root, ['cat-file', '--batch'], ids.join('\n') + '\n')
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let start = 0
    for (const file of files) {
      const { id, size } = this.objects.get(file)!
      const header = buffer.indexOf(10, start)
      const end = header + 1 + size
      if (buffer.toString('ascii', start, header) !== id + ' blob ' + size || buffer[end] !== 10)
        throw new Error('Incomplete Git object: ' + file)
      this.cache.set(file, textOf(file, buffer.subarray(header + 1, end)))
      start = end + 1
    }
  }
}
