// A downstream team wants a usage breakdown, independently of any built-in Consumer.
// This process can read only this program, the SDK entry and the snapshot.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const [sdk, snapshot] = process.argv.slice(2)
const { parse, consume } = await import(pathToFileURL(sdk).href)
const graph = parse(readFileSync(snapshot, 'utf8'))

function usageByFile(graph) {
  const answer = {}
  for (const file of graph.snapshot.files) {
    const target = graph.declarations(file.file).find((s) => s.name === 'Source')
    if (!target) continue
    const occurrences = graph
      .references(target.id)
      .filter((r) => ['read', 'jsx', 'call'].includes(r.usage))
    answer[file.file] = occurrences.map((r) => [
      r.file,
      graph.symbol(r.owner).name,
      r.line,
      r.usage,
    ])
  }
  return answer
}
const usage = { id: 'usage', source: 'offline client', create: () => ({ run: usageByFile }) }
console.log(JSON.stringify(consume(graph, [usage], 'usage')))
