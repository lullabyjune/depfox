// The assertion named by each witness must reject this specific mistake.
// Unit probes bundle the same test twice so the installed dependencies and
// caller stay fixed. Changes live only in esbuild's in-memory module loader.
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const catalog = JSON.parse(readFileSync('tests/inventory.json', 'utf8'))
const hooks = 'packages/engine/src/lifecycle.test.ts'
const impact = 'packages/consumers/impact/src/impact.test.ts'
export const challenges = [
  {
    id: 'precision.lostReturn',
    test: 'packages/language-javascript/src/javascript.test.ts',
    witness: 'UT51',
    check: 'impact.dynamic',
    file: 'packages/language-javascript/src/analyze.ts',
    before: 'reads.attach(mod)',
    after: 'void reads',
  },
  {
    id: 'precision.wrongLine',
    test: 'tests/integration/language.test.ts',
    witness: 'IT45',
    check: 'impact.dynamic',
    file: 'packages/query/src/walk.ts',
    entry: 'consumers/impact',
    before: 'ref.dynamicReads ?? [ref]',
    after: '[ref]',
  },
  {
    id: 'precision.repeatedEvidence',
    test: 'tests/behavior/batches.test.mjs',
    witness: 'B02',
    check: 'impact.sites',
    file: 'packages/query/src/walk.ts',
    entry: 'consumers/impact',
    before: 'widenedByRef.get(rule.evidence)',
    after: 'undefined',
  },
  {
    id: 'git.base',
    test: 'tests/behavior/decisions.test.mjs',
    witness: 'Q13',
    check: 'git.mergeBase',
    file: 'packages/provider-git/src/index.ts',
    before: "const mergeBase = git(root, 'merge-base', base, head).trim()",
    after: 'const mergeBase = base',
    entry: 'producer',
  },
  {
    id: 'origins.union',
    test: 'tests/behavior/decisions.test.mjs',
    witness: 'Q14',
    check: 'impact.inputs',
    file: 'packages/consumers/impact/src/index.ts',
    before: '      pages,',
    after: '      pages: result.pages,',
    entry: 'consumers/impact',
  },
  {
    id: 'star.drop',
    witnesses: [
      ...['P01', 'P02', 'P03'].map((witness) => ({
        test: 'tests/behavior/exports.test.mjs',
        witness,
        check: 'link.publicPages',
      })),
      { test: 'tests/behavior/edits.test.mjs', witness: 'P19', check: 'link.editedSource' },
    ],
    file: 'packages/query/src/selections.ts',
    before: "if (entry.space === 'type') return",
    after: "if (entry.space === 'type' || entry.star) return",
    entry: 'consumers/impact',
  },
  {
    id: 'binding.shadow',
    witness: 'UT19',
    check: 'binding.owners',
    test: 'packages/engine/src/engine.test.ts',
    file: 'packages/language-javascript/src/references.ts',
    before: 'if (binding && !binding.scope.path.isProgram()) {',
    after: "if (binding && binding.kind !== 'param' && !binding.scope.path.isProgram()) {",
  },
  {
    id: 'range.end',
    test: 'packages/cli/src/cli.test.ts',
    witness: 'UT01',
    check: 'range.inclusive',
    file: 'packages/cli/src/args.ts',
    before: 'return { file, line, end }',
    after: 'return { file, line, end: line }',
  },
  {
    id: 'write.live',
    test: 'packages/language-javascript/src/esm-evidence.test.ts',
    witness: 'UT30',
    check: 'write.capture',
    file: 'packages/language-javascript/src/link.ts',
    before: "if (entry.form === 'capture') item.capture = index",
    after: 'void index',
  },
  {
    id: 'space.value',
    test: 'packages/language-javascript/src/javascript.test.ts',
    witness: 'UT37',
    check: 'space.noRuntime',
    file: 'packages/language-javascript/src/declarations.ts',
    before: "entry.space = 'type'",
    after: "entry.space = 'value'",
  },
  {
    id: 'scope.zero',
    test: 'packages/consumers/refs/src/refs.test.ts',
    witness: 'UT08',
    check: 'scope.states',
    file: 'packages/query/src/results.ts',
    before: "if (outside && !issues.length) result = 'out-of-scope'",
    after: "if (outside && !issues.length) result = 'zero'",
  },
  {
    id: 'fact.version',
    test: 'packages/consumers/components/src/components.test.ts',
    witness: 'UT04',
    check: 'fact.invalid',
    file: 'packages/query/src/registrations.ts',
    before: "code: 'unknown-contract'",
    after: "code: 'unknown-page'",
  },
  {
    id: 'offline.table',
    test: 'packages/consumers/refs/src/refs.test.ts',
    witness: 'UT09',
    check: 'offline.access',
    file: 'packages/consumers/refs/src/index.ts',
    before: 'const direct = directEvidence(g, roots)',
    after: 'void g.snapshot; const direct = directEvidence(g, roots)',
  },
  {
    id: 'diagnostic.parse',
    test: 'tests/integration/language.test.ts',
    witness: 'IT21',
    check: 'diagnostic.sites',
    entry: 'producer',
    file: 'packages/language-javascript/src/analyze.ts',
    before: "code: 'parse-error',",
    after: "code: 'unsupported-syntax',",
  },
  {
    id: 'star.missing',
    test: 'tests/behavior/exports.test.mjs',
    witness: 'P05',
    check: 'link.brokenBranch',
    entry: 'producer',
    file: 'packages/language-javascript/src/link.ts',
    before: 'if (!target) return this.uncertain(index)',
    after: 'if (!target) return',
  },
  {
    id: 'resolve.excluded',
    test: 'tests/behavior/decisions.test.mjs',
    witness: 'Q08',
    check: 'resolve.package',
    entry: 'producer',
    file: 'packages/engine/src/project.ts',
    before: "status: excluded ? 'excluded' : 'unresolved',",
    after: "status: 'unresolved',",
  },
  {
    id: 'style.branch',
    test: 'tests/integration/engineering.test.ts',
    witness: 'IT13',
    check: 'lint.branches',
    file: 'eslint.config.js',
    before: "'no-restricted-syntax': ['error', 'IfStatement[alternate]']",
    after: "'no-restricted-syntax': 'off'",
  },
  {
    id: 'adapter.twice',
    test: hooks,
    witness: 'UT23',
    check: 'adapter.once',
    file: 'packages/engine/src/index.ts',
    before: 'const summary = language.analyzeFile(',
    after: 'language.analyzeFile(file, code, () => {}); const summary = language.analyzeFile(',
  },
  {
    id: 'lifecycle.first',
    test: hooks,
    witness: 'UT23',
    check: 'lifecycle.delivery',
    file: 'packages/engine/src/plugins.ts',
    before: 'of this.hooks.analyze)',
    after: 'of this.hooks.analyze.slice(0,1))',
  },
  {
    id: 'codec.identity',
    test: 'packages/core/src/core.test.ts',
    witness: 'UT13',
    check: 'codec.rejection',
    file: 'packages/core/src/validate.ts',
    before: "check(s.meta.snapshotId === identity(s), 'snapshot identity mismatch')",
    after: 'void s',
  },
  {
    id: 'replay.revision',
    test: impact,
    witness: 'UT06',
    check: 'replay.mismatch',
    file: 'packages/consumers/impact/src/index.ts',
    before: 'changes.snapshotId !== g.meta.snapshotId || changes.head !== g.meta.revision',
    after: 'changes.head !== g.meta.revision',
  },
  {
    id: 'precision.hidden',
    test: impact,
    witness: 'UT05',
    check: 'impact.widened',
    file: 'packages/consumers/impact/src/propagate.ts',
    before: 'pages, paths, widened, stats:',
    after: 'pages, paths, widened:[], stats:',
  },
  {
    id: 'esm.sibling',
    test: 'tests/matrix/index.test.ts',
    witness: 'S11',
    check: 'esm.identity',
    file: 'packages/consumers/impact/src/index.ts',
    entry: 'consumers/impact',
    before: 'return { ...summary(g, origins, issues), ...result,',
    after:
      "for (const o of origins) o.ids=o.ids.map(id=>g.declarations(g.symbol(id).file).find(s=>s.name==='Button')?.id ?? id); return { ...summary(g, origins, issues), ...result,",
  },
  {
    id: 'namespace.silent',
    test: 'tests/behavior/edits.test.mjs',
    witness: 'P25',
    check: 'unknown.locations',
    file: 'packages/language-javascript/src/link.ts',
    entry: 'producer',
    before: "diagnostic(graph, binding, 'unsupported-namespace', request.specifier)",
    after: "diagnostic(graph, binding, 'unresolved-import', request.specifier)",
  },
]

