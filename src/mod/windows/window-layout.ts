export const defaultView = () => ({ zoom:1, x:0, y:0, open:[] as string[], closed:[] as string[], local:true, pins:[] as string[], level:3, spacing:10, frozen:undefined as [number,number] | undefined, panel:0, sourceWidth:0, logicWidth:0, relationHeight:0, collapsed:false })
export type View = ReturnType<typeof defaultView>
export type Surface = 'studio'|'needs'|'files'|'map'
export type State = {surface?:Surface,file?:string,folder?:string,board?:string,label?:string,question?:string,selected:string,tab:string,mode:string,pane:string,view:View}
export type WindowView = State & {width:number,height:number,left:number,top:number}
export const tabs:Record<string,string> = {review:'审阅',evidence:'依据',talk:'讨论',audit:'AI 审计',history:'记录'}
export const modes = ['跟随','固定','独立']
export const panes:Record<string,string> = {full:'完整窗口',graph:'只看图',inspector:'只看详情'}
export function receives(mode:string) { return mode==='跟随' }
export function sends(mode:string) { return mode==='跟随' || mode==='固定' }
export function role(s:State,project:boolean) {
  if (s.surface==='studio' && s.pane!=='inspector') return '工作台'
  if (project && s.pane!=='inspector' && s.surface && s.surface!=='map') return s.surface==='files'?'工程目录':'需求目录'
  if (s.question) return '按问题看'
  return s.pane==='graph' ? '脑图' : s.pane==='full' ? '脑图与详情' : (project && s.tab==='evidence' ? '工程' : tabs[s.tab])
}
export function separate(s:State, pane:string,tab=s.tab):WindowView {
  return {...structuredClone(s),surface:pane==='graph'?'map':s.surface,question:'',pane,tab,mode:'跟随',width:pane==='graph'?980:540,height:800,left:0,top:0}
}
