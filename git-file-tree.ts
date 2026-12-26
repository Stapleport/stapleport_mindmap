import type {FileFocus} from './git-file-focus.ts'
import {visibleFiles} from './git-file-index.ts'
import {filenameNote} from './git-filename.ts'
import type {PageBook} from './git-pages.ts'
import type {Project} from './git-review.ts'
import {el} from './src/shared/ui/ui.ts'
import {action,part,hint} from './src/shared/ui/controls.ts'

type View = {open:Set<string>}
const views = new WeakMap<PageBook,View>()
const isDir = (path:string)=>path.endsWith('/')
const name = (path:string)=>path.split('/').at(isDir(path)?-2:-1)!
function parents(path:string) {
  const dirs:string[] = []
  for (let i=path.indexOf('/');i>=0;i=path.indexOf('/',i+1)) dirs.push(path.slice(0,i+1))
  return dirs
}

let waiting:ResizeObserver|undefined

function revealFile(list:HTMLElement,button:HTMLElement) {
  waiting?.disconnect()
  function scroll() {
    if (!list.clientHeight || !button.offsetHeight) return
    waiting?.disconnect()
    const rect = button.getBoundingClientRect(), bounds = list.getBoundingClientRect()
    if (rect.top<bounds.top || rect.bottom>bounds.bottom)
      list.scrollTop += rect.top-bounds.top-Math.max(0,(bounds.height-rect.height)/2)
  }
  if (list.clientHeight) scroll()
  else {
    waiting = new ResizeObserver(scroll)
    waiting.observe(button)
  }
}

