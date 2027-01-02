import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest, inventory, notices } from './distribution.mjs'

// 逐个核对 npm 实际安装的文件。缺少声明、意外带入调试文件、替换入口均须拒绝。
export function verifyDistribution(root, manifest) {
  const expected = JSON.parse(readFileSync('packages/cli/package.json', 'utf8'))
  delete expected.devDependencies
  assert.deepEqual(manifest, expected)
  const files = JSON.parse(readFileSync(inventory, 'utf8'))
  assert(Object.hasOwn(files, notices))
  verifyReadme(readFileSync(join(root, 'README.md'), 'utf8'))
  for (const name of ['CHANGELOG.md', 'LICENSE']) files[name] = digest(name)
  const actual = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) =>
      join(file.parentPath, file.name)
        .slice(root.length + 1)
        .replaceAll('\\', '/'),
    )
  assert.deepEqual(actual.sort(), ['package.json', 'README.md', ...Object.keys(files)].sort())
  for (const [path, hash] of Object.entries(files))
    assert.equal(digest(join(root, path)), hash, path)
  const terms = readFileSync(join(root, notices), 'utf8')
  for (const name of ['@babel/parser', 'zod', 'yaml']) assert(terms.includes(name + '@'), name)
}

// Independent of the packaging transform. Reversing the three allowed URL
// prefixes must recover the entire original, including examples and captions.
function verifyReadme(installed) {
  const repo = 'https://github.com/lullabyjune/depfox'
  const images = 'https://raw.githubusercontent.com/lullabyjune/depfox/main/'
  const file = repo + '/blob/main/'
  const tree = repo + '/tree/main/'
  assert(installed.includes('href="' + file + 'docs/usage.md"'))
  assert(installed.includes('](' + tree + 'samples/showcase/commerce/)'))
  assert(
    installed.includes('](' + file + 'samples/showcase/commerce/packages/pricing/rates.ts#L2)'),
  )
  assert(installed.includes('src="' + images + 'docs/fox.svg"'))
  assert(installed.includes('](' + file + 'docs/commerce.svg)'))
  for (const chart of ['impact.gif', 'graph.gif', 'architecture.svg'])
    assert(installed.includes('](' + images + 'docs/' + chart + ')'))
  assert.doesNotMatch(installed, /(?:\]\(|(?:src|href)=["'])(?:\.\/)?(?:docs|samples|tests)\//)
  const original = installed.replaceAll(images, '').replaceAll(file, '').replaceAll(tree, '')
  assert.equal(original, readFileSync('README.md', 'utf8'))
}

function report(cwd, path) {
  const payload = readFileSync(join(cwd, path), 'utf8').match(
    /<script type="application\/json" id="report">([\s\S]+?)<\/script>/,
  )
  assert(payload, 'Expected embedded report data in ' + path)
  return JSON.parse(payload[1])
}

// 三种入口都要沿折扣调用找到购物车，并排除只用 audit 的页面。
function verifyCart(result) {
  assert.equal(result.status, 'matched')
  assert.deepEqual(result.pages, ['/cart'])
  assert.deepEqual(
    result.paths[0].path.map((step) => step.symbol.name),
    ['discount', 'Total', 'Cart'],
  )
}

function prepareProject(dir, cli, source) {
  const cwd = join(dir, 'worktree')
  mkdirSync(cwd)
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.autocrlf=false',
        '-c',
        'user.name=DepFox',
        '-c',
        'user.email=test@example.invalid',
        ...args,
      ],
      { cwd },
    )
  git('init', '--quiet', '--template=', '-b', 'main')
  const run = (args) =>
    execFileSync(process.execPath, [cli, ...args.split(' ')], { cwd, encoding: 'utf8' })
  mkdirSync(join(cwd, 'src'))
  const file = join(cwd, 'src/price.ts')
  const [declaration, ...cart] = source.split(/\r?\n/)
  // 固定第 12 行，防止示例命令误查整份文件或空行。
  const price = "export const audit = 'History'\n" + '\n'.repeat(10) + declaration + '\n'
  writeFileSync(file, price)
  writeFileSync(
    join(cwd, 'shop.tsx'),
    "import { audit, discount } from './src/price'\n" +
      cart.join('\n').replace('<p>History</p>', '<p>{audit}</p>'),
  )
  git('add', 'shop.tsx', 'src/price.ts')
  git('commit', '--quiet', '--no-gpg-sign', '-m', 'Original cart')
  return { cwd, git, run, file, price }
}

function verifyWorktree(dir, cli, readme, source) {
  const { cwd, git, run, file, price } = prepareProject(dir, cli, source)
  const line = 'consume impact --file src/price.ts --line 12 --format html -o price.html'
  const local = 'consume impact --format html -o impact.html'
  for (const args of [line, local]) assert(readme.split(/\r?\n/).includes('npx depfox ' + args))
  run(line)
  verifyCart(report(cwd, 'price.html').impact)
  // 每条示例都从同一份源码出发。上一步留下的未跟踪 HTML 会成为 Git 变更输入。
  renameSync(join(cwd, 'price.html'), join(dir, 'price.html'))
  git('switch', '--quiet', '-c', 'discount')
  const changed = price.replace('price * 0.9', 'price * 0.8')
  assert.notEqual(changed, price)
  writeFileSync(file, changed)
  run(local)
  const worktree = report(cwd, 'impact.html')
  assert.equal(worktree.mode, 'impact')
  verifyCart(worktree.impact)
  assert(worktree.propagation.mounts.length > 0)
  renameSync(join(cwd, 'impact.html'), join(dir, 'impact.html'))
  // 保留同一查询另存依赖图的回归，即使首页只要求一个文件。
  run('consume impact --format html -o comparison.html --graph-out graph.html')
  const full = report(cwd, 'graph.html')
  assert.equal(full.mode, 'graph')
  assert.deepEqual(full.impact, report(cwd, 'comparison.html').impact)
  verifyCart(full.impact)
  git('commit', '--quiet', '--no-gpg-sign', '-am', 'Change discount')
  assert(readme.includes('`npx depfox consume impact --base main`'))
  verifyCart(JSON.parse(run('consume impact --base main')))
}

function verifyReports(cwd, hit) {
  const read = (path) => readFileSync(join(cwd, path), 'utf8')
  const impact = report(cwd, 'impact.html')
  const graph = report(cwd, 'graph.html')
  const explore = report(cwd, 'explore.html')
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
  const installs = [...readme.matchAll(/npm install --save-dev ([^\s`]+)/g)]
  assert(installs.length > 0)
  for (const [, spec] of installs) assert.equal(spec, manifest.name + '@latest')
  assert.doesNotMatch(readme, /npm install .*\.tgz/)
  assert(readme.includes("from '" + manifest.name + "/consumers/impact'"))
  // 首页其它示例也可能使用同种语言，只从购物车教程提取文件和命令。
  const tutorial = [...readme.matchAll(/<details>([\s\S]*?)<\/details>/g)].find((block) =>
    block[1].includes('npx depfox snapshot --root . -o shop.json'),
  )?.[1]
  assert(tutorial, 'Expected the shopping cart tutorial in the installed README')
  const source = tutorial.match(/```tsx\r?\n([\s\S]*?)```/)[1]
  const config = tutorial.match(/```json\r?\n([\s\S]*?)```/)[1]
  const sample = tutorial.match(/```js\r?\n([\s\S]*?)```/)[1]
  const offlineExample = tutorial.match(/^```sh\r?\n(npx depfox snapshot [\s\S]*?)^```/m)
  assert(offlineExample, 'Expected the snapshot example in the installed README')
  const commands = [...offlineExample[1].matchAll(/^npx depfox (.+)$/gm)].map(([, args]) =>
    args.trim().split(/\s+/),
  )
  assert.equal(commands.length, 6)
  const cwd = join(dir, 'quick-start')
  mkdirSync(cwd)
  writeFileSync(join(cwd, 'shop.tsx'), source)
  writeFileSync(join(cwd, 'depfox.config.json'), config)
  const cli = join(pkg, manifest.bin.depfox)
  verifyWorktree(dir, cli, readme, source)
  const exec = (args) => execFileSync(process.execPath, args, { cwd, encoding: 'utf8' })
  const run = (index) => exec([cli, ...commands[index]])
  assert(readme.includes('`npx depfox doctor`'))
  assert.equal(JSON.parse(exec([cli, 'doctor'])).files, 1)
  const summary = JSON.parse(run(0))
  // Only the snapshot should be needed for the remaining five commands and the SDK.
  renameSync(join(cwd, 'shop.tsx'), join(dir, 'original.tsx'))
  renameSync(join(cwd, 'depfox.config.json'), join(dir, 'original.json'))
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
