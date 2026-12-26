import { isAbsolute } from 'node:path'
import { checkPrivate, github, openClone, projectAt } from './issue-agent.mjs'
import { buildPages } from './git-pages.ts'

const usage = 'node page-index.mjs --dir /absolute/path/to/private-clone --repo OWNER/REPO --commit <main-sha>'
const branch = 'mindmap-pages'
const ref = 'refs/heads/'+branch
const tracking = 'refs/remotes/origin/'+branch
const main = 'refs/remotes/origin/main'
const sha = /^[0-9a-f]{40}$/
const absent = '0'.repeat(40)

function requireValue(valid,message) {
  if (!valid) throw Error(message)
}

function parseOptions(args) {
  const opts = {}
  const flags = ['--dir','--repo','--commit']
  requireValue(args.length === 6,usage)
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i]
    requireValue(flags.includes(flag) && args[i+1] && !Object.hasOwn(opts,flag.slice(2)),usage)
    opts[flag.slice(2)] = args[i+1]
  }
  requireValue(isAbsolute(opts.dir) && sha.test(opts.commit),usage)
  return opts
}

function localRefs(git) {
  const names = [main,tracking,ref]
  const refs = new Map()
  const rows = git(['for-each-ref','--format=%(refname) %(objectname) %(objecttype) %(symref)',...names])
  for (const row of rows.split('\n')) {
    const [name,id,type,symbolic] = row.split(' ')
    if (!names.includes(name)) continue
    requireValue(!symbolic && type === 'commit' && sha.test(id),'Expected direct commit refs')
    refs.set(name,id)
  }
  return refs
}

async function checkRemote(get,repo,base,previous) {
  const root = 'repos/'+repo
  checkPrivate(await get(root),repo)
  const current = await get(root+'/git/ref/heads/main')
  requireValue(current?.object?.sha === base && (current.ref ?? 'refs/heads/main') === 'refs/heads/main'
    && (current.object.type ?? 'commit') === 'commit','Refresh origin/main and verify --commit')
  const rows = await get(root+'/git/matching-refs/heads/'+branch)
  requireValue(Array.isArray(rows) && rows.every(row => typeof row?.ref === 'string' && row.ref.startsWith(ref)
    && typeof row.object?.sha === 'string' && sha.test(row.object.sha) && (row.object.type ?? 'commit') === 'commit'),
    'Invalid GitHub branch list')
  const matches = rows.filter(row => row.ref === ref)
  requireValue(matches.length <= 1 && matches[0]?.object.sha === previous,
    'Refresh origin/mindmap-pages and inspect the existing branch')
}

async function pageTree(git,base,legacy=false) {
  const {data} = projectAt(git,base)
  let result
  try { result = await buildPages(data,base) } catch { throw Error('Cannot index this workspace package') }
  const {index,pages,files} = result
  if (legacy) delete index.sources
  let bytes = 0
  function blob(name,value) {
    const content = JSON.stringify(value)+'\n'
    bytes += Buffer.byteLength(content)
    const id = git(['hash-object','-w','--stdin'],content).trim()
    return '100644 blob '+id+'\t'+name+'\0'
  }
  const entries = pages.map((page,i) => blob(String(i).padStart(3,'0')+'.json',page)).join('')
  const maps = git(['mktree','-z'],entries).trim()
  const listing = files && !legacy ? blob('files.json',files) : ''
  const tree = git(['mktree','-z'],listing+blob('index.json',index)+'040000 tree '+maps+'\tmaps\0').trim()
  return {base,tree,maps:pages.length,bytes}
}

async function checkPrevious(git,previous,target) {
  const previousTree = git(['rev-parse',previous+'^{tree}']).trim()
  if (previousTree === target.tree) return previousTree
  try {
    const index = JSON.parse(git(['cat-file','blob',previous+':index.json']))
    if (index?.format === 'mindmap-pages/1' && typeof index.sha === 'string' && sha.test(index.sha)) {
      // Legacy snapshots predate the derived file index. Rebuild the exact
      // previous tree before accepting an upgrade in place.
      const expected = await pageTree(git,index.sha,!index.sources)
      if (previousTree === expected.tree) return expected.tree
    }
  } catch {}
  throw Error('Cannot verify the existing mindmap-pages tree against its source package')
}

async function nextCommit(git,local,previous,target) {
  const publishedTree = previous && await checkPrevious(git,previous,target)
  if (local && local !== previous) {
    const header = git(['cat-file','commit',local]).split('\n\n',1)[0].split('\n')
    const parents = header.filter(line => line.startsWith('parent '))
    if (header[0] === 'tree '+target.tree && parents.join('\n') === (previous ? 'parent '+previous : '')) return local
    const behind = previous && git(['merge-base','--is-ancestor',local,previous],undefined,{allowExit1:true}) !== null
    requireValue(behind,'Local mindmap-pages has unpublished or unrelated changes')
  }
  if (publishedTree === target.tree) return previous
  const parents = previous ? ['-p',previous] : []
  const commit = git(['commit-tree',target.tree,...parents,'-m','Index mind maps at '+target.base]).trim()
  requireValue(sha.test(commit),'Invalid page commit')
  return commit
}

export async function pageIndex(argv,get = github) {
  const {dir,repo,commit:base} = parseOptions(argv)
  const git = openClone(dir,repo,{checkPush:true})
  const refs = localRefs(git)
  const previous = refs.get(tracking)
  const local = refs.get(ref)
  requireValue(refs.get(main) === base,'Refresh origin/main and verify --commit')
  await checkRemote(get,repo,base,previous)
  const target = await pageTree(git,base)
  const commit = await nextCommit(git,local,previous,target)
  const updated = local !== commit
  await checkRemote(get,repo,base,previous)
  openClone(dir,repo,{checkPush:true})
  requireValue(git(['symbolic-ref','--no-recurse','-q',ref],undefined,{allowExit1:true}) === null,
    'Expected direct commit refs')
  requireValue(!git(['worktree','list','--porcelain','-z']).split('\0').includes('branch '+ref),
    'The mindmap-pages branch is checked out')
  git(['update-ref','--no-deref','--stdin'],[
    'verify '+main+' '+base,
    'verify '+tracking+' '+(previous ?? absent),
    updated ? 'update '+ref+' '+commit+' '+(local ?? absent) : 'verify '+ref+' '+commit
  ].join('\n')+'\n')
  return {branch,commit,base,maps:target.maps,bytes:target.bytes,updated}
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    if (!args.length || args[0] === '--help') console.log(usage)
    else console.log(JSON.stringify(await pageIndex(args)))
  } catch (error) {
    console.error(JSON.stringify({error:error.message}))
    process.exitCode = 1
  }
}
