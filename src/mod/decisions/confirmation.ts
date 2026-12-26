import { item, pathOf, pending, type Board, type Item, type Plan } from '../../core/board/desk-data.ts'
import { groups, groupName, decisions, rejectionScope, parsePlan, remaining, waiting, sourceHints, type SourceHint } from '../../core/board/preconfirm.ts'
import { action, caption, field, heading, hint, part, row, text, type Controls } from '../../shared/ui/controls.ts'
import { copy, fail, modal, open } from '../../shared/ui/dialog.ts'
import { el } from '../../shared/ui/ui.ts'

const planTitle = (p:Plan) => p.key==='v2-restore-1' ? '本机 bk 示例 · '+p.title :
  p.key==='v2-review-1' ? '示例 · '+p.title : p.title
const choices = new Map<string,number[]>()
const prefix = 'mindmap.v2.scope.'
function plans(b:Board) {
  const drafts:Plan[] = []
  for (const k of Object.keys(localStorage).filter(k=>k.startsWith(prefix))) {
    const raw = localStorage.getItem(k)
    if (raw) drafts.push(JSON.parse(raw))
  }
  return waiting(b,drafts)
}
export function clearScope(p:Plan) {
  choices.delete(p.key)
  localStorage.removeItem(prefix+p.key)
}
function compose(b:Board,n:Item,load:(p:Plan)=>void,agent=false) {
  const target = {board:b.id,node:n.id,base:b.revision}
  const title = field('功能名称',n.label.slice(0,100),1)
  const why = field('为什么要改？','',2)
  const steps = field('读取组合\n复用已有窗口\n补开缺少的窗口')
  const extras = field('2 正在编辑时保留草稿\n0 弹窗被拦截时在本页切换')
  const task = field('流程任务',[
    '请为下面的功能提出改图方案。只返回一个 JSON 对象，保留 board、node、base。只新增步骤和例外。',
    '当前路径：'+pathOf(b,n).map(x=>x.label).join(' / '),
    '已有下级：'+b.items.filter(x=>x.parent===n.id).map(x=>x.label).join('、'),
    '节点讨论：'+(n.notes??[]).join('\n'),
    'steps 是不可拆分的有序步骤。extras 的 step 从 1 开始，独立处理用 0。没有时用空数组。示例格式：',
    JSON.stringify({...target,title:'功能名称',why:'变更理由',steps:['第一步','第二步'],extras:[{step:2,text:'条件和处理方式'}]})
  ].join('\n'),7)
  task.readOnly = true
  const result = field('粘贴流程 JSON','',6)
  const lines = (v:string)=>v.split('\n').map(l=>l.trim()).filter(Boolean)
  function submit() {
    try {
      const raw = agent ? result.value : JSON.stringify({...target,title:title.value,why:why.value,steps:lines(steps.value),
        extras:lines(extras.value).map(line=>{
          const match = /^(\d+)\s+(.+)$/.exec(line)
          return match ? {step:Number(match[1]),text:match[2]} : {step:0,text:line}
        })})
      load(parsePlan(b,n,raw))
    } catch(e) { fail(e) }
  }
  open(agent?'让 Agent 编排流程':'编排流程与额外处理',hint('挂在「'+n.label+'」下 · 第 '+b.revision+' 版'),
    ...(agent ? [task,copy(task),result] : [title,why,caption('串行流程 · 每行一步，按顺序整段确认'),steps,
      caption('额外处理 · 每行一项，开头填步骤号和空格。独立处理可不填序号。'),extras]),
    action('加入待确认',submit,'primary'),hint('仅保存本机方案。选好范围后，还需预确认看图。'))
}

export function rejectSelection(a:Controls,plan:Plan,selected:number[]) {
  const pick = rejectionScope(a.board,{plan,pick:selected})
  const reason = field('拒绝理由（可选）','',2)
  reason.maxLength=800
  const list = pick.map(i=>{
    const extra = plan.extras[i-1]
    return text(extra ? (selected.includes(i)?'':'随主流程拒绝 · ')+extra.text :
      [plan.label && '改名为「'+plan.label+'」',plan.steps.join(' → ')].filter(Boolean).join(' · '))
  })
  const remainingCount = remaining(a.board,plan).length-pick.length
  open('拒绝这 '+pick.length+' 项改动？',heading(plan.title),
    hint('保留当前脑图，决定会写入记录，可撤销。'+(remainingCount?'其余 '+remainingCount+' 项仍待确认。':'')),
    ...(pick.length>selected.length?[caption('以下包含依赖主流程、无法单独生效的额外处理')]:[]),
    ...list,reason,row(action('取消',()=>modal.close(),'soft'),
      action('确认拒绝',()=>a.write({action:'分层拒绝',plan,pick},reason.value),'reject')))
}

