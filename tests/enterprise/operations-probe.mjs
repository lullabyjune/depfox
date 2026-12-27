import { spawnSync } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import assert from 'node:assert/strict'
import { exact } from '../corpus/plan.mjs'
import { planned } from './operations-plan.mjs'
import { checkPeriodDelta } from './period-evidence.mjs'
import { checkResultDelta } from './operations-relations.mjs'

export function probe(dist, snapshot, gold, only) {
  const entry = resolve('tests/enterprise/operations-observe.mjs')
  const allowed = [
    entry,
    resolve('tests/enterprise/period-evidence.mjs'),
    snapshot,
    resolve('tests/contracts/evidence.mjs'),
    ...['index', 'consumers/impact', 'consumers/refs', 'consumers/components'].map((n) =>
      join(dist, n + '.js'),
    ),
  ]
  const child = spawnSync(
    process.execPath,
    [
      '--permission',
      ...allowed.map((p) => '--allow-fs-read=' + p),
      entry,
      dist,
      snapshot,
      ...(only ? [only] : []),
    ],
    {
      cwd: dirname(snapshot),
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      input: JSON.stringify(gold),
      env: { ...process.env, NODE_OPTIONS: '' },
    },
  )
  if (child.error) throw new Error(child.stderr || child.error.message, { cause: child.error })
  assert(child.status === 0 || child.status === 1, child.stderr || 'Child did not exit normally')
  assert(child.stdout, child.stderr)
  const result = JSON.parse(child.stdout)
  if (child.status === 1) {
    assert(result.id && result.assertion, child.stderr)
    if (!only) throw new Error(child.stdout)
    return { failure: result }
  }
  exact(only ? [only] : planned, Object.keys(result.records), 'executed assertions')
  return result
}

export function compareVariant(t, before, after) {
  checkPeriodDelta(t.id, before.periods, after.periods)
  checkResultDelta(t.id, before, after)
  const diff = Object.keys(before).filter(
    (id) => JSON.stringify(before[id]) !== JSON.stringify(after[id]),
  )
  if (t.kind === 'preserve') assert.deepEqual(diff, [], t.id)
  if (t.id === 'period-correction') {
    const required = ['sales', 'rebates'].flatMap((pkg) =>
      Array.from({ length: 32 }, (_, i) => 'flow:' + pkg + '/' + String(i + 48).padStart(3, '0')),
    )
    exact([...required, 'periods'], diff, 'changed contracts')
    for (const id of required)
      assert.deepEqual(after[id], [...before[id], '/ledger/refund'].sort(), id)
  }
  if (t.id === 'same-cycle-binding') assert.deepEqual(diff, ['periods'], t.id)
  if (t.kind === 'change' && !['period-correction', 'same-cycle-binding'].includes(t.id))
    assert(
      diff.some((id) => /^(refs|jsx):/.test(id)),
      t.id,
    )
  if (t.kind === 'gap')
    assert(
      diff.some((id) => id.startsWith('impact:')),
      t.id,
    )
  // Exact observations were checked against the transformed contract first.
  // Retain changed cases even when a union or a path count stays the same.
  return diff.filter((id) => !id.startsWith('pair:'))
}
