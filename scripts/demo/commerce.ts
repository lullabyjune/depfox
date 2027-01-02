import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { impact } from '@depfox/consumer-impact'
import type { refs } from '@depfox/consumer-refs'
import type { components } from '@depfox/consumer-components'

export const root = 'samples/showcase/commerce'
export const rates = 'packages/pricing/rates.ts'
export const button = 'packages/payments/PaymentButton.tsx'
export const entry = 'packages/payments/index.ts'

type Results = {
  impact: ReturnType<typeof impact>
  refs: ReturnType<typeof refs>
  components: ReturnType<typeof components>
}

export type Commerce = ReturnType<typeof analyzeCommerce>

// Each question starts in the snapshot directory. Only the CLI, its consumer and
// the snapshot are readable. In particular the child can't read the sample or run Git.
function offline(cli: string, snapshot: string) {
  return function ask<K extends keyof Results>(command: K, ...args: string[]) {
    const consumer = join(dirname(cli), 'consumers', command + '.js')
    const stdout = execFileSync(
      process.execPath,
      [
        '--permission',
        '--allow-fs-read=' + cli,
        '--allow-fs-read=' + consumer,
        '--allow-fs-read=' + snapshot,
        cli,
        'consume',
        command,
        '--snapshot',
        snapshot,
        ...args,
      ],
      { cwd: dirname(snapshot), encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } },
    )
    const result = JSON.parse(stdout) as Results[K]
    // Never turn a partial result into a clean illustration.
    if (result.status !== 'matched') {
      throw new Error(
        `${command} ${args.join(' ')}: ${result.status} ${JSON.stringify(result.diagnostics)}`,
      )
    }
    return result
  }
}

export function analyzeCommerce(cli = resolve('packages/cli/dist/depfox.js')) {
  const snapshot = join(mkdtempSync(join(tmpdir(), 'depfox-commerce-')), 'graph.json')
  execFileSync(process.execPath, [cli, 'snapshot', '--root', root, '-o', snapshot])
  const ask = offline(cli, snapshot)
  return {
    snapshot,
    discount: ask('impact', '--file', rates, '--line', '2'),
    shipping: ask('impact', '--file', rates, '--line', '6'),
    implementation: ask('impact', '--file', button, '--symbol', 'PaymentButton'),
    publicEntry: ask('impact', '--file', entry, '--export', 'PayNow'),
    uses: ask('refs', '--file', button, '--symbol', 'PaymentButton'),
    checkout: ask('components', '--page', '/checkout'),
  }
}

// 快速开始和首页动图共用同一条 CLI 查询。每次演示有独立的快照目录，重复运行不会覆盖旧报告。
export function writeDemoReports(snapshot: string, cli = resolve('packages/cli/dist/depfox.js')) {
  const dir = dirname(snapshot)
  const impact = join(dir, 'impact.html')
  const graph = join(dir, 'graph.html')
  execFileSync(
    process.execPath,
    [
      cli,
      'consume',
      'impact',
      '--snapshot',
      snapshot,
      '--file',
      rates,
      '--line',
      '2',
      '--format',
      'html',
      '-o',
      impact,
      '--graph-out',
      graph,
    ],
    { cwd: dir },
  )
  return { impact, graph }
}

export function location(site: { file: string; line: number }) {
  return `${site.file}:${site.line}`
}

export function describeImpact(result: Results['impact']) {
  return result.paths
    .map(({ mount, path }) => {
      const chain = path.map((step) => step.symbol.name).join(' → ')
      return `  ${mount.data.path.padEnd(12)} ${chain}  (${location(mount)})`
    })
    .join('\n')
}
