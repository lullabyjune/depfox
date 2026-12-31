// Run only a separately frozen, previously verified distribution. Never build a
// candidate during review. Tests still run in full irrespective of this report.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename, resolve, relative } from 'node:path'

const [archive, pin, base, head = 'HEAD'] = process.argv.slice(2)
if (!archive || !pin)
  throw new Error('Specify an approved tarball and SHA256, optionally base and head')
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
assert.equal(digest(readFileSync(archive)), pin.toLowerCase(), 'Unapproved analyzer')
const temp = mkdtempSync(join(tmpdir(), 'depfox-self-'))
const npm = process.env.npm_execpath
if (!npm || !npm.endsWith('npm-cli.js'))
  throw new Error('Use npm run self-impact -- <archive> <sha256> [base head]')
execFileSync(
  process.execPath,
  [
    npm,
    'install',
    '--offline',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--prefix',
    temp,
    resolve(archive),
  ],
  { cwd: temp },
)
const cli = join(temp, 'node_modules/@nightyang/depfox/dist/depfox.js')
const dir = resolve('.depfox/verification/self')
mkdirSync(dir, { recursive: true })
const out = mkdtempSync(join(dir, 'run-'))
const version = execFileSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).trim()
const evidence = { version, sha256: pin, runs: [] }
const git = (cwd, ...args) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=DepFox',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'core.autocrlf=false',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      // Fixture commits must be identical when two analyzers inspect the same files.
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z',
        GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z',
      },
    },
  ).trim()

function observe(root, label, args) {
  const path = join(out, label)
  execFileSync(
    process.execPath,
    [
      cli,
      'consume',
      'impact',
      '--scope',
      'packages',
      ...args,
      '--json-out',
      path + '.json',
      '--format',
      'html',
      '-o',
      path + '.html',
      '--graph-out',
      path + '.graph.html',
    ],
    { cwd: root },
  )
  const answer = JSON.parse(readFileSync(path + '.json', 'utf8'))
  const { changes, features, diagnostics, snapshotId, status, scope } = answer
  for (const suffix of ['.html', '.graph.html'])
    assert(readFileSync(path + suffix, 'utf8').includes(snapshotId))
  const entry = {
    label,
    scope,
    status,
    snapshotId,
    query: answer.query.id,
    base: changes?.base,
    mergeBase: changes?.mergeBase,
    head: changes?.head,
    features,
    diagnostics: [...new Set(diagnostics.map((d) => d.code))],
  }
  evidence.runs.push(entry)
  console.log(label, snapshotId, features.join(', '), status, entry.diagnostics)
  return answer
}

// Expectations come from the hand-reviewed call sites in the three query packages.
// Each variant is a real one-line commit against the same checkout, not a recorded answer.
const cases = [
  [
    'locate',
    'query/src/selections.ts',
    'selectors.map((input)',
    'selectors.slice(0, 1).map((input)',
    ['components', 'impact', 'refs'],
  ],
  [
    'walk',
    'query/src/walk.ts',
    'const states = new Set(roots)',
    'const states = new Set([...roots].reverse())',
    ['impact', 'refs'],
  ],
  [
    'explain',
    'consumers/impact/src/propagate.ts',
    'if (queue.has(step.from)) continue',
    'if (queue.size > 1 || queue.has(step.from)) continue',
    ['impact'],
  ],
]
// Audit all public feature bindings, including distinct declarations that
// intentionally share a key. A path summary alone cannot prove this mapping.
function checkCatalog(root, ref) {
  const file = join(out, 'catalog.json')
  execFileSync(
    process.execPath,
    [cli, 'snapshot', '--scope', 'packages', '--ref', ref, '-o', file],
    { cwd: root },
  )
  const graph = JSON.parse(readFileSync(file, 'utf8'))
  const bindings = graph.facts
    .filter((f) => f.kind === 'feature')
    .map((f) => {
      const s = graph.symbols[f.symbol]
      assert.equal(f.file, s.file)
      assert.equal(f.contract, 'feature@1')
      const line = readFileSync(join(root, f.file), 'utf8').split('\n')[f.line - 1]
      assert(line.includes('@feat ' + f.data.key + ' ' + f.data.name))
      return [f.data.key, s.file, s.name].join(' ')
    })
    .sort()
  assert.deepEqual(
    bindings,
    [
      'snapshot.build packages/engine/src/index.ts build',
      'snapshot.open packages/core/src/index.ts open',
      'snapshot.open packages/core/src/index.ts parse',
      'git.changes packages/provider-git/src/index.ts gitProvider',
      'git.changes packages/provider-git/src/changes.ts viewProvider',
      'query.impact packages/consumers/impact/src/index.ts impact',
      'query.impact packages/consumers/impact/src/index.ts replay',
      'query.refs packages/consumers/refs/src/index.ts refs',
      'query.components packages/consumers/components/src/index.ts components',
      'extensions.loading packages/runtime/src/extensions.ts loadExtension',
      'graph.explore packages/consumers/graph/src/index.ts graph',
      'output.impact packages/renderers/src/index.ts renderImpactHtml',
    ].sort(),
  )
  evidence.catalog = { ref, snapshotId: graph.meta.snapshotId, bindings }
}

