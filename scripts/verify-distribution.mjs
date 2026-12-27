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

/** 直接取用户拿到的示例，在一个没有业务依赖的新目录运行。 */
export function verifyQuickStart(dir, pkg, manifest) {
  const readme = readFileSync(join(pkg, 'README.md'), 'utf8')
  assert(readme.includes('npm install --save-dev ' + manifest.name + '@alpha'))
  assert(readme.includes("from '" + manifest.name + "/consumers/impact'"))
  const source = readme.match(/```tsx\r?\n([\s\S]*?)```/)[1]
  const cwd = join(dir, 'quick-start')
  mkdirSync(cwd)
  writeFileSync(join(cwd, 'shop.tsx'), source)
  const cli = join(pkg, manifest.bin.depfox)
  const run = (...args) =>
    JSON.parse(execFileSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' }))
  run('build', '--root', '.', '--out', 'shop.json')
  const graph = ['--snapshot', 'shop.json']
  const target = [...graph, '--file', 'shop.tsx', '--symbol', 'discount']
  const hit = run('impact', ...target)
  assert.deepEqual([hit.status, hit.pages, hit.diagnostics], ['matched', ['/cart'], []])
  assert.deepEqual(
    run('refs', ...target).direct.map((r) => r.ownerName),
    ['Total'],
  )
  const components = run('components', ...graph, '--page', '/cart')
  assert.deepEqual(
    components.direct.map((r) => r.local),
    ['Total'],
  )
}
