import assert from 'node:assert/strict'

// Cross-check public evidence against the wire records independently of Core's
// indexes. Fixture-specific expectations still decide what must be present.
function verifyReference(snapshot, value) {
  const { ownerName, binding, component, ...ref } = value
  assert.deepEqual(ref, snapshot.references[ref.id], 'Reference record')
  assert.equal(ownerName, snapshot.symbols[ref.owner].name)
  assert.deepEqual(binding, ref.via === null ? null : snapshot.imports[ref.via], 'Import binding')
  if (Object.hasOwn(value, 'component')) {
    assert.equal(ref.usage, 'jsx')
    assert.deepEqual(
      component,
      ref.source === null ? null : snapshot.symbols[ref.source],
      'Rendered declaration',
    )
  }
}

function verifyPath(snapshot, { root, path, mount }) {
  assert.equal(path[0].symbol.id, root)
  assert.equal(path[0].via, null)
  assert.equal(path.at(-1).symbol.id, mount.symbol)
  assert(
    snapshot.facts.some(
      (f) =>
        f.symbol === mount.symbol &&
        f.data.path === mount.data.path &&
        f.evidence === mount.evidence &&
        f.file === mount.file &&
        f.line === mount.line,
    ),
    'Mount evidence',
  )
  for (const [i, { symbol, via }] of path.entries()) {
    assert.deepEqual(symbol, snapshot.symbols[symbol.id])
    if (!i) continue
    assert.equal(via.owner, symbol.id)
    assert.equal(via.source, path[i - 1].symbol.id)
    verifyReference(snapshot, via)
  }
}

export function verifyAnswer(snapshot, answer, inputs) {
  assert.equal(answer.snapshotId, snapshot.meta.snapshotId)
  assert.equal(
    new Set(answer.direct.map((ref) => ref.id)).size,
    answer.direct.length,
    'Duplicate occurrence',
  )
  for (const ref of answer.direct) verifyReference(snapshot, ref)
  if (inputs)
    assert.deepEqual(
      answer.origins.map((o) => o.input),
      inputs,
      'Input order',
    )
  if (!answer.paths) return
  const reached = [...new Set(answer.paths.map((p) => p.mount.data.path))].sort()
  assert.deepEqual(answer.pages, reached, 'Missing or unexpected explanation')
  for (const path of answer.paths) verifyPath(snapshot, path)
}
