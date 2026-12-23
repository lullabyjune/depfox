import { readdirSync, readFileSync, type Dirent } from 'node:fs'
import { posix, join } from 'node:path'
import type { AccessContext } from '@depfox/core'
import type { Revision } from './project.ts'

const omitted = ['.git', 'node_modules', 'dist', 'coverage', 'build', '.depfox', '.realworld']
export function contains(root: string, path: string) {
  return root === '.' || root === path || path.startsWith(root + '/')
}

type Policy = {
  root: string
  roots: string[]
  denied: Set<string>
  access: (input: AccessContext) => boolean
  accepts: (file: string) => boolean
  revision: Revision | null
}
type Members = {
  matches: (dir: string) => boolean
  below: (dir: string) => boolean
}

export class Discovery {
  readonly files = new Set<string>()
  readonly candidates = new Set<string>()
  readonly manifests = new Map<string, string>()
  readonly excluded = new Set(omitted)
  incompleteWorkspace = false
  private readonly policy: Policy
  private readonly rootEntries: Dirent[]

  constructor(policy: Policy) {
    this.policy = policy
    this.rootEntries = this.entries('.')
    for (const path of policy.denied) this.excluded.add(path)
    // Workspace declarations determine which manifests outside scope may be needed.
    for (const item of this.rootEntries) {
      if (item.name === 'package.json' || item.name === 'pnpm-workspace.yaml')
        this.collectManifest('.', item, true)
    }
  }

  read = (file: string) => {
    const code = readFileSync(join(this.policy.root, file), 'utf8')
    this.policy.revision?.observe(file, code)
    return code
  }

  private entries(dir: string) {
    return readdirSync(join(this.policy.root, dir), { withFileTypes: true })
  }

  private allow(file: string, kind: AccessContext['kind']) {
    if (!this.policy.denied.has(file) && this.policy.access({ file, kind })) return true
    this.excluded.add(file)
    return false
  }

  private collectManifest(dir: string, item: Dirent, member: boolean) {
    const file = posix.join(dir, item.name)
    if (!item.isFile() || !this.allow(file, 'manifest')) {
      if (member) this.incompleteWorkspace = true
      return
    }
    this.manifests.set(file, this.read(file))
  }

  private selected(path: string) {
    return this.policy.roots.some((root) => contains(root, path))
  }

  private collectSource(file: string) {
    // Siblings are already visible when walking a selected directory. Only
    // their paths participate in precedence. No out-of-scope source is read.
    if (!this.policy.accepts(file)) return
    // A denied higher-priority candidate also blocks fallback to its sibling.
    // The policy still controls all source reads.
    const allowed = this.allow(file, 'source')
    this.candidates.add(file)
    if (allowed && this.selected(file)) this.files.add(file)
  }

  scan(members: Members, dir = '.', inScope = true) {
    const items = dir === '.' ? this.rootEntries : this.entries(dir)
    for (const item of items) {
      if (omitted.includes(item.name)) continue
      const file = posix.join(dir, item.name)
      if (item.isDirectory()) {
        const scoped = this.selected(file) || this.policy.roots.some((root) => contains(file, root))
        const needed = members.matches(file) || members.below(file)
        if (this.policy.denied.has(file)) {
          if (needed) this.incompleteWorkspace = true
          continue
        }
        if (scoped || needed) this.scan(members, file, scoped)
        continue
      }
      if (item.name === 'package.json') {
        const member = members.matches(dir)
        if (dir !== '.' && (inScope || member)) this.collectManifest(dir, item, member)
        continue
      }
      if (inScope && item.isFile() && file !== 'pnpm-workspace.yaml') this.collectSource(file)
    }
  }
}
