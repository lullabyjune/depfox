import type { Example, Files, Origin } from './case.ts'

const main =
  'export function Button(){}; export function Badge(){}; export default function Main(){}'
const star = "export * from './main.js'"
const other = 'export function Button(){}; export const Peer=1'
const both = "export * from './a.js'\nexport * from './b.js'"
const explicit = "export {Button} from './main.js'"
const same = { 'a.js': star, 'b.js': explicit }
const clash = { 'a.js': star, 'b.js': "export * from './other.js'" }
const sharedDefault = {
  'a.js': "export {default as Save} from './main.js'",
  'b.js': "export {Button as Save} from './main.js'",
}

export const nativeCases: Example[] = []

function example(
  title: string,
  barrel: string,
  query: string,
  expected: Origin | 'missing' | 'ambiguous',
  extra: Files = {},
) {
  const id = title.split(' ')[0]!
  const token = /^[a-zA-Z]+$/.test(query) ? query : JSON.stringify(query)
  const imported = query === 'default' ? 'Render' : '{ ' + token + ' as Render }'
  const read = 'import ' + imported + " from './bar.js'"
  const files = { 'main.js': main, 'other.js': other, 'bar.js': barrel, ...extra }
  const forwards = forwardingLines[id] ?? [1]
  nativeCases.push({
    id,
    title,
    files,
    query,
    read,
    expected,
    tag: 'Render',
    forwards,
    isolated: true,
  })
}

// A successful unlisted barrel has one forwarding line. A local declaration
// (S22) and an unresolved selector have no resolved forwarding evidence.
const forwardingLines: Record<string, number[]> = {
  S04: [1, 2],
  S05: [1, 2],
  S06: [1, 2],
  S10: [3],
  S11: [2],
  S17: [2],
  S18: [1, 2],
  S21: [2],
  S22: [],
  S24: [2],
  S27: [1, 2],
  S28: [1, 2],
  S29: [3],
}

