const key = 'mindmap.github.login'
const last = 'mindmap.github.last'
const sessionLock = 'mindmap.github.session'
const expired = 'GitHub 登录已失效，请先导出修改，再刷新页面重新登录。'
const connectionError = '无法连接登录服务，请检查网络后重试'
const validNonce = /^[a-zA-Z0-9_-]{43}$/
const ttl = 10*60*1000
const invalid = '登录请求已失效，请在当前标签页重新登录'
const unavailable = '此站点未启用 GitHub 登录。可展开下方选项，用细粒度令牌连接。'

function encode(bytes:Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
function nonce() {
  return encode(crypto.getRandomValues(new Uint8Array(32)))
}

async function exclusive<T>(task:()=>Promise<T>):Promise<T> {
  return globalThis.navigator?.locks ? await navigator.locks.request(sessionLock,task) : task()
}
async function loginRequest(path:'config'|'exchange'|'session'|'logout',input?:object) {
  let response:Response
  try {
    response = await fetch('/auth/github/'+path,{
      method:input?'POST':'GET',credentials:input?'same-origin':'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000),
      ...(input?{headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}:{})
    })
  } catch {
    throw Error(connectionError)
  }
  if (response.redirected || !response.headers.get('content-type')?.startsWith('application/json')) return
  if ((path==='session' || path==='logout') && [401,409].includes(response.status)) throw new SessionEnded(expired)
  if (!response.ok) return
  try { return await response.json() } catch { throw Error(connectionError) }
}

export async function signIn() {
  if (!globalThis.crypto?.subtle || location.pathname!=='/git.html') throw Error(unavailable)
  const config = await loginRequest('config')
  if (typeof config?.clientId!=='string' || !/^[\w-]{1,128}$/.test(config.clientId)
    || typeof config.slug!=='string' || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(config.slug)) throw Error(unavailable)
  const state = nonce(), verifier = nonce()
  const challenge = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))
  const params = new URLSearchParams({
    client_id:config.clientId,redirect_uri:location.origin+'/git.html',state,
    code_challenge:encode(new Uint8Array(challenge)),code_challenge_method:'S256',prompt:'select_account'
  })
  try {
    sessionStorage.setItem(key,JSON.stringify({state,verifier,started:Date.now(),slug:config.slug}))
  } catch {
    throw Error('请允许当前标签页临时保存登录校验信息，或改用细粒度令牌')
  }
  location.assign('https://github.com/login/oauth/authorize?'+params)
}

export async function finishSignIn(params:URLSearchParams):Promise<Login> {
  let pending
  try {
    const saved = sessionStorage.getItem(key)
    sessionStorage.removeItem(key)
    pending = JSON.parse(saved ?? 'null')
  } catch {
    throw Error(invalid)
  }
  const {state,started,verifier,slug} = pending ?? {}
  const elapsed = Date.now()-started
  if (typeof state!=='string' || !validNonce.test(state) || params.getAll('state').length!==1 || params.get('state')!==state
    || typeof verifier!=='string' || !validNonce.test(verifier) || typeof slug!=='string' || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)
    || !Number.isSafeInteger(started) || elapsed<0 || elapsed>ttl) throw Error(invalid)
  if (params.has('error')) throw Error('未完成 GitHub 授权，可重新登录')
  const code = params.get('code')
  if (!code || params.getAll('code').length!==1 || !/^[\w-]{1,256}$/.test(code)) throw Error(invalid)
  return exclusive(async()=>{
    const reply = await loginRequest('exchange',{code,verifier})
    if (!validToken(reply?.token)) throw Error('未能完成 GitHub 登录，请重新登录')
    if (reply.sessionId===undefined) return {token:reply.token,install:installLink(slug)}
    const fresh = checkSession(reply)
    savePreference(fresh.sessionId)
    return persistent(fresh)
  })
}

class SessionEnded extends Error {}
type Session = {sessionId:string,token:string,expiresIn:number,slug:string}
const validId = (id:unknown):id is string=>typeof id==='string' && /^[a-f0-9]{32}$/.test(id)
const validToken = (token:unknown):token is string=>typeof token==='string' && /^ghu_[\w.~+\/-]+={0,2}$/.test(token)
const installLink = (slug:string)=>'https://github.com/apps/'+slug+'/installations/new'
function checkSession(data:Session,expected?:string) {
  if (!validId(data?.sessionId) || !validToken(data.token) || typeof data.slug!=='string'
    || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(data.slug) || !Number.isInteger(data.expiresIn)
    || data.expiresIn<1 || data.expiresIn>28800) throw Error(connectionError)
  if (expected && expected!==data.sessionId) throw new SessionEnded(expired)
  return data
}

