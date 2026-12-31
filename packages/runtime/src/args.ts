import { parseArgs, type ParseArgsConfig } from 'node:util'
import { isAbsolute, resolve, relative, sep } from 'node:path'
import type { Selector } from '@depfox/core'
import type { Options, Option } from './extensions.ts'

const flag = { type: 'boolean' } as const
const str = { type: 'string' } as const
const control = {
  root: str,
  config: str,
  ref: str,
  snapshot: str,
  scope: { ...str, multiple: true },
  format: str,
  output: { ...str, short: 'o' },
  'json-out': str,
  'graph-out': str,
  'text-out': str,
  verbose: flag,
  metrics: flag,
  help: { ...flag, short: 'h' },
} as const
const selectors = { file: str, symbol: str, export: str, declaration: str, line: str }
export const official: Record<string, Options> = {
  impact: { ...selectors, base: str, head: str, worktree: flag },
  refs: selectors,
  components: { ...selectors, page: str },
  graph: { file: str, symbol: str, depth: { type: 'number' } },
}
export type Values = Record<string, unknown>
// ESM permits string-named exports, including the empty name (L20).
function convert(name: string, opt: Option, v: unknown): unknown {
  if (opt.multiple) {
    if (!Array.isArray(v)) throw new Error('Expected list for --' + name)
    return v.map((entry: unknown) => convert(name, { ...opt, multiple: false }, entry))
  }
  if (opt.type === 'number' && typeof v === 'string' && v.trim()) v = Number(v)
  if (
    typeof v !== opt.type ||
    (typeof v === 'number' && !Number.isFinite(v)) ||
    (name !== 'export' && typeof v === 'string' && !v.trim())
  )
    throw new Error('Expected ' + opt.type + ' for --' + name)
  if (opt.choices && !opt.choices.includes(String(v)))
    throw new Error('Invalid choice for --' + name)
  return v
}
export function parseOptions(args: string[], fields: Options) {
  const options: NonNullable<ParseArgsConfig['options']> = { ...control }
  for (const [key, option] of Object.entries(fields)) {
    if (Object.hasOwn(options, key)) throw new Error('Conflicting option --' + key)
    options[key] = {
      type: option.type === 'boolean' ? 'boolean' : 'string',
      multiple: !!option.multiple,
    }
  }
  const { values, tokens } = parseArgs({ args, options, tokens: true })
  const seen = new Set<string>()
  for (const token of tokens) {
    if (token.kind !== 'option' || options[token.name]?.multiple) continue
    if (seen.has(token.name)) throw new Error('Duplicate --' + token.name)
    seen.add(token.name)
  }
  const input: Values = Object.create(null) as Values
  for (const [key, opt] of Object.entries(fields)) {
    const value = values[key] ?? opt.default
    if (value !== undefined) input[key] = convert(key, opt, value)
    if (value === undefined && opt.required) throw new Error('Missing --' + key)
  }
  type Flags = { [K in keyof typeof control]?: string }
  type Params = Omit<Flags, 'scope' | 'verbose' | 'help' | 'metrics'> & {
    scope?: string[]
    verbose?: boolean
    help?: boolean
    metrics?: boolean
  }
  for (const [key, v] of Object.entries(values))
    if ((Object.hasOwn(control, key) && v === '') || (Array.isArray(v) && v.includes('')))
      throw new Error('Missing --' + key)
  return { input, flags: values as Params }
}
// Inspect just the control plane before resolving consumer-specific flags.
export function discovery(args: string[]) {
  const { values } = parseArgs({ args, options: control, strict: false, allowPositionals: true })
  return {
    root: typeof values.root === 'string' ? values.root : undefined,
    config: typeof values.config === 'string' ? values.config : undefined,
    offline: values.snapshot !== undefined,
    help: values.help,
  }
}
export function canonical(file: string, root: string, cwd: string) {
  const normalized = file.replaceAll('\\', '/')
  const part = relative(root, resolve(cwd, normalized))
  if (part === '..' || part.startsWith('..' + sep) || isAbsolute(part))
    throw new Error('Path outside project: ' + file)
  return part.split(sep).join('/') || '.'
}
export function selection(input: Values, file: string, whole: boolean): Selector {
  const { symbol, export: exit, declaration, line } = input
  const count = [exit, symbol, declaration, line].filter((x) => x !== undefined).length
  if (!count && whole) return { file, mode: 'file' }
  if (count !== 1) throw new Error('Choose one of --symbol, --export, --declaration or --line')
  if (typeof exit === 'string') return { file, name: exit, mode: 'export' }
  if (typeof symbol === 'string') return { file, name: symbol }
  if (typeof declaration === 'string') return { file, name: declaration, mode: 'declaration' }
  if (typeof line !== 'string' || !/^\d+(-\d+)?$/.test(line)) throw new Error('Invalid line range')
  const [first, last = first] = line.split('-').map(Number)
  if (!first || !last || !Number.isSafeInteger(last) || last < first)
    throw new Error('Invalid line range')
  return { file, line: first, end: last }
}