export function witnesses(fault) {
  return fault.witnesses ?? [{ witness: fault.witness, test: fault.test, check: fault.check }]
}

export function probe(fault, dir, mutated) {
  const { witness, check, test, entry } = fault
  const matrix = witness === 'S11'
  const name = catalog.unit[witness] ?? catalog.integration[witness] ?? witness
  const config = fault.file === 'eslint.config.js'
  const input = entry || config ? resolve(test) : join(dir, 'unit.mjs')
  const args = ['--test', '--test-reporter=tap', '--test-name-pattern=^' + name, input]
  if (input.endsWith('.ts')) args.unshift('--import', 'tsx')
  const env = { ...process.env, DEPFOX_CLI: join(dir, 'depfox.js') }
  if (matrix) env.DEPFOX_MATRIX_CASE = witness
  const r = spawnSync(process.execPath, args, {
    cwd: config ? dir : undefined,
    env,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  })
  if (r.error) throw r.error
  const log = r.stdout + '\n' + r.stderr
  const entries = [...r.stdout.matchAll(/^(not )?ok \d+ - (.+)$/gm)]
  assert.equal(entries.length, 1, log)
  assert(entries[0][2].startsWith(name), log)
  assert.equal(r.status, mutated ? 1 : 0, log)
  assert.equal(Boolean(entries[0][1]), mutated, log)
  if (!mutated) return
  assert(log.includes("code: 'ERR_ASSERTION'"), log)
  const error = /^[ \t]+error: (?:\|-\r?\n[ \t]+)?([^\r\n]+)/m.exec(r.stdout)
  assert(error && error[1].includes(check), log)
}
