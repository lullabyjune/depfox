import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolve as moduleURL } from 'import-meta-resolve'
import { failure, type Consumer } from '@depfox/core'

export type Option = {
  type: 'number' | 'string' | 'boolean'
  required?: boolean
  multiple?: boolean
  default?: unknown
  choices?: string[]
  description?: string
}
export type Options = Record<string, Option>
export interface Descriptor {
  description?: string
  options?: Options
  version?: 1
}
export interface Extension extends Consumer<Record<string, unknown>, unknown> {
  dispose?: () => void | Promise<void>
}
export type Definition = { cli: Descriptor; create: () => Extension; source: string }
export const builtins = ['impact', 'refs', 'components', 'graph']
export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
export function projectDirectory(cwd: string) {
  let packageRoot: string | undefined
  for (let dir = cwd; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'depfox.config.json')) || existsSync(join(dir, 'pnpm-workspace.yaml')))
      return dir
    if (existsSync(join(dir, 'package.json'))) packageRoot ??= dir
    if (dirname(dir) === dir) return packageRoot ?? cwd
  }
}
export function config(text: string | undefined, source: string) {
  try {
    const raw: unknown = text === undefined ? {} : JSON.parse(text)
    if (!object(raw)) throw new Error('Expected object')
    for (const key of Object.keys(raw)) {
      if (!['features', 'routes', 'consumers'].includes(key))
        throw new Error('Unknown setting ' + key)
      if (key !== 'consumers' && typeof raw[key] !== 'boolean')
        throw new Error('Expected boolean ' + key)
    }
    if (raw.consumers !== undefined && !object(raw.consumers)) throw new Error('Invalid consumers')
    for (const id of Object.keys(raw.consumers ?? {}))
      if (builtins.includes(id))
        throw new Error('Duplicate consumer ' + id + ' from builtin and ' + source)
    return {
      features: raw.features === true,
      routes: raw.routes !== false,
      consumers: raw.consumers ?? {},
    }
  } catch (e) {
    throw failure('Config ' + source, e)
  }
}
// Catalog discovery reads declarations only. It cannot turn a graph producer ID into executable code.
export function catalog(path: string, explicit: boolean) {
  const file = explicit || existsSync(path) ? readFileSync(path, 'utf8') : undefined
  const settings = config(file, path)
  const sources = new Map<string, string>()
  for (const [id, value] of Object.entries(settings.consumers)) {
    if (!/^[a-zA-Z][\w.-]*$/.test(id) || typeof value !== 'string' || !value.trim())
      throw new Error('Invalid consumer ' + id + ' in ' + path)

    sources.set(id, value)
  }
  return { sources, settings, file, path }
}
function validate(value: unknown): asserts value is Descriptor {
  if (!object(value) || (value.version !== undefined && value.version !== 1))
    throw new Error('Incompatible cli descriptor')
  if (value.description !== undefined && typeof value.description !== 'string')
    throw new Error('Invalid description')
  if (value.options === undefined) return
  if (!object(value.options)) throw new Error('Invalid cli options')
  for (const [key, opt] of Object.entries(value.options)) {
    if (
      !/^[a-zA-Z][\w-]*$/.test(key) ||
      !object(opt) ||
      !['string', 'boolean', 'number'].includes(String(opt.type))
    )
      throw new Error('Invalid option ' + key)
    for (const field of ['required', 'multiple'])
      if (opt[field] !== undefined && typeof opt[field] !== 'boolean')
        throw new Error('Invalid ' + field + ' for ' + key)
    if (
      opt.choices !== undefined &&
      (!Array.isArray(opt.choices) || !opt.choices.every((x) => typeof x === 'string'))
    )
      throw new Error('Invalid choices ' + key)
  }
}
function instance(value: unknown): Extension {
  if (!object(value) || typeof value.run !== 'function') throw new Error('Expected Consumer.run')
  if (value.dispose !== undefined && typeof value.dispose !== 'function')
    throw new Error('Invalid dispose')
  return value as unknown as Extension
}
/** @feat extensions.loading 加载业务查询扩展 */
export async function loadExtension(
  id: string,
  specifier: string,
  path: string,
): Promise<Definition> {
  const source = path + ' → ' + specifier
  try {
    // Resolve in the declaring project with ESM import conditions, even for a CLI installed elsewhere.
    const local = isAbsolute(specifier) || specifier.startsWith('.')
    const url = local
      ? pathToFileURL(resolve(dirname(path), specifier)).href
      : moduleURL(specifier, pathToFileURL(path).href)
    if (!url.startsWith('file:'))
      throw new Error('Only local tools and installed packages are supported')
    const mod: unknown = await import(url)
    if (!object(mod)) throw new Error('Invalid module')
    const descriptor = mod.cli ?? {}
    validate(descriptor)
    const factory = mod.create
    if (typeof factory === 'function')
      return { source, cli: descriptor, create: () => instance((factory as () => unknown)()) }
    const consumer = instance(mod.default)
    return { source, cli: descriptor, create: () => consumer }
  } catch (e) {
    throw failure('Consumer ' + id + ' from ' + source, e)
  }
}
