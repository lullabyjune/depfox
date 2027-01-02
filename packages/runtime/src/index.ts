import { inputFor, offlinePath } from './input.ts'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { Registry, failure, type GraphReader, type Changes, type Selector } from '@depfox/core'
import { canonical, discovery, official, parseOptions, type Values } from './args.ts'
import {
  builtins,
  catalog,
  config,
  loadExtension,
  projectDirectory,
  type Definition,
  type Extension,
} from './extensions.ts'
export type { Descriptor, Option, Extension } from './extensions.ts'
export type Comparison = {
  base?: string | undefined
  head?: string | undefined
  worktree?: boolean | undefined
}
export type SourceRequest = {
  root: string
  scope?: string[] | undefined
  git?: Comparison | undefined
  ref?: string | undefined
}
type Prepared = { config: string | undefined }
type Analysis = { graph: GraphReader; changes?: Changes; parseMs?: number; linkMs?: number }
export type BuiltinInput = {
  selector?: Selector
  page?: string
  comparison?: Comparison
  graph?: { file?: string; name?: string; depth?: number }
}
export interface Host<P extends Prepared> {
  version: string
  root: (cwd: string) => Promise<string | undefined>
  open: (path: string) => GraphReader
  prepare: (request: SourceRequest) => Promise<P>
  build: (plan: P, plugins: { features: boolean; routes: boolean }) => Promise<Analysis>
  query: (id: string, input: BuiltinInput, changes?: Changes, report?: boolean) => Extension
}
const help = [
  'depfox snapshot -o graph.json [--ref REF]',
  'depfox consume <id> [--root DIR] [--scope PATH ...] [--snapshot FILE] [--config FILE]',
  'depfox consume impact [--base REF [--head REF | --worktree]]',
  'depfox consume --list | depfox consume <id> --help | depfox doctor',
  'Output: --format text|json|html -o FILE  --json-out FILE --text-out FILE --graph-out FILE',
  'Evidence: --verbose --metrics. Offline queries use snapshot-relative paths.',
].join('\n')
async function invoke(def: Definition, id: string, g: GraphReader, input: Values) {
  const registry = new Registry<Extension>('consumer')
  let cleanup: Promise<void> | void = undefined
  registry.register({
    id,
    ...def,
    dispose: (instance) => {
      cleanup = instance.dispose?.()
    },
  })
  const dispose = async () => {
    registry.dispose()
    // The registry adds context to synchronous failures. A rejected cleanup
    // promise settles after the registry has already released its references.
    try {
      await cleanup
    } catch (cause) {
      throw failure('dispose consumer ' + id + ' from ' + def.source, cause)
    }
  }
  let result: unknown
  try {
    result = await registry.get(id).run(g, input)
  } catch (cause) {
    const error = failure('Consumer ' + id + ' from ' + def.source, cause)
    try {
      await dispose()
    } catch (e) {
      throw new AggregateError([error, e], error.message + '\n' + String(e))
    }
    throw error
  }
  await dispose()
  return result
}
type Flags = ReturnType<typeof parseOptions>['flags']
function validateFlags(command: string, id: string, flags: Flags, custom: boolean) {
  if (flags.snapshot && (command !== 'consume' || flags.root || flags.ref || flags.scope))
    throw new Error('--snapshot conflicts with online source options')
  if (command === 'snapshot' && !flags.output) throw new Error('Missing --output')
  if (flags['graph-out'] && id !== 'impact') throw new Error('--graph-out requires impact')
  if (flags.format && !['text', 'json', 'html'].includes(flags.format))
    throw new Error('Unknown format ' + flags.format)
  if (flags.format === 'html' && !['impact', 'graph'].includes(id))
    throw new Error('No html renderer for ' + id)
  if (custom && (flags.format === 'text' || flags['text-out']))
    throw new Error('No text renderer for ' + id)
  if (command === 'snapshot' && (flags.format || flags['text-out'] || flags['json-out']))
    throw new Error('snapshot writes only a graph')
}
function usage(id: string, description: string, options: Record<string, unknown>) {
  return [help, id + ' ' + description, ...Object.keys(options).map((k) => '  --' + k)].join('\n')
}
function location(args: string[], cwd: string, offline: boolean, gitRoot?: string) {
  if (offline) return cwd
  const { root } = discovery(args)
  if (root) return resolve(cwd, root)
  return gitRoot ?? projectDirectory(cwd)
}
function fingerprint(id: string, graph: GraphReader, input: unknown) {
  const identity = JSON.stringify([id, graph.meta.snapshotId, input])
  return { consumer: id, id: createHash('sha256').update(identity).digest('hex') }
}
export type Execution = {
  id: string
  custom: boolean
  flags: Flags
  root: string
  graph: GraphReader
  result: unknown
  metrics: Record<string, number>
}
/** Planning precedes source discovery. Offline execution never asks the host for a Git root. */
export async function execute<P extends Prepared>(
  host: Host<P>,
  argv: readonly string[],
  cwd = process.cwd(),
): Promise<Execution | string> {
  const task = await plan(host, argv, cwd)
  if (typeof task === 'string') return task
  const { command, id, root, custom, ext, tools, input, flags, query, request, override } = task
  const start = performance.now()
  const data = flags.snapshot
    ? { graph: host.open(resolve(cwd, flags.snapshot)) }
    : await analyze(host, request, override)
  const { graph, changes } = data
  const opened = performance.now()
  const openPeakKiB = process.resourceUsage().maxRSS
  const report = id === 'impact' && (flags.format === 'html' || !!flags['graph-out'])
  const result = await answer(host, id, query, ext, input, data, root, report, tools?.sources)
  const metrics = {
    openMs: opened - start,
    openPeakKiB,
    queryMs: performance.now() - opened,
    queryPeakKiB: process.resourceUsage().maxRSS,
    parseMs: data.parseMs ?? 0,
    linkMs: data.linkMs ?? 0,
  }
  if (command === 'snapshot' || id === 'doctor' || custom)
    return { id, root, flags, custom, graph, result, metrics }
  const provenance = { query: fingerprint(id, graph, changes ?? query), source: graph.meta.source }
  return {
    id,
    root,
    flags,
    custom,
    graph,
    result: { ...(result as object), ...provenance },
    metrics,
  }
}

