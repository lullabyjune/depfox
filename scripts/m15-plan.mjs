import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

// Independent denominator. H02 and H05 require the real browser. D01–04
// additionally need the pinned installation, reviewed Git changes and CI.
const expected = [
  'G01 G02 G05 G08',
  'G03',
  'G04',
  'G06',
  'G07',
  'R01 R02',
  'R03',
  'R03',
  'R04',
  'R05',
  'F01',
  'F02',
  'F03',
  'F03',
  'F04',
  'F05',
  'F06',
  'F06',
  'F06',
  'F06',
  'F07',
  'H01',
  'H01',
  'H03',
  'H04',
  'X01',
  'X02',
].sort()
export function m15Plan() {
  const names = readdirSync('tests/m15')
    .filter((name) => name.endsWith('.test.mjs'))
    .flatMap((file) => {
      const source = readFileSync('tests/m15/' + file, 'utf8')
      return [...source.matchAll(/^test\('([^']+)'/gm)].map((m) => m[1])
    })
  assert.equal(new Set(names).size, names.length, 'Duplicate M1.5 observation')
  assert.deepEqual(
    names.map((n) => n.split(' · ')[0]).sort(),
    expected,
    'Review M1.5 coverage against docs/34',
  )
  return names.sort()
}
if (process.argv[2] === 'plan')
  console.log('M1.5', m15Plan().length, 'cases plus H02/H05 browser and D01–04 delivery checks')
