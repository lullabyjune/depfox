export const relaySyntax = {
  named: "export {Button} from './lib'",
  star: "export * from './lib'",
  type: "export type {Button} from './lib'",
  inline: "export {type Button} from './lib'",
  typeStar: "export type * from './lib'",
}
export const importSyntax = {
  named: "import {Button} from './bar'",
  type: "import type {Button} from './bar'",
  inline: "import {type Button} from './bar'",
  typeLocal: "import type {Button} from './bar'\nconst Button=()=>null",
  inlineLocal: "import {type Button} from './bar'\nconst Button=()=>null",
}
export const sideEffects = {
  bare: "import './lib'\nconst Button=()=>null",
  empty: "import {} from './lib'\nconst Button=()=>null",
}
export const consumers = {
  runtime: 'const Page=()=> <Button/>',
  erased: 'type Shape=typeof Button\nconst Page=()=>null',
  unused: 'const Page=()=>null',
}
export const mount = "export const App=()=> <Route path='/p' element={<Page/>}/>"
export const namespaces = {
  alone: "import * as ns from './lib'",
  mixed: "import Main, * as ns from './lib'",
}
export const reads = {
  dot: 'ns.Button',
  key: "ns['Button']",
  dynamic: 'ns[key]',
  whole: 'ns',
}
