import { SCHEMA_VERSION, finalize, open, type Plugin, type SnapshotDraft } from '@depfox/core'
import { javascript, type Tag } from '@depfox/language-javascript'
import type { LanguageAdapter, LinkedModule, SourceView } from '@depfox/core'
import { directory, identify } from './source.ts'
import { reactRoutes } from '@depfox/plugin-react-routes'
import { hash, normalize, plan, resolveRequests, type Revision } from './project.ts'
import { merge, linkContexts, linkEdges } from './link.ts'
import { TaskPlugins, type PluginSelection } from './plugins.ts'
export { normalize, reactRoutes }
export type { Revision, PluginSelection }
export type BuildPlugin = Plugin<Tag>

function emptySnapshot(
  roots: string[],
  excluded: string[],
  plugins: string[],
  language: string,
): SnapshotDraft {
  return {
    meta: {
      schemaVersion: SCHEMA_VERSION,
      target: 'default',
      snapshotId: 'pending',
      revision: null,
      source: { kind: 'workspace', head: null, prefix: '.', contentId: 'pending' },
      analysis: { analyzer: 'depfox@5', language, plugins: [...plugins] },
      roots,
      excluded,
      plugins,
    },
    packages: [],
    files: [],
    symbols: [],
    anchors: [],
    requests: [],
    imports: [],
    exports: [],
    links: [],
    references: [],
    edges: [],
    facts: [],
    diagnostics: [],
  }
}

/** JS/TS 项目的便捷入口。未显式指定插件时启用 React 路由提取。
 * @feat snapshot.build 构建源码快照
 */
export function build(
  root: string | SourceView,
  scope: readonly string[] = ['.'],
  revision: Revision | null = null,
  plugins: PluginSelection<Tag> = [reactRoutes()],
  language: LanguageAdapter<Tag> = javascript,
) {
  return buildWith(language, root, scope, revision, plugins)
}

/**
 * 引擎持有构图草稿，语言适配器提供局部绑定与跨模块名称解析。
 * 插件只在订阅的阶段取得对应能力。构图中途失败也必须释放已注册资源。
 */
export function buildWith<Event>(
  language: LanguageAdapter<Event>,
  root: string | SourceView,
  scope: readonly string[] = ['.'],
  revision: Revision | null = null,
  plugins: PluginSelection<Event> = [],
) {
  const task = new TaskPlugins<Event>()
  let failure: unknown
  try {
    const enabled = task.setup(plugins)
    const roots = [...new Set(scope.map(normalize))].sort()
    const view = typeof root === 'string' ? directory(root) : root
    if (typeof root !== 'string' && revision)
      throw new Error('A source view already owns its revision')
    const project = plan(view, roots, task, (file) => language.accepts(file), revision)
    const adapter = Object.is(language, javascript) ? 'javascript@5' : 'custom'
    const graph = emptySnapshot(roots, project.excluded, enabled, adapter)
    const modules = new Map<string, LinkedModule>()
    const started = performance.now()
    // 模块合并顺序决定表内 ID，不能依赖文件系统枚举顺序。
    for (const file of [...project.files].sort()) {
      const code = project.read(file)
      graph.files.push({
        file,
        packageRoot: project.owner(file),
        hash: hash(code),
        lines: code.split(/\r\n|[\n\r\u2028\u2029]/).length,
      })
      const summary = language.analyzeFile(
        file,
        code,
        (event) => task.analyze(file, event, graph),
        task.documentation(file, graph),
      )
      modules.set(file, merge(graph, summary))
    }
    const parsed = performance.now()
    // 请求先定位到文件，再把名字链接到声明。插件此时才能引用最终身份。
    // 插件提交的引用也要参与同一次边归并，不能随后追加平行边。
    resolveRequests(graph, project, task)
    language.link(graph, modules)
    task.link(linkContexts(graph, modules))
    linkEdges(graph)
    const linked = performance.now()
    identify(graph, view, project, revision?.finish() ?? null)
    const snapshot = finalize(graph)
    task.ready(() => open(snapshot))
    return { snapshot, parseMs: parsed - started, linkMs: linked - parsed }
  } catch (error) {
    failure = error
    throw error
  } finally {
    task.dispose(failure)
  }
}
