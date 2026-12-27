import { Buffer } from 'node:buffer'
// Explicit maintenance only. Freeze UTF-8 bytes, never run DepFox or record its output.
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { archive, digest, unpack } from '../../tests/corpus/assets.ts'

const groups = [
  'positive-corpus',
  'semantic',
  'mesh',
  'boundary',
  'git-fixtures',
  'mesh-patches',
  'esm',
  'graph',
]
const [action, output, source] = process.argv.slice(2)
assert(
  ['unpack', 'freeze'].includes(action) && output,
  'unpack NEW_DIR | freeze NEW_VERSION_DIR REVIEWED_DIR',
)
const dir = resolve(output)
mkdirSync(dir)
if (action === 'unpack') {
  for (const name of groups) unpack(name, join(dir, name))
}
if (action === 'freeze') {
  const index = {}
  for (const name of groups) {
    const root = join(resolve(source), name)
    const paths = readdirSync(root, { recursive: true, withFileTypes: true })
    assert(paths.every((d) => d.isDirectory() || d.isFile()))
    const files = paths
      .filter((d) => d.isFile())
      .map((d) =>
        join(d.parentPath, d.name)
          .slice(root.length + 1)
          .split(sep)
          .join('/'),
      )
      .sort()
    const entries = files.map((path) => {
      const bytes = readFileSync(join(root, path))
      assert(bytes.equals(Buffer.from(bytes.toString())), path)
      return [path, bytes.toString()]
    })
    const raw = Buffer.from(JSON.stringify(entries))
    index[name] = { files: files.length, sha256: digest(raw) }
    writeFileSync(join(dir, name + '.json.gz'), gzipSync(raw, { level: 9 }), { flag: 'wx' })
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify(index, null, 2) + '\n', { flag: 'wx' })
  for (const name of groups) archive(name, dir)
}
