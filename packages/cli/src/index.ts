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

export function provide<Input>(
  graph: GraphReader,
  providers: readonly Registration<Provider<Input>>[],
  id: string,
  input: Input,
) {
  return execute('provider', providers, id, (provider) => provider.provide(graph, input))
}

export function consume<Input, Output>(
  graph: GraphReader,
  consumers: readonly Registration<Consumer<Input, Output>>[],
  id: string,
  input: Input,
): Output {
  return execute('consumer', consumers, id, (consumer) => consumer.run(graph, input))
}
