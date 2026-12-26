import files, { reviews } from 'virtual:v2-index'
import type { columns } from './v2-columns.ts'
import { children, item, pathOf, type Board } from '../../core/board/desk-data.ts'
import { mapTitles, purposeMap, viewMap, descriptions, anchor, connections, changed, dependencies, impact, architecture, modules, scopes, peers, directoryOf, projectScope, projectItems, type Module, type Check } from '../../core/project/v2-project.ts'
import { action, caption, field, heading, hint, link, part, row, text, type Controls } from '../../shared/ui/controls.ts'
import { open, fail } from '../../shared/ui/dialog.ts'
import { el } from '../../shared/ui/ui.ts'

const builtIn = new Set(projectItems().map(n=>n.id))
export const projectNode = (id:string) => builtIn.has(id)
const passed = files.reduce((sum,f)=>sum+(f.passed ?? 0),0)
const testLabel = (path:string) => {
  const count = files.find(f=>f.path===path)?.passed
  return count ? '本次构建 · '+count+' 项自动测试通过' : '未附运行结果'
}

function sources(board:Board,m:Module,c:Check) {
  const current = dependencies(files,m,c)
  const extra = children(board,c[0])
  if (extra.length) current['例外与补充'] = JSON.stringify(extra.map(n=>[n.id,n.label]))
  return current
}
function status(b:Board,m:Module,c:Check) {
  const n = item(b,c[0])!, v = n.verification
  const diff = v ? changed(v,n.label,sources(b,m,c)) : []
  return {n,diff,result:diff.length?'待复核':v?.result ?? '未验收'}
}
function totals(b:Board,scope=scopes) {
  const results = scope.flatMap(m=>m.checks.filter(c=>item(b,c[0])).map(c=>status(b,m,c).result))
  return ['通过','偏差','待复核','未验收'].map(s=>[s,results.filter(r=>r===s).length])
    .filter(([,n])=>n).map(([s,n])=>n+' 项'+s).join(' · ')
}
export function verificationSummary({board,pick}:Controls) {
  const list = part('div','','cards')
  for (const m of scopes) {
    if (!item(board,m.id)) continue
    const checks = m.checks.filter(c=>item(board,c[0])).map(c=>status(board,m,c))
    list.append(action(m.label+' · '+totals(board,[m]),()=>pick(m.id),'card'))
    for (const {n,result,diff} of checks) if (n.verification)
      list.append(action(result+' · '+n.label+'\n'+(diff.length?'有变化 · '+diff.join('、'):n.verification.note),()=>pick(n.id),'flat'))
  }
  return [caption('规则验收 · '+totals(board)),list]
}
function tile(label:string,sub:string,go:()=>void) {
  const b = action('',go,'card project-card')
  b.append(part('span',label),hint(sub))
  return b
}
function directory(a:Controls,scope?:Module,start?:string,inline?:HTMLElement,explorer?:ReturnType<typeof columns>) {
  function present(title:string,...nodes:HTMLElement[]) {
    if (!inline) return open(title,...nodes)
    inline.replaceChildren(...nodes)
    el('#detail').scrollTop = 0
  }
  const query = field('查文件或函数', '',1)
  const list = part('div','','cards')
  let filter = ''
  const choices = row()
  const show = () => {
    const q = query.value.trim().toLowerCase()
    const found = files.filter(f=>(!scope || scope.files.includes(f.path) || scope.tests.includes(f.path)) &&
      (!filter || f.layer===filter) && [f.path,...f.symbols.map(s=>s.name)].some(s=>s.toLowerCase().includes(q)))
    const layers = [...new Set(files.filter(f=>!scope || scope.files.includes(f.path) || scope.tests.includes(f.path)).map(f=>f.layer))]
    choices.replaceChildren(...['',...layers].map(l=>action(l || '全部',()=>{filter=l; show()},filter===l?'primary':'soft')))
    list.replaceChildren(caption(found.length+' 个文件'))
    const grouped = new Map<string,typeof found>()
    for (const f of found) {
      const dir = f.path.slice(0,f.path.lastIndexOf('/')+1)
      if (!grouped.has(dir)) grouped.set(dir,[])
      grouped.get(dir)!.push(f)
    }
    for (const [dir,entries] of grouped) {
      const group = document.createElement('details')
      group.open = !!scope || !!q || !!filter
      group.append(part('summary',(dir || '项目根目录')+' · '+entries.length))
      for (const f of entries) {
        const owners = scopes.filter(m=>m.files.includes(f.path)||m.tests.includes(f.path))
        group.append(tile(f.path.slice(dir.length),f.layer+' · '+owners.map(m=>m.label).join(' / '),()=>fileView(f.path)))
      }
      list.append(group)
    }
  }
  function display() {
    present(scope?.label ?? 'V2 工程目录',hint('模型 → 逻辑 → 存取 → 界面 → 入口。每层可引用同层或左侧的实现。'),
      query,choices,...(scope?[action('切到整个工程',()=>directory(a,undefined,undefined,inline),'flat')]:[]),list)
    show()
    if (!inline) query.focus()
  }
  function fileView(path:string) {
    const file = files.find(f=>f.path===path)!
    const {direct,related,callers,tests} = impact(files,path)
    const body = [heading(path),hint(file.layer+' · SHA-256 '+file.digest.slice(0,16)),caption('直接关联')]
    if (!explorer) body.unshift(action('← 返回目录',display,'flat'))
    const pick = explorer?.choose ?? a.pick
    for (const m of direct) {
      if (!item(a.board,m.id)) continue
      const checks = m.checks.filter(c=>c[2]===path && item(a.board,c[0]))
      if (!checks.length) body.push(action(item(a.board,m.id)!.label,()=>pick(m.id),'card'))
      for (const c of checks) body.push(tile(item(a.board,c[0])!.label,anchor(files,c),()=>pick(c[0])))
    }
    if (related.length) body.push(caption('沿引用关系建议复查'),row(...related.filter(m=>item(a.board,m.id)).map(m=>action(item(a.board,m.id)!.label,()=>pick(m.id),'soft'))))
    for (const [name,paths] of [['直接依赖',file.imports],['被引用',callers],['建议运行',tests]] as const) {
      if (paths.length) body.push(caption(name),...paths.map(p=>action(p,()=>explorer ? explorer.select(p) : fileView(p),'card')))
    }
    if (file.symbols.length) body.push(caption('顶层函数'),text(file.symbols.map(s=>s.name+' · L'+s.start+'–'+s.end).join('\n')))
    present('文件影响范围',...body)
  }
  query.oninput = show
  if (start) fileView(start)
  else display()
}
function moduleReview(a:Controls,m:Module) {
  const report = reviews[m.id]
  if (!report) return hint('核验资料已变化，请按当前版本重新审计。')
  return tile('查看核验报告 · '+report.checks.length+' 项',report.summary,()=>{
    const body = [text(report.summary),hint('依据构建时的任务资料和实测记录。人工验收另行记录。')]
    for (const check of report.checks) {
      const c = m.checks.find(c=>c[1]===check.expected)
      body.push(caption(check.expected),text(check.claim),hint('复验 · '+check.retest))
      for (const {path,line} of check.locations) {
        const label = path+' · L'+line
        body.push(files.some(f=>f.path===path)?action(label,()=>directory(a,m,path),'flat'):hint(label))
      }
      if (c) body.push(action('到这条规则验收 →',()=>a.pick(c[0]),'soft'))
    }
    open(m.label+' · 核验报告',...body,caption('尚需核对'),...report.gaps.map(hint),text(report.next))
  })
}
function record(a:Controls,m:Module,c:Check) {
  const note = field('记录操作、观察结果或测试记录位置',a.n.verification?.note,4)
  const snapshot = sources(a.board,m,c)
  const submit = (result:'通过'|'偏差') => {
    if (!note.value.trim()) return fail('请先填写实际观察结果')
    a.write({action:'验收',result,note:note.value,sources:snapshot})
  }
  open('记录验收',heading(a.n.label),hint(anchor(files,c)),note,
    hint('保存当前规则、实现依赖和测试文件的版本。以后打开新构建时，关联文件变化会提示复核。'),
    row(action('记录偏差',()=>submit('偏差'),'soft'),action('记录通过',()=>submit('通过'),'primary')))
}
export function projectPanel(a:Controls,audit:()=>void,inspector:boolean,explorer:ReturnType<typeof columns>,exception:()=>void,note:()=>void) {
  const {n,board,pick} = a
  const panel = el('#detail')
  const {group:m} = projectScope(pathOf(board,n))
  if (explorer.file && !inspector) {
    directory(a,undefined,explorer.file,panel,explorer)
    return
  }
  if (inspector) {
    const host = part('div','','project-explorer')
    const check = m?.checks.find(c=>c[0]===n.id)
    panel.append(heading(n.label),hint(check ? anchor(files,check) : m?.goal ?? 'V2 工程目录'),host)
    directory(a,m,explorer.file ?? check?.[2],host)
    return
  }
  const all = action('工程目录 · '+files.length+' 个文件',()=>explorer.browse(),'soft')
  if (!m) {
    const parts = n.id==='architecture' ? architecture : n.id==='business' ? modules : scopes
    if (n.parent) panel.append(action('← '+item(board,n.parent)!.label,()=>pick(n.parent!),'flat'))
    panel.append(heading(n.parent?n.label:'V2 工程设计'),text(n.id==='architecture' ? '入口装配各模块。节点与版本、工程索引和审计协议由各模块共用。' :
      n.id==='business' ? '每个模块对应 src/mod 下的独立目录，展开可查规则、例外和共用架构。' :
      '悬停查看架构与模块的连线，点进分支可查实现和验证范围。'),
      row(all,action('回看验收',a.summary,'flat')),
      hint(passed?'本次构建 · '+passed+' 项自动测试通过':'本次构建未附自动测试结果'),caption('人工验收 · '+totals(board,parts)))
    const list = part('div','','cards')
    if (n.parent) for (const m of parts.filter(m=>item(board,m.id))) list.append(tile(item(board,m.id)!.label,directoryOf(m)+' · '+m.goal,()=>pick(m.id)))
    else for (const id of ['architecture','business']) {
      if (!item(board,id)) continue
      const group = (id==='architecture' ? architecture : modules).filter(m=>item(board,m.id))
      list.append(tile(item(board,id)!.label+' · '+group.length,group.map(m=>item(board,m.id)!.label).join('、'),()=>pick(id)))
    }
    panel.append(list,row(link(mapTitles[purposeMap]+' ↗','./?m=system/mindmap-v2&view=tree&node=0'),link(mapTitles[viewMap]+' ↗','./?m=system/mindmap-v2-view&view=tree&node=0'),link('计划 ↗','./plan.html')))
    return
  }
  const c = m.checks.find(c=>c[0]===n.id)
  panel.append(action('← '+item(board,n.parent!)!.label,()=>pick(n.parent!),'flat'),heading(n.label),hint(directoryOf(m)),
    text(c && n.label===c[1] ? descriptions[c[3]] ?? m.goal : m.goal))
  const linked = peers(m.id).filter(p=>item(board,p.id)).map(p=>tile(item(board,p.id)!.label+' ↗',p.why,()=>pick(p.id)))
  const relation = caption(architecture.includes(m)?'关联业务模块':'共用架构')
  if (!c) panel.append(relation,...linked)
  if (c) {
    const {diff,result} = status(board,m,c)
    const extra = children(board,n.id)
    const checks = scopes.flatMap(m=>m.checks).filter(check=>item(board,check[0]))
    const next = checks[(checks.indexOf(c)+1)%checks.length]!
    panel.append(row(caption('例外与补充 · '+extra.length),action('＋ 补例外',exception,'flat'),action('记备注',note,'flat')),
      ...(n.notes?.length ? [hint('最近讨论 · '+n.notes.at(-1))] : []),
      ...extra.map(child=>action(child.label,()=>pick(child.id),'card extra')),
      caption('实现入口 · '+result),tile(c[2],anchor(files,c).split(' · ')[1]!,()=>explorer.select(c[2])),
      action('下一条需求 →',()=>pick(next[0]),'flat'))
    if (n.verification) panel.append(text(n.verification.result+' · '+n.verification.note))
    if (diff.length) panel.append(hint('需复核 · '+diff.join('、')))
    panel.append(action('记录验收',()=>record(a,m,c),'primary wide'))
  } else {
    panel.append(caption('验收条件 · '+totals(board,[m])))
    const list = part('div','','cards')
    for (const check of m.checks) {
      if (!item(board,check[0])) continue
      const {n,result} = status(board,m,check)
      list.append(tile(n.label,result+' · '+anchor(files,check),()=>pick(n.id)))
    }
    panel.append(list)
  }
  if (c) panel.append(relation,...linked)
  if (m.review) panel.append(moduleReview(a,m))
  panel.append(row(action('查实现目录',()=>explorer.browse(m.id),'soft'),action('全部关联',()=>directory(a,m),'flat'),action('AI 核验',audit,'soft'),action('讨论',a.discuss,'soft')),
    caption('验证范围'),text(m.gap),...m.tests.map(path=>tile(path,testLabel(path),()=>explorer.select(path))),
    hint('自动测试按文件统计。每条规则的人工验收单独记录。'),
    ...connections(board.id,n.id).map(d=>link('对照'+(d.board===viewMap?mapTitles[viewMap]:mapTitles[purposeMap])+' · '+d.selected+' ↗',
      './desk.html?'+new URLSearchParams({board:d.board,node:d.selected,view:'tree'}))),all)
}
