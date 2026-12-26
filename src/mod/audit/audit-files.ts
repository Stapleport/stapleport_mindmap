import { type Task, verifyTask } from '../../core/audit/audit.ts'

type Ticket = { key: string, owner: string, until: number }
export const localAgent = () => import.meta.env?.MODE === 'bk' && location.protocol === 'http:' && location.hostname === '127.0.0.1' && location.port === '8742'
export function ticket(id: string): Ticket | undefined {
  const value = sessionStorage.getItem('audit.' + id)
  const connection = value && JSON.parse(value)
  if (connection?.until > Date.now()) return connection
}
type Call = 'start' | 'pull' | 'stop'
export async function connect(task: Task, command: Call): Promise<{ raw?: string }> {
  if (import.meta.env?.MODE !== 'bk' || !localAgent()) throw Error('请以 dev:bk 启动本机开发服务，或下载离线任务包。')
  const old = ticket(task.id)
  if (old && command === 'start') throw Error('该任务已有连接')
  if (!old && command !== 'start') throw Error('连接已过期，请重新连接')
  const response = await fetch('/__mindmap_agent', {
    method:'POST', headers:{ 'Content-Type':'application/json', 'X-Mindmap':'1' }, redirect:'error',
    body: JSON.stringify(old ? { command, key:old.key, owner:old.owner } : { command, task }),
    signal: AbortSignal.timeout(10000)
  })
  const data = await response.json()
  const key = 'audit.' + task.id
  if (!response.ok) {
    if (data.error?.includes('已失效')) sessionStorage.removeItem(key)
    throw Error(data.error)
  }
  if (command === 'start') sessionStorage.setItem(key, JSON.stringify(data))
  if (command === 'stop') sessionStorage.removeItem(key)
  return data
}

type Saved = Task & { time: number }
function database() {
  return new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open('mindmap-v2-audit',1)
    request.onupgradeneeded = () => request.result.createObjectStore('tasks', { keyPath:'id' }).createIndex('target',['board','node'])
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function access<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database()
  try {
    return await new Promise<T>((resolve,reject) => {
      const tx = db.transaction('tasks',mode)
      const result = run(tx.objectStore('tasks'))
      tx.oncomplete = () => resolve(result.result)
      tx.onabort = () => reject(tx.error ?? Error('未能保存任务'))
    })
  } finally { db.close() }
}
export const keep = (t: Task) => access('readwrite', store => store.put({ ...t, time: Date.now() }))
export const recall = async (id: string) => verifyTask(await access<Task>('readonly', store => store.get(id)))
export async function taskList(board: string, node: string) {
  const items = await access<Saved[]>('readonly', store => store.index('target').getAll([board,node]))
  return items.sort((a,b) => b.time-a.time).map(({ id, goal, mode, base, node }) => ({ id, goal, mode, base, node }))
}
