const tokenURL = 'https://github.com/login/oauth/access_token'
const jsonType = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i
const cookieName = '__Host-mindmap-github'
const cookieLimit = 3600
const maxSessionAge = 30*24*60*60
const sessionIdFormat = /^[a-f0-9]{32}$/
const seconds = ()=>Math.floor(Date.now()/1000)

function reply(status,data,headers={}) {
  return Response.json(data,{status,headers:{
    'Cache-Control':'no-store',
    'Cross-Origin-Resource-Policy':'same-origin',
    'X-Content-Type-Options':'nosniff',
    ...headers
  }})
}

function configured({SITE_ORIGIN:origin,GITHUB_CLIENT_ID:id,GITHUB_APP_SLUG:slug,GITHUB_CLIENT_SECRET:secret}) {
  if (typeof id!=='string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)
    || typeof slug!=='string' || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)
    || typeof secret!=='string' || !secret || /[\s<>]/.test(secret)) return false
  try {
    const url = new URL(origin)
    return url.origin===origin && (url.protocol==='https:'
      || url.protocol==='http:' && url.hostname==='127.0.0.1' && Number(url.port)>0)
  } catch {
    return false
  }
}

function sameOrigin({headers},url,origin,requireOrigin) {
  return url.origin===origin
    && (!headers.has('host') || headers.get('host')===url.host)
    && (!headers.has('sec-fetch-site') || headers.get('sec-fetch-site')==='same-origin')
    && (!requireOrigin && !headers.has('origin') || headers.get('origin')===origin)
}

async function readText(message,limit,signal) {
  const length = message.headers.get('content-length')
  const reader = message.body.getReader()
  const cancel = ()=>reader.cancel().catch(()=>{})
  signal.addEventListener('abort',cancel,{once:true})
  try {
    if (signal.aborted) throw Error()
    if (length!==null && !/^\d+$/.test(length)) throw Error()
    if (Number(length)>limit) throw RangeError()
    const bytes = new Uint8Array(limit)
    let size = 0
    for (;;) {
      const {done,value} = await reader.read()
      if (signal.aborted) throw Error()
      if (done) break
      if (size+value.byteLength>limit) throw RangeError()
      bytes.set(value,size)
      size+=value.byteLength
    }
    if (length!==null && !message.headers.has('content-encoding') && Number(length)!==size) throw Error()
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size))
  } finally {
    signal.removeEventListener('abort',cancel)
    cancel()
  }
}

