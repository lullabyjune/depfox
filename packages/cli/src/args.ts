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
  return { command: positionals[0], ...values }
}
export function required(value: string | undefined, key: string) {
  if (!value) throw new Error('Missing --' + key)
  return value
}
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
  if (input.symbol || !input.line || !/^\d+(-\d+)?$/.test(input.line))
    throw new Error('Specify --symbol or --line N[-M]')
  const parts = input.line.split('-')
  const line = Number(parts[0])
  const end = Number(parts[1] ?? line)
  if (!Number.isSafeInteger(end) || line < 1 || line > end) throw new Error('Invalid line range')
  return { file, line, end }
}
