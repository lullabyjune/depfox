import { validate } from './validate.ts'
import { createReader, type GraphReader } from './reader.ts'
export * from './model.ts'
export * from './registry.ts'
export * from './extensions.ts'
export type { LanguageAdapter, LocalSummary, LinkedModule, LinkInput } from './language.ts'
export type { GraphReader } from './reader.ts'
export type { RangeEntries } from './range.ts'
export { changeSchema } from './schema.ts'
export { slot } from './links.ts'
export { precision, finalize, validate } from './validate.ts'

export function open(input: unknown): GraphReader {
  return createReader(validate(input))
}
export function parse(json: string): GraphReader {
  return open(JSON.parse(json))
}
