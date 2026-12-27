import { readFileSync, writeFileSync } from 'node:fs'
import { parse, type GraphReader } from '@depfox/core'
import { consume } from './index.ts'
import { args, required, selector, help } from './args.ts'

type Input = ReturnType<typeof args>
type Command = (g: GraphReader, input: Input) => unknown

async function runImpact(g: GraphReader, input: Input) {
  const { impact, replay } = await import('./consumers/impact.js')
  if (input.command === 'diff') {
    // Git 只负责生成输入。即时查询和把 changes.json 带到另一台机器时走同一套校验。
    const { changesSince } = await import('./producer.js')
    const changes = changesSince(input.root ?? '.', g, input.base, input.head)
    if (input.out) writeFileSync(input.out, JSON.stringify(changes), { flag: 'wx' })
    return replay(g, changes)
  }
  if (input.changes) return replay(g, JSON.parse(readFileSync(input.changes, 'utf8')))
  return impact(g, [selector(input)])
}

// 注册时只保留加载入口。查询进程可以只部署 CLI、目标 Consumer 和快照，
// 无须访问未选中的 Consumer、语言适配器或构图插件。
const commands: Record<string, Command> = {
  impact: runImpact,
  async refs(g, input) {
    const { refs } = await import('./consumers/refs.js')
    return refs(g, [selector(input)])
  },
  async components(g, input) {
    const { components } = await import('./consumers/components.js')
    return components(g, input.page ?? selector(input))
  },
}

function run(g: GraphReader, input: Input) {
  const entries = Object.entries(commands).map(([id, run]) => ({
    id,
    source: '@nightyang/depfox/consumers/' + id,
    create: () => ({ run }),
  }))
  return consume(
    g,
    entries,
    input.command === 'diff' ? 'impact' : required(input.command, 'command'),
    input,
  )
}

async function main() {
  const input = args(process.argv.slice(2))
  if (input.help || !input.command) {
    console.log(help)
    return
  }
  if (input.command === 'build') {
    const { produce } = await import('./producer.js')
    console.log(JSON.stringify(produce(input.root ?? '.', required(input.out, 'out'), input.scope)))
    return
  }
  // 单独记录打开快照的成本，避免重读、验证和建索引的时间被算入查询。
  const start = performance.now()
  const graph = parse(readFileSync(required(input.snapshot, 'snapshot'), 'utf8'))
  const opened = performance.now()
  const openPeakKiB = process.resourceUsage().maxRSS
  const result = await run(graph, input)
  const queried = performance.now()
  if (input.metrics)
    console.error(
      JSON.stringify({
        openMs: opened - start,
        openPeakKiB,
        queryMs: queried - opened,
        queryPeakKiB: process.resourceUsage().maxRSS,
      }),
    )
  console.log(JSON.stringify(result))
}

// 分析缺口随结构化结果输出。只有命令本身无法完成时才以非零状态退出。
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
