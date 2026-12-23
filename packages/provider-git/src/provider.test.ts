import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hunks } from './index.ts'
await test('Replacement hunks keep both sides including an adjacent deletion', () => {
  assert.deepEqual(hunks('@@ -1,2 +1 @@\n-old\n-b\n+b'), [
    { oldLine: 1, oldEnd: 2, line: 1, end: 1 },
  ])
})
