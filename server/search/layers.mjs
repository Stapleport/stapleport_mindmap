function location({project,hit}) {
  const source=project??hit.project??''
  if (hit.map!==undefined) {
    return {source,map:hit.map,path:hit.path,folder:hit.path.slice(0,-1)}
  }
  const folder=(hit.node??'').replaceAll('\\','/').split('/').slice(0,-1)
  return {source,map:folder[0]??'',folder}
}

function child(parent,key) {
  if (!parent.children.has(key)) {
    parent.children.set(key,{children:new Map(),members:[],score:0,support:0})
  }
  return parent.children.get(key)
}

function hierarchy(rows) {
  const root={children:new Map()}
  const entries=rows.map(row=>{
    const {source,map,path,folder}=location(row)
    const project=child(root,source)
    const board=child(project,map)
    const branch=child(board,JSON.stringify(folder))
    return {project,board,branch,path}
  })
  for (const [i,entry] of entries.entries()) {
    if (entry.path) entry.branch=entry.board.children.get(JSON.stringify(entry.path))??entry.branch
    entry.branch.members.push(i)
  }
  return {root,entries}
}

function strongest(group,count) {
  const ranked=[...group.children.values()].filter(x=>x.score>0).sort((a,b)=>b.score-a.score)
  return ranked.filter((x,i)=>x.score>=ranked[0].score*(i<count ? .35 : .85))
}

function choose({scored,limit},rows,{root,entries}) {
  if (rows.length<=Math.max(12,2*limit)) return
  const ranked=scored.map(({score,exact},i)=>({i,score,exact})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score)
  const peak=ranked[0]?.score
  if (!peak || (rows[ranked[0].i].hit.map!==undefined && peak<Math.log1p(rows.length))) return
  for (const {i,score} of ranked) {
    const {project,board,branch}=entries[i]
    for (const group of [project,board,branch]) {
      if (group.support<3) group.score+=score/(1+group.support++)
    }
  }
  const kept=new Set()
  for (const project of strongest(root,2)) {
    for (const board of strongest(project,2)) {
      for (const branch of strongest(board,3)) {
        for (const i of branch.members) kept.add(i)
      }
    }
  }
  for (const [rank,{i,score,exact}] of ranked.entries()) {
    if (rank<Math.max(10,limit*3) || score>=peak*.65 || exact>0) kept.add(i)
    if (rank<3 || exact>=300) {
      for (const j of rows[i].links.keys()) if (entries[j]) kept.add(j)
    }
  }
  if (kept.size>limit && kept.size<rows.length) return kept
}

export function narrow(batch,rows) {
  const tree=hierarchy(rows)
  const kept=choose(batch,rows,tree)
  const indices=rows.map((_,i)=>i).filter(i=>!kept || kept.has(i))
  const count=key=>new Set(indices.map(i=>tree.entries[i][key])).size
  const scope={before:rows.length,after:indices.length,projects:count('project'),maps:count('board'),branches:count('branch')}
  if (!kept) return {batch,rows,scope}
  const index=new Map(indices.map((i,j)=>[i,j]))
  const selected=indices.map(i=>{
    const row=rows[i],links=new Map()
    for (const [j,weight] of row.links) if (index.has(j)) links.set(index.get(j),weight)
    const adjacent=row.adjacent??[...row.links.keys()].filter(j=>tree.entries[j]).slice(0,5).map(j=>rows[j].hit.path.at(-1))
    return {...row,links,adjacent}
  })
  return {batch:{...batch,scored:indices.map(i=>batch.scored[i])},rows:selected,scope}
}
