import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

export const inventory = '.depfox/distribution.json'
export const notices = 'dist/THIRD_PARTY_NOTICES.txt'
export const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

// pnpm 可以在同一条路径里出现多个 node_modules。最后一层才是提供该文件的包，
// scoped 包的目录还要包含 scope。不要沿父目录误拿仓库自己的许可证。
function dependencyRoot(input) {
  const parts = input.replaceAll('\\', '/').split('/')
  const index = parts.lastIndexOf('node_modules')
  if (index < 0) {
    assert(parts[0] === 'packages', 'Review unexpected bundled input ' + input)
    return
  }
  const depth = parts[index + 1].startsWith('@') ? 3 : 2
  return parts.slice(0, index + depth).join('/')
}

function licenseOf(root) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const label = pkg.name + '@' + pkg.version
  // 新的授权条款需要先核对其分发要求。已有依赖沿用安装包中的原始声明。
  assert(['MIT', 'ISC', 'BSD-3-Clause'].includes(pkg.license), 'Review license for ' + label)
  const documents = readdirSync(root)
    .filter((name) => /^(licen[cs]e|notice|copying)([.-]|$)/i.test(name))
    .sort()
  const body = documents.map((name) => readFileSync(join(root, name), 'utf8').trim()).join('\n\n')
  const terms =
    pkg.license === 'BSD-3-Clause'
      ? /Redistribution and use[\s\S]*DISCLAIMED/i
      : /permission notice/i
  assert(/copyright/i.test(body) && terms.test(body), 'Missing license for ' + label)
  return label + ' (' + pkg.license + ')\n\n' + body
}

/** 只收录本次构建实际写入的文件。残留在 dist 的旧入口或本地调试文件不能随包发布。 */
export function recordDistribution(builds, declarations) {
  const modules = new Set()
  const files = new Set(declarations)
  for (const { metafile } of builds) {
    for (const [output, detail] of Object.entries(metafile.outputs)) {
      files.add(output)
      for (const [input, entry] of Object.entries(detail.inputs)) {
        if (!entry.bytesInOutput) continue
        const root = dependencyRoot(input)
        if (root) modules.add(root)
      }
    }
  }
  const licenses = [...new Set(Array.from(modules, licenseOf))].sort()
  assert(licenses.length, 'No bundled dependencies found')
  const file = join('packages/cli', notices)
  writeFileSync(file, licenses.join('\n\n' + '-'.repeat(72) + '\n\n') + '\n')
  files.add(file)
  const checks = {}
  for (const path of files) {
    const key = relative('packages/cli', path).replaceAll('\\', '/')
    assert(key.startsWith('dist/'), 'Unexpected output ' + key)
    checks[key] = digest(path)
  }
  mkdirSync('.depfox', { recursive: true })
  writeFileSync(inventory, JSON.stringify(checks, null, 2))
  console.log(
    'Distribution:',
    files.size,
    'files including notices for',
    licenses.length,
    'dependencies',
  )
}
