import assert from 'node:assert/strict'
import { test, expectValue } from '../../../tests/contracts/scenario.mjs'
import { selector, args } from './args.ts'
import { hunks } from '@depfox/provider-git'

await test('Inclusive line selectors and malformed user input', () => {
  const line = (s: string) => selector(args(['--file', 'lib\\index.ts', '--line', s]))
  expectValue('range.inclusive', line('4-7'), { file: 'lib/index.ts', line: 4, end: 7 })
  for (const invalid of ['4-3', '0', '1.5', '1-2-3']) assert.throws(() => line(invalid))
  assert.throws(() => args(['components', '--page', '/home', '--changes', 'git.json']), /--changes/)
  assert.throws(() => args(['impact', '--changes', 'git.json', '--page', '/home']), /--page/)
  assert.throws(() => args(['diff', '--file', 'a.ts', '--line', '1']), /selector/)
})
await test('Unified diff preserves zero counts and omitted counts', () => {
  expectValue('git.hunks', hunks('@@ -3,2 +2,0 @@\n-a\n-b\n@@ -9 +7 @@ foo'), [
    { oldLine: 3, oldEnd: 4, line: 2, end: 1 },
    { oldLine: 9, oldEnd: 9, line: 7, end: 7 },
  ])
})
