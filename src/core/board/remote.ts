import type { Board } from './desk-data.ts'

export const remote = typeof document!=='undefined' && !!document.querySelector('meta[name="mindmap-service"]')
const key='mindmap.connection'
export type Head = {host:string,root:string,versions:[string,number][]}
export let source='本机'
export class RemoteError extends Error {
  latest?:Board
  unauthorized=false
}
export async function request<T>(op:string,args?:unknown,code=sessionStorage.getItem(key)):Promise<T> {
  if (!remote || !code) {
    const error=new RemoteError('请先连接工程主机')
    error.unauthorized=true
    throw error
  }
  let res:Response
  const search=op==='map.locate' || op==='map.resolve'
  const signal=AbortSignal.timeout(search?600000:12000)
  try {
    res=await fetch('/api/workspace',{method:'POST',redirect:'error',cache:'no-store',signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+code},body:JSON.stringify({op,args})})
  } catch {
    if (search && signal.aborted) throw new RemoteError('智能检索超时。首次建立索引较慢，可先用文字匹配，稍后重试。')
    throw new RemoteError('工程连接中断。请恢复服务或 SSH 后重试，保存结果以工程版本为准。')
  }
  const data=await res.json()
  if (!res.ok) {
    const error=new RemoteError(data.error || '工程请求失败')
    if (res.status===409) error.latest=data.latest
    if (res.status===401) { error.unauthorized=true; sessionStorage.removeItem(key) }
    throw error
  }
  return data
}
export async function connect(code?:string) {
  const info=await request<Head>('head',undefined,code)
  if (code) sessionStorage.setItem(key,code)
  source=info.host
  return info
}
