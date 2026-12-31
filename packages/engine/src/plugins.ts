import {
  Registry,
  release,
  failure,
  type Hooks,
  type Registration,
  type SnapshotDraft,
  type AnalyzeContext,
  type DeclarationDoc,
  type Plugin,
  type Subscriptions,
  type AccessContext,
  type Resolution,
  type LinkContext,
  type GraphReader,
} from '@depfox/core'

type Entry<T> = { id: string; handle: T }

function invoke<T>(id: string, stage: string, run: () => T): T {
  try {
    const value = run()
    if (value instanceof Promise) {
      void value.catch(() => {})
      throw new Error('Async hooks are unsupported by synchronous build')
    }
    return value
  } catch (cause) {
    throw failure('Plugin ' + id + ' at ' + stage, cause)
  }
}

// 冻结对象只能阻止改写方法。插件仍能保存方法引用，所以每次调用还要检查
// 授权是否过期。回调异常退出也不能让后续阶段继续使用这次授权。
function scoped<T>(run: (check: () => void) => T): T {
  let active = true
  try {
    return run(() => {
      if (!active) throw new Error('Plugin phase closed')
    })
  } finally {
    active = false
  }
}

export type PluginSelection<Event> =
  | readonly Plugin<Event>[]
  | {
      available: readonly Registration<Plugin<Event>>[]
      enabled: readonly string[]
    }
/** 注册表与订阅表都归本次构图所有。仅实例化启用的插件，按启用顺序分发事件。 */
export class TaskPlugins<Event> {
  private readonly registry = new Registry<Plugin<Event>>('plugin')
  private readonly hooks: { [K in keyof Hooks<Event>]: Entry<Hooks<Event>[K]>[] } = {
    plan: [],
    access: [],
    analyze: [],
    documentation: [],
    resolve: [],
    link: [],
    graphReady: [],
    dispose: [],
  }

  private register(selection: PluginSelection<Event>) {
    if ('available' in selection) {
      for (const item of selection.available) this.registry.register(item)
      return [...selection.enabled]
    }
    for (const [index, plugin] of selection.entries()) {
      this.registry.register({
        id: plugin.id,
        source: (plugin.source ?? 'plugins') + '[' + index + ']',
        create: () => plugin,
      })
    }
    return selection.map((plugin) => plugin.id)
  }
  setup(selection: PluginSelection<Event>) {
    const ids = this.register(selection)
    if (new Set(ids).size !== ids.length)
      throw new Error('Duplicate plugin activation: ' + ids.join(', '))
    for (const id of ids) {
      const plugin = this.registry.get(id)
      if (plugin.id !== id) throw new Error('Expected plugin ' + id + ', got ' + plugin.id)
      const hooks = this.hooks
      scoped((check) => {
        function on<K extends keyof Hooks<Event>>(key: K) {
          return (handle: Hooks<Event>[K]) => {
            check()
            hooks[key].push({ id, handle })
          }
        }
        const subscriptions: Subscriptions<Event> = Object.freeze({
          plan: on('plan'),
          access: on('access'),
          analyze: on('analyze'),
          documentation: on('documentation'),
          resolve: on('resolve'),
          link: on('link'),
          graphReady: on('graphReady'),
          dispose: on('dispose'),
        })
        invoke(id, 'setup', () => plugin.setup(subscriptions))
      })
    }
    return ids
  }

  plan(roots: string[], exclude: (path: string) => void) {
    for (const { id, handle } of this.hooks.plan) {
      scoped((check) =>
        invoke(id, 'plan', () =>
          handle({
            roots: Object.freeze([...roots]),
            exclude(path) {
              check()
              exclude(path)
            },
          }),
        ),
      )
    }
  }

  access(input: AccessContext) {
    for (const { id, handle } of this.hooks.access) {
      if (invoke(id, 'access ' + input.file, () => handle(Object.freeze(input))) === false)
        return false
    }
    return true
  }

  analyze(file: string, event: Event, graph: SnapshotDraft) {
    for (const entry of this.hooks.analyze) deliver(entry, file, event, graph)
  }

  // 文档与语言专属语法事件分开订阅。没有订阅者时适配器可完全略过文档处理。
  documentation(file: string, graph: SnapshotDraft) {
    if (!this.hooks.documentation.length) return
    return (doc: DeclarationDoc) => {
      for (const entry of this.hooks.documentation) deliver(entry, file, doc, graph)
    }
  }

  resolve(file: string, specifier: string): Resolution {
    // rewrite 交给下一个订阅者继续处理。target 和 block 直接结束改写，
    // 指定 target 也必须再由项目解析器检查范围。
    let current = specifier
    for (const { id, handle } of this.hooks.resolve) {
      const result = invoke(id, 'resolve ' + file, () =>
        handle(Object.freeze({ file, specifier, current })),
      )
      if (!result) continue
      if ('target' in result || 'block' in result) return result
      current = result.rewrite
    }
    return { rewrite: current }
  }

  link(context: (id: string, check: () => void) => LinkContext) {
    for (const { id, handle } of this.hooks.link) {
      scoped((check) => invoke(id, 'link', () => handle(Object.freeze(context(id, check)))))
    }
  }

  ready(open: () => GraphReader) {
    // 没有观察者的纯构图任务无需建立查询索引。
    if (!this.hooks.graphReady.length) return
    const graph = open()
    for (const { id, handle } of this.hooks.graphReady)
      invoke(id, 'graphReady', () => handle(graph))
  }

  dispose(error?: unknown) {
    // 先撤销回调持有的资源，再销毁工厂实例，保留原始异常与所有清理异常。
    const callbacks = this.hooks.dispose.reverse().map(
      ({ id, handle }) =>
        () =>
          invoke(id, 'dispose', handle),
    )
    release([...callbacks, () => this.registry.dispose()], error)
  }
}

// 同一文件只解析一次，订阅者各自收到独立事件，回调外不再允许追加请求或诊断。
function deliver<T>(
  { id, handle }: Entry<(event: T, api: AnalyzeContext) => void>,
  file: string,
  event: T,
  graph: SnapshotDraft,
) {
  scoped((check) => {
    const api: AnalyzeContext = {
      file,
      request(specifier, line, end = line) {
        check()
        graph.requests.push({
          file,
          specifier,
          line,
          end,
          kind: 'side-effect',
          status: 'unresolved',
          target: null,
        })
      },
      report(issue) {
        check()
        graph.diagnostics.push({ ...issue, file })
      },
    }
    invoke(id, 'analyze ' + file, () => handle(structuredClone(event), Object.freeze(api)))
  })
}
