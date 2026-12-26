const key = 'mindmap.github.login'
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

async function loginRequest(exchange?:{code:string,verifier:string}) {
  try {
    const response = await fetch(exchange?'/auth/github/exchange':'/auth/github/config',{
      method:exchange?'POST':'GET',credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000),
      ...(exchange?{headers:{'Content-Type':'application/json'},body:JSON.stringify(exchange)}:{})
    })
    if (!response.ok || response.redirected || !response.headers.get('content-type')?.startsWith('application/json')) return
    return await response.json()
  } catch {
    throw Error('无法连接登录服务，请检查网络后重试')
  }
}

export async function signIn() {
  if (!globalThis.crypto?.subtle || location.pathname!=='/git.html') throw Error(unavailable)
  const config = await loginRequest()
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

export async function finishSignIn(params:URLSearchParams) {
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
  const reply = await loginRequest({code,verifier})
  if (typeof reply?.token!=='string' || !/^ghu_[\w.~+\/-]+={0,2}$/.test(reply.token))
    throw Error('未能完成 GitHub 登录，请重新登录')
  return {token:reply.token as string,install:'https://github.com/apps/'+slug+'/installations/new'}
}
