import assert from 'node:assert/strict'
import { exact, planned } from './plan.mjs'

// Each entry identifies an observable output, the capability responsible for it,
// and exactly which groups must execute the corresponding shared assertion.
export const proofs = {
  'refs.origins': {
    capability: 'refs.origins',
    suites: [
      'graph:single',
      'graph:batch',
      'positive-corpus:refs',
      'semantic:refs positions',
      'semantic:sibling',
      'semantic:repeated and missing refs',
      'mesh:refs',
      'boundary:sibling unaffected',
    ],
    related: ['UT48', 'B01', 'overlap:uses and renders'],
  },
  'components.identity': {
    capability: 'components.direct',
    suites: [
      'graph:shared components',
      'positive-corpus:shared mount components',
      'semantic:page components',
      'semantic:unmounted page',
      'mesh:components',
      'overlap:uses and renders',
      'boundary:confirmed sibling mount',
    ],
  },
  'reader.occurrences': {
    capability: 'core.occurrences',
    suites: ['mesh:refs', 'semantic:reader evidence'],
  },
  'impact.origins': {
    capability: 'impact.attribution',
    suites: [
      'graph:single',
      'graph:batch',
      'positive-corpus:multi-origin impact',
      'positive-corpus:shared Hub',
      'mesh:batch',
      'semantic:impact',
      'semantic:sibling',
      'overlap:before and after',
      'overlap:partial',
    ],
  },
  'impact.explanations': {
    capability: 'impact.evidence',
    suites: [
      'semantic:impact',
      'graph:single',
      'positive-corpus:impact 0',
      'positive-corpus:impact 1',
      'positive-corpus:impact 2',
      'mesh:impact',
    ],
  },
  'impact.batch': {
    capability: 'impact.evidence',
    suites: [
      'graph:batch',
      'positive-corpus:multi-origin impact',
      'mesh:batch',
      'semantic:sibling',
    ],
  },
  'impact.path': {
    capability: 'impact.evidence',
    suites: ['overlap:partial'],
  },
  'diagnostic.sites': {
    capability: 'diagnostics.complete',
    suites: [
      'positive-corpus:no graph diagnostics',
      'semantic:no diagnostics',
      'mesh:no diagnostics',
      'boundary:all graph diagnostics',
    ],
  },
  'binding.owners': {
    capability: 'language.binding',
    suites: ['semantic:refs positions'],
  },
  'link.ambiguity': { capability: 'esm.broken', suites: ['boundary:ambiguity'] },
  'space.visibility': { capability: 'language.spaces', suites: ['semantic:impact'] },
  'unknown.sites': { capability: 'language.unknown', suites: ['boundary:source false'] },
  'resolve.targets': { capability: 'resolve.workspace', suites: ['mesh:refs'] },
  'scope.states': { capability: 'scope.mixed', suites: ['scope:*', 'boundary:unknown symbol'] },
  'mount.owners': {
    capability: 'routes.mount',
    suites: ['positive-corpus:shared mount components', 'graph:shared components'],
  },
  'offline.occurrences': {
    capability: 'offline.consumer',
    suites: ['semantic:independent consumer'],
  },
  'git.revisions': { capability: 'git.history', suites: ['git:*'] },
  'replay.answers': { capability: 'provider.replay', suites: ['git:*'] },
}

const groups = planned()
export function observations(selector) {
  const [suite, kind] = selector.split(':')
  assert(groups[suite] && kind, selector)
  const matches = groups[suite].filter(
    (id) => kind === '*' || (' ' + id + ' ').includes(' ' + kind + ' '),
  )
  assert(matches.length, 'Unmatched observation ' + selector)
  return matches.map((id) => suite + ':' + id)
}

export function verifyAssociation(row) {
  const claims = Object.values(proofs).filter((p) => p.capability === row.id)
  const required = claims.flatMap((p) => p.suites.flatMap(observations))
  exact(required, row.checks, row.id + ' direct observations')
  assert.deepEqual(
    row.related,
    claims.flatMap((p) => p.related ?? []),
    row.id + ' supporting evidence',
  )
  for (const id of row.related)
    assert(!row.ids.includes(id) && !row.checks.includes(id), id + ' is supporting evidence only')
}

export function verifyExecution(suite, results) {
  const rows = new Map(results.map((r) => [suite + ':' + r.id, r]))
  const counts = {}
  for (const [contract, proof] of Object.entries(proofs)) {
    const ids = proof.suites.filter((s) => s.startsWith(suite + ':')).flatMap(observations)
    if (!ids.length) continue
    for (const id of ids) {
      const row = rows.get(id)
      assert(row?.passed && row.contracts.includes(contract), id + ' did not verify ' + contract)
    }
    counts[contract] = ids.length
  }
  return counts
}