const B: Origin = ['main.js', 'Button']
const D: Origin = ['main.js', 'default']
const O: Origin = ['other.js', 'Button']
example('S01 star forwards a named binding', star, 'Button', B)
example('S02 star does not forward default', star, 'default', 'missing')
example('S03 three stars', "export * from './a.js'", 'Button', B, {
  'a.js': "export * from './b.js'",
  'b.js': star,
})
example('S04 repeated star of same module', star + '\n' + star, 'Button', B)
example('S05 same-source diamond', both, 'Button', B, same)
example('S06 star and import-then-export diamond', both, 'Button', B, {
  'a.js': star,
  'b.js': "import {Button as X} from './main.js'; export {X as Button}",
})
example('S07 two different sources collide', both, 'Button', 'ambiguous', clash)
example('S08 unrelated name survives a collision', both, 'Badge', ['main.js', 'Badge'], clash)
example('S09 explicit before stars', explicit + '\n' + both, 'Button', B, clash)
example(
  'S10 explicit after stars',
  both + "\nexport {Button} from './other.js'",
  'Button',
  O,
  clash,
)
example(
  'S11 explicit alias overrides sibling from same module',
  star + "\nexport {Badge as Button} from './main.js'",
  'Button',
  ['main.js', 'Badge'],
)
example('S12 cycle grounded in one declaration', "export * from './a.js'", 'Button', B, {
  'a.js': "export * from './bar.js'\n" + star,
})
example('S13 cycle with no exit', "export * from './a.js'", 'Button', 'missing', {
  'a.js': "export * from './bar.js'",
})
example(
  'S14 cycle with two distinct exits',
  "export * from './a.js'\n" + star,
  'Button',
  'ambiguous',
  {
    'a.js': "export * from './bar.js'\nexport * from './other.js'",
  },
)
example('S15 name introduced only by alias under star', "export * from './a.js'", 'Save', B, {
  'a.js': "export {Button as Save} from './main.js'",
})
example('S16 rename default before star', "export * from './a.js'", 'Save', D, {
  'a.js': "export {default as Save} from './main.js'",
})
example(
  'S17 explicit default next to star',
  star + "\nexport {default} from './main.js'",
  'default',
  D,
)
example('S18 two paths to the same live binding', both, 'Save', B, {
  ...sharedDefault,
  'main.js': 'export const Button=()=>null; export { Button as default }',
})
example(
  'S19 default expression and named binding are distinct despite equal values',
  both,
  'Save',
  'ambiguous',
  { ...sharedDefault, 'main.js': 'export const Button=()=>null; export default Button' },
)
example(
  'S20 name below a nested ambiguous barrel',
  "export * from './sub.js'\n" + star,
  'Button',
  'ambiguous',
  { ...clash, 'sub.js': both },
)
example(
  'S21 explicit resolution above nested conflict',
  "export * from './sub.js'\n" + explicit,
  'Button',
  B,
  { ...clash, 'sub.js': both },
)
example(
  'S22 local explicit value and imported star',
  star + '\nexport function Button(){}',
  'Button',
  ['bar.js', 'Button'],
)
example(
  'S23 star followed by explicit rename',
  "export {Button as Submit} from './a.js'",
  'Submit',
  B,
  { 'a.js': star },
)
example('S24 a cycle with a named exit', "export * from './a.js'\n" + explicit, 'Button', B, {
  'a.js': "export * from './bar.js'",
})
example('N01 named to another name', "export {Button as Save} from './main.js'", 'Save', B)
example('N02 default to named', "export {default as Save} from './main.js'", 'Save', D)
example('N03 default to default', "export {default} from './main.js'", 'default', D)
example('N04 named to default', "export { Button as default } from './main.js'", 'default', B)
example(
  'N05 default import via local alias',
  "import X from './main.js'; export {X as Save}",
  'Save',
  D,
)
example('N06 string-named export', "export {Button as 'x-y'} from './main.js'", 'x-y', B)
example(
  'N07 string name star is not a namespace',
  "export {Button as '*'} from './main.js'",
  '*',
  B,
)
example('N08 anonymous default function', "export {default} from './main.js'", 'default', D, {
  'main.js': 'export default function(){}',
})
example('N09 anonymous default class', "export {default} from './main.js'", 'default', D, {
  'main.js': 'export default class {}',
})
example('N10 default arrow expression', "export {default} from './main.js'", 'default', D, {
  'main.js': 'export default ()=>null',
})

example(
  'S25 reverse order of the nested conflict',
  star + "\nexport * from './sub.js'",
  'Button',
  'ambiguous',
  { ...clash, 'sub.js': both },
)
example('S26 same name but different captured defaults on both arms', both, 'Save', 'ambiguous', {
  'main.js': 'export const Button=()=>null',
  'a.js': "export {default as Save} from './c.js'",
  'b.js': "export {default as Save} from './d.js'",
  'c.js': "import {Button} from './main.js'; export default Button",
  'd.js': "import {Button} from './main.js'; export default Button",
})
example('S27 two arms sharing a single captured default', both, 'Save', D, {
  'main.js': 'const Button=()=>null; export default Button',
  'a.js': "export {default as Save} from './main.js'",
  'b.js': "export {default as Save} from './main.js'",
})
example('S28 named default function and its local alias have the same identity', both, 'Save', B, {
  ...sharedDefault,
  'main.js': 'export default function Button(){}; export {Button}',
})
example(
  'S29 explicit name wins over two distinct captured bindings',
  both + "\nexport {Button as Save} from './main.js'",
  'Save',
  B,
  { ...sharedDefault, 'main.js': 'export const Button=()=>null; export default Button' },
)
example(
  'S30 star drops a default created by renaming a named binding',
  "export * from './a.js'",
  'default',
  'missing',
  { 'a.js': "export {Button as default} from './main.js'" },
)
