import { mapTitles } from '../../../core/project/v2-project.ts'
import './reading.css'
import { outcome, type Part, type Reading, type Section } from './reading.ts'
import { button } from '../../../shared/ui/ui.ts'

function block(cls: string, label = '') {
  const div = document.createElement('div')
  div.className = cls
  div.textContent = label
  return div
}
function control(cls: string, label: string, fn: () => void) {
  const b = button(label, fn)
  b.className = cls
  return b
}
const groups: Record<string,string> = { '符合':'可以确认', '偏差':'需要留意的限制', '待核实':'还不能下结论', '摘读':'原文要点' }
type Actions = {
  leave: () => void, exit: string, locate?: (id: string) => void,
  select?: (title:string,node?:string) => void,
  report?: () => void, warning?: () => string
}

export function questionMap(host: HTMLElement, reading: Reading, actions: Actions) {
  const { goal, origin, parts, lead, summary, gaps, next, guide } = reading
  const seen = new Set<Part>()
  const marked = new Set<Part>()
  const owner = (part: Part) => guide?.sections.find(s => s.parts.includes(part))
  type Page = 'home' | 'result' | Section | Part
  let page: Page = 'home'
  let fromResult = false
  host.classList.add('reading')
  host.setAttribute('aria-label','按问题阅读')
  const questions = [...(guide?.sections.flatMap(s=>s.parts) ?? []),...parts]
  const title = () => typeof page==='string' ? page : page.title
  function go(nextPage: Page) {
    fromResult = page === 'result'
    if (typeof nextPage === 'object' && 'refs' in nextPage) seen.add(nextPage)
    page = nextPage
    render()
    actions.select?.(title(),typeof page==='object' && 'refs' in page ? page.refs.find(r=>r.node)?.node : undefined)
    host.querySelector<HTMLElement>('.q-heading')?.focus({preventScroll:true})
  }
  function branch(c: Part | Section, i: number, short = false) {
    const card = control('q-branch','',() => go(c))
    const body = block('q-copy')
    if (!short) body.append(block('q-title',c.title))
    body.append(block('q-answer',c.answer))
    if ('parts' in c) {
      card.classList.add('q-scope')
      const read = c.parts.filter(p => seen.has(p)).length
      card.append(body,block('q-progress',read ? '已看 ' + read + ' / ' + c.parts.length : c.parts.length + ' 问'))
    } else {
      const tag = block('q-tag',marked.has(c) ? '已标记' : c.verdict ?? c.status)
      tag.dataset.status = marked.has(c) ? '标记' : c.status
      const number = block('q-num',String(i+1).padStart(2,'0'))
      if (seen.has(c)) number.classList.add('seen')
      if (!short) card.append(number)
      card.append(body)
      if (!short || marked.has(c) || guide) card.append(tag)
    }
    card.append(block('q-arrow','›'))
    return card
  }
  function render() {
    const c = typeof page === 'object' && 'refs' in page ? page : undefined
    const scope = c ? owner(c) : typeof page === 'object' && 'parts' in page ? page : undefined
    const siblings = scope?.parts ?? parts
    const index = c ? siblings.indexOf(c) : -1
    const result = page === 'result'
    const home = page === 'home'
    const bar = block('q-bar')
    if (home) bar.append(block('q-origin',guide ? '虚构示例 · 书展服务' : origin))
    else {
      const up = c && scope
      bar.append(control('q-home','← ' + (up?.title ?? (guide ? '领书总览' : '问题全貌')),() => go(up ?? 'home')),block('q-origin',guide?.title ?? goal))
    }
    if (!result) bar.append(control('q-final','回看结论',() => go('result')))
    bar.append(control('q-exit',actions.exit,actions.leave))
    const scroller = block('q-scroll')
    const tree = block('q-tree')
    const root = block('q-root')
    const list = block('q-list')
    const heading = block('q-heading',c?.title ?? scope?.title ?? (result && guide ? '柜台和自助柜怎么选？' : guide?.title ?? goal))
    heading.tabIndex = -1
    heading.setAttribute('role','heading')
    heading.setAttribute('aria-level','1')
    let label = result ? '回到原问题' : '主问题'
    if (guide) label = result ? '方式对照' : scope ? guide.title : '领书总览'
    if (c) label = (scope?.title ?? (guide ? '待确认事项' : '问题')) + ' ' +
      (scope || !guide ? (index+1) + ' / ' + siblings.length : '') + '　·　' + (c.verdict ?? c.status)
    const intro = result ? guide?.summary ?? summary : c?.answer ?? scope?.answer ?? guide?.lead ?? lead
    root.append(block('q-kicker',label),heading,block('q-lead',intro))
    if (guide && scope && !c) {
      const tabs = block('q-tabs')
      for (const s of guide.sections) {
        const tab = control('q-tab',s.title,() => go(s))
        if (s === scope) tab.setAttribute('aria-current','page')
        tabs.append(tab)
      }
      root.append(tabs)
    }
    if (c && c.answer !== c.claim) root.append(block('q-sub','核对结果'),block('q-impact',c.claim))
    const warning = actions.warning?.()
    if (warning) root.append(block('q-warning',warning))
    const tools = block('q-actions')
    if (c) {
      if (c.impact) root.append(block('q-sub','对原问题的影响'),block('q-impact',c.impact))
      if (c.action) root.append(block('q-sub','建议'),block('q-impact',c.action))
      const peer = guide?.pairs.find(pair => pair.includes(c))?.find(p => p !== c)
      if (peer) root.append(control('q-peer','对照 ' + owner(peer)!.title + ' · ' + peer.title,() => go(peer)))
      const mark = control('q-mark',marked.has(c) ? '取消标记' : '标记疑问',() => {
        if (marked.has(c)) marked.delete(c)
        else marked.add(c)
        mark.textContent = marked.has(c) ? '取消标记' : '标记疑问'
        mark.setAttribute('aria-pressed',String(marked.has(c)))
      })
      mark.title = '只在这次阅读中标记，回看结论时集中查看'
      mark.setAttribute('aria-pressed',String(marked.has(c)))
      tools.append(mark)
      if (fromResult || index === siblings.length-1)
        tools.append(control('q-primary','回看结论 →',() => go('result')))
      else tools.append(control('q-primary','下一个问题 →',() => go(siblings[index+1]!)))
      for (const ref of c.refs) {
        const id = ref.node
        const linked = id && actions.locate
        const quote = linked ? control('q-quote','',() => actions.locate!(id)) : block('q-quote')
        quote.append(block('q-source',ref.from + (linked ? '　定位节点 ↗' : '')),block('q-words',ref.quote))
        list.append(quote)
      }
      if (!c.refs.length) list.append(block('q-quote','尚无原文依据'))
      if (c.retest) {
        const test = document.createElement('details')
        const title = document.createElement('summary')
        title.textContent = '如何复验'
        test.append(title,block('q-words',c.retest))
        list.append(test)
      }
    } else if (result) {
      root.append(block('q-sub','下一步'),block('q-impact',next))
      if (actions.report) tools.append(control('q-primary','查看完整报告 →',actions.report))
      if (marked.size) {
        const doubts = block('q-group')
        doubts.append(block('q-sub','我标记的疑问 · 仅本次阅读'))
        for (const p of marked) doubts.append(control('q-link',(guide ? (owner(p)?.title ?? '待确认事项') + ' · ' : '') + p.title + ' ›',() => go(p)))
        list.append(doubts)
      }
      const results = guide ? [...guide.sections.map(s => ({
        title:s.title, status:'', parts:parts.filter(p => owner(p) === s)
      })),{title:'待确认事项',status:'',parts:parts.filter(p => !owner(p))}]
        : outcome(reading).map(g => ({...g,title:groups[g.status]}))
      for (const group of results) {
        const section = block('q-group')
        section.dataset.status = group.status
        section.append(block('q-sub',group.title))
        for (const part of group.parts) section.append(branch(part,0,true))
        list.append(section)
      }
      if (gaps.length) {
        const missing = block('q-group')
        missing.append(block('q-sub','还缺哪些证据？'))
        for (const g of gaps) missing.append(block('q-words',g))
        list.append(missing)
      }
    } else if (guide && home) {
      guide.sections.forEach((s,i) => list.append(branch(s,i)))
      const pending = guide.sections.find(s => s.parts.some(p => !seen.has(p)))
      if (pending) tools.append(control('q-primary',(seen.size ? '继续看' : '先看') + pending.title + ' →',() => go(pending)))
      else tools.append(control('q-primary','回看结论 →',() => go('result')))
    } else {
      const unread = siblings.findIndex(p => !seen.has(p))
      const read = siblings.filter(p => seen.has(p)).length
      if (unread < 0) tools.append(control('q-primary','看结论和下一步 →',() => go('result')))
      else tools.append(control('q-primary',read ? '继续看第 ' + (unread+1) + ' 问 →' : '从第一问开始 →',() => go(siblings[unread]!)))
      if (siblings.length) tools.append(block('q-progress','已看 ' + read + ' / ' + siblings.length))
      siblings.forEach((p,i) => list.append(branch(p,i)))
      if (!siblings.length) for (const gap of gaps) list.append(block('q-quote',gap))
    }
    if (reading.project && (home || result)) tools.append(control('q-project','打开 「'+mapTitles.v2+'」 →',() =>
      location.assign('./desk.html?board=v2&tab=evidence&node='+reading.project)))
    root.append(tools)
    tree.append(root,list)
    scroller.append(tree)
    host.dataset.step = c ? 'part' : scope ? 'scope' : String(page)
    host.replaceChildren(bar,scroller)
  }
  render()
  return {
    title,
    forNode(id:string) {
      return questions.find(c=>c.refs.some(r=>r.node===id))?.title
    },
    restore(name:string) {
      if (title()===name) return
      page = name==='result' ? 'result' : guide?.sections.find(s=>s.title===name) ??
        questions.find(c=>c.title===name) ?? 'home'
      fromResult = false
      if (typeof page==='object' && 'refs' in page) seen.add(page)
      render()
    },
    back() {
      if (page === 'home') return false
      if (typeof page === 'object' && 'refs' in page) go(fromResult ? 'result' : owner(page) ?? 'home')
      else go('home')
      return true
    },
    resume() {
      if (page === 'home') return '按问题看'
      if (page === 'result') return '← 回看结论'
      if ('parts' in page) return '← ' + page.title
      const scope = owner(page)
      if (guide && !scope) return '← 待确认事项'
      return '← 返回问题 ' + ((scope?.parts ?? parts).indexOf(page)+1)
    },
    render
  }
}
