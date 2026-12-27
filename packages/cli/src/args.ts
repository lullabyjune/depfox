import { parseArgs } from 'node:util'
import { posix } from 'node:path'
import type { Selector } from '@depfox/core'

export const help = `depfox build --root DIR --out graph.json [--scope DIR ...]
depfox impact|refs|components --snapshot graph.json --file PATH (--symbol NAME | --export NAME | --declaration NAME | --line N[-M])
depfox components --snapshot graph.json --page /path
depfox diff --root DIR --snapshot graph.json [--base REF] [--head REF] [--out changes.json]
depfox impact --snapshot graph.json --changes changes.json
Add --metrics to query commands to print timing and peak RSS on stderr.`

export function args(argv: string[]) {
  const str = { type: 'string' } as const
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      root: str,
      snapshot: str,
      out: str,
      scope: { ...str, multiple: true },
      file: str,
      symbol: str,
      declaration: str,
      export: str,
      line: str,
      page: str,
      changes: str,
      base: str,
      head: str,
      metrics: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (positionals.length > 1) throw new Error(help)
  const input = { command: positionals[0], ...values }
  if (input.command && !input.help) checkSource(input)
  return input
}

// 命令选定输入来源后，不允许静默丢弃另一份查询条件。尤其是 diff 和离线重放，
// 两者都使用 Impact，但前者读取 Git，后者只能读取已有变更文件。
function checkSource(input: ReturnType<typeof args>) {
  const selection = [input.file, input.symbol, input.export, input.declaration, input.line]
  const selected = selection.some((value) => value !== undefined)
  if (input.page !== undefined) {
    if (input.command !== 'components') throw new Error('--page requires components')
    if (selected) throw new Error('Choose a page or a selector')
    required(input.page, 'page')
  }
  if (input.changes !== undefined) {
    if (input.command !== 'impact') throw new Error('--changes requires impact')
    if (selected) throw new Error('Choose changes or a selector')
    required(input.changes, 'changes')
  }
  if (selected && (input.command === 'diff' || input.command === 'build'))
    throw new Error('Unexpected selector for ' + input.command)
}

export function required(value: string | undefined, key: string) {
  if (!value) throw new Error('Missing --' + key)
  return value
}
/** CLI 接受两种路径分隔符。快照按根目录相对路径和从 1 开始的闭区间索引。 */
export function selector(input: ReturnType<typeof args>): Selector {
  const file = posix.normalize(required(input.file, 'file').replaceAll('\\', '/'))
  if (
    [input.symbol, input.export, input.declaration, input.line].filter(
      (value) => value !== undefined,
    ).length !== 1
  )
    throw new Error('Choose one of --symbol, --export, --declaration or --line')
  if (input.export !== undefined) return { file, name: input.export, mode: 'export' }
  if (input.declaration) return { file, name: input.declaration, mode: 'declaration' }
  if (input.symbol) return { file, name: input.symbol }
  if (!input.line || !/^\d+(-\d+)?$/.test(input.line))
    throw new Error('Specify --symbol or --line N[-M]')
  const parts = input.line.split('-')
  const line = Number(parts[0])
  const end = Number(parts[1] ?? line)
  if (!Number.isSafeInteger(end) || line < 1 || line > end) throw new Error('Invalid line range')
  return { file, line, end }
}
