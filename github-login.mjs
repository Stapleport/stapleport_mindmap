const tokenURL = 'https://github.com/login/oauth/access_token'
const jsonType = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i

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

function loginInput(text) {
  const input = JSON.parse(text)
  const fieldCount = text.match(/"\s*:/g)?.length
  if (fieldCount!==2 || !input || !Object.hasOwn(input,'code') || !Object.hasOwn(input,'verifier')
    || typeof input.code!=='string' || !/^[\w-]{1,256}$/.test(input.code)
    || typeof input.verifier!=='string' || !/^[\w-]{43}$/.test(input.verifier)) throw Error()
  return input
}

async function exchange(env,{code,verifier}) {
  const signal = AbortSignal.timeout(10000)
  const failed = ()=>reply(502,{error:'exchange_failed'})
  try {
    const response = await fetch(tokenURL,{
      method:'POST',redirect:'manual',cache:'no-store',signal,
      headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({
        client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,
        redirect_uri:env.SITE_ORIGIN+'/git.html',code,code_verifier:verifier
      })
    })
    if (response.status!==200 || response.redirected || response.url && response.url!==tokenURL
      || !jsonType.test(response.headers.get('content-type'))) {
      response.body?.cancel().catch(()=>{})
      return failed()
    }
    const data = JSON.parse(await readText(response,8192,signal))
    if (!data || typeof data!=='object' || 'error' in data || typeof data.access_token!=='string'
      || 'token_type' in data && data.token_type!=='bearer'
      || !/^ghu_[\w.~+\/-]+={0,2}$/.test(data.access_token)
      || !Number.isInteger(data.expires_in) || data.expires_in<=0 || data.expires_in>28800) return failed()
    return reply(200,{token:data.access_token})
  } catch {
    return signal.aborted ? reply(504,{error:'exchange_timeout'}) : failed()
  }
}

export default {
  async fetch(request,env={}) {
    const url = new URL(request.url)
    const config = url.pathname==='/auth/github/config'
    if ((!config && url.pathname!=='/auth/github/exchange') || url.href!==url.origin+url.pathname)
      return reply(404,{error:'not_found'})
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
      input = loginInput(await readText(request,1024,signal))
    } catch (error) {
      if (signal.aborted) return reply(408,{error:'request_timeout'})
      return reply(error instanceof RangeError ? 413 : 400,{error:'invalid_request'})
    }
    return exchange(env,input)
  }
}