type MarkSources = (hints:SourceHint[])=>void
function scopePanel(a:Controls,p:Plan,mark?:MarkSources) {
  const left = remaining(a.board,p)
  const saved = decisions(a.board,p)
  const selected = new Set((choices.get(p.key) ?? left).filter(i=>left.includes(i)))
  const box = part('section','','scope')
  const redraw = (focus?:number) => {
    mark?.(sourceHints(a.board,[a.n],{plan:p,pick:[...selected]}))
    const all = left.every(i=>selected.has(i))
    const main = !left.includes(0) || selected.has(0)
    function option(i:number,name:string,description:string) {
      const full = i===-1
      const dep = i>0 && p.extras[i-1]!.step && !main
      const label = part('label','','scope-line')
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = full ? all : selected.has(i)
      input.indeterminate = full && selected.size>0 && !all
      input.dataset.group = String(i)
      input.onchange = ()=>{
        for (const id of full?left:[i]) {
          if (input.checked) selected.add(id)
          else selected.delete(id)
        }
        if (i===0 && !input.checked) p.extras.forEach((x,j)=>{if (x.step) selected.delete(j+1)})
        choices.set(p.key,[...selected])
        redraw(i)
      }
      const body = part('div')
      body.append(part('strong',name))
      if (description) body.append(hint(dep?'可单独拒绝，采纳需选上串行流程':description))
      label.append(input,body)
      return label
    }
    box.replaceChildren(caption('1 / 2　选择改动范围'),heading(planTitle(p)),hint(p.why),
      option(-1,left.length===groups(p).length?'整个功能':'全部剩余改动',''))
    for (const i of groups(p)) {
      const extra = p.extras[i-1]
      if (saved.has(i)) box.append(hint(saved.get(i)+' · '+groupName(p,i)))
      else if (extra) box.append(option(i,extra.text,extra.step?'额外处理 · 依赖第 '+extra.step+' 步':'额外处理 · 可独立确认'))
      else box.append(option(i,groupName(p,i),(p.label?'改名为「'+p.label+'」\n':'')+p.steps.join(' → ')))
    }
    const preview = action('预确认并看图 · '+selected.size+' 项',()=>{
      a.write({action:'分层确认',plan:p,pick:left.filter(i=>selected.has(i))},p.why)
    },'primary wide')
    const needsMain = !main && [...selected].some(i=>p.extras[i-1]?.step)
    preview.disabled = !selected.size || needsMain
    const reject = action('拒绝所选',()=>rejectSelection(a,p,[...selected]),'reject')
    reject.disabled = !selected.size
    const buttons = row(preview,reject)
    buttons.classList.add('decide')
    box.append(buttons,hint(needsMain?'该项依赖主流程。可单独拒绝，预确认需选上主流程。':'预确认只看效果，拒绝前会再次核对范围。'))
    if (focus!==undefined) box.querySelector<HTMLInputElement>('[data-group="'+focus+'"]')?.focus({preventScroll:true})
  }
  redraw()
  return box
}

let active = ''
export function proposalTools(a:Controls,mark?:MarkSources,latest?:()=>Board) {
  const {board:b,n} = a
  const all = plans(b)
  const here = all.filter(p=>p.target===n.id)
  const top = part('div','','proposal-tools')
  const go = (p:Plan)=>{ active=p.key; modal.close(); a.pick(p.target) }
  const plan = here.find(p=>p.key===active) ?? here[0]
  if (plan && !pending(n) && !n.locked) top.append(scopePanel(a,plan,mark))
  const related = all.filter(p=>p!==plan && pathOf(b,item(b,p.target)!).some(x=>x.id===n.id))
  if (related.length) {
    top.append(caption('待确认 · '+related.length+' 个功能'))
    for (const p of related) {
      const card = action('',()=>go(p),'card')
      card.append(part('strong',planTitle(p)),part('small',remaining(b,p).length+' 项 ›'))
      top.append(card)
    }
  }
  if (latest && !n.locked && !pending(n)) {
    const load = (p:Plan)=>{
      if (latest().revision!==b.revision) throw Error('版本已变化，请重新编排')
      localStorage.setItem(prefix+p.key,JSON.stringify(p))
      go(p)
    }
    top.append(row(action('编排流程',()=>compose(b,n,load),'soft'),action('Agent 方案',()=>compose(b,n,load,true),'soft')))
  }
  if (!top.childElementCount) return false
  el('#detail').append(top)
  return true
}
export function proposalCards(b:Board,select:(id:string)=>void) {
  return plans(b).map(p=>{
    const button = action('',()=>{active=p.key;modal.close();select(p.target)},'card')
    const name = part('div')
    name.append(part('strong',planTitle(p)),hint(pathOf(b,item(b,p.target)!).map(x=>x.label).join(' / ')))
    button.append(name,part('small',remaining(b,p).length+' 项 ›'))
    return button
  })
}
export function proposalQueue(b:Board,select:(id:string)=>void) {
  const list = proposalCards(b,select)
  if (list.length) el('#queue').prepend(action('待确认 '+list.length,()=>open('待确认的功能',...list),'soft'))
}
