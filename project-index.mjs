import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const sources = [
  ['editor', 'v1', 'src/save.ts'],
  ['storage', 'v1', 'src/save.ts'],
  ['storage', 'v2', 'src/save.ts']
].map(([repo, version, path]) => ({
  repo, version, path,
  filename: fileURLToPath(new URL('./examples/' + [repo, version, path].join('/'), import.meta.url))
}))

export function inspectSource(text) {
  const file = ts.createSourceFile('sample.ts', text, ts.ScriptTarget.Latest)
  const line = pos => file.getLineAndCharacterOfPosition(pos).line + 1
  const symbols = file.statements.filter(node => ts.isFunctionDeclaration(node) && node.name && node.body)
    .map(node => ({ name: node.name.text, start: line(node.getStart(file)), end: line(node.end) }))
  return { text, symbols, digest: createHash('sha256').update(text).digest('hex') }
}

export function projectIndex() {
  return sources.map(({ repo, version, path, filename }) => {
    const source = { repo, version, path }
    try {
      if (realpathSync(filename) !== filename) return source
      return { ...source, ...inspectSource(readFileSync(filename, 'utf8')) }
    } catch (error) {
      if (error.code === 'ENOENT') return source
      throw error
    }
  })
}

export const projects = {
  name: 'mindmap-projects',
  resolveId(id) {
    if (id === 'virtual:projects') return '\0' + id
  },
  load(id) {
    if (id !== '\0virtual:projects') return
    for (const source of sources) this.addWatchFile(source.filename)
    return 'export default ' + JSON.stringify(projectIndex())
  }
}
