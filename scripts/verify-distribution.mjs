import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest, inventory, notices } from './distribution.mjs'

// 逐个核对 npm 实际安装的文件。缺少声明、意外带入调试文件、替换入口均须拒绝。
export function verifyDistribution(root, manifest) {
  const expected = JSON.parse(readFileSync('packages/cli/package.json', 'utf8'))
  delete expected.devDependencies
  assert.deepEqual(manifest, expected)
  const files = JSON.parse(readFileSync(inventory, 'utf8'))
  assert(Object.hasOwn(files, notices))
  files['README.md'] = digest('packages/cli/README.md')
  for (const name of ['CHANGELOG.md', 'LICENSE']) files[name] = digest(name)
  const actual = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) =>
      join(file.parentPath, file.name)
        .slice(root.length + 1)
        .replaceAll('\\', '/'),
    )
  assert.deepEqual(actual.sort(), ['package.json', ...Object.keys(files)].sort())
  for (const [path, hash] of Object.entries(files))
    assert.equal(digest(join(root, path)), hash, path)
  const terms = readFileSync(join(root, notices), 'utf8')
  for (const name of ['@babel/parser', 'zod', 'yaml']) assert(terms.includes(name + '@'), name)
}

function verifyReports(cwd, hit) {
  const read = (path) => readFileSync(join(cwd, path), 'utf8')
  const report = (path) => {
    const payload = read(path).match(
      /<script type="application\/json" id="report">([\s\S]+?)<\/script>/,
    )
    assert(payload, 'Expected embedded report data in ' + path)
    return JSON.parse(payload[1])
  }
  const impact = report('impact.html')
  const graph = report('graph.html')
  const explore = report('explore.html')
  assert.equal(impact.mode, 'impact')
  assert.equal(graph.mode, 'graph')
  assert.deepEqual(impact.impact, hit)
  assert.deepEqual(graph.impact, hit)
  assert.deepEqual(JSON.parse(read('result.json')), hit)
  const text = read('result.txt')
  for (const token of ['/cart', 'cart.discount', hit.query.id]) assert(text.includes(token), token)
  assert.equal(explore.mode, 'graph')
  assert.equal(explore.graph.snapshotId, hit.snapshotId)
  assert.equal(explore.graph.focus.depth, 2)
  assert.deepEqual(
    explore.graph.focus.ids.map((id) => explore.graph.symbols[id].name),
    ['discount'],
  )
}

/** 从安装包直接取出样例、配置和命令。只运行约定的参数列表，文档不会被当作 shell 执行。 */
export function verifyQuickStart(dir, pkg, manifest) {
  const readme = readFileSync(join(pkg, 'README.md'), 'utf8')
  const archive = manifest.name.slice(1).replace('/', '-') + '-' + manifest.version + '.tgz'
  assert(readme.includes('npm install --save-dev ./' + archive))
  assert(readme.includes(manifest.name + '@0.1.0-alpha.3'))
  assert(readme.includes("from '" + manifest.name + "/consumers/impact'"))
  const source = readme.match(/```tsx\r?\n([\s\S]*?)```/)[1]
  const config = readme.match(/```json\r?\n([\s\S]*?)```/)[1]
  const sample = readme.match(/```js\r?\n([\s\S]*?)```/)[1]
  const commands = [...readme.matchAll(/^npx depfox (.+)$/gm)].map(([, args]) =>
    args.trim().split(/\s+/),
  )
  assert.equal(commands.length, 6)
  const cwd = join(dir, 'quick-start')
  mkdirSync(cwd)
  writeFileSync(join(cwd, 'shop.tsx'), source)
  writeFileSync(join(cwd, 'depfox.config.json'), config)
  const cli = join(pkg, manifest.bin.depfox)
  const exec = (args) => execFileSync(process.execPath, args, { cwd, encoding: 'utf8' })
  const run = (index) => exec([cli, ...commands[index]])
  const summary = JSON.parse(run(0))
  const hit = JSON.parse(run(1))
  assert.equal(hit.snapshotId, summary.meta.snapshotId)
  assert.deepEqual(
    [hit.status, hit.pages, hit.features, hit.diagnostics],
    ['matched', ['/cart'], ['cart.discount'], []],
  )
  assert.deepEqual(
    JSON.parse(run(2)).direct.map((r) => r.ownerName),
    ['Total'],
  )
  assert.deepEqual(
    JSON.parse(run(3)).direct.map((r) => r.local),
    ['Total'],
  )
  assert.equal(run(4), '')
  assert.equal(run(5), '')
  verifyReports(cwd, hit)
  writeFileSync(join(cwd, 'readme.mjs'), sample)
  assert.match(exec(['readme.mjs']), /cart\.discount.*\/cart/)
}
