import { button, icon } from './ui.ts'
import { pending, type Board, type Item } from '../../core/board/desk-data.ts'
import type { Change } from '../../core/board/desk-store.ts'

export function part(tag: string, label = '', cls = '') {
  const node = document.createElement(tag)
  node.textContent = label
  node.className = cls
  return node
}
export function action(label: string, go: () => void, cls = '', glyph = '') {
  const node = button(label, go)
  node.className = cls
  if (glyph) node.insertAdjacentHTML('afterbegin', icon(glyph))
  return node
}
export function row(...nodes: HTMLElement[]) {
  const group = part('div', '', 'row')
  group.append(...nodes)
  return group
}
export function link(label: string, href: string) {
  const a = document.createElement('a')
  a.textContent = label
  a.href = href
  a.target = '_blank'
  a.rel = 'noopener'
  return a
}
export function field(label: string, value = '', lines = 3) {
  const input = document.createElement('textarea')
  input.placeholder = label
  input.value = value
  input.rows = lines
  input.setAttribute('aria-label', label)
  return input
}
export const text = (s: string) => part('p', s)
export const hint = (s: string) => part('div', s, 'hint')
export const caption = (s: string) => part('div', s, 'caption')
export const heading = (s: string) => part('h2', s)
export function cards(board: Board, pick: (id: string) => void, list: Item[], compare = false) {
  const wrap = part('div', '', 'cards')
  for (const n of list) {
    const b = action(n.label, () => pick(n.id), 'card')
    if (compare) {
      const old = board.log.find(e => e.before[0]?.id === n.id)?.before[0]
      const lines = part('span')
      if (old && old.label !== n.label) lines.append(part('del', old.label))
      lines.append(part('strong', n.label))
      if (n.state === '驳回' && n.proposal) lines.append(hint('未采用 · ' + n.proposal.text))
      b.replaceChildren(lines)
    }
    b.append(part('small', n.state ?? (pending(n) ? '待审阅' : n.locked ? '只读' : '›')))
    wrap.append(b)
  }
  return wrap
}
export type Controls = {
  file?:string
  board: Board, n: Item, pick: (id: string) => void, next: () => void, agent: () => void, edit: () => void,
  write: (change: Change, reason?: string) => void, decide: (name: '采纳' | '暂缓' | '驳回') => void,
  undo: () => void, summary: () => void, discuss: () => void
}
