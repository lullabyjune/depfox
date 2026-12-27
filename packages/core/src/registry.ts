export type Registration<T> = {
  id: string
  source: string
  create: () => T
  dispose?: (instance: T) => void
}

export function failure(context: string, cause: unknown) {
  return new Error(context + ': ' + (cause instanceof Error ? cause.message : String(cause)), {
    cause,
  })
}

/**
 * 一个任务的一个角色独享一份注册表。注册时只检查来源冲突，
 * 第一次取用才创建实例，未启用的扩展不产生初始化或释放副作用。
 */
export class Registry<T> {
  private readonly definitions = new Map<string, Registration<T>>()
  private readonly instances = new Map<string, T>()
  private closed = false
  constructor(private readonly role: 'provider' | 'plugin' | 'consumer') {}

  register(definition: Registration<T>) {
    if (this.closed) throw new Error(this.role + ' registry closed')
    const { id, source } = definition
    if (!id.trim() || !source.trim()) throw new Error('Expected ' + this.role + ' id and source')
    const first = this.definitions.get(id)
    if (first)
      throw new Error(
        'Duplicate ' + this.role + ' ' + id + ' from ' + first.source + ' and ' + source,
      )
    this.definitions.set(id, { ...definition })
    return this
  }

  get(id: string): T {
    if (this.closed) throw new Error(this.role + ' registry closed')
    if (this.instances.has(id)) return this.instances.get(id)!
    const entry = this.definitions.get(id)
    if (!entry) throw new Error('Unknown ' + this.role + ' ' + id)
    try {
      const instance = entry.create()
      this.instances.set(id, instance)
      return instance
    } catch (cause) {
      throw failure(this.role + ' ' + id + ' from ' + entry.source, cause)
    }
  }

  dispose() {
    if (this.closed) return
    // 先封闭注册表，防止清理回调再次加载实例。按首次加载的逆序释放。
    this.closed = true
    const errors: Error[] = []
    for (const [id, value] of [...this.instances].reverse()) {
      const entry = this.definitions.get(id)!
      try {
        entry.dispose?.(value)
      } catch (cause) {
        errors.push(failure('dispose ' + this.role + ' ' + id + ' from ' + entry.source, cause))
      }
    }
    this.instances.clear()
    this.definitions.clear()
    if (errors.length) throw new AggregateError(errors, errors.map((e) => e.message).join('\n'))
  }
}

/** 执行全部清理回调。有清理失败时保留原异常，便于区分任务失败和释放失败。 */
export function release(callbacks: readonly (() => void)[], primary?: unknown) {
  const failures: unknown[] = []
  for (const dispose of callbacks) {
    try {
      dispose()
    } catch (error) {
      failures.push(error)
    }
  }
  if (!failures.length) return
  if (primary !== undefined) failures.unshift(primary)
  throw new AggregateError(failures, failures.map(String).join('\n'))
}
