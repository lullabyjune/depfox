import { test, expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { ESLint } from 'eslint'
import { build } from 'esbuild'
import { relative, resolve } from 'node:path'

const eslint = new ESLint()
async function rules(text: string) {
  const [result] = await eslint.lintText(text, { filePath: 'scripts/example.mjs' })
  return result!.messages.map((m) => m.ruleId)
}
await test('Actual ESLint branch rules apply to syntax only', async () => {
  for (const s of [
    'if(x) a(); else b()',
    'if(x) a(); else if(y)b()',
    'function f(){if(x)return 1;else return 2}',
  ]) {
    expectValue('lint.branches', (await rules(s)).includes('no-restricted-syntax'), true)
  }
  assert((await rules('x ? y : z ? a : b')).includes('no-nested-ternary'))
  expectValue(
    'lint.branches',
    await rules('function f(x){if(x)return "else"; return 0} // else if\nf(1)'),
    [],
  )
})
await test('File and function limits exclude comments and blank lines', async () => {
  const body = (lines: number) => '// comment\n\n' + 'console.log(1)\n'.repeat(lines)
  expectValue('lint.lines', await rules(body(300)), [])
  expectValue('lint.lines', await rules(body(301)), ['max-lines'])
  for (const open of ['function f(){', 'const f=()=>{', 'class C{m(){']) {
    const wrap = (n: number) => open + '\n' + body(n - 2) + (open.startsWith('class') ? '}}' : '}')
    assert(!(await rules(wrap(60))).includes('max-lines-per-function'))
    assert((await rules(wrap(61))).includes('max-lines-per-function'))
  }
})
await test('Core bundles independently. Offline CLI has no producer, Git or Babel import', async () => {
  for (const entry of ['core/src/index.ts', 'cli/src/depfox.ts']) {
    const result = await build({
      entryPoints: ['packages/' + entry],
      platform: 'node',
      format: 'esm',
      bundle: true,
      write: false,
      metafile: true,
      external: ['./producer.js', './consumers/*.js', './renderers.js'],
    })
    const inputs = Object.keys(result.metafile.inputs).map((path) =>
      relative(resolve('.'), path).replaceAll('\\', '/'),
    )
    expectValue(
      'offline.boundary',
      inputs.filter((p) =>
        /packages\/(engine|provider-git|consumers|query|plugin-react-routes|language-javascript)\/|@babel\//.test(
          p,
        ),
      ),
      [],
    )
    assert(inputs.includes('packages/' + entry))
    for (const path of Object.keys(result.metafile.inputs)) {
      const file = relative(resolve('.'), path).replaceAll('\\', '/')
      assert(
        !file.includes('packages/engine/') &&
          !file.includes('@babel/') &&
          !file.includes('packages/provider-git/') &&
          !file.includes('packages/consumers/') &&
          !file.includes('packages/query/') &&
          !file.includes('packages/plugin-react-routes/') &&
          !file.includes('packages/language-javascript/'),
      )
      if (entry.startsWith('core') && file.startsWith('packages/'))
        assert(file.startsWith('packages/core/'))
    }
  }
})
