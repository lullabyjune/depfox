import type { Location } from '@depfox/core'
import type { Attribute, Tag } from '@depfox/language-javascript'

type Candidate = { offset: number; initializers: readonly number[] }
export type Mount = { at: Location; path: string | undefined; candidates: Candidate[] }

function uses(value: Attribute | undefined, form: 'jsx' | 'identifier'): Candidate[] {
  if (!value) return []
  if (value.alternatives) return value.alternatives.flatMap((branch) => uses(branch, form))
  const offset = value[form]
  if (offset === undefined) return []
  return [{ offset, initializers: value.initializers ?? [] }]
}

export function registration(tag: Tag): Mount | undefined {
  const { origin, imported, name, specifier, file, line, end, attributes, uncertain } = tag
  if (origin === 'local' || (imported ?? name) !== 'Route') return
  if (origin === 'import' && specifier !== 'react-router-dom' && specifier !== 'react-router')
    return
  const element = attributes.get('element')
  const component = attributes.get('component')
  const candidates = [...uses(element, 'jsx'), ...uses(component, 'identifier')]
  // Even a single conditional candidate might not be mounted. Retain its
  // registration role without promoting it to a confirmed page.
  const unknown =
    tag.nested ||
    ['path', 'element', 'component'].some((key) => uncertain.has(key)) ||
    element?.alternatives ||
    component?.alternatives ||
    candidates.length !== 1
  return {
    at: { file, line, end },
    candidates,
    path: unknown ? undefined : attributes.get('path')?.literal,
  }
}
