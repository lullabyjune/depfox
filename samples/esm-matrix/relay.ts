import type { Example, Files } from './case.ts'

const declarations = {
  fn: ['Save', "export function Save(){return 'A'}"],
  variable: ['Save', "export const Save=()=> 'A'"],
  alias: ['Save', "const A=()=> 'A'; export {A as Save}"],
  captured: ['default', "const A=()=> 'A'; export default A"],
  live: ['default', "const A=()=> 'A'; export {A as default}"],
  expression: ['default', "export default ()=> 'A'"],
  namedFn: ['default', "export default function A(){return 'A'}"],
  anonFn: ['default', "export default function(){return 'A'}"],
  anonClass: ['default', "export default class { static marker='A' }"],
  string: ['x-y', "const A=()=> 'A'; export {A as 'x-y'}"],
  literalStar: ['*', "const A=()=> 'A'; export {A as '*'}"],
  blank: ['', "const A=()=> 'A'; export {A as ''}"],
} as const
const routes = [
  'named',
  'default',
  'localNamed',
  'localDefault',
  'namedStar',
  'defaultStar',
  'twoStar',
  'directStar',
] as const
const consumers = {
  named: ["import {Save} from './bar.js'", 'Save', 'Save'],
  alias: ["import {Save as Render} from './bar.js'", 'Render', 'Save'],
  default: ["import Render from './bar.js'", 'Render', 'default'],
  asDefault: ["import {default as Render} from './bar.js'", 'Render', 'default'],
  mixed: ["import Render, {Peer as Badge} from './bar.js'", 'Render', 'default'],
  unused: ["import {Save as Render} from './bar.js'", null, 'Save'],
} as const

function relay(
  key: keyof typeof declarations,
  route: (typeof routes)[number],
  consumer: keyof typeof consumers,
): Example {
  const [name, code] = declarations[key]
  const from = /^[a-z]+$/i.test(name) ? name : JSON.stringify(name)
  const named = 'export {' + from + " as Save} from './source.js'"
  const def = 'export {' + from + " as default} from './source.js'"
  const via = 'import {' + from + " as Local} from './source.js'; "
  const star = "export * from './source.js'"
  const inner = "export * from './bridge.js'"
  const links: Record<typeof route, [string, string?]> = {
    named: [named],
    default: [def],
    localNamed: [via + 'export {Local as Save}'],
    localDefault: [via + 'export {Local as default}'],
    namedStar: [inner, named],
    defaultStar: [inner, def],
    twoStar: [inner, star],
    directStar: [star],
  }
  const [top, bridge] = links[route]
  const files: Files = { 'source.js': code, 'bar.js': top + '\nexport function Peer(){}' }
  if (bridge) files['bridge.js'] = bridge
  const [read, tag, query] = consumers[consumer]
  return {
    id: ['I', key, route, consumer].join('-'),
    files,
    read,
    tag,
    query,
    expected: exposedName(name, route) === query ? 'A' : 'missing',
    mixed: consumer === 'mixed',
    forwards: [1],
    isolated: key === 'blank',
  }
}

function exposedName(name: string, route: (typeof routes)[number]) {
  if (['named', 'localNamed', 'namedStar'].includes(route)) return 'Save'
  if (['default', 'localDefault'].includes(route)) return 'default'
  if (route === 'defaultStar' || name === 'default') return null
  return name
}

export function* relays() {
  const sources = Object.keys(declarations) as (keyof typeof declarations)[]
  const readers = Object.keys(consumers) as (keyof typeof consumers)[]
  for (const key of sources)
    for (const route of routes) for (const reader of readers) yield relay(key, route, reader)
}
