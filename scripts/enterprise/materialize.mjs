// Explicit maintenance command. Never generate application code in a normal test.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { sources } from './workflows.mjs'
import { digest } from '../../tests/corpus/assets.ts'

const [profile, output] = process.argv.slice(2)
assert(
  output && ['freeze', 'capacity', 'pilot', 'wide', 'wide23', 'wide24', 'high'].includes(profile),
  'profile NEW_DIRECTORY',
)
const dir = resolve(output)
mkdirSync(dir)
function save(path, content) {
  const file = join(dir, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, { flag: 'wx' })
}
function freeze() {
  const files = [...sources('daily')]
  const bytes = Buffer.from(JSON.stringify(files))
  save('workflows.json.gz', gzipSync(bytes, { level: 9 }))
  const index = { workflows: { files: files.length, sha256: digest(bytes) } }
  save('index.json', JSON.stringify(index, null, 2) + '\n')
}
function materialize() {
  cpSync(resolve('samples/react-enterprise/system'), dir, {
    recursive: true,
    force: false,
    errorOnExist: true,
  })
  const hash = createHash('sha256')
  for (const [path, source] of sources(profile)) {
    hash.update(JSON.stringify([path, source]))
    save(path, source)
  }
  console.log(profile, dir, hash.digest('hex'))
}
if (profile === 'freeze') freeze()
if (profile !== 'freeze') materialize()
