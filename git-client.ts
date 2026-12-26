import {openPages} from './git-pages.ts'

const limit = 16*1024*1024
const api = 'https://api.github.com'
const workspacePath = '/contents/project.workspace.json?ref='
type Provider = {getToken:(rejected?:string)=>Promise<string>}
type Token = string | Provider
type Issue = {number:number,title:string,body:string,state:string}
type Post = {path:'/issues',data:{title:string,body:string}}
  | {path:`/issues/${number}/comments`,data:{body:string}}

function record(value:unknown):value is Record<string,unknown> {
  return typeof value==='object' && value!==null && !Array.isArray(value)
}

function positiveId(value:unknown):value is number {
  return typeof value==='number' && Number.isSafeInteger(value) && value>0
}

function isProvider(value:unknown):value is Provider {
  return record(value) && typeof value.getToken==='function'
}

function appToken(value:unknown) {
  if (typeof value!=='string' || !/^ghu_[\w.~+\/-]+={0,2}$/.test(value))
    throw Error('请使用 GitHub App 用户登录令牌')
  return value
}

function containsToken(text:string,token:Token) {
  return typeof token==='string' ? text.includes(token) : /gh[ur]_[\w.~+\/-]/.test(text)
}

async function getAppToken(source:Provider,rejected?:string) {
  try {
    return appToken(rejected===undefined ? await source.getToken() : await source.getToken(rejected))
  } catch (error) {
    if (containsToken(String(error),source)) throw Error('无法获取 GitHub 登录令牌，请重新登录')
    throw error
  }
}

function repositoryName(value:unknown):value is string {
  return typeof value==='string' && /^(?=.{1,39}\/)[a-z\d]+(?:-[a-z\d]+)*\/(?!\.{1,2}$)[a-z\d._-]{1,100}$/i.test(value)
}

function privateWithIssues(repo:Record<string,unknown>) {
  return repo.private===true && (repo.visibility===undefined || repo.visibility==='private') && repo.has_issues===true
}

function issueNumber(value:unknown):number {
  if (!positiveId(value)) throw Error('Issue 编号无效')
  return value
}

async function readJSON(response:Response):Promise<unknown> {
  if (!response.body) throw Error('GitHub 返回了空响应')
  const sizeError = Error('GitHub 响应超过 16 MB')
  if (Number(response.headers.get('content-length'))>limit) {
    await response.body.cancel().catch(()=>{})
    throw sizeError
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8',{fatal:true})
  let bytes = 0
  let text = ''
  try {
    for (;;) {
      const {done,value} = await reader.read()
      if (done) return JSON.parse(text+decoder.decode())
      bytes+=value.byteLength
      if (bytes>limit) break
      text+=decoder.decode(value,{stream:true})
    }
  } catch {
    throw Error('读取 GitHub 响应失败，请检查网络和 JSON 格式')
  } finally {
    await reader.cancel().catch(()=>{})
  }
  throw sizeError
}

function requester(base:string,token:Token) {
  return async function request(route:string|Post,optional=false) {
    const post = typeof route!=='string'
    const path = post ? route.path : route
    const url = base+path
    const body = post ? JSON.stringify(route.data) : undefined
    async function send(access:string) {
      let response:Response
      try {
        response = await fetch(url,{
          method:post?'POST':'GET',credentials:'omit',referrerPolicy:'no-referrer',
          cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000),
          headers:{
            Authorization:'Bearer '+access,
            Accept:path.startsWith('/contents/')?'application/vnd.github.raw+json':'application/vnd.github+json',
            ...(post ? {'Content-Type':'application/json'} : {})
          },body
        })
      } catch {
        throw Error(post ? 'GitHub 连接中断，请核对 Issue 和评论后再重试' : '连接 GitHub 失败，请检查网络和仓库地址')
      }
      if (response.redirected || response.url && response.url!==url) throw Error('已拒绝 GitHub 重定向')
      return response
    }
    const access = typeof token==='string' ? token : await getAppToken(token)
    let response = await send(access)
    if (response.status===401 && typeof token!=='string') {
      await response.body?.cancel().catch(()=>{})
      const renewed = await getAppToken(token,access)
      if (post) throw Error('GitHub 请求失败（401），已更新登录，请核对 Issue 和评论后再重试')
      response = await send(renewed)
    }
    if (optional && response.status===404) {
      await response.body?.cancel().catch(()=>{})
      return {data:undefined,next:false}
    }
    if (!response.ok) {
      const reason:Record<number,string> = {
        401:'令牌无效或已过期',403:'请检查令牌权限和访问频率',404:'请核对仓库、分支、文件、Issue 及访问权限',
        422:'请检查 Issue 或评论内容',429:'请求过于频繁，请稍后重试'
      }
      throw Error(`GitHub 请求失败（${response.status}），${reason[response.status] ?? '请稍后重试'}`)
    }
    return {data:await readJSON(response),next:/\brel="next"/.test(response.headers.get('link') ?? '')}
  }
}

