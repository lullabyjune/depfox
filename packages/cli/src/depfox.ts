import { readFileSync, writeFileSync } from 'node:fs'
import { parse, type GraphReader } from '@depfox/core'
import { consume } from './index.ts'
import { args, required, selector, help } from './args.ts'

type Input = ReturnType<typeof args>
type Command = (g: GraphReader, input: Input) => unknown

async function runImpact(g: GraphReader, input: Input) {
  const { impact, replay } = await import('./consumers/impact.js')
  if (input.command === 'diff') {
    const { changesSince } = await import('./producer.js')
    const changes = changesSince(input.root ?? '.', g, input.base, input.head)
    if (input.out) writeFileSync(input.out, JSON.stringify(changes), { flag: 'wx' })
    return replay(g, changes)
  }
  if (input.changes) return replay(g, JSON.parse(readFileSync(input.changes, 'utf8')))
  return impact(g, [selector(input)])
}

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
  const hasSelection = [input.file, input.symbol, input.export, input.declaration, input.line].some(
    (value) => value !== undefined,
  )
  if (input.page && hasSelection) throw new Error('Choose a page or a selector')
  if (input.changes && hasSelection) throw new Error('Choose changes or a selector')
  const entries = Object.entries(commands).map(([id, run]) => ({
    id,
    source: 'depfox/consumers/' + id,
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

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