async function analyze<P extends Prepared>(
  host: Host<P>,
  request: SourceRequest,
  override?: { features: boolean; routes: boolean },
): Promise<Analysis> {
  const plan = await host.prepare(request)
  const settings = override ?? config(plan.config, 'depfox.config.json')
  return host.build(plan, { features: settings.features, routes: settings.routes })
}
function answer<P extends Prepared>(
  host: Host<P>,
  id: string,
  q: BuiltinInput,
  ext: Definition | undefined,
  input: Values,
  data: Analysis,
  root: string,
  report: boolean,
  sources?: Map<string, string>,
) {
  const { graph, changes } = data
  const s = graph.snapshot
  const counts = {
    meta: s.meta,
    files: s.files.length,
    symbols: s.symbols.length,
    edges: s.edges.length,
    references: s.references.length,
    diagnostics: s.diagnostics,
  }
  if (id === 'snapshot') return counts
  if (id === 'doctor')
    return {
      ...counts,
      root,
      facts: s.facts.length,
      consumers: [...builtins, ...(sources?.keys() ?? [])],
      tips: [...new Set(s.diagnostics.map((d) => d.code))].map(
        (code) => code + ': inspect file and line in diagnostics; check scope and module entries',
      ),
    }
  const def = ext ?? {
    source: 'builtin',
    cli: {},
    create: () => host.query(id, q, changes, report),
  }
  return invoke(def, id, graph, input)
}
async function plan<P extends Prepared>(host: Host<P>, argv: readonly string[], cwd: string) {
  const [command, ...args] = argv
  if (!command || ['--help', '-h'].includes(command)) return help
  if (command === '--version') return host.version
  if (!['consume', 'snapshot', 'doctor'].includes(command))
    throw new Error('Unknown command ' + command)
  const id = command === 'consume' ? args.shift() : command
  if (!id || ['--help', '-h'].includes(id)) return help
  const first = discovery(args)
  const offline = first.offline
  const cold = first.help || id === '--list'
  const root = location(
    args,
    cwd,
    offline,
    offline || cold || first.root ? undefined : await host.root(cwd),
  )
  if (command === 'consume' && ['doctor', 'snapshot'].includes(id))
    throw new Error('Reserved consumer ' + id)
  const custom = command === 'consume' && !builtins.includes(id) && id !== '--list'
  const path = first.config ? resolve(cwd, first.config) : join(root, 'depfox.config.json')
  const useCatalog = first.config || (!offline && (custom || cold || id === 'doctor'))
  const tools = useCatalog ? catalog(path, !!first.config) : undefined
  if (id === '--list')
    return [
      ...builtins.map((k) => k + ' (builtin)'),
      ...Array.from(tools?.sources ?? [], ([k, v]) => k + ' (' + v + ')'),
    ].join('\n')
  const spec = tools?.sources.get(id)
  if (custom && !spec) throw new Error('Unknown consumer ' + id + ' in ' + path)
  const ext = spec ? await loadExtension(id, spec, path) : undefined
  const fields = ext?.cli.options ?? official[id] ?? {}
  if (first.help) return usage(id, ext?.cli.description ?? '', fields)
  const { input, flags } = parseOptions(args, fields)
  validateFlags(command, id, flags, custom)
  const normalize = (p: string) => (offline ? offlinePath(p) : canonical(p, root, cwd))
  const query = command === 'consume' && !custom ? inputFor(id, input, normalize, offline) : {}
  if (flags.ref && query.comparison)
    throw new Error('--ref requires a selector, not a Git comparison')
  const request = {
    root,
    ref: flags.ref,
    scope: flags.scope?.map(normalize),
    git: query.comparison,
  }

  return {
    command,
    id,
    root,
    custom,
    ext,
    tools,
    input,
    flags,
    query,
    request,
    override: first.config ? tools?.settings : undefined,
  }
}
