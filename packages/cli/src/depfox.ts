import { runQuery } from './runtime.ts'
import { deliver } from './output.ts'

async function main() {
  const task = await runQuery(process.argv.slice(2))
  if (typeof task === 'string') {
    console.log(task)
    return
  }
  const stdout = await deliver(task, !!process.stdout.isTTY)
  if (task.flags.metrics) console.error(JSON.stringify(task.metrics))
  if (stdout !== undefined) console.log(stdout)
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
