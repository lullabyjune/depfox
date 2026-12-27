import assert from 'node:assert/strict'

const byPageAndPackage = (a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])
const numeric = (a, b) => a - b

// Each ledger screen calls two historic policies. The version and package must
// agree along the whole import chain, even for versions in the same cycle.
function policy(g, owner, ref, url) {
  const target = g.symbol(ref.source)
  const binding = g.binding(ref.via)
  const request = g.request(binding.request)
  assert.match(request.specifier, /^@ops\/[a-z]+$/, 'period binding')
  const pkg = request.specifier.slice('@ops/'.length)
  const entry = 'packages/' + pkg + '/index.js'
  const file = 'packages/' + pkg + '/direct/' + binding.imported + '.js'
  assert.deepEqual(
    [ref.usage, ref.owner, ref.file, ref.local, ref.source],
    ['call', owner.id, owner.file, binding.local, binding.source],
    'period binding',
  )
  assert.deepEqual(
    [binding.file, binding.space, request.file, request.status, request.target],
    [owner.file, 'value', owner.file, 'resolved', entry],
    'period binding',
  )
  assert.deepEqual(
    [target.file, target.name, g.link(entry, binding.imported)?.source],
    [file, binding.imported, target.id],
    'period binding',
  )
  assert.deepEqual(
    g.via(binding.id).map((r) => r.id),
    [ref.id],
    'period binding',
  )
  return [url, pkg, target.name, ref.line]
}

function pageEvidence(g, url, screen) {
  const owners = g.declarations(screen.file).filter((s) => s.name === screen.name)
  assert.equal(owners.length, 1, 'period owner')
  const [owner] = owners
  const uses = g.uses(owner.id)
  const actual = uses.filter((r) => r.via !== null).map((r) => policy(g, owner, r, url))
  // Reconcile both indexes, including the local posting helper. Duplicate
  // calls require multiple pieces of evidence but just one endpoint pair.
  const incoming = g.inbound(owner.id)
  const sources = [...new Set(uses.map((r) => r.source))].sort(numeric)
  assert.deepEqual(incoming.map((e) => e.from).sort(numeric), sources, 'period inbound evidence')
  for (const edge of incoming) {
    assert.equal(edge.to, owner.id, 'period inbound evidence')
    const ids = uses
      .filter((r) => r.source === edge.from)
      .map((r) => r.id)
      .sort(numeric)
    assert.deepEqual(
      edge.rules.map((r) => r.evidence).sort(numeric),
      ids,
      'period inbound evidence',
    )
  }
  return actual
}

export function checkPeriodEvidence(g, gold) {
  const wanted = gold.periodSites.map(({ url, pkg, name, line }) => [url, pkg, name, line])
  assert.equal(wanted.length, 8, 'period site count')
  const urls = new Set(wanted.map(([url]) => url))
  const actual = [...urls].flatMap((url) => pageEvidence(g, url, gold.audit.mounts[url]))
  assert.deepEqual(actual.sort(byPageAndPackage), wanted.sort(byPageAndPackage), 'period binding')
  return actual
}

export function checkPeriodDelta(id, before, after) {
  const version = new Map([
    ['same-cycle-binding', 'review046'],
    ['period-correction', 'review079'],
  ]).get(id)
  const old = before.filter(([url, pkg]) => url === '/ledger/refund' && pkg === 'sales')
  assert.equal(old.length, 1, 'original refund policy')
  assert.equal(old[0][2], 'review047', 'original refund policy')
  const expected = before.map((site) => {
    if (!version || site !== old[0]) return site
    return [site[0], site[1], version, site[3]]
  })
  assert.deepEqual(after, expected, id + ' period delta')
}