export function fileTree(book:PageBook,working:Project,focus:FileFocus,
    visit:(path:string)=>void,complete:()=>void,fail:(message:string)=>void) {
  const list = el('#sourceTree .tree-list')
  const input = el<HTMLInputElement>('#sourceTree input')
  const plus = el<HTMLButtonElement>('#sourceTree [data-step="expand"]')
  const minus = el<HTMLButtonElement>('#sourceTree [data-step="collapse"]')
  el('#sourceTitle').textContent = el('#treeSwitch button').textContent = '工程目录'
  el('#sourceTree + .grip').setAttribute('aria-label','调整工程目录宽度')
  list.classList.remove('map-groups')
  list.classList.add('file-tree')
  input.placeholder = '查中文备注、原名或路径'
  input.setAttribute('aria-label',input.placeholder)
  const view:View = views.get(book) ?? {open:new Set()}
  views.set(book,view)
  waiting?.disconnect()
  const {open} = view
  const linked = new Set(focus.paths)
  const folders = new Set(focus.paths.flatMap(parents))
  const total = focus.paths.length
  let position = 0
  const status = part('div','','tree-tool file-focus')
  const title = part('span')
  title.setAttribute('aria-live','polite')
  status.append(title)
  input.after(status)
  function locate(step:number) {
    position = (position+step+total)%total
    input.value = ''
    for (const dir of folders) open.add(dir)
    render(true)
  }
  if (total>1) {
    const previous = action('↑',()=>locate(-1)), next = action('↓',()=>locate(1))
    previous.title = '上一个关联文件'
    next.title = '下一个关联文件'
    for (const b of [previous,next]) b.setAttribute('aria-label',b.title)
    status.append(previous,next)
  }
  let pending = false
  const current = ()=>input.oninput===search
  function requireIndex(next:()=>void) {
    if (!book.missing.size || book.files) return next()
    if (!book.sources) return complete()
    if (pending) return
    pending = plus.disabled = minus.disabled = true
    list.setAttribute('aria-busy','true')
    void book.paths().then(()=>{
      if (current()) next()
    }).catch(e=>{
      if (current()) {
        fail(e instanceof Error?e.message:'目录加载失败，请重试')
        render()
      }
    }).finally(()=>{
      pending = false
      if (current()) list.removeAttribute('aria-busy')
    })
  }
  function search() {
    if (input.value.trim()) requireIndex(()=>render())
    else if (total) locate(0)
    else render()
  }
  input.oninput = search
  list.removeAttribute('aria-busy')
  function render(scroll=false) {
    waiting?.disconnect()
    const active = focus.paths[position]
    title.textContent = focus.label+(total>1?' '+(position+1)+'/'+total:'')
    title.title = active ?? focus.label
    const query = input.value.trim().toLowerCase()
    const partial = !!book.missing.size && !book.files
    const paths = visibleFiles(working.data,book.missing,book.files)
    const children = new Map<string,Set<string>>()
    function add(dir:string,path:string) {
      if (!children.has(dir)) children.set(dir,new Set())
      children.get(dir)!.add(path)
    }
    if (!query && partial) for (const path of book.sources?.roots ?? []) add('',path)
    for (const [path,slots] of paths) {
      if (query && ![path,filenameNote(path),...slots.map(i=>working.data.maps[i]!.document.root.label)]
        .some(s=>s.toLowerCase().includes(query))) continue
      let parent = ''
      for (const dir of parents(path)) { add(parent,dir); parent = dir }
      add(parent,path)
    }
    const html = document.createDocumentFragment()
    const closed:string[] = []
    let deepest:string[] = [], level = -1
    let chosen:HTMLElement|undefined
    function branch(dir:string,depth:number) {
      const entries = [...children.get(dir)??[]].sort((a,b)=>Number(isDir(b))-Number(isDir(a)) || a.localeCompare(b))
      for (const path of entries) {
        const row = part('div','','tree-line')
        row.style.paddingLeft = 'min('+(4+depth*12)+'px, 45%)'
        html.append(row)
        if (isDir(path)) {
          if (folders.has(path)) row.classList.add('ancestor')
          const expanded = !!query || open.has(path)
          const toggle = ()=>requireIndex(()=>{
            if (expanded) { for (const id of open) if (id.startsWith(path)) open.delete(id) }
            else open.add(path)
            render()
          })
          const button = action('',toggle,'tree-entry','folder')
          button.dataset.dir = path
          button.title = path
          button.append(part('span',name(path)))
          const arrow = action('',toggle,'disclosure','down')
          arrow.setAttribute('aria-label',(expanded?'收起 ':'展开 ')+name(path))
          for (const b of [button,arrow]) {
            b.setAttribute('aria-expanded',String(expanded))
            b.disabled = !!query
          }
          row.append(arrow,button)
          if (expanded) {
            if (depth>level) { level = depth; deepest = [] }
            if (depth===level) deepest.push(path)
            branch(path,depth+1)
          } else closed.push(path)
        } else {
          row.classList.add('leaf')
          const note = filenameNote(path)
          const button = action('',()=>visit(path),'tree-entry')
          button.dataset.file = path
          const maps = (paths.get(path)??[]).map(i=>working.data.maps[i]!.document.root.label)
          button.title = [path,note,...maps].join('\n')
          const label = part('span',note)
          label.append(part('small',name(path)))
          button.append(label)
          if (linked.has(path)) {
            row.classList.add('linked')
            button.dataset.linked = 'true'
            button.title = focus.label+' · '+button.title
          }
          if (active===path) {
            row.classList.add('current')
            button.setAttribute('aria-current','true')
            chosen = button
          }
          row.append(button)
        }
      }
    }
    branch('',0)
    if (!html.childElementCount) html.append(hint(query?'没有匹配的关联文件':'当前工程暂无关联文件'))
    if (partial && !book.sources) html.append(action('读取全部关联文件',complete,'tree-tool'))
    list.replaceChildren(html)
    if (scroll && chosen) revealFile(list,chosen)
    plus.disabled = !!query || !closed.length
    minus.disabled = !!query || !deepest.length
    plus.onclick = ()=>requireIndex(()=>{ for (const dir of closed) open.add(dir); render() })
    minus.onclick = ()=>{ for (const dir of deepest) open.delete(dir); render() }
  }
  if (total) locate(0)
  else render()
  if (total && book.sources && book.missing.size && !book.files) requireIndex(()=>render(true))
}
