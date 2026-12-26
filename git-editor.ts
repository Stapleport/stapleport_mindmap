import {branchOf,item,pathOf,uuid,type Board} from './src/core/board/desk-data.ts'
import {keyOf} from './src/core/board/workspace.ts'
import {action,caption,field,hint,part,row,text} from './src/shared/ui/controls.ts'
import {download,fail,modal,open} from './src/shared/ui/dialog.ts'
import {mapGroups} from './git-directory.ts'
import {batchBody,type Batch,type Edit} from './git-batch.ts'
import {describe,makeBatch} from './git-stage.ts'
import type {Project} from './git-review.ts'

export const tools = {child:'新增子节点',edit:'改文字',attachMap:'关联图与文件',archive:'归档分支',annotate:'记备注',exception:'补充例外'}
export type Tool = keyof typeof tools

function menu(label:string) {
  const select = document.createElement('select')
  select.setAttribute('aria-label',label)
  return select
}
function association(project:Project,map:string,node:string,file?:string) {
  const kind = menu('关联方式'), target = menu('目标脑图'), point = menu('目标节点')
  const {labels} = mapGroups(project.boards,project.data.root)
  for (const [id,label] of labels) if (id!==map) target.add(new Option(label,id))
  if (target.length) {
    kind.add(new Option('引用其他图的节点','reference'))
    kind.add(new Option('关联子图','child'))
  }
  kind.add(new Option('关联文件与实现入口','bind'))
  const path = field('工程内相对路径',file,1), symbol = field('函数或实现入口','',1)
  path.maxLength = 500
  symbol.maxLength = 200
  if (file) kind.value = 'bind'
  const show = ()=>{
    const bind = kind.value==='bind'
    target.hidden = point.hidden = bind
    path.hidden = symbol.hidden = !bind
    point.replaceChildren()
    const b = project.boards.get(target.value)
    if (b) for (const n of b.items) point.add(new Option(pathOf(b,n).map(p=>p.label).join(' / '),n.id))
  }
  kind.onchange = target.onchange = show
  show()
  function edit():Edit {
    if (kind.value==='bind') return {op:'bind',map,node,file:path.value.trim(),symbol:symbol.value.trim()}
    return {op:'link',map,node,kind:kind.value==='child'?'child':'reference',targetMap:target.value,target:point.value}
  }
  return {parts:[kind,target,point,path,symbol,hint('只记录关联信息，不读取目录或文件内容。')],edit}
}

export function editNode(project:Project,board:Board,node:string,tool:Tool,save:(edit:Edit)=>void,file?:string) {
  const original = item(board,node)
  if (!original) return
  const map = keyOf(board)
  const parts = [caption(map+' / '+original.label)]
  let edit:()=>Edit
  let input:HTMLTextAreaElement|undefined
  if (tool==='attachMap') {
    const form = association(project,map,node,file)
    parts.push(...form.parts)
    edit = form.edit
  } else if (tool==='archive') {
    const nodes = branchOf(board,original).nodes
    parts.push(text('将从工程包移除此分支的 '+nodes.length+' 个节点。发送前可撤销，合入后需通过 Git 历史找回。'),
      hint(nodes.map(n=>n.label).join(' / ')))
    edit = ()=>({map,node,op:'archive'})
  } else {
    const prefix = tool==='exception'?'例外 · ':''
    const box = field(tools[tool],tool==='edit'?original.label:'',tool==='annotate'?5:3)
    box.maxLength = tool==='annotate'?2000:300-prefix.length
    input = box
    parts.push(box)
    if (prefix) parts.push(hint('将在当前节点下新增以「'+prefix+'」开头的子节点。'))
    edit = ()=>{
      const text = box.value.trim()
      if (!text) throw Error('请填写内容')
      if (tool==='edit') return {map,node,op:'rename',text}
      if (tool==='annotate') return {map,node,op:'note',text}
      return {map,node,op:'add',text:prefix+text,id:uuid()}
    }
  }
  const button = action('暂存修改',()=>{
    try { save(edit()) } catch (error) { fail(error) }
  },'primary')
  button.id = 'stageSave'
  open(tools[tool],...parts,button)
  if (input) {
    input.focus()
    input.select()
    input.onkeydown = e=>{
      if (e.key==='Enter' && !e.isComposing && (e.ctrlKey || e.metaKey)) button.click()
    }
  }
}

export function reviewEdits(repo:string,main:Project,batch:Batch,description:string,problem:string,handlers:{
  locked:boolean,change:(value:string)=>void,undo:()=>void,discard:()=>void,send:(body:string)=>void
}) {
  const {edits,baseCommit} = batch
  const list = part('ol','','stage-rows')
  for (const [i,{before,after}] of describe(main,edits).entries()) {
    const line = part('li')
    const edit = edits[i]!
    const where = caption(baseCommit===main.sha?before:edit.map+' / '+edit.node)
    where.title = edits[i]!.node
    line.append(where,text(after))
    list.append(line)
  }
  const input = field('给 Agent 的说明（可选）',description,2)
  input.id = 'stageMessage'
  input.maxLength = 2000
  input.oninput = ()=>handlers.change(input.value)
  const send = action('发送 1 条 Issue · '+edits.length+' 项',()=>{
    try { handlers.send(batchBody(makeBatch(baseCommit,edits,input.value))) }
    catch (error) { fail(error) }
  },'primary')
  send.id = 'stageSend'
  send.disabled = !!problem
  const discard = action('放弃全部',()=>{
    if (confirm('放弃本批全部暂存修改和说明？')) handlers.discard()
  })
  discard.id = 'stageDiscard'
  const undo = action('撤销上一项',handlers.undo)
  undo.disabled = input.disabled = handlers.locked
  const exportBatch = action('导出修改',()=>{
    try { download('mindmap-edits.json',batchBody(makeBatch(baseCommit,edits,input.value))) }
    catch (error) { fail(error) }
  })
  open('核对暂存 · '+edits.length+' 项',caption(repo+' · main @ '+baseCommit.slice(0,8)),
    list,row(undo,exportBatch,discard),input,
    problem ? part('p',problem,'error') : hint('发送成功后清空本批暂存，画布回到主分支。Agent 读取私库 Issue 后再提交。'),
    send)
  modal.scrollTop = 0
}
