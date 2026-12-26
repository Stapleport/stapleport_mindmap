import 'virtual:mindmap-tabs.css'
import './workspace.css'
import '../mod/engineering/trace/trace.css'
import sources from 'virtual:projects'
import { button, el, initIcons } from '../shared/ui/ui.ts'
import { conflictRule, traceParams, type RuleId } from '../core/project/rules.ts'
import { mountTheme } from '../shared/ui/theme.ts'
import { explore, repositories, sameFile, type Evidence, type Scope, type Source } from '../mod/engineering/trace/evidence.ts'

type Workspace = ReturnType<typeof explore>
type Rule = Workspace['objects'][number]
const scopes = document.querySelectorAll<HTMLButtonElement>('#scope button')
const compare = el<HTMLButtonElement>('#baseline')
const extra = el<HTMLDetailsElement>('#others')

function part(tag: string, text: string, className = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}

function badge(status: string) {
  const node = part('span', status, 'trace-status')
  node.dataset.status = status
  return node
}

function navigate(rule: RuleId, scope: Scope, repo?: string, previous = false, anchor?: string) {
  const url = new URL(location.href)
  url.search = new URLSearchParams({ rule, scope }).toString()
  if (repo) url.searchParams.set('repo', repo)
  if (previous) url.searchParams.set('original', '1')
  if (url.href !== location.href) history.pushState(null, '', url)
  render()
  if (anchor && matchMedia('(max-width: 900px)').matches) {
    const panel = el(anchor)
    panel.focus({ preventScroll: true })
    panel.scrollIntoView({ block: 'start' })
  }
}

function selectRule(rule: Rule, scope: Scope, repo?: string) {
  const row = button(rule.label, () => navigate(rule.id, scope, repo, false, '#rulePanel'))
  if (rule.status !== '未关联') row.append(badge(rule.status))
  return row
}

function sidebar(workspace: Workspace, rule: Rule, scope: Scope, source?: Source) {
  const list = el('#rules'), others = el('#others div')
  list.replaceChildren()
  others.replaceChildren()
  for (const item of workspace.objects) {
    const row = selectRule(item, scope)
    row.setAttribute('aria-current', String(item === rule))
    if (item.id === conflictRule) list.prepend(row)
    else if (item.status === '未关联') others.append(row)
    else list.append(row)
  }
  el('#others summary').textContent = '尚未关联 · ' + others.childElementCount
  if (rule.status === '未关联') extra.open = true
  el('#files').replaceChildren(...workspace.files.map(file => {
    const group = part('div', '')
    const repo = part('strong', repositories[file.repo])
    repo.append(part('small', file.repo + ' / ' + file.version))
    const target = workspace.reverse(file)
    const row = button(file.path, () => {
      const item = target.includes(rule) ? rule : target[0]!
      navigate(item.id, scope, file.repo, false, '#sourcePanel')
    })
    row.setAttribute('aria-label', repositories[file.repo] + ' ' + file.path)
    row.setAttribute('aria-current', String(source === file))
    row.append(part('span', target.length + ' 条规则'))
    group.append(repo, row)
    return group
  }))
}

function relationship(link: Evidence, scope: Scope, selected: boolean) {
  const card = button('', () => navigate(link.rule, scope, link.target.repo, false, '#sourcePanel'))
  const heading = part('strong', repositories[link.target.repo] + ' · ' + link.relation)
  heading.append(badge(link.status))
  const fn = part('code', link.symbol + '()')
  const description = part('span', link.reason || link.claim)
  card.append(heading, fn, description)
  card.setAttribute('aria-pressed', String(selected))
  return card
}

