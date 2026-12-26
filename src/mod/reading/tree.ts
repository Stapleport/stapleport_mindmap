import type { RuleId } from '../../core/project/rules.ts'

export type Topic = {
  id: string
  ruleId?: RuleId
  name: string
  parent?: Topic
  children: Topic[]
  depth: number
  order: number
  links?: {id:string,why:string}[]
}

export function ancestry(node: Topic): Topic[] {
  return node.parent ? [...ancestry(node.parent), node] : [node]
}

export function title(node: Topic) {
  return node.name
}

export function assemble(root: Topic, index: Map<string, Topic>) {
  const entries = [...index.values()].map(node => ({
    node, path: ancestry(node).map(title).join(' / '),
    terms: [node.id, ...ancestry(node).map(title)].join(' ').toLowerCase()
  }))
  return { root, index, entries }
}

export type Book = ReturnType<typeof assemble>

export function search(book: Book, query: string) {
  const words = query.toLowerCase().trim().split(/\s+/)
  return book.entries.filter(entry => words.every(word => entry.terms.includes(word)))
    .sort((a, b) => a.node.depth - b.node.depth)
}