function preference() {
  try {
    const value = JSON.parse(localStorage.getItem(last) ?? 'null')
    if (validId(value?.sessionId)) return {sessionId:value.sessionId,
      repositoryId:Number.isSafeInteger(value.repositoryId) && value.repositoryId>0 ? Number(value.repositoryId) : undefined}
  } catch { return null }
}
function forget(id:string) {
  try { if (preference()?.sessionId===id) localStorage.removeItem(last) } catch {}
}
function savePreference(sessionId:string,repositoryId?:number) {
  try {
    localStorage.setItem(last,JSON.stringify({sessionId,repositoryId}))
    return true
  } catch { return false }
}
export async function restoreSignIn() {
  if (location.pathname!=='/git.html' || !location.origin.startsWith('https://')) return
  return exclusive(async()=>{
    const previous = preference()
    if (previous===undefined) return
    try {
      const reply = await loginRequest('session',previous?{sessionId:previous.sessionId}:{})
      return persistent(checkSession(reply,previous?.sessionId))
    } catch (error) {
      if (!(error instanceof SessionEnded)) throw error
      if (previous) forget(previous.sessionId)
    }
  })
}

function persistent(initial:Session) {
  const {sessionId,slug} = initial
  let current = initial.token
  let due = Date.now()+Math.max(15,initial.expiresIn-240)*1000
  let ended = false
  let pending:Promise<string>|undefined
  const remember = (repositoryId?:number)=>{
    if (ended || preference()?.sessionId!==sessionId) return false
    return savePreference(sessionId,repositoryId)
  }
  async function update(rejected?:string) {
    if (ended) throw new SessionEnded(expired)
    let next = checkSession(await loginRequest('session',{sessionId}),sessionId)
    if (rejected===next.token)
      next = checkSession(await loginRequest('session',{sessionId,renew:true}),sessionId)
    if (ended) throw new SessionEnded(expired)
    current = next.token
    due = Date.now()+Math.max(15,next.expiresIn-240)*1000
    return current
  }
  async function getToken(rejected?:string):Promise<string> {
    if (ended) throw new SessionEnded(expired)
    if (pending) {
      await pending
      return getToken(rejected)
    }
    if (Date.now()<due && rejected!==current) return current
    pending = exclusive(()=>update(rejected)).catch(error=>{
      if (error instanceof SessionEnded) {
        ended = true
        current = ''
        forget(sessionId)
      }
      throw error
    }).finally(()=>{pending=undefined})
    return pending
  }
  function watch(report:(error:Error)=>void,onChange:()=>void) {
    let timer:number|undefined
    const schedule = ()=>{
      clearTimeout(timer)
      if (!ended && !document.hidden) timer = window.setTimeout(tick,Math.max(1000,due-Date.now()))
    }
    const tick = async()=>{
      clearTimeout(timer)
      if (ended || document.hidden) return
      try {
        await getToken()
        schedule()
      } catch (e) {
        report(e as Error)
        if (!ended) timer = window.setTimeout(tick,60000)
      }
    }
    const changed = (e:StorageEvent)=>{
      if (e.storageArea!==localStorage || (e.key!==last && e.key!==null) || preference()?.sessionId===sessionId) return
      ended = true
      current = ''
      onChange()
    }
    document.addEventListener('visibilitychange',tick)
    window.addEventListener('storage',changed)
    window.addEventListener('pagehide',()=>{
      clearTimeout(timer)
      document.removeEventListener('visibilitychange',tick)
      window.removeEventListener('storage',changed)
    },{once:true})
    schedule()
  }
  async function logout() {
    await exclusive(async()=>{
      try {
        if (!(await loginRequest('logout',{sessionId}))?.ok) throw Error('未能退出登录，请重试')
      } catch (error) {
        if (!(error instanceof SessionEnded)) throw error
      }
      ended = true
      current = ''
      forget(sessionId)
    })
  }
  return {install:installLink(slug),token:{getToken,watch,logout,remember,
    lastRepository:()=>{
      const previous = preference()
      return previous?.sessionId===sessionId ? previous.repositoryId : undefined
    }
  }}
}
export type Login = {token:string,install:string} | ReturnType<typeof persistent>