function showCode(source: Source, symbol: string, other?: Source) {
  const code = el('#code')
  const range = source.symbols?.find(s => s.name === symbol)
  const ref = range ? 'L' + range.start + '–' + range.end : '未找到函数'
  el('#symbol').textContent = symbol + '()  ·  ' + ref
  code.replaceChildren()
  if (!source.text) {
    code.textContent = '来源不可用，请检查样本文件。'
    return
  }
  const lines = source.text.trimEnd().split('\n')
  const comparison = other?.text?.trimEnd().split('\n')
  const changes: number[] = []
  for (const [i, line] of lines.entries()) {
    const row = part('span', line)
    row.dataset.line = String(i + 1)
    if (range && i + 1 >= range.start && i + 1 <= range.end) row.className = 'trace-highlight'
    if (comparison && lines.length === comparison.length && comparison[i] !== line) {
      row.classList.add('trace-change')
      changes.push(i + 1)
    }
    code.append(row)
  }
  if (changes.length) el('#symbol').append(part('span', '第 ' + changes.join('、') + ' 行有变化'))
  code.scrollLeft = 0
  code.scrollTop = 0
}

function showFile(workspace: Workspace, rule: Rule, scope: Scope, link: Evidence, original: boolean) {
  const file = link.file!
  const baseline = sources.find(f => sameFile(f, file) && f.version === link.target.version)
  compare.hidden = !baseline?.text || baseline.digest !== link.target.digest || baseline === file
  const source = original && !compare.hidden ? baseline! : file
  compare.textContent = source === file ? '查看原依据 ' + baseline?.version : '返回当前 ' + file.version
  compare.onclick = () => navigate(rule.id, scope, file.repo, source === file)
  el('#fileTitle').replaceChildren(part('span', repositories[file.repo] + ' / ' + source.path), part('small', source.version))
  el('#fileTitle').title = [source.repo, source.version, source.path].join('/') + ' · ' + (source.digest ?? '不可用')
  showCode(source, link.symbol, compare.hidden ? undefined : source === file ? baseline : file)
  const reverse = el('#reverse')
  reverse.replaceChildren(part('strong', source === file ? '此文件关联' : '当前 ' + file.version + ' 关联'))
  for (const item of workspace.reverse(file)) {
    const row = selectRule(item, scope, file.repo)
    row.setAttribute('aria-current', String(item === rule))
    reverse.append(row)
  }
}

function render() {
  const params = new URLSearchParams(location.search)
  const value = params.get('scope')
  const scope = value === 'changed' || value === 'editor' ? value : 'both'
  const workspace = explore(sources, scope)
  const origin = workspace.objects.find(r => r.id === conflictRule)!
  const rule = workspace.objects.find(r => r.id === params.get('rule')) ?? origin
  const selected = rule.evidence.find(e => e.target.repo === params.get('repo')) ?? rule.evidence[0]
  el<HTMLAnchorElement>('#mapLink').href = './?m=large&' + traceParams(rule.id, params)
  const reset = el<HTMLButtonElement>('#originRule')
  reset.disabled = rule === origin
  el('#originRule span').textContent = reset.disabled ? '双窗冲突' : '双窗冲突 · 回到问题'
  reset.onclick = () => navigate(conflictRule, scope)
  el('#answer').replaceChildren(badge(origin.status), part('span', origin.answer))
  for (const b of scopes) {
    const active = b.dataset.scope === scope
    b.classList.toggle('on', active)
    b.setAttribute('aria-pressed', String(active))
    b.onclick = () => navigate(rule.id, b.dataset.scope as Scope)
  }
  sidebar(workspace, rule, scope, selected?.file)
  el('#ruleTitle').replaceChildren(part('h2', rule.label), badge(rule.status))
  el('#decision').textContent = rule.answer
  el('#decision').hidden = rule === origin || rule.evidence.some(link => link.claim === rule.answer && !link.reason)
  el('#relations').replaceChildren(...rule.evidence.map(link => relationship(link, scope, link === selected)))
  el('#sourcePanel').hidden = !selected?.file
  if (selected?.file) showFile(workspace, rule, scope, selected, params.get('original') === '1')
}

initIcons()
mountTheme(el('header'))
window.onpopstate = render
render()
