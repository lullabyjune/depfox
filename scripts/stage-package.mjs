import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { digest, inventory, notices } from './distribution.mjs'
import { packageReadme } from './package-readme.mjs'

// 在空目录生成发布清单，保留仓库内的 workspace 依赖供 TypeScript 与跨包分析使用。
const dir = process.argv[2]
mkdirSync(dir)
const pkg = JSON.parse(readFileSync('packages/cli/package.json', 'utf8'))
delete pkg.devDependencies
assert.equal(pkg.name, '@nightyang/depfox')
assert.equal(pkg.bin.depfox, 'dist/depfox.js')
assert.equal(pkg.publishConfig.access, 'public')
assert.equal(pkg.license, 'MIT')
assert.equal(pkg.publishConfig.tag, 'alpha')
assert.match(pkg.version, /^\d+\.\d+\.\d+-alpha\.\d+$/)
assert(!JSON.stringify(pkg).includes('workspace:'))
writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
writeFileSync(join(dir, 'README.md'), packageReadme())
for (const name of ['CHANGELOG.md', 'LICENSE']) copyFileSync(name, join(dir, name))

const files = JSON.parse(readFileSync(inventory, 'utf8'))
assert(Object.hasOwn(files, notices))
for (const [path, expected] of Object.entries(files)) {
  assert(/^dist\/[a-zA-Z0-9_./-]+$/.test(path) && !path.split('/').includes('..'))
  const source = join('packages/cli', path)
  assert.equal(digest(source), expected, 'Build output changed: ' + path)
  const dest = join(dir, path)
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(source, dest)
}
