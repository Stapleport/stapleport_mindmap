import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pack, workspaceBoards } from '../src/core/board/workspace.ts'
import { invoke } from '../src/core/board/workspace-api.ts'
import { candidates } from '../src/core/board/locate.ts'
import { adaptive } from '../server/search/adaptive.mjs'
import { interpreter, infer, rank, retrieve, routed } from '../server/search/retrieval.mjs'
import { loadCorpus, navigate, indexPassages, indexAuto } from './sp-corpus.mjs'

export function readQuestions(file) {
  const text=readFileSync(file,'utf8')
  let tests
  try { tests=JSON.parse(text) } catch { throw Error('题集需要有效的 JSON 数组') }
  if (!Array.isArray(tests) || !tests.length) throw Error('请提供非空题集')
  for (const row of tests) {
    if (!Array.isArray(row) || typeof row[0]!=='string' || !row[0].trim()) throw Error('题目需要非空问题')
    const answers=Array.isArray(row[1])?row[1]:[row[1]]
    if (!answers.length || answers.some(id=>typeof id!=='string' || !id.trim()))
      throw Error('题目需要目标编号或非空的编号数组')
  }
  return tests
}

export function sampleWorkspace() {
  const boards=workspaceBoards()
  return pack(boards,boards[0])
}

export async function createEngine(root) {
  const corpus=root===undefined?null:loadCorpus(root)
  const data=corpus?null:sampleWorkspace()
  const match=corpus && indexPassages(corpus.rows)
  const auto=corpus && indexAuto(corpus,match)
  const byId=new Map(corpus?.rows.map((r,i)=>[r.id,i]))
  const pages=corpus?.rows.map(r=>({hit:{node:r.id,path:[...r.path,r.title]},text:r.text,code:[],
    links:new Map(r.links.filter(id=>byId.has(id)).map(id=>[byId.get(id),1]))}))
  const board=corpus && {id:'docs',revision:0,items:corpus.rows.map(r=>({id:r.id,label:r.title,notes:[...r.path,r.text]}))}
  function documentBatch(q) {
    const batch=candidates([board],{q})
    batch.scored.forEach((row,i)=>{
      const {path}=pages[i].hit
      row.hit=pages[i].hit
      row.document=[path.at(-1),[...path].reverse().join(' ← '),pages[i].text].join('。').slice(0,1800)
    })
    return batch
  }
  function rerank(batch,chunks,layered) {
    const scores=layered??chunks
    const peak=Math.max(.001,...scores.map(r=>r.score))
    const max=Math.max(.001,...batch.scored.map(r=>r.score))
    const rows=pages.map((page,i)=>{
      const row=batch.scored[i]
      row.score=.2*row.score/max+.8*scores[i].score/peak
      if (layered && row.exact>=300) row.exact=0
      return {...page,passage:chunks[i].passage}
    })
    return layered?routed(batch,rows,{agreement:false}):adaptive(batch,rows,infer)
  }
  async function search(q,mode,passages,withEvidence=false) {
    if (!corpus) {
      const args={q,map:'v2',limit:3}
      if (mode==='lexical') return {result:invoke(data,'map.locate',args)}
      const {results,stats}=await retrieve(data,args,[q],mode,withEvidence)
      if (withEvidence && mode==='auto') results[0].route=stats[0].route
      return {result:results[0],stats:stats[0]??stats}
    }
    if (mode==='auto') return auto(q,(chunks,scores)=>rerank(documentBatch(q),chunks,scores))
    if (mode==='navigation') {
      const {ids,reads}=navigate(corpus,q)
      return {result:{hits:ids.map(id=>pages[byId.get(id)].hit)},reads}
    }
    if (mode==='passages') {
      const top=match(q).map(({score},i)=>({score,i})).filter(r=>r.score>0).sort((a,b)=>b.score-a.score)
      return {result:{hits:top.slice(0,3).map(r=>pages[r.i].hit)}}
    }
    const batch=documentBatch(q)
    if (mode==='adaptive') return rerank(batch,passages??match(q))
    if (mode==='lexical') return {result:{hits:batch.scored.filter(r=>r.score>0).sort((a,b)=>b.score-a.score).slice(0,3).map(r=>r.hit)}}
    const {scores,...stats}=await infer({docs:batch.scored.map(r=>r.document),queries:[q]})
    return {result:rank(batch,scores[0],mode),stats}
  }
  return {data,corpus,byId,pages,match,search}
}

export function tokenCounts(texts) {
  return JSON.parse(execFileSync(interpreter(),['-I','-X','utf8','-c',`
import sys,json,tiktoken
e=tiktoken.get_encoding('o200k_base')
print(json.dumps([len(e.encode_ordinary(t)) for t in json.load(sys.stdin)]))`],{input:JSON.stringify(texts)}))
}
