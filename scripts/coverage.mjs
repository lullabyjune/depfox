import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'

const catalog = JSON.parse(
  readFileSync(new URL('../tests/inventory.json', import.meta.url), 'utf8'),
)

function numbered(prefix, count) {
  return Array.from({ length: count }, (_, i) => prefix + String(i + 1).padStart(2, '0'))
}

// Maintained separately from the test generators. New dimensions require an explicit review.
function edits() {
  const ids = []
  for (const mode of ['local', 'forward', 'both', 'unused', 'named', 'star']) {
    ids.push('D-' + mode + '-inline-line')
    const changes =
      mode === 'star' ? ['star', 'source', 'whole'] : ['first', 'second', 'source', 'whole']
    for (const part of changes) ids.push('D-' + mode + '-split-' + part)
  }
  return ids
}
function mixed() {
  const ids = []
  for (const form of ['function', 'async', 'generator', 'class', 'many', 'aliases'])
    for (const use of ['neither', 'default', 'named', 'both']) ids.push('M-' + form + '-' + use)
  return ids
}

function spaces() {
  const ids = []
  for (const use of ['runtime', 'erased', 'unused']) {
    for (const relay of ['named', 'star', 'type', 'inline', 'typeStar']) {
      for (const entry of ['named', 'type', 'inline', 'typeLocal', 'inlineLocal'])
        ids.push(['TS', relay, entry, use].join('-'))
    }
    for (const entry of ['bare', 'empty']) ids.push(['TS', 'side', entry, use].join('-'))
  }
  for (const entry of ['alone', 'mixed'])
    for (const use of ['dot', 'key', 'dynamic', 'whole']) ids.push(['NS', entry, use].join('-'))
  return ids
}

export function legacyCases() {
  return {
    unit: Object.keys(catalog.unit),
    integration: [
      ...Object.keys(catalog.integration),
      ...numbered('K', 5),
      ...numbered('L', 42),
      ...numbered('V', 7),
      ...numbered('F', 27),
    ],
    behavior: [
      ...numbered('Q', 14),
      ...numbered('P', 30),
      'H01',
      'B01',
      'B02',
      ...spaces(),
      ...edits(),
      ...mixed(),
      'W-live-before',
      'W-live-after',
      'W-captured-before',
      'W-captured-after',
    ],
    realworld: Object.keys(catalog.realworld),
  }
}

export function caseIds(suite, names) {
  const byName = new Map(Object.entries(catalog[suite] ?? {}).map(([id, title]) => [title, id]))
  return names.map((name) => byName.get(name) ?? name.split(' ')[0])
}

export function verifyCoverage(suite, names) {
  assert.equal(new Set(names).size, names.length, 'Duplicate case name')
  const ids = names.map((name) => name.split(' ')[0])
  if (catalog[suite]) {
    const named = names.filter((name) => suite !== 'integration' || !/^[LFVK]\d+ /.test(name))
    assert.deepEqual(
      named.sort(),
      Object.values(catalog[suite]).sort(),
      suite + ' scenario list changed',
    )
  }
  if (suite === 'behavior') {
    const required = legacyCases().behavior
    assert.deepEqual(ids.sort(), required.sort(), 'Behavior inventory changed')
  }
  if (suite === 'integration') {
    assert.deepEqual(ids.filter((id) => /^K\d+$/.test(id)).sort(), numbered('K', 5))
    assert.deepEqual(ids.filter((id) => /^L\d+$/.test(id)).sort(), numbered('L', 42))
    assert.deepEqual(ids.filter((id) => /^V\d+$/.test(id)).sort(), numbered('V', 7))
    assert.deepEqual(ids.filter((id) => /^F\d+$/.test(id)).sort(), numbered('F', 27))
    for (const key of ['R01', 'R02', 'R03', 'R10', 'R13', 'R15', 'R16', 'R17', 'R18'])
      assert(
        names.some((name) => name.includes(key)),
        'Missing milestone scenario ' + key,
      )
  }
  if (suite === 'matrix') assert.equal(names.length, 1876, 'Incomplete matrix')
  if (suite === 'realworld') assert.equal(names.length, 2)
}
