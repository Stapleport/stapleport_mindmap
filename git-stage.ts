import {batchBody,parseBatch,type Batch,type Edit} from './git-batch.ts'
import type {Project} from './git-review.ts'

export function makeBatch(baseCommit:string,edits:Edit[],message=''):Batch {
  return {format:'mindmap-batch/1',baseCommit,message:message.trim() || '请提交这 '+edits.length+' 项脑图修改',edits}
}

type Owner = {repositoryId?:number,viewer:()=>Promise<number>}
type Store = Pick<Storage,'length'|'key'|'setItem'|'removeItem'|'getItem'>
export function stash(client:Owner,name:string,storage:()=>Store) {
  const prefix = 'mindmap.git.edits/1/'+name.toLowerCase()+'/'+client.repositoryId+'/'
  let key:string|undefined
  let unavailable = false
  async function identify() {
    if (key || unavailable || !client.repositoryId) return
    try {
      const user = await client.viewer()
      key = prefix+user
    } catch { key = undefined }
  }
  return {
    async restore() {
      if (!client.repositoryId) return
      try {
        const store = storage()
        if (!Array.from({length:store.length},(_,i)=>store.key(i)).some(k=>k?.startsWith(prefix))) return
        await identify()
        if (!key) throw Error()
        const saved = store.getItem(key)
        if (saved===null) return
        const batch = parseBatch(saved)
        if (!batch) throw Error()
        return batch
      } catch {
        key = undefined
        unavailable = true
        throw Error('无法恢复暂存。请检查登录账号和浏览器的会话存储，暂存文件未被覆盖。')
      }
    },
    identify,
    save(batch?:Batch) {
      if (!key) return false
      try {
        if (batch) storage().setItem(key,batchBody(batch))
        else storage().removeItem(key)
        return true
      } catch { return false }
    }
  }
}

export function describe(main:Project,edits:Edit[]) {
  const labels = new Map([...main.boards].map(([id,b])=>[id,new Map(b.items.map(n=>[n.id,n.label]))]))
  return edits.map(edit=>{
    const names = labels.get(edit.map)
    const before = edit.map+' / '+(names?.get(edit.node) ?? edit.node)
    let after:string
    switch (edit.op) {
      case 'add':
        names?.set(edit.id,edit.text)
        after = '新增子节点 · '+edit.text
        break
      case 'rename':
        names?.set(edit.node,edit.text)
        after = '改文字 · '+edit.text
        break
      case 'note': after = '记备注 · '+edit.text; break
      case 'bind': after = '绑定 · '+edit.file+' / '+edit.symbol; break
      case 'link':
        after = (edit.kind==='child'?'关联子图':'引用')+' · '+edit.targetMap+' / '+(labels.get(edit.targetMap)?.get(edit.target) ?? edit.target)
        break
      case 'archive': after = '归档 · 从工程包移除此分支及其全部子节点'; break
    }
    return {before,after}
  })
}
