import { validate } from './validate.ts'
import { createReader, type GraphReader } from './reader.ts'
export * from './model.ts'
export * from './registry.ts'
export * from './extensions.ts'
export type {
  DeclarationDoc,
  LanguageAdapter,
  LocalSummary,
  LinkedModule,
  LinkInput,
} from './language.ts'
export type { GraphReader } from './reader.ts'
export type { RangeEntries } from './range.ts'
export { changeSchema } from './schema.ts'
export { slot } from './links.ts'
export { precision, finalize, validate } from './validate.ts'

/** 内存对象与离线 JSON 使用同一信任边界。先校验并冻结，再建立只读索引。
 * @feat snapshot.open 打开离线快照
 */
export function open(input: unknown): GraphReader {
  return createReader(validate(input))
}
/** 从快照恢复查询能力，无需加载适配器、插件或业务源码。
 * @feat snapshot.open 打开离线快照
 */
export function parse(json: string): GraphReader {
  return open(JSON.parse(json))
}
