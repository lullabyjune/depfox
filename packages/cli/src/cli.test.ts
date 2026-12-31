import assert from 'node:assert/strict'
import { test, expectValue } from '../../../tests/contracts/scenario.mjs'
import { selection, parseOptions, official } from '../../runtime/src/args.ts'
import { hunks } from '@depfox/provider-git'

await test('Inclusive line selectors and malformed user input', () => {
  const line = (s: string) =>
    selection(
      parseOptions(['--file', 'lib/index.ts', '--line', s], official.impact!).input,
      'lib/index.ts',
      false,
    )
  expectValue('range.inclusive', line('4-7'), { file: 'lib/index.ts', line: 4, end: 7 })
  for (const invalid of ['4-3', '0', '1.5', '1-2-3']) assert.throws(() => line(invalid))
  assert.throws(
    () => parseOptions(['--page', '/home', '--changes', 'git.json'], official.components!),
    /--changes/,
  )
  assert.throws(() => parseOptions(['--page', '/home'], official.impact!), /--page/)
  assert.throws(() => parseOptions(['--file', 'a.ts', '--line', '1'], {}), /--file/)
})
await test('Unified diff preserves zero counts and omitted counts', () => {
  expectValue('git.hunks', hunks('@@ -3,2 +2,0 @@\n-a\n-b\n@@ -9 +7 @@ foo'), [
    { oldLine: 3, oldEnd: 4, line: 2, end: 1 },
    { oldLine: 9, oldEnd: 9, line: 7, end: 7 },
  ])
})
