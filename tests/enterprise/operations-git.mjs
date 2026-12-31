import { isolatedReplay, semantic } from '../contracts/replay.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, writeFileSync, cpSync } from 'node:fs'
import { cli, git, commit, invoke } from './project.mjs'

const edits = {
  returnFreight: ['amount * 0.08', 'amount * 0.10'],
  refundPrincipal: ['approved) - restocking', 'approved) - Math.floor(restocking / 2)'],
}
function edit(project, row, id) {
  const [before, after] = edits[id]
  const file = join(project, row.file)
  const text = readFileSync(file, 'utf8')
  const parts = text.split(before)
  assert.equal(parts.length, 2, id)
  const line = parts[0].split('\n').length
  writeFileSync(file, parts.join(after))
  return { file: row.file, line, end: line }
}
function checkHit(hit, rows) {
  const pages = [...new Set(rows.flatMap((q) => q.pages))].sort()
  assert.equal(hit.status, 'matched')
  assert.deepEqual(hit.diagnostics, [])
  assert.deepEqual(hit.pages, pages)
  assert.deepEqual(
    hit.origins.map((o) => o.pages),
    rows.map((q) => q.pages),
  )
  assert.equal(
    hit.paths.length,
    rows.reduce((n, q) => n + q.pages.length, 0),
  )
  for (const [i, q] of rows.entries()) {
    const origin = hit.origins[i]
    assert.equal(origin.ids.length, 1)
    const paths = hit.paths.filter((p) => p.root === origin.ids[0])
    assert.deepEqual(paths.map((p) => p.mount.data.path).sort(), q.pages)
    for (const p of paths) {
      const s = p.path[0].symbol
      assert.deepEqual([s.file, s.name], [q.file, q.name])
    }
  }
}
function patch({ root, work, gold }, keys) {
  const label = keys.join('+')
  const project = join(work, 'git-' + label)
  cpSync(root, project, { recursive: true })
  git(project, 'init', '-q', '-b', 'main')
  const base = commit(project, 'Prior terms')
  const rows = keys.map((k) => gold.queries[k])
  const selectors = keys.map((k, i) => edit(project, rows[i], k))
  const head = commit(project, label)
  const snapshot = join(work, label + '.graph.json')
  const changes = join(work, label + '.changes.json')
  const build = invoke(work, 'snapshot', '--ref', 'HEAD', '--root', project, '-o', snapshot)
  assert.equal(build.meta.revision, head)
  const hit = semantic(invoke(work, 'consume', 'impact', '--root', project, '--base', base))
  writeFileSync(changes, JSON.stringify(hit.changes))
  assert.equal(hit.changes.mergeBase, base)
  assert.equal(hit.changes.head, head)
  assert.deepEqual(hit.changes.selectors, selectors)
  assert.deepEqual(
    hit.origins.map((o) => o.input),
    selectors,
  )
  checkHit(hit, rows)
  const offline = isolatedReplay(cli, snapshot, changes)
  assert.deepEqual(offline, hit)
  if (rows.length === 1) {
    const args = ['consume', 'impact', '--snapshot', snapshot, '--file', rows[0].file]
    checkHit(invoke(work, ...args, '--line', String(selectors[0].line)), rows)
    checkHit(invoke(work, ...args, '--declaration', rows[0].name), rows)
  }
  return {
    label,
    base,
    head,
    selectors,
    pages: hit.pages,
    paths: hit.paths.length,
    snapshot,
    changes,
  }
}

export function checkChanges(baseline) {
  const rows = [['refundPrincipal'], ['returnFreight'], ['returnFreight', 'refundPrincipal']].map(
    (ids) => patch(baseline, ids),
  )
  assert.deepEqual(
    rows.map((r) => [r.pages.length, r.paths]),
    [
      [9, 9],
      [8, 8],
      [12, 17],
    ],
  )
  assert.throws(
    () => isolatedReplay(cli, rows[1].snapshot, rows[0].changes),
    (e) => e.status === 1 && String(e.stderr).includes('Snapshot or revision mismatch'),
  )
  console.log('Verified Git, line, declaration, combined changes and offline replay')
  return rows
}
