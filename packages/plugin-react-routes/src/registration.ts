import type { Location } from '@depfox/core'
import type { Attribute, Tag } from '@depfox/language-javascript'

type Candidate = { offset: number; initializers: readonly number[] }
export type Mount = { at: Location; path: string | undefined; candidates: Candidate[] }

// 条件表达式只保留分支中的组件候选。条件本身和普通属性的读取仍按一般依赖传播。
function uses(value: Attribute | undefined, form: 'jsx' | 'identifier'): Candidate[] {
  if (!value) return []
  if (value.alternatives) return value.alternatives.flatMap((branch) => uses(branch, form))
  const offset = value[form]
  if (offset === undefined) return []
  return [{ offset, initializers: value.initializers ?? [] }]
}

/**
 * 按绑定来源识别路由，兼容别名导入和未绑定的全局 Route。
 * 返回 undefined 表示无关标签。返回无 path 的候选表示识别到了注册行为，
 * 但现有证据不足以确认 URL，链接阶段仍须报告缺口。
 */
export function registration(tag: Tag): Mount | undefined {
  const { origin, imported, name, specifier, file, line, end, attributes, uncertain } = tag
  if (origin === 'local' || (imported ?? name) !== 'Route') return
  if (origin === 'import' && specifier !== 'react-router-dom' && specifier !== 'react-router')
    return
  const element = attributes.get('element')
  const component = attributes.get('component')
  const candidates = [...uses(element, 'jsx'), ...uses(component, 'identifier')]
  // 后置展开可能覆盖属性。即使条件表达式只有一个组件分支，也可能根本不挂载。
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