// These are the callers in components, refs and impact. The replay entry
// delegates to impact and must retain its own proof despite the common key.
const trails = {
  locate: ['locate/components', 'locate/refs', 'locate/impact', 'locate/impact/replay'],
  walk: ['walk/refs', 'walk/collect/propagate/impact', 'walk/collect/propagate/impact/replay'],
  explain: ['explain/propagate/impact', 'explain/propagate/impact/replay'],
}
function experiment() {
  const project = join(temp, 'subject')
  mkdirSync(project)
  for (const path of ['packages', 'package.json', 'pnpm-workspace.yaml', 'depfox.config.json']) {
    cpSync(path, join(project, path), {
      recursive: true,
      filter: (file) => !['node_modules', 'dist'].includes(basename(file)),
    })
  }
  git(project, 'init', '-qb', 'main')
  git(project, 'add', '.')
  git(project, 'commit', '-qm', 'Source under review')
  const parent = git(project, 'rev-parse', 'HEAD')
  checkCatalog(project, parent)
  for (const [key, file, old, next, expected] of cases) {
    const path = join(project, 'packages', file)
    const source = readFileSync(path, 'utf8')
    assert.equal(source.split(old).length, 2, key)
    const line = source.slice(0, source.indexOf(old)).split('\n').length
    writeFileSync(path, source.replace(old, next))
    git(project, 'add', '.')
    git(project, 'commit', '-qm', key)
    const answer = observe(project, key, ['--base', parent])
    assert.deepEqual(
      answer.features,
      expected.map((id) => 'query.' + id),
    )
    assert.deepEqual(answer.changes.selectors, [{ file: 'packages/' + file, line, end: line }])
    assert.equal(answer.origins.length, 1)
    assert.deepEqual(answer.origins[0].features, answer.features)
    assert.deepEqual(
      answer.featurePaths.map((p) => p.path.map((n) => n.symbol.name).join('/')).sort(),
      trails[key].toSorted(),
    )
    for (const trail of answer.featurePaths) {
      assert.equal(trail.path[0].symbol.name, key)
      assert.equal(trail.path.at(-1).symbol.id, trail.feature.symbol)
      for (const [i, node] of trail.path.entries())
        if (i) assert.equal(node.via.source, trail.path[i - 1].symbol.id)
    }
    assert(
      answer.diagnostics.some(
        (d) =>
          d.file === 'packages/cli/src/runtime.ts' &&
          d.code === 'unsupported' &&
          d.message === 'Dynamic import',
      ),
    )
    assert.equal(answer.status, 'incomplete')
    writeFileSync(path, source)
    git(project, 'add', '.')
    git(project, 'commit', '-qm', 'restore ' + key)
  }
}
if (base) observe(process.cwd(), 'review', ['--base', base, '--head', head])
if (!base) experiment()
writeFileSync(join(out, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n')
console.log('Self-impact evidence', relative('.', out))
