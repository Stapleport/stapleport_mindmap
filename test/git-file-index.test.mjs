import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fileIndex,fileRows,fileRoots,readFileRows,fileTarget,visibleFiles} from '../git-file-index.ts'
import {buildPages,openPages} from '../git-pages.ts'

const sha = 'a'.repeat(40)
const code = 'lib/src/ui/index.ts', spec = 'test/ui/index.test.ts'
const other = 'web/src/ui/index.ts'
const binding = (node,file,tests=[])=>({node,file,symbol:'render',tests})
function fixture() {
  const map = (id,bindings)=>({id,bindings,revision:1,pending:[],history:[],document:{
    format:'mindmap/1',relations:[],root:{id:'root',label:'config.json',children:[{id:'leaf',label:'README.md',children:[]}]}
  }})
  return {id:'example',format:'mindmap-workspace/1',root:'home',links:[],maps:[
    map('home',[]),map('a',[binding('root',code,[spec]),binding('leaf',code,[spec])]),
    map('b',[binding('leaf',code),binding('root',other),binding('root','guide.md')])
  ]}
}

test('directory derives only from exact bound paths and tests, retaining distinct folder ancestry',()=>{
  const data = fixture()
  const paths = fileIndex(data)
  assert.deepEqual(paths,new Map([[code,[1,2]],[spec,[1]],[other,[2]],['guide.md',[2]]]))
  assert.deepEqual(fileRoots(paths),['guide.md','lib/','test/','web/'])
  const encoded = fileRows(paths)
  assert.deepEqual(readFileRows(encoded,data.maps.length),paths)
  assert(!/config|README|render/.test(JSON.stringify(encoded)))
  assert.deepEqual(fileTarget(data,code,'a','leaf'),{key:'a',id:'leaf'})
  assert.deepEqual(fileTarget(data,code,'b','root'),{key:'b',id:'leaf'})
  assert.deepEqual(fileTarget(data,spec,'b','root'),{key:'a',id:'root'})
  assert.throws(()=>fileTarget(data,'index.ts','b','root'),/关联/)
})

test('staged bindings replace loaded slots while other maps remain available',()=>{
  const data = fixture()
  const original = fileIndex(data)
  data.maps[2].bindings = []
  data.maps[1].bindings = [binding('root','new.ts')]
  const view = visibleFiles(data,new Map([['b',2]]),original)
  assert.deepEqual(view,new Map([['new.ts',[1]],[code,[2]],[other,[2]],['guide.md',[2]]]))
  assert.deepEqual(original.get(code),[1,2])
})

test('rejects ambiguous or out-of-range entries, URLs, traversal and duplicate paths',()=>{
  for (const entry of [null,[],['dir'],['dir',['a',1]],['dir/',['a/b',1]],['/',['a',1]],['../',['a',0]],
    ['x/',[true,0]],['',['a',1,1]],['',['a',1,0]],['',['a',1.5]],['',['a',-1]],['',['a',2]],
    ['',['a']],['',['a',0],['a',1]],['',['..',0]],['.//',['x',1]],['https://',['a',0]]])
    assert.throws(()=>readFileRows([entry],2),/目录/)
})

test('directory requests are lazy, coalesced and retriable without fetching unrelated maps',async()=>{
  const data = fixture()
  const {index,pages,files} = await buildPages(data,sha)
  let count = 0
  const loaded = []
  const book = await openPages(index,sha,async slot=>{ loaded.push(slot);return pages[Number(slot)] },
    async()=>assert.fail('unexpected full load'),async()=>++count===1?[]:files)
  assert.equal(count,0)
  assert.equal(book.files,undefined)
  await assert.rejects(book.paths(),/不符/)
  const [a,b] = await Promise.all([book.paths(),book.paths()])
  assert.equal(a,b)
  assert.equal(count,2)
  assert.deepEqual(loaded,[])
  await book.ensureMany(a.get(spec).map(i=>data.maps[i].id))
  assert.deepEqual(loaded,['001'])
  assert.deepEqual(visibleFiles(book.main.data,book.missing,book.files),fileIndex(data))
  assert.equal(await book.paths(),a)
})

test('directory roots and counts must match the verified path list',async()=>{
  const {index,files} = await buildPages(fixture(),sha)
  for (const patch of [{count:6},{roots:['foreign/']}]) {
    const book = await openPages({...index,sources:{...index.sources,...patch}},sha,assert.fail,assert.fail,async()=>files)
    await assert.rejects(book.paths(),/不符/)
  }
})

test('older indexes with no directory can resolve bindings from the canonical package',async()=>{
  const data = fixture()
  const {index} = await buildPages(data,sha)
  delete index.sources
  const book = await openPages(index,sha,assert.fail,async()=>({sha,workspace:data}),assert.fail)
  assert.deepEqual(await book.paths(),fileIndex(data))
  assert.equal(book.missing.size,0)
})
