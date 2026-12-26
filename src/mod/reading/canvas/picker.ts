import { search, title, type Book, type Topic } from '../tree.ts'
import { button, el } from '../../../shared/ui/ui.ts'

type Matches = { ids:string[], route:string, fallback?:string }
function method({route,fallback}:Matches) {
  if (fallback==='busy') return '模型繁忙，已用分层匹配'
  if (fallback==='model-unavailable') return '模型不可用，已用分层匹配'
  if (fallback==='no-reranker') return '多向量匹配，未重排'
  if (route==='exact') return '精确匹配'
  if (route==='agreement') return '词项与语义一致'
  return route==='relations'?'关联扩展与重排':'语义重排'
}

export function pick(book: Book, go: (node: Topic) => void, group?: Topic[], expand?: () => void, hybrid?: (q:string)=>Promise<Matches>) {
  const dialog = el<HTMLDialogElement>('#picker')
  const input = el<HTMLInputElement>('#query')
  const matches = el('#matches')
  const summary = el('#summary')
  input.value = ''
  let cursor = 0
  function results(reply?:Matches) {
    const ids=reply?.ids
    const found = ids ? ids.flatMap(id=>book.entries.filter(e=>e.node.id===id)) : search(book, input.value).filter(item => !group || group.includes(item.node))
    cursor = 0
    summary.textContent = (expand ? '收起的节点' : group ? '关联节点' : '全图') + ' · ' + found.length.toLocaleString('en-US') + ' 项'
    if (reply) {
      summary.textContent=method(reply)+' · '+found.length+' 条候选，请核对原文'
      summary.append(button('返回文字匹配',()=>results()))
    } else if (hybrid && input.value.trim()) {
      const q=input.value.trim()
      const run=button('智能检索本图',async()=>{
        run.disabled=true
        run.textContent='正在检索…'
        const slow=setTimeout(()=>{ run.textContent='正在检索，首次建索引可能需要几分钟…' },2500)
        try {
          const hits=await hybrid(q)
          if (dialog.open && run.isConnected) results(hits)
        } catch (err) {
          if (dialog.open && run.isConnected) {
            summary.firstChild!.textContent=err instanceof Error ? err.message : '检索失败'
            run.disabled=false
            run.textContent='重试'
          }
        } finally { clearTimeout(slow) }
      })
      summary.append(run)
    }
    if (expand) summary.append(button('在画布展开', () => { dialog.close(); expand() }))
    matches.replaceChildren()
    let offset = 0
    function load() {
      for (const { node, path } of found.slice(offset, offset + 50)) {
        const row = button(title(node), () => { dialog.close(); go(node) })
        const sub = document.createElement('small')
        sub.textContent = node.id + '　' + path
        row.append(sub)
        matches.append(row)
      }
      offset += 50
    }
    load()
    matches.firstElementChild?.classList.add('chosen')
    matches.scrollTop = 0
    matches.onscroll = () => {
      if (offset < found.length && matches.scrollHeight - matches.scrollTop - matches.clientHeight < 160) load()
    }
    input.onkeydown = e => {
      if (e.isComposing || !found.length) return
      if (e.key === 'Enter') {
        e.preventDefault()
        const row = matches.children[cursor] as HTMLElement
        row.click()
        return
      }
      if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
      e.preventDefault()
      matches.children[cursor]?.classList.remove('chosen')
      cursor = Math.max(0, Math.min(found.length - 1, cursor + (e.key === 'ArrowUp' ? -1 : 1)))
      if (cursor >= offset) load()
      matches.children[cursor]?.classList.add('chosen')
      matches.children[cursor]?.scrollIntoView({ block: 'nearest' })
    }
  }
  input.oninput = () => results()
  results()
  dialog.showModal()
  input.focus()
}
