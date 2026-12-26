export const visit = (board: string, node?: string, tab = 'review', file?:string) => location.assign('./desk.html?' + new URLSearchParams(node ? { board, node, tab, ...file?{file}:{} } : { board }))
