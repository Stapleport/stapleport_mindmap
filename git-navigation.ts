import {mapGroups} from './git-directory.ts'
import type {Project} from './git-review.ts'
import {pathOf,type Board} from './src/core/board/desk-data.ts'
import {keyOf} from './src/core/board/workspace.ts'
import {el,icon} from './src/shared/ui/ui.ts'
import {action,part,hint} from './src/shared/ui/controls.ts'
import {modal,open} from './src/shared/ui/dialog.ts'

export function navigation(main:Project,current:()=>Board,select:(b:Board)=>void,searchAll:()=>void) {
  const home = main.data.root
  const {groups,labels} = mapGroups(main.boards,home)
  function directory(filter:HTMLInputElement,folders:HTMLElement,sidebar=false) {
    filter.placeholder = '查目录或脑图'
    filter.setAttribute('aria-label',filter.placeholder)
    function showMaps() {
      const query = filter.value.trim().toLowerCase()
      const active = keyOf(current())
      const open = new Set([...folders.querySelectorAll('details[open]')].map(n=>(n as HTMLElement).dataset.name))
      const first = !folders.childElementCount
      folders.replaceChildren()
      function entry(key:string) {
        const b = action(labels.get(key)!,()=>{ filter.value=''; modal.close(); select(main.boards.get(key)!) },'map-pick','map')
        b.dataset.board = key
        b.title = labels.get(key)+' · '+key
        if (key===active) b.setAttribute('aria-current','page')
        return b
      }
      const matches = (key:string)=>(key+' '+labels.get(key)).toLowerCase().includes(query)
      if (matches(home)) folders.append(entry(home))
      for (const [name,keys] of groups) {
        const shown = keys.filter(matches)
        if (!shown.length) continue
        const group = document.createElement('details'), head = document.createElement('summary')
        head.innerHTML = icon('down')+icon('folder')
        head.append(name || '未分类',part('small',String(shown.length)))
        if (sidebar) group.ontoggle = ()=>{ if (folders.contains(group)) updateSteps() }
        group.dataset.name = name
        group.open = first || open.has(name) || !!query || shown.includes(active)
        group.append(head,...shown.map(entry))
        folders.append(group)
      }
      if (!folders.childElementCount) folders.append(hint('没有匹配的脑图'))
    }
    function updateSteps() {
      el<HTMLButtonElement>('#sourceTree [data-step="expand"]').disabled = !folders.querySelector('details:not([open])')
      el<HTMLButtonElement>('#sourceTree [data-step="collapse"]').disabled = !folders.querySelector('details[open]')
    }
    if (sidebar) {
      const plus = el<HTMLButtonElement>('#sourceTree [data-step="expand"]')
      const minus = el<HTMLButtonElement>('#sourceTree [data-step="collapse"]')
      for (const button of [plus,minus]) button.onclick = ()=>{
        for (const d of folders.querySelectorAll('details')) d.open = button===plus
        updateSteps()
      }
      filter.oninput = ()=>{ showMaps(); updateSteps() }
      showMaps()
      updateSteps()
      return
    }
    filter.oninput = showMaps
    showMaps()
  }
  const filter = el<HTMLInputElement>('#sourceTree input'), folders = el('#sourceTree .tree-list')
  folders.id = 'folders'
  folders.classList.remove('file-tree')
  folders.classList.add('map-groups')
  filter.value = ''
  folders.replaceChildren()
  el('#library').onclick = ()=>{
    const input = document.createElement('input')
    input.type = 'search'
    const tree = part('div','','map-tree map-groups')
    const host = part('div','','map-directory')
    host.append(input,tree)
    directory(input,tree)
    const search = action('搜索全部节点',()=>{modal.close(); searchAll()},'soft')
    search.id = 'globalSearch'
    open('工程图集 · '+main.boards.size+' 张',host,search,hint('跨图搜索会读取完整工程包。'))
    input.focus()
  }
  return ()=>{
    el('#sourceTitle').textContent = '工程图集 · '+main.boards.size+' 张'
    directory(filter,folders,true)
  }
}

export function searchNodes(main:Project,select:(b:Board,id:string)=>void) {
  const input = document.createElement('input')
  input.type = 'search'
  input.placeholder = '搜索所有图的节点、编号和备注'
  input.setAttribute('aria-label',input.placeholder)
  const results = part('div','','map-tree map-groups')
  results.id = 'nodeResults'
  const host = part('div','','map-directory')
  const count = hint('输入关键词定位到原图')
  count.setAttribute('aria-live','polite')
  host.append(input,results)
  const {labels} = mapGroups(main.boards,main.data.root)
  input.oninput = ()=>{
    const words = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
    results.replaceChildren()
    count.textContent = '输入关键词定位到原图'
    if (!words.length) return
    let matches = 0
    for (const [key,board] of main.boards) for (const n of board.items) {
      const text = [n.id,n.label,...n.notes ?? []].join(' ').toLowerCase()
      if (!words.every(w=>text.includes(w)) || ++matches>50) continue
      const label = [labels.get(key),...pathOf(board,n).slice(1).map(item=>item.label)].join(' › ')
      const button = action(label,()=>{modal.close();select(board,n.id)},'map-pick','map')
      button.title = label
      results.append(button)
    }
    count.textContent = matches?'找到 '+matches+' 个节点'+(matches>50?'，显示前 50 个，请缩小范围':''):'没有匹配的节点'
  }
  open('搜索全部节点',host,count)
  input.focus()
}
