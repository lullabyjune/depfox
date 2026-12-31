import { isolatedReplay, semantic } from './contracts/replay.mjs'
import { existsSync } from 'node:fs'
import type { ReadSnapshot } from '@depfox/core'
import { verifyAnswer } from './contracts/evidence.mjs'
import { mkdirSync, copyFileSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import type { impact as queryImpact } from '@depfox/consumer-impact'
import type { components } from '@depfox/consumer-components'
import type { refs as queryRefs } from '@depfox/consumer-refs'

export const cli = resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js')
export function temporary() {
  return mkdtempSync(join(tmpdir(), 'depfox-'))
}
export function sample(name: string) {
  const root = temporary()
  cpSync('samples/' + name, root, { recursive: true })
  return root
}
export function replace(root: string, file: string, find: string, replacement: string) {
  const path = join(root, file)
  const before = readFileSync(path, 'utf8')
  if (!before.includes(find)) throw new Error('Missing fixture text ' + find)
  writeFileSync(path, before.replace(find, replacement))
}
export function invoke<T>(...args: string[]): T {
  const result: T = JSON.parse(
    execFileSync(process.execPath, [cli, ...(args[0] === 'snapshot' ? [] : ['consume']), ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
    }),
  ) as T
  const index = args.indexOf('--snapshot')
  if (index >= 0)
    verifyAnswer(JSON.parse(readFileSync(args[index + 1]!, 'utf8')) as ReadSnapshot, result)
  return result
}
export function build(root: string, ...options: string[]) {
  const file = join(temporary(), 'graph.json')
  const summary = invoke<Pick<ReadSnapshot, 'meta' | 'diagnostics'>>(
    'snapshot',
    ...(existsSync(join(root, '.git')) && root !== '.' ? ['--ref', 'HEAD'] : []),
    '--root',
    root,
    '-o',
    file,
    ...options.map((v, i) => (options[i - 1] === '--scope' ? resolve(root, v) : v)),
  )
  return { file, summary }
}
type Output = { refs: ReturnType<typeof queryRefs>; impact: ReturnType<typeof queryImpact> }
type Selection = [snapshot: string, file: string, name: string | number]
function ask<K extends keyof Output>(command: K, ...[snapshot, file, name]: Selection) {
  return invoke<Output[K]>(
    command,
    '--snapshot',
    snapshot,
    '--file',
    file,
    typeof name === 'string' ? '--symbol' : '--line',
    String(name),
  )
}
export const impact = (...args: Selection) => ask('impact', ...args)
export const refs = (...args: Selection) => ask('refs', ...args)
export const page = (snapshot: string, name: string) =>
  invoke<ReturnType<typeof components>>('components', '--snapshot', snapshot, '--page', name)
export function diff(root: string, snapshot: string, base: string, out?: string) {
  const g = JSON.parse(readFileSync(snapshot, 'utf8')) as ReadSnapshot
  const scopes = g.meta.roots.flatMap((path) => ['--scope', resolve(root, path)])
  const answer = semantic(invoke('impact', '--root', root, '--base', base, ...scopes))
  verifyAnswer(g, answer)
  if (out) writeFileSync(out, JSON.stringify(answer.changes))
  return answer
}
export function replayFrom(snapshot: string, out: string) {
  return isolatedReplay(cli, snapshot, out)
}
export function isolated(file: string) {
  return (...args: string[]): unknown => {
    const dir = temporary()
    const consumer = args[0]!
    assertConsumer(consumer)
    mkdirSync(join(dir, 'consumers'))
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
    copyFileSync(
      join(dirname(cli), 'consumers', consumer + '.js'),
      join(dir, 'consumers', consumer + '.js'),
    )
    copyFileSync(cli, join(dir, 'query.mjs'))
    copyFileSync(file, join(dir, 'graph.json'))
    // No permission to read sources or dependencies, or to start Git.
    return JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--permission',
          '--allow-fs-read=' + dir,
          'query.mjs',
          'consume',
          ...args,
          '--snapshot',
          'graph.json',
        ],
        { encoding: 'utf8', cwd: dir, env: { ...process.env, NODE_OPTIONS: '' } },
      ),
    ) as unknown
  }
}
function assertConsumer(id: string) {
  if (!['impact', 'refs', 'components'].includes(id))
    throw new Error('Unknown offline consumer ' + id)
}
