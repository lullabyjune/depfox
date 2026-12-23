// Diagnostic experiment. Mutate a single source in esbuild's memory and run
// real external observers against a temporary distribution. Never edit the checkout.
import { build } from 'esbuild'
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

const experiments = [
  {
    cases: ['Q13'],
    file: 'packages/provider-git/src/index.ts',
    before: "const mergeBase = git(root, 'merge-base', base, head).trim()",
    after: 'const mergeBase = base',
    entry: 'producer',
  },
  {
    cases: ['Q14'],
    file: 'packages/consumers/impact/src/index.ts',
    before: '      pages,',
    after: '      pages: result.pages,',
    entry: 'consumers/impact',
  },
  {
    cases: ['P01', 'P02', 'P03', 'P19'],
    file: 'packages/query/src/selections.ts',
    before: "if (entry.space === 'type') return",
    after: "if (entry.space === 'type' || entry.star) return",
    entry: 'consumers/impact',
  },
]

async function change({ file, before, after, entry }, dir) {
  let changed = false
  const banner =
    entry === 'producer'
      ? "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url)"
      : ''
  await build({
    entryPoints: ['packages/cli/src/' + entry + '.ts'],
    banner: { js: banner },
    outfile: join(dir, entry + '.js'),
    platform: 'node',
    bundle: true,
    format: 'esm',
    target: 'node22',
    plugins: [
      {
        name: 'fault',
        setup(builder) {
          builder.onLoad({ filter: /\.ts$/ }, ({ path }) => {
            if (path !== resolve(file)) return
            const text = readFileSync(path, 'utf8')
            assert.equal(
              text.split(before).length,
              2,
              'Refresh the fault injection point in ' + file,
            )
            changed = true
            return { contents: text.replace(before, after), loader: 'ts' }
          })
        },
      },
    ],
  })
  assert(changed, 'Experiment did not load ' + file)
}

function observe(cli, cases, mutated) {
  const result = spawnSync(
    process.execPath,
    [
      '--test',
      '--test-reporter=tap',
      '--test-name-pattern=^(' + cases.join('|') + ') ',
      'tests/behavior/*.test.mjs',
    ],
    { env: { ...process.env, DEPFOX_CLI: cli }, encoding: 'utf8' },
  )
  if (result.error) throw result.error
  const ids = [...result.stdout.matchAll(/^(not )?ok \d+ - ([QP]\d+) /gm)].map((m) => [
    m[2],
    !!m[1],
  ])
  const failures = result.stdout.match(/code: 'ERR_ASSERTION'/g) ?? []
  assert.equal(result.status, mutated ? 1 : 0, result.stdout + result.stderr)
  assert.deepEqual(
    ids.sort(),
    cases.map((id) => [id, mutated]),
    result.stdout,
  )
  assert.equal(failures.length, mutated ? cases.length : 0, result.stdout)
}
const base = resolve('packages/cli/dist')
for (const experiment of experiments) {
  const { cases } = experiment
  observe(join(base, 'depfox.js'), cases, false)
  const dir = mkdtempSync(join(tmpdir(), 'depfox-mutation-'))
  cpSync(base, dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
  await change(experiment, dir)
  observe(join(dir, 'depfox.js'), cases, true)
  console.log(cases.join(', '), 'passed on original and detected the injected fault')
}
