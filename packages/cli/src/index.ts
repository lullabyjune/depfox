import {
  Registry,
  release,
  type Consumer,
  type Provider,
  type Registration,
  type GraphReader,
} from '@depfox/core'
export { Registry, open, parse } from '@depfox/core'
export type * from '@depfox/core'

/**
 * 每次调用都有自己的注册表。先检查所有注册项是否冲突，再实例化选中的扩展。
 * 异步 Consumer 必须等到结果落定后再释放资源。清理失败时同时保留原始错误。
 */
function execute<T, R>(
  role: 'provider' | 'consumer',
  entries: readonly Registration<T>[],
  id: string,
  run: (instance: T) => R,
): R {
  const registry = new Registry<T>(role)
  const dispose = () => registry.dispose()
  function fail(error: unknown): never {
    release([dispose], error)
    throw error
  }
  let output: R
  try {
    for (const entry of entries) registry.register(entry)
    output = run(registry.get(id))
  } catch (error) {
    return fail(error)
  }
  if (output instanceof Promise) {
    return output.then((value: unknown) => {
      dispose()
      return value
    }, fail) as R
  }
  dispose()
  return output
}

/** 把外部变更归一为绑定到当前快照的 Changes，供 Impact 立即使用或离线重放。 */
export function provide<Input>(
  graph: GraphReader,
  providers: readonly Registration<Provider<Input>>[],
  id: string,
  input: Input,
) {
  return execute('provider', providers, id, (provider) => provider.provide(graph, input))
}

/** 在已打开的只读快照上运行一个 Consumer，同步结果与异步结果都保留原类型。 */
export function consume<Input, Output>(
  graph: GraphReader,
  consumers: readonly Registration<Consumer<Input, Output>>[],
  id: string,
  input: Input,
): Output {
  return execute('consumer', consumers, id, (consumer) => consumer.run(graph, input))
}
