import assert from 'node:assert/strict'

export const range = (n) => Array.from({ length: n }, (_, i) => i)
export const variants = ['named', 'alias', 'barrel'].flatMap((style) =>
  range(64).map((i) => style + '-' + String(i).padStart(2, '0')),
)
export const gaps = [
  'missing-file',
  'missing-export',
  'namespace',
  'type-only-value',
  'ambiguous-star',
  'missing-dynamic',
  'commonjs',
  'broken-syntax',
  'unknown-external',
  'unknown-route',
  'no-route',
  'shadow',
]
export const patches = ['edit-body', 'delete-line', 'delete-symbol', 'rename', 'add-page']
export const meshPatches = ['shared-ancestor', 'two-clusters', 'cycle-hotspot']

// Independent of both the frozen manifest and the renderer.
export function semantics() {
  const included = [],
    excluded = []
  for (const decl of ['function', 'arrow', 'class', 'value'])
    for (const binding of ['named', 'alias', 'default', 'star', 'directory', 'forward'])
      for (const usage of [
        'call',
        'jsx',
        'jsx-twice',
        'read',
        'unused',
        'type-only',
        'bare',
        'shadow',
      ])
        for (const hops of [0, 2]) {
          const id = [decl, binding, usage, hops].join('-')
          if (usage === 'bare' && binding !== 'named') {
            excluded.push({ id, reason: 'no import binding' })
            continue
          }
          if (['class', 'value'].includes(decl) && ['jsx', 'jsx-twice', 'call'].includes(usage)) {
            excluded.push({ id, reason: 'not a callable component' })
            continue
          }
          included.push(id)
        }
  assert.equal(included.length, 272)
  assert.equal(excluded.length, 112)
  return { included, excluded }
}

function labels(ids, suffixes) {
  return ids.flatMap((id) => suffixes.map((s) => id + ' ' + s))
}
const graphCases = labels(range(4096), [
  'single 0',
  'single 1',
  'single 2',
  'single 3',
  'batch 0 1',
  'batch 0 2',
  'batch 0 3',
  'batch 1 2',
  'batch 1 3',
  'batch 2 3',
  'shared components',
])
export function planned() {
  return {
    graph: graphCases,
    overlap: ['before and after', 'partial ab', 'partial ba', 'partial aba', 'uses and renders'],
    'positive-corpus': [
      'no graph diagnostics',
      ...labels(variants, [
        'impact 0',
        'impact 1',
        'impact 2',
        'refs 0',
        'refs 1',
        'refs 2',
        'multi-origin impact',
        'multi-origin refs',
        'shared mount components',
      ]),
      'shared Hub impact',
    ],
    semantic: [
      'no diagnostics',
      'unmounted page',
      ...labels(semantics().included, [
        'impact',
        'refs positions',
        'independent consumer',
        'reader evidence',
        'repeated and missing refs',
        'sibling negative + batches',
        'page components',
      ]),
    ],
    mesh: [
      'no diagnostics',
      ...range(1200).flatMap((i) => ['impact ' + i, 'refs ' + i]),
      ...range(48).flatMap((i) => [
        'batch ' + i * 25,
        'components excludes non-JSX calls ' + i * 25,
      ]),
    ],
    scope: [
      'limited graph no diagnostics',
      ...range(200).map((i) => 'in scope ' + (i + 1000)),
      ...[0, 150, 300, 500, 999].map((i) => 'excluded ' + i),
      'mixed scope + origin',
    ],
    boundary: [
      'all graph diagnostics',
      ...labels(gaps, [
        'source false positive and evidence',
        'sibling unaffected by gap',
        'confirmed sibling mount',
      ]),
      'ambiguity diagnosed at export selector',
      'unknown symbol vs outside scope',
    ],
    git: [...patches.map((id) => 'git ' + id), ...meshPatches.map((id) => 'mesh Git ' + id)],
  }
}

export function exact(expected, actual, stage) {
  const seen = new Set(actual)
  const allowed = new Set(expected)
  assert.equal(allowed.size, expected.length, stage + ' duplicate requirement')
  assert.equal(seen.size, actual.length, stage + ' duplicate result')
  const missing = expected.filter((id) => !seen.has(id))
  const extra = actual.filter((id) => !allowed.has(id))
  assert(
    !missing.length && !extra.length,
    stage + ' missing ' + missing.slice(0, 5) + ' unexpected ' + extra.slice(0, 5),
  )
}
