import { test, expectValue } from '../../../tests/contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { Registry } from './registry.ts'

await test('Lazy factories, role-local names, duplicate origins and reverse teardown', () => {
  const providers = new Registry<string>('provider')
  const consumers = new Registry<string>('consumer')
  const disposed: string[] = []
  const entry = {
    id: 'default',
    source: 'first',
    create: () => 'value',
    dispose: (v: string) => {
      disposed.push(v)
    },
  }
  providers.register(entry)
  consumers.register(entry)
  assert.throws(
    () => consumers.register({ ...entry, source: 'second' }),
    /consumer default.*first.*second/,
  )
  providers.register({ ...entry, id: 'loaded', create: () => 'last' })
  providers.register({
    ...entry,
    id: 'unused',
    create: () => {
      throw new Error('unused')
    },
  })
  assert.equal(providers.get('default'), providers.get('default'))
  assert.equal(providers.get('loaded'), 'last')
  providers.dispose()
  consumers.dispose()
  assert.throws(() => providers.get('default'), /closed/)
  expectValue('lifecycle.release', disposed, ['last', 'value'])
})
