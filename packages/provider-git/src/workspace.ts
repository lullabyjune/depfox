import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { SourceEntry, SourceView } from '@depfox/core'
import { Paths, textOf } from './tree.ts'
import { git, prefix, workspaceHead } from './repository.ts'

function changed(file: string): never {
  throw new Error(
    'Workspace changed during analysis: ' + file + '. Retry against a stable source view.',
  )
}
function kindOf(item: { isFile(): boolean; isDirectory(): boolean }): SourceEntry['kind'] {
  if (item.isFile()) return 'file'
  return item.isDirectory() ? 'directory' : 'symlink'
}

function gitPaths(root: string) {
  const names = git(
    root,
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '--deduplicate',
    '-z',
    '--',
    '.',
  )
  const paths = new Paths()
  const files = new Set<string>()
  // A tracked directory may have been replaced by a symlink. Check each parent
  // before touching a descendant so a checkout cannot redirect reads outside root.
  const parents = new Map<string, boolean>()
  function directory(dir: string): boolean {
    if (dir === '.') return true
    if (parents.has(dir)) return parents.get(dir)!
    if (!directory(posix.dirname(dir))) return false
    const item = lstatSync(join(root, dir), { throwIfNoEntry: false })
    if (item?.isSymbolicLink()) throw new Error('Unsupported symlink in source view: ' + dir)
    parents.set(dir, !!item?.isDirectory())
    return !!item?.isDirectory()
  }
  for (const path of names.split('\0')) {
    if (!path || path.endsWith('/') || !directory(posix.dirname(path))) continue
    const item = lstatSync(join(root, path), { throwIfNoEntry: false })
    if (!item) continue
    files.add(path)
    paths.add(path, item.isDirectory() ? 'submodule' : kindOf(item))
  }
  return { names, paths, files }
}

function diskEntries(root: string, dir: string): SourceEntry[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).map((item) => ({
    name: item.name,
    kind: kindOf(item),
  }))
}

export class WorkspaceView implements SourceView {
  readonly identity
  private readonly index
  private readonly contents = new Map<string, string>()
  private readonly visited = new Map<string, string>()
  constructor(
    private readonly root: string,
    repository: boolean,
  ) {
    const head = repository ? workspaceHead(root) : null
    this.identity = { kind: 'workspace' as const, head, prefix: repository ? prefix(root) : '.' }
    this.index = repository ? gitPaths(root) : undefined
  }
  entries(dir: string) {
    const items = this.index?.paths.entries(dir) ?? diskEntries(this.root, dir)
    this.visited.set(dir, JSON.stringify(items))
    return items
  }
  files() {
    if (!this.index) throw new Error('Workspace comparison requires a Git index')
    return this.index.files
  }
  read(file: string) {
    if (!this.contents.has(file)) this.contents.set(file, this.load(file))
    return this.contents.get(file)!
  }
  private load(file: string) {
    if (this.index && !this.index.files.has(file)) throw new Error('Not in source view: ' + file)
    let parent = this.root
    for (const part of file.split('/')) {
      if (!part || part === '..' || part === '.' || part.includes('\\'))
        throw new Error('Invalid project path: ' + file)
      parent = join(parent, part)
      if (lstatSync(parent).isSymbolicLink())
        throw new Error('Unsupported symlink in source view: ' + file)
    }
    return textOf(file, readFileSync(parent))
  }
  // No data is taken from the second scan. It only verifies the snapshot used for
  // parsing, old/new ranges and attribution is still the one on disk.
  verify() {
    const next = this.index ? gitPaths(this.root) : undefined
    if (next?.names !== this.index?.names) changed('Git file selection')
    for (const [dir, original] of this.visited) {
      const items = next?.paths.entries(dir) ?? diskEntries(this.root, dir)
      if (JSON.stringify(items) !== original) changed(dir)
    }
    for (const [file, original] of this.contents) if (this.load(file) !== original) changed(file)
    if (this.index && workspaceHead(this.root) !== this.identity.head) changed('HEAD')
  }
}