export async function repositories(token:Token,onRepo?:(name:string,id:number)=>void):Promise<string[]> {
  if (!isProvider(token)) appToken(token)
  const request = requester(api+'/user/installations',token)
  const installations = new Set<number>()
  const names = new Map<string,{name:string,id:unknown}>()
  let pages = 0, count = 0

  async function* entries(id?:number) {
    const path = id===undefined ? '' : '/'+id+'/repositories'
    const field = id===undefined ? 'installations' : 'repositories'
    for (let page=1;;page++) {
      if (++pages>20) throw Error('GitHub 安装或仓库列表超过 20 页，请缩小授权范围')
      const {data,next} = await request(path+'?per_page=100&page='+page)
      if (!record(data)) throw Error('GitHub 返回的安装或仓库列表无效')
      const items = data[field]
      if (!Array.isArray(items) || items.length>100) throw Error('GitHub 返回的安装或仓库列表无效')
      if (id!==undefined) {
        if (data.repository_selection!==undefined && data.repository_selection!=='selected')
          throw Error('仓库授权范围已变化，请只授权选定的仓库')
        count+=items.length
        if (count>1000) throw Error('GitHub 仓库超过 1000 个，请缩小授权范围')
      }
      for (const item of items) if (record(item)) yield item
      if (!next) return
    }
  }

  for await (const item of entries()) {
    const {id,permissions} = item
    if (!positiveId(id) || item.repository_selection!=='selected'
      || item.suspended_at!=null || item.suspended_by!=null || !record(permissions)
      || permissions.contents!=='read' || permissions.issues!=='write') continue
    installations.add(id)
  }
  for (const id of installations) {
    for await (const item of entries(id)) {
      const name = item.full_name
      if (!repositoryName(name) || containsToken(name,token) || !privateWithIssues(item)
        || item.archived || item.disabled || record(item.permissions) && item.permissions.pull===false) continue
      const key = name.toLowerCase()
      if (!names.has(key)) names.set(key,{name,id:item.id})
    }
  }
  const result:string[] = []
  for (const {name,id} of names.values()) {
    if (positiveId(id)) onRepo?.(name,id)
    result.push(name)
  }
  return result
}

