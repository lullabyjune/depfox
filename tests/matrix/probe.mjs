// Launched by plain Node, without tsx. Import only the fixed, pure JS modules
// generated for this batch, never business sources, screen.tsx or DepFox.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

async function probe({ directory, origin }) {
  const load = (file) => import(pathToFileURL(join(directory, file)).href)
  try {
    const { value } = await load('native.mjs')
    if (origin) {
      const [file, name] = origin
      return value === (await load(file))[name] ? origin : 'different binding value'
    }
    return value.marker ?? value()
  } catch (error) {
    if (error instanceof SyntaxError && error.message.includes('conflicting star exports'))
      return 'ambiguous'
    if (error instanceof SyntaxError && error.message.includes('does not provide an export named'))
      return 'missing'
    return { error: String(error) }
  }
}

const cases = JSON.parse(readFileSync(0, 'utf8'))
const results = []
for (const entry of cases) results.push([entry.id, await probe(entry)])
process.stdout.write(JSON.stringify(results))
