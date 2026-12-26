import { remote, source } from '../../core/board/remote.ts'
import { isExample, mapDirectory, projectRoots, projectName, type MapEntry } from '../../core/board/workspace.ts'
import { projectMenu } from './workspace-panel.ts'
import { el } from '../../shared/ui/ui.ts'
import { previousNames, contentView, mapDocument, markdown, outline, root, snapshot, type Board } from '../../core/board/desk-data.ts'
import { add, list } from '../../core/board/desk-store.ts'
import { visit } from '../../shared/ui/navigation.ts'
import { action, caption, field, hint, link, part, row, text } from '../../shared/ui/controls.ts'

import { copy, download, fail, modal, open } from '../../shared/ui/dialog.ts'
const body = el('#content')

export function share(board: Board) {
  const md = field('导出预览', markdown(board), 11)
  md.readOnly = true
  const file = root(board).label.slice(0, 40) + '-v' + board.revision
  open('导出当前版本', hint('包含待决定项、归档分支、拒绝理由和备注，分享前请核对内容。'), md,
    row(action('下载 Markdown', () => download(file + '.md', md.value), 'primary'), copy(md)),
    action('下载脑图 JSON', () => download(file + '.map.json', mapDocument(board)), 'soft'),
    hint('脑图 JSON 保留当前树、顺序、备注、只读权限和节点关联，可重新导入。'),
    hint('完整记录含历史文字、依据片段、已存报告和导入原件。任务资料包另行保存。'),
    action('下载完整记录 JSON', () => download(file + '.json', board), 'soft'))
  if (board.snapshot) body.append(action('下载导入时的原件', () => download('original.json', board.snapshot!.original), 'soft'))
}
async function create(b: Board) {
  try { visit((await add(b)).id) } catch (e) { fail(e) }
}
export function newBoard(parent?:Board) {
  const question = field('比如，改完代码后要交付什么？', '', 1)
  const content = field('开发结果\n  改过的文件\n  已知问题\n测试结果', '', 7)
  open('新建脑图', caption('你想弄清什么？'), question, caption('粘贴大纲 · 可留空'), hint('一行一个节点，每向下一级多缩进两个空格。'), content,
    action('创建并打开', () => {
      try {
        const b = outline(question.value,content.value)
        if (parent?.space) b.space={...parent.space,key:b.id}
        void create(b)
      } catch (e) { fail(e) }
    }, 'primary'))
  question.focus()
}
function directoryTree(choices:Board[],current:Board,active:string) {
  const {top,detached,others,count} = mapDirectory(choices,current)
  const roots = projectRoots(choices)
  const directory = part('div','','map-directory')
  const filter = document.createElement('input')
  filter.type='search'
  filter.placeholder='搜索图名或编号'
  filter.setAttribute('aria-label',filter.placeholder)
  const tree = part('div','','map-tree')
  const folded = new Set<string>()
  function render() {
    const query = filter.value.trim().toLowerCase()
    function branch({board:b,alias,children}:MapEntry,other=false):HTMLElement|undefined {
      const title = root(b).label
      const label = roots.includes(b)?projectName(b,roots):title
      const info = [label,alias && alias!==title?alias:'','board='+b.id].filter(Boolean).join(' · ')
      const match = [info,...previousNames.get(b.id)??[]].some(name=>name.toLowerCase().includes(query))
      const list = part('div','','map-children')
      for (const child of children) {
        const node = branch(child)
        if (node) list.append(node)
      }
      if (!match && !list.childElementCount) return
      const entry = part('div','','map-entry')
      const selected = b.id===active
      const pick = action('',()=>selected && document.body.classList.contains('studio')?modal.close():visit(b.id),'map-pick',children.length?'folder':'map')
      pick.dataset.board=b.id
      pick.title=info
      if (selected) pick.setAttribute('aria-current','page')
      pick.append(part('span',label,'map-name'))
      if (selected) pick.append(part('span','当前','map-current'))
      pick.append(part('small',other?'切换工程':b.items.length+' 项'))
      const line = part('div','','map-line')
      if (list.childElementCount) {
        const toggle = action('',()=>{
          if (list.hidden) folded.delete(b.id)
          else folded.add(b.id)
          expand(!list.hidden)
        },'map-toggle','down')
        function expand(hidden:boolean) {
          list.hidden=hidden
          toggle.setAttribute('aria-expanded',String(!hidden))
          toggle.setAttribute('aria-label',(hidden?'展开':'收起')+title)
        }
        expand(!query && folded.has(b.id))
        line.append(toggle)
      }
      line.append(pick)
      entry.append(line)
      if (list.childElementCount) entry.append(list)
      return entry
    }
    tree.replaceChildren()
    function section(title:string,entries:MapEntry[],other=false) {
      const group = part('div','','map-group')
      for (const entry of entries) {
        const node = branch(entry,other)
        if (node) group.append(node)
      }
      if (group.childElementCount) tree.append(caption(title),group)
    }
    section((remote?source:current.space?'当前工程':'本机图集')+' · '+count+' 张图',[top])
    section('尚未挂接',detached)
    section('其他工程',others.map(board=>({board,children:[]})),true)
    if (!tree.childElementCount) tree.append(hint('没有匹配的脑图'))
  }
  filter.oninput=render
  render()
  directory.append(filter,tree)
  return directory
}

export async function library(board: Pick<Board, "id">,projectOnly=false) {
  try {
    const all = await list()
    const current = all.find(b=>b.id===board.id) ?? all.find(b=>b.id==='home') ?? all[0]!
    const personal = !remote && !!current.space
    const choices = personal ? all.filter(b=>b.space) : all
    const legacy = personal ? all.filter(b=>!b.space && !isExample(b.id)) : []
    const menu = projectMenu(choices,current)
    if (remote) {
      const toggle=action(projectOnly?'切换脑图':'工程工作区与 AI 接入',()=>library(board,!projectOnly),'soft')
      return open(projectOnly?'工程工作区 · '+source:'工程脑图 · '+source,
        ...(projectOnly?menu:[directoryTree(choices,current,board.id)]),toggle)
    }
    const older = legacy.length ? [caption('旧版自建脑图'),row(...legacy.map(b=>action(root(b).label,()=>visit(b.id),'soft')))] : []
    if (projectOnly) return open('工程工作区',...menu,...older,row(action('＋ 新建脑图',()=>newBoard(current),'soft'),action('切换脑图',()=>library(board))))
    const files = directoryTree(choices,current,board.id)
    const file = document.createElement('input')
    file.type = 'file'
    file.accept = '.json'
    file.onchange = async () => {
      try {
        const f = file.files?.[0]
        if (!f) return
        if (f.size > 2 * 1024 * 1024) throw Error('仅支持 2 MB 以内的 JSON 树')
        const b = snapshot(JSON.parse(await f.text()))
        if (current.space) b.space={...current.space,key:b.id}
        open('核对导入副本', text(root(b).label), hint(contentView(b).snapshot!.report), action('新建独立副本', () => create(b), 'primary'))
      } catch (e) { fail(e) }
    }
    const help = document.createElement('details')
    help.append(part('summary','演练与资料'), row(link('小图演练 ↗','./?m=small'),
      link('大图演练 ↗', './?m=large'), link('工程对照 ↗', './trace.html'), link('计划 ↗', './plan.html')))
    open('我的脑图',files,...older,
      row(action('＋ 新建', ()=>newBoard(current), 'primary'), action('导入脑图 JSON', () => file.click(), 'soft'),
        action('工程工作区与 AI 接入',()=>library(board,true),'soft')),help)
    files.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
  } catch (e) { fail(e) }
}
