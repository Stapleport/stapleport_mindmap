import maps from '../../core/board/maps.json' with { type:'json' }
import findings from './map-findings.json' with { type:'json' }
import { createTask } from '../../core/audit/audit.ts'
import { validate } from '../../core/audit/audit-report.ts'
import { snapshot } from '../../core/board/desk-data.ts'
import { mapOutline } from '../../core/board/map-outline.ts'

export const mapReview = (id: string) => findings.find(v => v.result.board === id)

export function originalOutline(id: string) {
  const map = maps.find(v => v.target === id)
  if (!map) throw Error('找不到原图')
  // Historic citations must continue to use the original snapshot title.
  return { ...mapOutline(snapshot(map,'original/'+id)), map }
}
export async function loadReview(id: string) {
  const entry = mapReview(id)
  if (!entry) throw Error('找不到原图审计记录')
  const { result, goal, doc } = entry
  const { doc:tree, nodes, path, map } = originalOutline(id)
  const task = await createTask({board:id, node:'0', base:0, mode:'audit', goal,
    criteria:result.checks.map(c => c.expected), path:path+' · '+map.branch+' · '+map.ts},[tree,doc])
  const report = validate(task,result)
  return { report, task, nodes }
}
