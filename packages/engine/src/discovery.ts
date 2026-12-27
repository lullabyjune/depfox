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

/**
 * 一次任务的文件发现结果。候选路径决定模块定位优先级，只有 files 中的源码
 * 才可交给适配器读取。限域构图仍可能需要其他成员的清单来判断同名包冲突。
 */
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
    // 先读根配置，确定后续需要访问的成员清单，避免扫描无关子树。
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
      // 被拒绝的成员可能与可见成员重名，此时不能据可见集合推断唯一入口。
      if (member) this.incompleteWorkspace = true
      return
    }
    this.manifests.set(file, this.read(file))
  }

  private selected(path: string) {
    return this.policy.roots.some((root) => contains(root, path))
  }

  private collectSource(file: string) {
    if (!this.policy.accepts(file)) return
    // 同目录的 foo.js 即使被策略拒绝，也必须阻止显式请求回退到 foo.ts。
    // 只保留枚举时已知的路径，拒绝的文件不会进入源码读取集合。
    const allowed = this.allow(file, 'source')
    this.candidates.add(file)
    if (allowed && this.selected(file)) this.files.add(file)
  }

  scan(members: Members, dir = '.', inScope = true) {
    const items = dir === '.' ? this.rootEntries : this.entries(dir)
    for (const item of items) {
      const file = posix.join(dir, item.name)
      if (omitted.includes(item.name)) {
        // 过滤规则按目录名匹配，解析时却按仓库相对路径判断范围。
        // 记录实际剪枝点，才能把 app/dist/widget 与真正丢失的依赖区分开。
        this.excluded.add(file)
        continue
      }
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
