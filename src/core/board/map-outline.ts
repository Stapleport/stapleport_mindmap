import { children, contentView, pathOf, root, type Board, type Item } from './desk-data.ts'

export function mapOutline(board: Board, start = root(board)) {
  board = contentView(board)
  start = board.items.find(n => n.id === start.id) ?? root(board)
  const nodes: Item[] = []
  const lines: string[] = []
  function walk(n: Item, depth: number) {
    const prefix = depth === 0 || children(board,n.id).length ? '#'.repeat(Math.min(depth+1,6)) : '-'
    const flags = [n.locked ? '只读' : '',n.state].filter(Boolean).join(' · ')
    lines.push(prefix + ' ' + n.label.replace(/\s*\n\s*/g,' ｜ ') + (flags ? ' 【' + flags + '】' : '') + ' 〔' + n.id + (n.parent ? ' ← ' + n.parent : '') + '〕')
    nodes.push(n)
    for (const child of children(board,n.id)) walk(child,depth+1)
  }
  walk(start,0)
  const name = (start.parent ? '分支' : '整图') + '大纲 · ' + nodes.length + ' 项 · ' + start.label.replace(/\s+/g,' ').slice(0,60) + '.md'
  return { doc: { name, text:lines.join('\n') }, nodes, path:pathOf(board,start).map(n => n.label).join(' › ') }
}
