import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const binary = resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js')
const directory = () => mkdtempSync(join(tmpdir(), 'depfox-工具-'))
function write(root, path, contents) {
  const file = join(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, contents)
  return file
}
const stats = `
export const cli={description:'Find business declarations',options:{
  prefix:{type:'string',required:true},limit:{type:'number',default:10},only:{type:'boolean'}
}}
export default { async run(graph,{prefix,limit,only}) {
  await Promise.resolve()
  return {only,limit,names:graph.snapshot.symbols.filter(s=>s.file.startsWith(prefix+'/')).map(s=>s.name)}
} }`
function fixture() {
  const root = directory(),
    output = directory()
  write(root, 'src/model.ts', 'export const price=42\nexport const freight=4')
  write(root, 'package.json', '{"private":true}')
  write(root, 'other.ts', 'export const ignored=81')
  write(root, 'tools/local module.mjs', stats)
  write(
    root,
    'node_modules/@biz/stat/package.json',
    JSON.stringify({ name: '@biz/stat', type: 'module', exports: { import: './main.js' } }),
  )
  write(root, 'node_modules/@biz/stat/main.js', stats)
  write(root, 'poison.mjs', "throw new Error('UNSELECTED MODULE EXECUTED')")
  write(
    root,
    'depfox.config.json',
    JSON.stringify({
      consumers: {
        stats: './tools/local module.mjs',
        npmstats: '@biz/stat',
        poison: './poison.mjs',
        absent: './absent.mjs',
        invalid: './invalid.mjs',
        fail: './fail.mjs',
      },
    }),
  )
  write(root, 'invalid.mjs', 'export default {}')
  write(
    root,
    'fail.mjs',
    `export const cli={options:{}}
    export default {async run(){throw new Error('query broke')},dispose(){throw new Error('cleanup broke')}}`,
  )
  function call(...args) {
    const r = spawnSync(process.execPath, [binary, ...args], {
      cwd: join(root, 'src'),
      encoding: 'utf8',
    })
    assert.ifError(r.error)
    return r
  }
  function read(...args) {
    const result = call(...args)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  function fails(pattern, ...args) {
    const result = call(...args)
    assert.notEqual(result.status, 0, args.join(' '))
    assert.match(result.stderr, pattern)
    assert.equal(result.stdout, '')
  }
  return { root, output, call, read, fails }
}

test('R01 R02 · nested working directory, import-only package, no eager extension loading', () => {
  const { call, read } = fixture()
  const list = call('consume', '--list')
  assert.equal(list.status, 0, list.stderr)
  assert.match(list.stdout, /poison/)
  assert.match(call('consume', 'stats', '--help').stdout, /--prefix/)
  for (const id of ['stats', 'npmstats']) {
    const output = read('consume', id, '--prefix', 'src', '--limit', '2', '--only')
    assert.deepEqual(
      output,
      { only: true, limit: 2, names: ['price', 'freight'] },
      'runtime.explicit',
    )
  }
  assert.equal(read('consume', 'refs', '--file', 'model.ts', '--symbol', 'price').status, 'zero')
})

test('R03 · distinguish loading, setup, invalid requests, and execution with cleanup failure', () => {
  const { fails, root } = fixture()
  for (const [id, re] of [
    ['absent', /absent.*depfox.config/s],
    ['invalid', /invalid.*run/s],
    ['fail', /query broke.*cleanup broke/s],
    ['poison', /UNSELECTED MODULE EXECUTED/],
    ['missing', /Unknown consumer/],
  ])
    fails(re, 'consume', id)
  fails(/prefix/, 'consume', 'stats')
  fails(/limit/, 'consume', 'stats', '--prefix', 'src', '--limit', 'NaN')
  fails(/unknown/i, 'consume', 'stats', '--wrong', 'a')
  fails(/html/, 'consume', 'stats', '--prefix', 'src', '--format', 'html')
  write(root, 'depfox.config.json', '{"consumers":{"impact":"./oops.mjs"}}')
  fails(/Duplicate.*impact/, 'consume', '--list')
})

test('R03 · factory instances are task-local and async disposal failures identify the extension', async () => {
  const { root, fails, call } = fixture()
  write(
    root,
    'depfox.config.json',
    JSON.stringify({
      consumers: {
        session: './session.mjs',
        broken: './broken.mjs',
        late: './late.mjs',
      },
    }),
  )
  write(root, 'broken.mjs', "export function create(){throw new Error('init failed')}")
  write(
    root,
    'late.mjs',
    `export default {
    run(){return {ok:true}},
    async dispose(){await Promise.resolve(); throw new Error('release failed')}
  }`,
  )
  const module = write(
    root,
    'session.mjs',
    `
    export const events=[]
    export function create(){
      const id=events.length
      events.push('open'+id)
      return {
        async run(g){await Promise.resolve(); return {id, readOnly:Object.isFrozen(g.snapshot)}},
        async dispose(){await Promise.resolve(); events.push('close'+id)}
      }
    }`,
  )
  assert.equal(call('consume', 'broken', '--help').status, 0)
  fails(/broken.*broken.mjs.*init failed/s, 'consume', 'broken')
  const { runQuery } = await import(pathToFileURL(join(dirname(binary), 'runtime.js')).href)
  const run = () => runQuery(['consume', 'session'], root)
  const [a, b] = await Promise.all([run(), run()])
  assert.deepEqual([a.result.id, b.result.id].sort(), [0, 1])
  assert(a.result.readOnly && b.result.readOnly)
  const { events } = await import(pathToFileURL(module).href)
  assert.deepEqual([...events].sort(), ['close0', 'close1', 'open0', 'open1'])
  fails(/dispose.*late.*late.mjs.*release failed/s, 'consume', 'late')
})

test('R04 · only the selected tool, its config, snapshot and CLI can be read offline', () => {
  const { read, output } = fixture()
  const snapshot = join(output, 'graph.json')
  read('snapshot', '-o', snapshot)
  const ext = write(output, 'tools with spaces.mjs', stats)
  const config = write(
    output,
    'query.json',
    JSON.stringify({ consumers: { stats: pathToFileURL(ext).href } }),
  )
  const query = (...args) => {
    const r = spawnSync(
      process.execPath,
      [
        '--permission',
        '--allow-fs-read=' + output,
        '--allow-fs-read=' + binary,
        // No producer, app checkout, config discovery or child processes allowed.
        ...['refs', 'impact', 'components', 'graph']
          .filter((id) => id === args[0])
          .map((id) => '--allow-fs-read=' + join(dirname(binary), 'consumers', id + '.js')),
        binary,
        'consume',
        ...args,
        '--snapshot',
        snapshot,
      ],
      { cwd: output, encoding: 'utf8' },
    )
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  }
  for (const id of ['refs', 'impact', 'components', 'graph']) {
    const selector = ['--symbol', 'price']
    const online = read('consume', id, '--file', 'model.ts', ...selector)
    assert.deepEqual(query(id, '--file', 'src/model.ts', ...selector), online)
  }
  assert.deepEqual(query('stats', '--config', config, '--prefix', 'src'), {
    limit: 10,
    names: ['price', 'freight'],
  })
})

test('R05 · selectors, input conflicts, output protection and stream separation', () => {
  const { read, call, fails, output } = fixture()
  const graph = join(output, 'data.json')
  const build = read('snapshot', '-o', graph)
  const before = readFileSync(graph)
  fails(/exist/i, 'snapshot', '-o', graph)
  assert.deepEqual(readFileSync(graph), before)
  const hit = read('consume', 'impact', '--file', 'model.ts')
  assert.deepEqual(hit.symbols.map((s) => s.name).sort(), ['freight', 'price'])
  assert.equal(hit.snapshotId, build.meta.snapshotId)
  const q = call('consume', 'impact', '--snapshot', graph, '--file', 'src/model.ts', '--metrics')
  assert.equal(q.status, 0, q.stderr)
  assert.deepEqual(JSON.parse(q.stdout), hit)
  assert(JSON.parse(q.stderr).queryMs >= 0)
  fails(/selector/i, 'consume', 'impact', '--snapshot', graph)
  fails(/snapshot/i, 'consume', 'impact', '--snapshot', graph, '--base', 'main')
  fails(/base/i, 'consume', 'impact', '--head', 'other')
  fails(/worktree/i, 'consume', 'impact', '--worktree', '--head', 'other', '--base', 'main')
  fails(/selector/i, 'consume', 'impact', '--file', 'model.ts', '--base', 'main')
  fails(/one of/, 'consume', 'impact', '--file', 'model.ts', '--symbol', 'price', '--line', '1')
  fails(/Git/, 'consume', 'impact')
  fails(/outside|escape/i, 'consume', 'refs', '--file', '../../outside', '--line', '1')
  assert.match(call('doctor').stdout, /model.ts|workspace/)
  assert.match(call('--version').stdout, /^\d+\.\d+\./)
})
