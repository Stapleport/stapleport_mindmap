import {mapGroups} from './git-directory.ts'
import type {Project} from './git-review.ts'
import type {Board} from './src/core/board/desk-data.ts'
import {keyOf} from './src/core/board/workspace.ts'
import {el,icon} from './src/shared/ui/ui.ts'
import {action,part,hint} from './src/shared/ui/controls.ts'
import {modal,open} from './src/shared/ui/dialog.ts'

export function navigation(main:Project,current:()=>Board,select:(b:Board)=>void) {
  const home = main.data.root
  const {groups,labels} = mapGroups(main.boards,home)
  function directory(filter:HTMLInputElement,folders:HTMLElement,collapse?:HTMLElement) {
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
        group.dataset.name = name
        group.open = first || open.has(name) || !!query || shown.includes(active)
        group.append(head,...shown.map(entry))
        folders.append(group)
      }
      if (!folders.childElementCount) folders.append(hint('没有匹配的脑图'))
    }
    if (collapse) collapse.onclick = ()=>{
      const expand = !folders.querySelector('details[open]')
      for (const d of folders.querySelectorAll('details')) d.open = expand
      collapse.textContent = expand ? '−' : '+'
      collapse.title = expand ? '折叠全部目录' : '展开全部目录'
      collapse.setAttribute('aria-label',collapse.title)
    }
    filter.oninput = showMaps
    showMaps()
  }
  const filter = el<HTMLInputElement>('#sourceTree input'), folders = el('#sourceTree .tree-list')
  folders.id = 'folders'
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
    open('工程图集 · '+main.boards.size+' 张',host)
    input.focus()
  }
  return ()=>{
    el('#sourceTitle').textContent = '工程图集 · '+main.boards.size+' 张'
    directory(filter,folders,el('#sourceTree .tree-head button'))
  }
}
