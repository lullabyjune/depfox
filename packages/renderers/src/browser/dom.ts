import type { ReadDiagnostic, ReadFact } from '@depfox/core'
import { location } from '../model.ts'

type Child = string | Node
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  css: string,
  ...children: Child[]
) {
  const element = document.createElement(tag)
  element.className = css
  element.append(...children)
  return element
}
export const box = (css: string, ...children: Child[]) => el('div', css, ...children)
export const note = (text: string) => el('p', 'note', text)
export const title = (text: string) => el('h2', '', text)
export const chip = (text: string, css = '') => el('span', 'chip ' + css, text)
export const path = (text: string) => el('code', 'path', text)
export const mono = (text: string) => el('code', '', text)
export function button(label: string, run: () => void, css = 'action') {
  const b = el('button', css, label)
  b.type = 'button'
  b.onclick = run
  return b
}

export function fold(label: string, content: HTMLElement, open = false) {
  const d = el('details', 'fold', el('summary', '', label), content)
  d.open = open
  return d
}

export function search(placeholder: string, run: (value: string) => void) {
  const input = el('input', 'search')
  input.type = 'search'
  input.placeholder = placeholder
  input.setAttribute('aria-label', placeholder)
  input.oninput = () => run(input.value.trim().toLowerCase())
  return input
}

export function select(label: string, options: readonly string[], run: (value: string) => void) {
  const select = el('select', 'filter')
  select.setAttribute('aria-label', label)
  for (const value of ['', ...options]) {
    const item = el('option', '', value || label)
    item.value = value
    select.append(item)
  }
  select.onchange = () => run(select.value)
  return select
}

export function summary(metrics: [string, number][]) {
  return box(
    'metrics',
    ...metrics.map(([label, count]) =>
      box('metric', el('strong', '', count.toLocaleString('en-US')), label),
    ),
  )
}

export function warning(d: ReadDiagnostic) {
  return box('warning', chip(d.code, 'incomplete'), path(location(d)), note(d.message))
}

export function factName(f: ReadFact) {
  if (
    f.kind === 'feature' &&
    f.contract === 'feature@1' &&
    typeof f.data.key === 'string' &&
    typeof f.data.name === 'string'
  )
    return f.data.key + ' · ' + f.data.name
  if (f.kind === 'web.mount' && typeof f.data.path === 'string') return f.data.path
  return f.kind
}

export function factCard(f: ReadFact) {
  return box(
    'fact',
    chip(f.contract ?? f.kind, 'matched'),
    mono(factName(f)),
    path(location(f)),
    fold('证据详情 · ' + f.producer, el('pre', '', JSON.stringify(f.data, null, 2))),
  )
}

export function card(label: string, hint: string, onSelect: () => void, active = false) {
  const b = button('', onSelect, 'card')
  b.setAttribute('aria-pressed', String(active))
  b.append(el('strong', '', label), el('small', '', hint))
  return b
}

// 首屏及每次展开的 DOM 数量固定。其余记录仍参与搜索与计数。
export function pages<T>(
  items: readonly T[],
  render: (item: T, index: number) => HTMLElement,
  size = 25,
  start = 0,
) {
  const root = box('paged')
  function display(offset: number) {
    const end = Math.min(offset + size, items.length)
    const children = items.slice(offset, end).map((item, i) => render(item, i + offset))
    root.replaceChildren(...children)
    if (!items.length) root.append(note('没有符合条件的记录'))
    if (items.length <= size) return
    const prev = button('上页', () => display(offset - size), 'subtle')
    const next = button('下页', () => display(offset + size), 'subtle')
    prev.disabled = offset === 0
    next.disabled = end === items.length
    root.append(box('pagination', prev, mono(offset + 1 + '–' + end + ' / ' + items.length), next))
  }
  display(Math.floor(start / size) * size)
  return root
}
