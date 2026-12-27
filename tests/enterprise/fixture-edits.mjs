// Edits are only applied to private copies. Each source anchor, removed
// consumer and page-set change must be unambiguous.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'

export function edit(root, file, ...patches) {
  const path = join(root, file)
  let source = readFileSync(path, 'utf8')
  for (const [before, after] of patches) {
    assert.equal(source.split(before).length, 2, file + ' ' + before)
    assert.notEqual(before, after)
    source = source.replace(before, () => after)
  }
  writeFileSync(path, source)
}
export function remove(row, owner) {
  const index = row.uses.findIndex((r) => r.owner === owner)
  assert(index >= 0, owner)
  row.uses.splice(index, 1)
}
export function changePages(row, drop, add) {
  if (drop) {
    assert(row.pages.includes(drop))
    row.pages.splice(row.pages.indexOf(drop), 1)
  }
  if (add) {
    assert(!row.pages.includes(add))
    row.pages.push(add)
  }
  row.pages.sort()
}
