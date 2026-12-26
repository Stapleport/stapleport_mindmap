import { rules, type RuleId } from '../../../core/project/rules.ts'

export const repositories = { editor: '编辑端', storage: '保存端' }
export type Repo = keyof typeof repositories
export type Scope = 'both' | 'editor' | 'changed'
export type Source = {
  repo: Repo
  path: string
  version: string
  text?: string
  digest?: string
  symbols?: { name: string, start: number, end: number }[]
}

const editor = {
  repo: 'editor', path: 'src/save.ts', version: 'v1',
  digest: '2bb76024c19395d86497a682383021ebcb4f2352fa1e9c6f836cd3172f54e6b9'
} as const
const storage = {
  repo: 'storage', path: 'src/save.ts', version: 'v1',
  digest: '19591d0976416ff2e39436fc5c51ea835906124124e1c322be5631476cbb2772'
} as const

type Link = {
  rule: RuleId
  target: typeof editor | typeof storage
  symbol: string
  relation: '实现' | '提示' | '依赖'
  claim: string
  inferred?: boolean
}

const links: Link[] = [
  { rule: 'no-overwrite', target: storage, symbol: 'saveDraft', relation: '实现', claim: '版本不同就返回冲突，保留当前版本。' },
  { rule: 'no-overwrite', target: editor, symbol: 'showConflict', relation: '提示', claim: '提示另一窗口已保存，无法证明写入被拒绝。' },
  { rule: 'next-version', target: storage, symbol: 'saveDraft', relation: '实现', claim: '基准版本一致时返回新内容，版本号加一。' },
  { rule: 'original', target: editor, symbol: 'beginDraft', relation: '实现', claim: '起草时复制原文和版本号，单独保留编辑内容。' },
  { rule: 'both-copies', target: editor, symbol: 'showConflict', relation: '依赖', claim: '提示里可对比两稿，尚未找到长期保留两稿的实现。', inferred: true },
  { rule: 'both-copies', target: storage, symbol: 'saveDraft', relation: '依赖', claim: '发生冲突时返回已保存的内容。' },
  { rule: 'recovery', target: editor, symbol: 'showConflict', relation: '依赖', claim: '冲突时仍有本地输入，其他失败后能否恢复还缺少依据。', inferred: true }
]

export function sameFile(a: Pick<Source, 'repo' | 'path'>, b: Pick<Source, 'repo' | 'path'>) {
  return a.repo === b.repo && a.path === b.path
}

function assess(link: Link, files: Source[]) {
  const { target, symbol } = link
  const file = files.find(f => sameFile(f, target))
  const location = file?.symbols?.find(s => s.name === symbol)
  const reason = !file?.text ? '来源不可用'
    : !location ? '找不到函数'
    : file.version !== target.version ? '版本从 ' + target.version + ' 变为 ' + file.version
    : file.digest !== target.digest ? '文件内容已变化' : ''
  const status = reason ? '待复核' : link.inferred ? '推测' : '已核实'
  return { ...link, file, location, reason, status }
}

export type Evidence = ReturnType<typeof assess>

function conclusion(id: RuleId, evidence: Evidence[]) {
  const required = evidence.filter(e => e.relation !== '提示')
  if (!links.some(link => link.rule === id)) return { status: '未关联', answer: '还没有关联工程依据。' }
  if (!evidence.length) return { status: '待验证', answer: '当前仅查看编辑端，请切换到双端对照查看保存行为。' }
  if (!required.length) return { status: '待验证', answer: '保存行为待验证。编辑端只能说明冲突时如何提示。' }
  const stale = required.find(e => e.reason)
  if (stale) return { status: '待复核', answer: repositories[stale.target.repo] + stale.reason + '，原结论需要重新核对。' }
  const guess = required.find(e => e.inferred)
  if (guess) return { status: '推测', answer: guess.claim }
  const answer = id === 'no-overwrite' ? '不会。样本保存端拒绝版本不一致的旧稿。' : required[0]!.claim
  return { status: '已核实', answer }
}

export function explore(sources: Source[], scope: Scope) {
  const files = sources.filter(f => f.repo === 'editor' ? f.version === 'v1'
    : scope !== 'editor' && f.version === (scope === 'changed' ? 'v2' : 'v1'))
  const relations = links.filter(link => scope !== 'editor' || link.target.repo === 'editor')
    .map(link => assess(link, files))
  const objects = rules.map(rule => {
    const evidence = relations.filter(e => e.rule === rule.id)
    return { ...rule, evidence, ...conclusion(rule.id, evidence) }
  })
  function reverse(file: Source) {
    return objects.filter(rule => rule.evidence.some(e => e.file && sameFile(e.file, file) && e.file.version === file.version))
  }
  return { objects, files, reverse }
}
