import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

export const version = resolve(import.meta.dirname, '../../samples/corpus/v2')
type Index = Record<string, { sha256: string; files: number }>
type Entries = [string, string][]

export function digest(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function archive(name: string, base = version) {
  const index = JSON.parse(readFileSync(join(base, 'index.json'), 'utf8')) as Index
  assert(Object.hasOwn(index, name) && /^[a-z-]+$/.test(name), name)
  const bytes = gunzipSync(readFileSync(join(base, name + '.json.gz')), {
    maxOutputLength: 32 * 1024 * 1024,
  })
  assert.equal(digest(bytes), index[name]!.sha256, 'Frozen corpus changed: ' + name)
  const files = new Map<string, string>()
  const paths = new Set<string>()
  const entries = JSON.parse(bytes.toString()) as Entries
  for (const [path, body] of entries) {
    const parts = path.split('/')
    assert(
      parts.every(
        (part) =>
          /^[a-z0-9_.-]+$/i.test(part) && !part.endsWith('.') && part.toLowerCase() !== '.git',
      ),
      path,
    )
    assert(!paths.has(path.toLowerCase()), 'Duplicate path ' + path)
    assert.equal(typeof body, 'string')
    paths.add(path.toLowerCase())
    files.set(path, body)
  }
  assert.equal(files.size, index[name]!.files, name)
  return files
}

export function unpack(name: string, target: string, base = version) {
  const files = archive(name, base)
  mkdirSync(target)
  for (const [path, text] of files) {
    const dest = join(target, path)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, text, { flag: 'wx' })
  }
}