export function github(repo:string,token:Token,expectedRepositoryId?:number) {
  if (!repositoryName(repo)) throw Error('请输入 owner/name 格式的 GitHub 仓库名')
  if (expectedRepositoryId!==undefined && !positiveId(expectedRepositoryId)) throw Error('仓库编号无效')
  const valid = typeof token==='string' ? /^(?:github_pat_|ghs_|ghu_)[\w.~+\/-]+={0,2}$/.test(token) : isProvider(token)
  if (!valid || containsToken(repo,token))
    throw Error('请使用 GitHub 细粒度个人访问令牌或 GitHub App 短期令牌')
  const base = api+'/repos/'+repo
  const request = requester(base,token)

  let repositoryId:unknown
  async function checkRepository() {
    const {data} = await request('')
    if (!record(data) || typeof data.full_name!=='string' || data.full_name.toLowerCase()!==repo.toLowerCase())
      throw Error('GitHub 返回的仓库名称不匹配')
    if (!privateWithIssues(data)) throw Error('请使用已启用 Issues 的私有仓库')
    const expected = expectedRepositoryId ?? repositoryId
    if (expected!==undefined && expected!==data.id) throw Error('仓库身份已变化，请断开重连')
    repositoryId = data.id
  }

  async function head(ref='main') {
    if (typeof ref!=='string' || ref!=='main' && !/^agent\/issue-[1-9]\d*$/.test(ref))
      throw Error('只允许读取 main 或 agent/issue-N 分支')
    await checkRepository()
    const {data:head} = await request('/git/ref/heads/'+ref)
    if (!record(head) || head.ref!=='refs/heads/'+ref || !record(head.object) || head.object.type!=='commit'
      || typeof head.object.sha!=='string' || !/^[\da-f]{40}$/.test(head.object.sha))
      throw Error('无法确认分支的提交 SHA')
    return head.object.sha
  }

  async function workspace(sha:string) {
    const {data:workspace} = await request(workspacePath+sha)
    return {sha,workspace}
  }

  function checkIssue(value:unknown) {
    if (!record(value) || 'pull_request' in value) throw Error('只支持普通 Issue，请勿选择 Pull Request')
    if (value.repository_url!==undefined && (typeof value.repository_url!=='string' || value.repository_url.toLowerCase()!==base.toLowerCase()))
      throw Error('Issue 不属于当前仓库')
    return issueNumber(value.number)
  }

  return {
    get repositoryId() {
      return positiveId(repositoryId) ? repositoryId : undefined
    },
    async viewer() {
      const {data} = await requester(api,token)('/user')
      if (!record(data) || !positiveId(data.id))
        throw Error('无法核实登录账号')
      return data.id
    },
    head,
    async read(ref='main') { return workspace(await head(ref)) },
    async open() {
      const sha = await head()
      const page = async (file:string,optional=false)=>
        (await request('/contents/'+file+'.json?ref=mindmap-pages',optional)).data
      const index = await page('index',true)
      return openPages(index,sha,slot=>page('maps/'+slot),()=>workspace(sha),()=>page('files'))
    },
    async issue(title:string,body:string) {
      if (typeof title!=='string' || !title.trim() || typeof body!=='string') throw Error('请检查 Issue 标题和内容')
      if (containsToken(title,token) || containsToken(body,token)) throw Error('请移除内容中的访问令牌')
      await checkRepository()
      const {data} = await request({path:'/issues',data:{title,body}})
      return checkIssue(data)
    },
    async issues() {
      await checkRepository()
      const issues:Issue[] = []
      for (let page=1;;page++) {
        const {data,next} = await request('/issues?state=all&per_page=100&page='+page)
        if (!Array.isArray(data)) throw Error('GitHub 返回的 Issue 列表无效')
        for (const item of data) {
          if (record(item) && 'pull_request' in item) continue
          const number = checkIssue(item)
          const {title,body,state} = item
          if (typeof title!=='string' || body!==null && typeof body!=='string' || state!=='open' && state!=='closed')
            throw Error('GitHub 返回的 Issue 内容无效')
          issues.push({number,title,body:body ?? '',state})
        }
        if (!next) return issues
      }
    },
    async comment(number:number,body:string,expectedRequest:string) {
      issueNumber(number)
      if (typeof body!=='string' || !body.trim()) throw Error('请输入评论内容')
      if (containsToken(body,token)) throw Error('请移除内容中的访问令牌')
      await checkRepository()
      const {data} = await request('/issues/'+number)
      if (checkIssue(data)!==number) throw Error('GitHub 返回的 Issue 编号不匹配')
      if (!record(data) || data.state!=='open' || typeof expectedRequest!=='string' || data.body!==expectedRequest)
        throw Error('Issue 已变化，请刷新列表后重新审阅')
      await request({path:`/issues/${number}/comments`,data:{body}})
    }
  }
}