function loginInput(text,action) {
  const input = JSON.parse(text)
  if (!input || typeof input!=='object' || Array.isArray(input)) throw Error()
  const count = Object.keys(input).length
  if (count!==(text.match(/"\s*:/g)?.length ?? 0)) throw Error()
  if (action==='exchange') {
    if (count!==2 || typeof input.code!=='string' || !/^[\w-]{1,256}$/.test(input.code)
      || typeof input.verifier!=='string' || !/^[\w-]{43}$/.test(input.verifier)) throw Error()
    return input
  }
  if (action==='session' && !count) return input
  if (typeof input.sessionId!=='string' || !sessionIdFormat.test(input.sessionId)
    || count!==1 && !(action==='session' && count===2 && input.renew===true)) throw Error()
  return input
}

function cookie(value='',maxAge=0) {
  return {'Set-Cookie':cookieName+'='+value+'; Max-Age='+maxAge+'; Path=/; Secure; HttpOnly; SameSite=Strict'}
}

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}

async function sessionKey(env) {
  const hex = env.GITHUB_SESSION_KEY
  if (!env.SITE_ORIGIN.startsWith('https://') || typeof hex!=='string' || !/^[a-f0-9]{64}$/i.test(hex)
    || hex.toLowerCase()===env.GITHUB_CLIENT_SECRET.toLowerCase()) return
  const raw = Uint8Array.from(hex.match(/../g),pair=>parseInt(pair,16))
  return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
}

function cipher(env,iv) {
  const context = [cookieName,1,env.SITE_ORIGIN,env.GITHUB_CLIENT_ID]
  return {name:'AES-GCM',iv,additionalData:new TextEncoder().encode(JSON.stringify(context))}
}

async function seal(env,key,session) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plaintext = new TextEncoder().encode(JSON.stringify(session))
  const encrypted = await crypto.subtle.encrypt(cipher(env,iv),key,plaintext)
  const bytes = new Uint8Array(iv.length+encrypted.byteLength)
  bytes.set(iv)
  bytes.set(new Uint8Array(encrypted),iv.length)
  const value = encode(bytes)
  if (value.length>cookieLimit) throw RangeError()
  return value
}

async function openSession(env,key,header) {
  if (!key || !header) return
  const cookies = header.split(';').map(item=>item.trim()).filter(item=>item.startsWith(cookieName+'='))
  if (cookies.length!==1) return
  const value = cookies[0].slice(cookieName.length+1)
  if (value.length>cookieLimit || !/^[\w-]+$/.test(value)) return
  try {
    const bytes = Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
    if (bytes.length<=28 || encode(bytes)!==value) return
    const plain = await crypto.subtle.decrypt(cipher(env,bytes.subarray(0,12)),key,bytes.subarray(12))
    const session = JSON.parse(new TextDecoder().decode(plain))
    if (session.sessionExpiresAt>seconds()) return session
  } catch {
    return
  }
}

function signedIn(env,{token,sessionId,expiresAt},headers) {
  return reply(200,{token,sessionId,expiresIn:expiresAt-seconds(),slug:env.GITHUB_APP_SLUG},headers)
}

async function exchange(env,key,input,previous) {
  const signal = AbortSignal.timeout(10000)
  const failed = ()=>reply(502,{error:previous?'refresh_failed':'exchange_failed'})
  const fields = previous
    ? {grant_type:'refresh_token',refresh_token:previous.refreshToken}
    : {redirect_uri:env.SITE_ORIGIN+'/git.html',code:input.code,code_verifier:input.verifier}
  try {
    const response = await fetch(tokenURL,{
      method:'POST',redirect:'manual',cache:'no-store',signal,
      headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({
        client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,...fields
      })
    })
    if (response.status!==200 && !(previous && [400,401,403].includes(response.status))
      || response.redirected || response.url && response.url!==tokenURL
      || !jsonType.test(response.headers.get('content-type'))) {
      response.body?.cancel().catch(()=>{})
      return failed()
    }
    const data = JSON.parse(await readText(response,8192,signal))
    if (previous && ['bad_refresh_token','invalid_grant'].includes(data?.error))
      return reply(401,{error:'session_expired'},cookie())
    if (response.status!==200 || !data || typeof data!=='object' || 'error' in data || typeof data.access_token!=='string'
      || 'token_type' in data && data.token_type!=='bearer'
      || !/^ghu_[\w.~+\/-]{1,1024}={0,2}$/.test(data.access_token)
      || !Number.isInteger(data.expires_in) || data.expires_in<=0 || data.expires_in>28800) return failed()
    if (!key) return reply(200,{token:data.access_token})
    if (typeof data.refresh_token!=='string' || !/^ghr_[\w.~+\/-]{1,1024}={0,2}$/.test(data.refresh_token)
      || !Number.isInteger(data.refresh_token_expires_in)
      || data.refresh_token_expires_in<=0 || data.refresh_token_expires_in>15897600) return failed()
    const maxAge = Math.min(maxSessionAge,data.refresh_token_expires_in)
    const now = seconds()
    const session = {
      sessionId:previous?.sessionId ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''),
      token:data.access_token,refreshToken:data.refresh_token,
      expiresAt:now+data.expires_in,sessionExpiresAt:now+maxAge
    }
    return signedIn(env,session,cookie(await seal(env,key,session),maxAge))
  } catch {
    return signal.aborted ? reply(504,{error:previous?'refresh_timeout':'exchange_timeout'}) : failed()
  }
}

export default {
  async fetch(request,env={}) {
    const url = new URL(request.url)
    const action = /^\/auth\/github\/(config|exchange|session|logout)$/.exec(url.pathname)?.[1]
    if (!action || url.href!==url.origin+url.pathname) return reply(404,{error:'not_found'})
    const config = action==='config'
    const method = config ? 'GET' : 'POST'
    if (request.method!==method) return reply(405,{error:'method_not_allowed'},{Allow:method})
    if (!configured(env)) return reply(503,{error:'login_unavailable'})
    if (!sameOrigin(request,url,env.SITE_ORIGIN,!config)) return reply(403,{error:'forbidden'})
    if (config) return reply(200,{clientId:env.GITHUB_CLIENT_ID,slug:env.GITHUB_APP_SLUG})
    if (!jsonType.test(request.headers.get('content-type')) || request.headers.has('content-encoding'))
      return reply(415,{error:'expected_json'})
    const signal = AbortSignal.timeout(10000)
    let input
    try {
      input = loginInput(await readText(request,1024,signal),action)
    } catch (error) {
      if (signal.aborted) return reply(408,{error:'request_timeout'})
      return reply(error instanceof RangeError ? 413 : 400,{error:'invalid_request'})
    }
    const key = await sessionKey(env)
    if (action==='exchange') return exchange(env,key,input)
    const header = request.headers.get('cookie')
    const session = await openSession(env,key,header)
    if (session && input.sessionId && input.sessionId!==session.sessionId)
      return reply(409,{error:'session_changed'})
    if (action==='logout') return reply(200,{ok:true},cookie())
    if (!session) return reply(401,{error:'session_expired'},header?.includes(cookieName+'=') ? cookie() : {})
    if (!input.renew && session.expiresAt-seconds()>300) return signedIn(env,session)
    return exchange(env,key,input,session)
  }
}
