export const rules = [
  { id: 'original', label: '保留原始版本' },
  { id: 'next-version', label: '一致时写入新版本' },
  { id: 'no-overwrite', label: '旧稿禁止覆盖新版' },
  { id: 'both-copies', label: '冲突时保留两稿' },
  { id: 'adoption', label: '保存不代表采纳' },
  { id: 'unconfirmed', label: '未确认内容保持草稿' },
  { id: 'once', label: '同一请求只保存一次' },
  { id: 'read-back', label: '提交后回读结果' },
  { id: 'recovery', label: '失败可恢复输入' },
  { id: 'return', label: '返回原编辑位置' }
] as const

export type RuleId = typeof rules[number]['id']
export const conflictRule: RuleId = 'no-overwrite'

export function traceParams(rule: RuleId, params: URLSearchParams) {
  const next = new URLSearchParams({ rule })
  const scope = params.get('scope')
  if (scope === 'editor' || scope === 'changed') next.set('scope', scope)
  if (params.get('rule') === rule) {
    const repo = params.get('repo')
    if (repo === 'editor' || repo === 'storage') next.set('repo', repo)
    if (scope === 'changed' && params.get('original') === '1') next.set('original', '1')
  }
  return next
}
