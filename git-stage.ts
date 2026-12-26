import {batchBody,parseBatch,type Batch,type Edit} from './git-batch.ts'
import type {Project} from './git-review.ts'

export function makeBatch(baseCommit:string,edits:Edit[],message=''):Batch {
  return {format:'mindmap-batch/1',baseCommit,message:message.trim() || '请提交这 '+edits.length+' 项脑图修改',edits}
}

type Owner = {repositoryId?:number,viewer:()=>Promise<number>}
type Store = Pick<Storage,'length'|'key'|'setItem'|'removeItem'|'getItem'>
function contains(store:Store,prefix:string) {
  for (let i=0;i<store.length;i++) if (store.key(i)?.startsWith(prefix)) return true
  return false
}

function checked(raw:string) {
  const batch = parseBatch(raw)
  if (!batch) throw Error('暂存格式无效')
  validateDraft(batch)
  return batch
}

export function validateDraft(batch:Batch) {
  const body = batchBody(batch)
  if (/(?:github_pat_|gh[oprsu]_)[a-zA-Z0-9_]{12,}/.test(body))
    throw Error('请先移除修改或说明中的 GitHub 令牌。')
  return body
}

export function stash(client:Owner,name:string,storage:()=>Store,legacy?:()=>Store) {
  const repo = client.repositoryId
  const verified = repo!==undefined && Number.isSafeInteger(repo) && repo>0
  const prefix = 'mindmap.git.edits/2/'+repo+'/'
  const oldPrefix = 'mindmap.git.edits/1/'+name.toLowerCase()+'/'+repo+'/'
  let key:string|undefined, oldKey:string|undefined
  let expected:string|null = null, pending:string|null = null
  let unavailable = false
  async function identify() {
    if (key || unavailable || !verified) return
    try {
      const user = await client.viewer()
      if (!Number.isSafeInteger(user) || user<=0) return
      key = prefix+user
      oldKey = oldPrefix+user
    } catch { key = undefined }
  }
  async function exclusive<T>(task:()=>T|Promise<T>):Promise<T> {
    return key && globalThis.navigator?.locks ? await navigator.locks.request(key,task) : await task()
  }
  function assertCurrent() {
    if (!key) return
    let saved
    try { saved = storage().getItem(key) }
    catch {
      if (expected===null) return
      throw Error('无法核对浏览器里的暂存。请先导出修改，恢复存储权限后刷新页面。')
    }
    if (saved!==expected)
      throw Error('其他窗口已更改或清空暂存。请先导出本页需要的修改，再刷新页面。')
    if (expected!==null && pending!==null && pending!==expected)
      throw Error('当前标签页还有不同的旧版暂存，请先处理。')
  }
  function clearLegacy() {
    if (!legacy || !oldKey || pending===null) return
    if (legacy().getItem(oldKey)===pending) legacy().removeItem(oldKey)
    pending = null
  }
  function save(batch?:Batch) {
    const body = batch ? validateDraft(batch) : null
    if (!key) return false
    assertCurrent()
    try {
      if (body!==null) storage().setItem(key,body)
      else if (expected!==null) storage().removeItem(key)
      expected = body
      clearLegacy()
      return true
    } catch { return false }
  }
  return {
    async restore() {
      if (!verified) return
      try {
        let tab:Store|undefined
        try { tab = legacy?.() } catch {}
        if (!contains(storage(),prefix) && !(tab && contains(tab,oldPrefix))) return
        await identify()
        if (!key || !oldKey) throw Error()
        const id = key, previous = oldKey
        return await exclusive(()=>{
          expected = storage().getItem(id)
          pending = tab?.getItem(previous) ?? null
          if (expected!==null) {
            const batch = checked(expected)
            if (pending===expected) clearLegacy()
            return batch
          }
          if (pending===null) return
          const batch = checked(pending)
          save(batch)
          return batch
        })
      } catch {
        key = undefined
        expected = pending = null
        unavailable = true
        throw Error('无法恢复暂存。请检查登录账号和浏览器存储后刷新页面，已有暂存未被覆盖。')
      }
    },
    identify,save,exclusive,assertCurrent,
    get persisted() { return expected!==null },
    get retained() { return expected!==null || pending!==null },
    get previous() { return key && expected!==null && pending!==expected ? pending : null },
    clearLegacy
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
