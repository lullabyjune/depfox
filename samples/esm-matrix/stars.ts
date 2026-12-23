import type { Example, Files, Issue, Outcome } from './case.ts'

const arms = {
  empty: 'export {}',
  defaultOnly: 'export default function Save(){}',
  a: "export {A as Save} from './a.js'",
  b: "export {B as Save} from './b.js'",
  local: "import {A} from './a.js'; export {A as Save}",
  live: "export {default as Save} from './a.js'",
  shared: "export {default as Save} from './captured.js'",
  fresh: "import {A} from './a.js'; export default A",
  nested: "export * from './alias.js'",
  conflict: "export * from './alias.js'; export * from './second.js'",
  ring: "export * from './loop.js'",
  ringExit: "export * from './exit-loop.js'",
}

const broken = "export {Lost as Save} from './a.js'"
const gaps = {
  absent: 'export const Other = 1',
  missingFile: "export * from './missing.js'",
  syntax: "export * from './bad.js'",
  a: arms.a,
  b: arms.b,
  conflict: arms.conflict,
  broken,
}
type Arm = keyof typeof arms | keyof typeof gaps
const orders = ['none', 'aFirst', 'aLast', 'bFirst', 'bLast', 'own'] as const
const gapOrders = [...orders, 'brokenFirst', 'brokenLast'] as const
type Order = (typeof gapOrders)[number]

const modules = {
  'a.js': "export const A=()=> 'A'; export {A as default}",
  'b.js': "export const B=()=> 'B'",
  'captured.js': "import { A } from './a.js'; export default A",
  'alias.js': arms.a,
  'second.js': arms.b,
  'loop.js': "export * from './turn.js'",
  'turn.js': "export * from './loop.js'",
  'exit-loop.js': "export * from './exit-turn.js'",
  'exit-turn.js': "export * from './exit-loop.js'; export * from './alias.js'",
}
const consumer = { read: "import {Save as Render} from './bar.js'", tag: 'Render', query: 'Save' }
const stars = "export * from './left.js'\nexport * from './right.js'"

function barrel(order: Order) {
  if (order === 'none') return stars
  if (order === 'own') return stars + "\nexport const Save=()=> 'C'"
  const target = order[0]!
  const alias = 'export {' + target.toUpperCase() + " as Save} from './" + target + ".js'"
  const named = order.startsWith('broken') ? broken : alias
  if (order.endsWith('First')) return named + '\n' + stars
  return stars + '\n' + named
}

function addBranch(files: Files, issues: Issue[], side: string, kind: Arm) {
  const file = side + '.js'
  const code = { ...arms, ...gaps }[kind]
  files[file] = code
  if (kind === 'fresh') {
    files[side + '-capture.js'] = code
    files[file] = "export {default as Save} from './" + side + "-capture.js'"
  }
  if (kind === 'missingFile') issues.push([file, 1, 'unresolved-request'])
  if (kind === 'broken') issues.push([file, 1, 'unresolved-export'])
  if (kind === 'syntax') {
    files[side + '-bad.js'] = 'export const ='
    files[file] = code.replace('bad.js', side + '-bad.js')
    issues.push([side + '-bad.js', 1, 'parse-error'])
  }
}

// Identity, not the current function value, decides ambiguity. Each fresh
// expression captures its own binding. The two shared arms use just one.
function binding(side: string, arm: Arm) {
  if (['empty', 'absent', 'defaultOnly', 'ring'].includes(arm)) return null
  if (['missingFile', 'syntax', 'broken'].includes(arm)) return 'unknown'
  if (arm === 'fresh') return side
  if (arm === 'shared' || arm === 'conflict' || arm === 'b') return arm
  return 'a'
}

function resolution(left: Arm, right: Arm, order: Order): Outcome {
  if (order === 'own') return 'C'
  if (order.startsWith('broken')) return 'unknown'
  if (order.startsWith('a')) return 'A'
  if (order.startsWith('b')) return 'B'
  const branches = new Set([binding('left', left), binding('right', right)])
  branches.delete(null)
  if (branches.has('conflict')) return 'ambiguous'
  if (branches.has('unknown')) return 'unknown'
  if (!branches.size) return 'missing'
  if (branches.size > 1) return 'ambiguous'
  return branches.has('b') ? 'B' : 'A'
}

function forwards(left: Arm, right: Arm, order: Order) {
  if (order === 'own') return []
  if (order.endsWith('First')) return [1]
  if (order.endsWith('Last')) return [3]
  const lines: number[] = []
  if (binding('left', left)) lines.push(1)
  if (binding('right', right)) lines.push(2)
  return lines
}

function diamond(prefix: string, left: Arm, right: Arm, order: Order): Example {
  const issues: Issue[] = []
  const files: Files = { ...modules, 'bar.js': barrel(order) }
  addBranch(files, issues, 'left', left)
  addBranch(files, issues, 'right', right)
  if (order.startsWith('broken'))
    issues.push(['bar.js', order === 'brokenFirst' ? 1 : 3, 'unresolved-export'])
  return {
    id: [prefix, left, right, order].join('-'),
    files,
    issues,
    ...consumer,
    expected: resolution(left, right, order),
    forwards: forwards(left, right, order),
  }
}

export function* diamonds() {
  const x = Object.keys(arms) as (keyof typeof arms)[]
  const u = Object.keys(gaps) as (keyof typeof gaps)[]
  for (const left of x)
    for (const right of x) for (const order of orders) yield diamond('S', left, right, order)
  for (const left of u)
    for (const right of u) for (const order of gapOrders) yield diamond('U', left, right, order)
}

function triple(id: string, third: string, expected: Outcome, forwards: number[]): Example {
  const files = {
    ...modules,
    'left.js': arms.a,
    'right.js': arms.live,
    'third.js': third,
    'bar.js': stars + "\nexport * from './third.js'",
  }
  return { id, files, expected, forwards, ...consumer }
}
export const triples = [
  triple('T01', arms.local, 'A', [1, 2, 3]),
  triple('T02', arms.b, 'ambiguous', []),
  triple('T03', arms.empty, 'A', [1, 2]),
  triple('T04', arms.conflict + '\n' + arms.a, 'A', [1, 2, 3]),
]
