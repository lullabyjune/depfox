import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const dist = process.env.DEPFOX_CLI && dirname(process.env.DEPFOX_CLI)
const load = (file) =>
  import(
    dist ? pathToFileURL(join(dist, file + '.js')).href : '../../packages/cli/src/' + file + '.ts'
  )
const { parse } = await load('index')
const { features, build, gitRevision, changesSince } = await load('build')
const { replay } = await load('consumers/impact')

const file = 'orders.ts'
const plain = 'export function submit() { return 1 }\nexport function review() { return 2 }\n'
const note = '/** @feat order.submit 提交订单 */'
const tag = (declaration, name = '提交订单') => ({
  key: 'order.submit',
  name,
  line: 1,
  end: 1,
  declaration,
})

// Real commits let us distinguish a pure metadata edit from a mixed change on
// the same line. The old declaration cannot be recovered from the new graph.
function repository(initial) {
  const dir = mkdtempSync(join(tmpdir(), 'depfox-tags-'))
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.autocrlf=false',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'user.name=depfox-test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'core.hooksPath=' + join(dir, 'no-hooks'),
        ...args,
      ],
      { cwd: dir, encoding: 'utf8' },
    )
  function commit(code) {
    writeFileSync(join(dir, file), code)
    git('add', file)
    git('commit', '-qm', 'change')
  }
  git('init', '-q', '-b', 'main')
  commit(initial)
  return (code) => {
    commit(code)
    const graph = parse(JSON.stringify(build(dir, ['.'], gitRevision(dir), [features()]).snapshot))
    return replay(graph, changesSince(dir, graph, 'HEAD~1'))
  }
}

test('F06 · annotation changes retain both labels separately from executable behavior', () => {
  const compare = repository(plain)
  const marked = note + ' ' + plain
  const named = marked.replace('提交订单', '提交新订单')
  for (const [source, before, after] of [
    [marked, [], [tag('submit')]],
    [named, [tag('submit')], [tag('submit', '提交新订单')]],
    [plain, [tag('submit', '提交新订单')], []],
  ]) {
    const result = compare(source)
    assert.deepEqual(result.changes.metadata, [{ file, before, after, only: true }])
    assert.deepEqual(result.origins, [])
    assert.deepEqual(result.features, [])
  }
  const mixed = compare(marked.replace('return 1', 'return 3'))
  assert.deepEqual(mixed.changes.metadata, [
    { file, before: [], after: [tag('submit')], only: false },
  ])
  assert.deepEqual(mixed.features, ['order.submit'])
  const moved = compare(mixedSource())
  assert.deepEqual(moved.changes.metadata, [
    { file, before: [tag('submit')], after: [{ ...tag('review'), line: 2, end: 2 }], only: true },
  ])
  assert.deepEqual(moved.origins, [])
})
function mixedSource() {
  return plain
    .replace('return 1', 'return 3')
    .replace('export function review', note + ' export function review')
}

test('F06 · changing one label and a different implementation attributes only the latter', () => {
  const source =
    note +
    '\n' +
    plain.replace(
      'export function review',
      '/** @feat order.review 审核订单 */\nexport function review',
    )
  const compare = repository(source)
  const hit = compare(source.replace('提交订单', '提交新订单').replace('return 2', 'return 3'))
  assert.deepEqual(hit.changes.metadata, [
    { file, before: [tag('submit')], after: [tag('submit', '提交新订单')], only: false },
  ])
  assert.deepEqual(
    hit.origins.map((o) => o.input),
    [{ file, line: 4, end: 4 }],
  )
  assert.deepEqual(hit.features, ['order.review'])
  assert.deepEqual(hit.diagnostics, [])
})

test('F06 · adjacent inline labels cannot turn an unchanged implementation into an origin', () => {
  const source =
    note +
    ' ' +
    plain.replace(
      'export function review',
      '/** @feat order.review 审核订单 */ export function review',
    )
  const compare = repository(source)
  const hit = compare(source.replace('提交订单', '提交新订单').replace('return 2', 'return 3'))
  assert.deepEqual(
    hit.origins.map((o) => o.input),
    [{ file, line: 2, end: 2 }],
  )
  assert.deepEqual(hit.features, ['order.review'])
  assert.deepEqual(hit.diagnostics, [])
  const deleted = compare(source.slice(note.length + 1))
  assert.deepEqual(
    deleted.origins.map((o) => o.input),
    [{ file, line: 2, end: 2 }],
  )
  assert.deepEqual(deleted.features, ['order.review'])
  assert.deepEqual(deleted.diagnostics, [])
})
