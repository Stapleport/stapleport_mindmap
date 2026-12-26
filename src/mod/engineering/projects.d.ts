declare module 'virtual:projects' {
  const sources: import('./trace/evidence.ts').Source[]
  export default sources
}
declare module 'virtual:v2-index' {
  export const reviews:Record<string, {
    summary:string, gaps:string[], next:string,
    checks:{expected:string, claim:string, retest:string, locations:{path:string,line:number}[]}[]
  } | null>
  const files: import('../../core/project/v2-project.ts').SourceFile[]
  export default files
}
