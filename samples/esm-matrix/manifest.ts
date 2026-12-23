// Independent acceptance inventory. Changes to a fixture, its allowlist or
// the executed IDs must be reviewed against the other two.
const starBranches = [
  'empty',
  'defaultOnly',
  'a',
  'b',
  'local',
  'live',
  'shared',
  'fresh',
  'nested',
  'conflict',
  'ring',
  'ringExit',
]
const overrides = ['none', 'aFirst', 'aLast', 'bFirst', 'bLast', 'own']
const gapBranches = ['absent', 'missingFile', 'syntax', 'a', 'b', 'conflict', 'broken']
const sources = [
  'fn',
  'variable',
  'alias',
  'captured',
  'live',
  'expression',
  'namedFn',
  'anonFn',
  'anonClass',
  'string',
  'literalStar',
  'blank',
]
const relays = [
  'named',
  'default',
  'localNamed',
  'localDefault',
  'namedStar',
  'defaultStar',
  'twoStar',
  'directStar',
]
const imports = ['named', 'alias', 'default', 'asDefault', 'mixed', 'unused']

function cross(prefix: string, left: string[], right: string[], variants: string[]) {
  return left.flatMap((x) => right.flatMap((y) => variants.map((z) => [prefix, x, y, z].join('-'))))
}

function numbered(prefix: string, count: number) {
  return Array.from({ length: count }, (_, index) => prefix + String(index + 1).padStart(2, '0'))
}

export const expectedIds = [
  ...cross('S', starBranches, starBranches, overrides),
  ...cross('I', sources, relays, imports),
  ...cross('U', gapBranches, gapBranches, [...overrides, 'brokenFirst', 'brokenLast']),
  ...numbered('S', 30),
  ...numbered('N', 10),
  ...numbered('T', 4),
]
