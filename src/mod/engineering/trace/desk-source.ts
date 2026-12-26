import sources from 'virtual:projects'
import { saveDraft as first } from '../../../../examples/storage/v1/src/save.ts'
import { saveDraft as second } from '../../../../examples/storage/v2/src/save.ts'
import { explore, repositories } from './evidence.ts'
import { el } from '../../../shared/ui/ui.ts'
import { action, caption, cards, field, heading, hint, link, part, row, text, type Controls } from '../../../shared/ui/controls.ts'

export function evidence(a: Controls, open: (title: string, ...parts: HTMLElement[]) => void, fail: (error: unknown) => void) {
  const { n, board } = a, panel = el('#detail')
  panel.append(heading(n.label))
  if (n.proposal) panel.append(caption('建议的依据'), text(n.proposal.basis))
  if (n.rule) {
    const project = explore(sources, 'both')
    const rule = project.objects.find(r => r.id === n.rule)!
    panel.append(caption('样本工程 · ' + rule.status), text(rule.answer))
    if (n.rule === 'no-overwrite') {
      const current = { version: 4, text: '新版' }
      panel.append(action('试一次 · 用第 3 版旧稿保存', () => {
        const rows = [first, second].map((save, i) => {
          const r = save(current, 3, '旧稿')
          return text('保存端 v' + (i+1) + ' · ' + (r.status === 'conflict' ? '拦截' : '写入') + '，最后是第 ' + r.current.version + ' 版「' + r.current.text + '」')
        })
        open('新版会被覆盖吗？', hint('甲已保存第 4 版。让乙的旧稿分别调用两个样本函数。'), ...rows,
          link('对照两版源码 ↗', './trace.html?rule=no-overwrite&scope=changed&repo=storage'))
      }, 'soft'))
    }
    for (const e of rule.evidence) {
      const f = e.file, pos = e.location
      panel.append(caption(repositories[e.target.repo] + ' · ' + e.symbol), hint(e.reason || e.claim))
      if (!f?.text || !pos) continue
      panel.append(hint(f.path + ' · L' + pos.start + '–' + pos.end), part('pre', f.text.split('\n').slice(pos.start - 1, pos.end).join('\n')))
      const ids = project.reverse(f).map(r => r.id)
      const related = board.items.filter(x => x !== n && x.rule && ids.includes(x.rule))
      if (related.length) panel.append(caption('同一文件还影响'), cards(board, a.pick, related))
    }
    panel.append(link('查看工程与规则的对应关系 ↗', './trace.html?rule=' + n.rule))
  }
  if (board.snapshot) panel.append(caption('副本核对'), text(board.snapshot.report))
  const old = n.evidence
  if (old) {
    panel.append(caption(old.path), part('pre', old.excerpt), hint('片段 SHA-256 · ' + old.digest.slice(0, 14)))
    const others = board.items.filter(x => x !== n && x.evidence?.path === old.path)
    if (others.length) panel.append(caption('同名来源 · 分别复核'), cards(board, a.pick, others))
  }
  if (n.locked) return
  panel.append(caption('本地资料'), hint('手动选择文件或粘贴内容。仅保存选定片段，更新时只复核当前节点。'),
    action(old ? '重新核对片段' : '添加依据', () => {
      const file = document.createElement('input')
      file.type = 'file'
      const name = field('工程 / 路径或文档名', old?.path, 1)
      const source = field('在这里粘贴原文，或从文件中选取一段', old?.excerpt, 9)
      file.onchange = async () => {
        const f = file.files?.[0]
        if (!f) return
        try {
          if (f.size > 1024 * 1024) throw Error('请选 1 MB 以内的文本文件')
          const raw = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())
          if (raw.includes('\0')) throw Error('需要纯文本文件')
          name.value = f.name
          source.value = raw
          range = ''
        } catch (e) { fail(e) }
      }
      let range = ''
      source.onselect = () => { range = source.value.slice(source.selectionStart, source.selectionEnd) }
      source.oninput = () => { range = '' }
      open('核对「' + n.label + '」', file, name, source, hint('可选中一段文字后点「只留选段」。保存框内全部内容，最多 4000 字。'),
        row(action('只留选段', () => { if (range) source.value = range }), action('保存依据', async () => {
          try {
            const excerpt = source.value, path = name.value.trim()
            if (!excerpt.trim() || !path || path.length > 250 || excerpt.length > 4000) throw Error('请补全来源和片段，片段限 4000 字')
            const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(excerpt))
            const digest = Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2,'0')).join('')
            a.write({ action: '依据', evidence: { path, excerpt, digest } }, path)
          } catch (e) { fail(e) }
        }, 'primary')))
    }, 'soft'))
}
