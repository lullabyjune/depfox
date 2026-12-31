import { posix } from 'node:path'
import { createHash } from 'node:crypto'
import picomatch from 'picomatch'
import { parse } from 'yaml'
import type { SnapshotDraft, Resolution, SourceView } from '@depfox/core'
import type { TaskPlugins } from './plugins.ts'
import { contains, Discovery } from './discovery.ts'

const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '.cts', '.cjs']
export const hash = (data: string) => createHash('sha256').update(data).digest('hex')
/** 使用仓库相对路径作为跨平台身份，拒绝能跳出工作区的调用方输入。 */
export function normalize(path: string) {
  const key = posix.normalize(path.replaceAll('\\', '/')).replace(/\/$/, '')
  if (!key || key === '..' || key.startsWith('../') || key.startsWith('/') || /^[a-z]:/i.test(key))
    throw new Error('Expected relative path: ' + path)
  return key
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function entry(data: Record<string, unknown>) {
  if ('exports' in data) {
    if (isRecord(data.exports)) return { field: 'exports[.]', value: data.exports['.'] }
    return { field: 'exports', value: data.exports }
  }
  for (const field of ['source', 'module', 'main'])
    if (field in data) return { field, value: data[field] }
}

function manifest(path: string, code: string) {
  const data: unknown = JSON.parse(code)
  if (!isRecord(data)) throw new Error('Invalid manifest: ' + path)
  const deps = new Set<string>()
  for (const group of [data.dependencies, data.devDependencies, data.peerDependencies]) {
    if (!isRecord(group)) continue
    for (const [name, spec] of Object.entries(group)) {
      if (typeof spec === 'string' && !/^(workspace|link|file):/.test(spec)) deps.add(name)
    }
  }
  return {
    dir: posix.dirname(path),
    name: data.name,
    entry: entry(data),
    deps,
    workspaces: data.workspaces,
  }
}
type Package = ReturnType<typeof manifest>

function membership(config: unknown) {
  const patterns = (isRecord(config) ? config.packages : config) ?? []
  if (!Array.isArray(patterns) || !patterns.every((item: unknown) => typeof item === 'string'))
    throw new Error('Expected workspace package patterns')
  const positive = patterns.filter((p) => !p.startsWith('!'))
  const include = picomatch(positive)
  const deny = picomatch(patterns.filter((p) => p.startsWith('!')).map((p) => p.slice(1)))
  // packages/* 只需要访问 packages 和直接成员。只有递归模式才允许
  // 继续向下寻找清单，避免误读成员内部独立项目的 package.json。
  const branches = positive.map((pattern) => {
    const { base, isGlobstar } = picomatch.scan(pattern, { tokens: true })
    const depth = isGlobstar ? Infinity : pattern.split('/').length
    return (dir: string) =>
      dir.split('/').length < depth && (!base || contains(base, dir) || contains(dir, base))
  })
  return {
    matches: (dir: string) => include(dir) && !deny(dir),
    below: (dir: string) => branches.some((matches) => matches(dir)),
  }
}

export interface Revision {
  observe(file: string, code: string): void
  finish(): string | null
}

export function plan(
  view: SourceView,
  roots: string[],
  plugins: Pick<TaskPlugins<unknown>, 'access' | 'plan'>,
  accepts: (file: string) => boolean,
  revision: Revision | null,
) {
  const denied = new Set<string>()
  plugins.plan(roots, (path) => denied.add(normalize(path)))
  if (denied.has('.')) throw new Error('No sources in scope: .')
  const discovery = new Discovery({
    view,
    roots,
    denied,
    accepts,
    revision,
    access: (input) => plugins.access(input),
  })
  const { files, manifests, candidates, excluded, read } = discovery
  const packages = new Map<string, Package>()
  const rootManifest = manifests.get('package.json')
  if (rootManifest !== undefined) packages.set('.', manifest('package.json', rootManifest))
  const workspace = manifests.get('pnpm-workspace.yaml')
  const member = membership(
    workspace === undefined ? packages.get('.')?.workspaces : parse(workspace),
  )
  discovery.scan(member)
  discovery.prepare()
  for (const path of roots) {
    if (![...files].some((file) => contains(path, file)))
      throw new Error('No sources in scope: ' + path)
  }
  for (const [file, code] of manifests) {
    if (posix.dirname(file) !== '.') packages.set(posix.dirname(file), manifest(file, code))
  }
  const names = new Map<string, Package[]>()
  for (const pkg of packages.values()) {
    if (typeof pkg.name !== 'string' || (pkg.dir !== '.' && !member.matches(pkg.dir))) continue
    names.set(pkg.name, [...(names.get(pkg.name) ?? []), pkg])
  }
  const incompleteWorkspace = discovery.incompleteWorkspace
  const inputs = Array.from(manifests, ([file, code]) => [file, hash(code)] as const).sort()
  return {
    inputs,
    owner: (file: string) => packageOf(packages, file)?.dir ?? null,
    files,
    candidates,
    roots,
    packages,
    names,
    incompleteWorkspace,
    excluded: [...excluded].sort(),
    read,
  }
}

// 精确路径优先，其次尝试源码扩展名、目录入口。这里使用全部已知候选，
// 选中后再检查读取权限，否则缩小分析范围可能改变绑定身份。
function resolveFile(candidates: Set<string>, path: string) {
  if (candidates.has(path)) return path
  const base = path.replace(/\.(m|c)?js$/, '')
  for (const prefix of [base, posix.join(base, 'index')]) {
    for (const ext of extensions) if (candidates.has(prefix + ext)) return prefix + ext
  }
  return null
}
function packageOf(packages: Map<string, Package>, file: string) {
  let dir = posix.dirname(file)
  while (!packages.has(dir) && dir !== '.') dir = posix.dirname(dir)
  return packages.get(dir)
}

type Project = ReturnType<typeof plan>
type Request = SnapshotDraft['requests'][number]
type Answer = Pick<
  Request,
  'target' | 'status' | 'packageRoot' | 'entryField' | 'resolvedSpecifier' | 'reason'
>

function local(project: Project, path: string): Answer {
  const target = resolveFile(project.candidates, path)
  if (target && project.files.has(target)) return { target, status: 'resolved' }
  const excluded =
    target !== null ||
    path === '..' ||
    path.startsWith('../') ||
    !project.roots.some((root) => contains(root, path)) ||
    project.excluded.some((dir) => contains(dir, path))
  return {
    target: null,
    status: excluded ? 'excluded' : 'unresolved',
    reason: excluded ? 'outside-scope' : 'missing-source',
  }
}

function lookup(project: Project, file: string, choice: Resolution): Answer {
  if ('block' in choice)
    return { target: null, status: 'excluded', reason: choice.block || 'blocked' }
  if ('target' in choice) return local(project, normalize(choice.target))
  const spec = choice.rewrite.replaceAll('\\', '/')
  if (spec.startsWith('.')) return local(project, posix.join(posix.dirname(file), spec))
  const matches = project.names.get(spec)
  if (matches && matches.length > 1)
    return { target: null, status: 'unresolved', reason: 'ambiguous-workspace-member' }
  if (project.incompleteWorkspace && !spec.startsWith('node:'))
    return { target: null, status: 'unresolved', reason: 'incomplete-workspace' }
  if (matches?.length === 1) {
    const { dir, entry } = matches[0]!
    if (
      typeof entry?.value === 'string' &&
      entry.value &&
      !posix.isAbsolute(entry.value) &&
      !entry.value.includes('\\') &&
      !/^[a-z]:/i.test(entry.value)
    ) {
      const path = posix.join(dir, entry.value)
      if (contains(dir, path))
        return { ...local(project, path), packageRoot: dir, entryField: entry.field }
    }
    return {
      target: null,
      status: 'unresolved',
      reason: 'no-static-root-entry',
      packageRoot: dir,
      entryField: entry?.field,
    }
  }
  const base = spec
    .split('/')
    .slice(0, spec.startsWith('@') ? 2 : 1)
    .join('/')
  if (!matches && (spec.startsWith('node:') || packageOf(project.packages, file)?.deps.has(base)))
    return { target: null, status: 'external' }
  return { target: null, status: 'unresolved', reason: 'unproven-package' }
}

export function resolveRequests(
  graph: SnapshotDraft,
  project: Project,
  plugins: Pick<TaskPlugins<unknown>, 'resolve'>,
) {
  // 解析依赖导入文件的目录和所属包。相同文件的相同请求共享决议，
  // 诊断仍按各次出现的源码位置生成，方便逐处核查。
  const results = new Map<string, { answer: Answer; message: string }>()
  for (const row of graph.requests) {
    const { file, line, end, specifier } = row
    const key = JSON.stringify([file, specifier])
    if (!results.has(key)) {
      const choice = plugins.resolve(file, specifier)
      const answer = lookup(project, file, choice)
      if ('rewrite' in choice && choice.rewrite !== specifier)
        answer.resolvedSpecifier = choice.rewrite
      if ('target' in choice) answer.resolvedSpecifier = choice.target
      const message = 'block' in choice ? specifier + ' — ' + choice.block : specifier
      results.set(key, { answer, message })
    }
    const { answer, message } = results.get(key)!
    Object.assign(row, answer)
    if (row.status === 'excluded' || row.status === 'unresolved')
      graph.diagnostics.push({
        file,
        line,
        end,
        code: row.status + '-request',
        message: message || 'Empty module request',
      })
  }
}
