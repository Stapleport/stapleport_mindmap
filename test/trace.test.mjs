import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inspectSource, projectIndex } from '../project-index.mjs'
import { explore } from '../src/mod/engineering/trace/evidence.ts'
import { openMap } from '../src/mod/reading/library.ts'
import { traceParams } from '../src/core/project/rules.ts'
import { beginDraft, showConflict } from '../examples/editor/v1/src/save.ts'
import { saveDraft } from '../examples/storage/v1/src/save.ts'
import { saveDraft as changedSave } from '../examples/storage/v2/src/save.ts'

const sources = projectIndex()
const both = explore(sources, 'both')
const find = (view, id) => view.objects.find(rule => rule.id === id)
const byRepo = (view, repo) => view.files.find(file => file.repo === repo)
const ids = rules => rules.map(rule => rule.id).sort()
const stale = view => ids(view.objects.filter(rule => rule.status === '待复核'))

test('双窗起草后，v1 拒绝旧稿，变更样本 v2 可复现覆盖', () => {
  const initial = { version: 3, text: '原文' }
  const draft = beginDraft(initial)
  draft.text = '旧稿'
  assert.notEqual(draft.original, initial)
  assert.deepEqual(draft.original, { version: 3, text: '原文' })
  const first = saveDraft(initial, 3, '新版')
  assert.deepEqual(first, { status: 'saved', current: { version: 4, text: '新版' } })
  const args = [first.current, draft.original.version, draft.text]
  const second = saveDraft(...args)
  assert.equal(second.status, 'conflict')
  assert.deepEqual(second.current, { version: 4, text: '新版' })
  const prompt = showConflict(second.current, draft.text)
  assert.equal(prompt.latest, '新版')
  assert.equal(prompt.local, '旧稿')
  assert.deepEqual(changedSave(...args), { status: 'saved', current: { version: 5, text: '旧稿' } })
})

test('只有三个白名单样本，核实过的关联可定位到函数起止行', () => {
  assert.deepEqual(sources.map(f => [f.repo, f.version, f.path]), [
    ['editor', 'v1', 'src/save.ts'], ['storage', 'v1', 'src/save.ts'], ['storage', 'v2', 'src/save.ts']
  ])
  assert.deepEqual(stale(both), [])
  for (const link of both.objects.flatMap(rule => rule.evidence)) {
    const lines = link.file.text.split('\n')
    assert.equal(link.file.digest, link.target.digest)
    assert.ok(lines[link.location.start - 1].startsWith('export function ' + link.symbol + '('))
    assert.equal(lines[link.location.end - 1], '}')
  }
  assert.equal(find(both, 'no-overwrite').status, '已核实')
  assert.equal(find(both, 'both-copies').status, '推测')
  assert.equal(find(both, 'recovery').status, '推测')
  assert.equal(both.objects.filter(rule => rule.status === '未关联').length, 5)
})

test('模拟图和工程互查共享规则标识，快照没有模拟依据', () => {
  const mapped = key => openMap(key).entries.map(entry => entry.node).filter(node => node.ruleId)
  const nodes = mapped('large')
  assert.deepEqual(nodes.map(node => node.ruleId).sort(), ids(both.objects))
  for (const node of [...nodes, ...mapped('small')]) assert.equal(find(both, node.ruleId).label, node.name)
  assert.equal(mapped(null).length, 0)
})

test('脑图往返保留核对范围，换规则时不带入原函数与历史版本', () => {
  const state = new URLSearchParams('m=large&rule=no-overwrite&scope=changed&repo=storage&original=1')
  assert.equal(String(traceParams('no-overwrite', state)), 'rule=no-overwrite&scope=changed&repo=storage&original=1')
  assert.equal(String(traceParams('original', state)), 'rule=original&scope=changed')
  assert.equal(String(traceParams('original', new URLSearchParams('scope=editor'))), 'rule=original&scope=editor')
})

test('只看提示不能推出保存行为，未关联规则不会变为已核实', () => {
  const view = explore(sources, 'editor')
  assert.deepEqual(view.files.map(f => f.repo), ['editor'])
  const conflict = find(view, 'no-overwrite')
  assert.equal(conflict.status, '待验证')
  assert.match(conflict.answer, /保存行为待验证/)
  assert.deepEqual(conflict.evidence.map(e => e.symbol), ['showConflict'])
  assert.equal(find(view, 'next-version').status, '待验证')
  assert.equal(find(view, 'original').status, '已核实')
  assert.equal(find(view, 'return').status, '未关联')
})

test('同路径跨仓互查，反查时隔离其他版本', () => {
  assert.deepEqual(find(both, 'no-overwrite').evidence.map(link => link.symbol), ['saveDraft', 'showConflict'])
  assert.deepEqual(ids(both.reverse({ ...byRepo(both, 'editor') })), ['both-copies', 'no-overwrite', 'original', 'recovery'])
  const file = byRepo(both, 'storage')
  assert.deepEqual(ids(both.reverse(file)), ['both-copies', 'next-version', 'no-overwrite'])
  assert.deepEqual(both.reverse({ ...file, version: 'v2' }), [])
  assert.deepEqual(both.reverse({ ...file, path: 'other.ts' }), [])
})

test('保存端切换版本时只将反查出的三条规则标为待复核', () => {
  const view = explore(sources, 'changed')
  assert.deepEqual(stale(view), ids(both.reverse(byRepo(both, 'storage'))))
  const conflict = find(view, 'no-overwrite')
  assert.match(conflict.answer, /v1 变为 v2/)
  assert.equal(conflict.evidence.find(link => link.target.repo === 'editor').status, '已核实')
  for (const rule of view.objects.filter(rule => rule.status !== '待复核')) {
    assert.deepEqual(rule, find(both, rule.id))
  }
})

test('同版本改动、函数丢失或来源不可用都会撤下旧结论', () => {
  const file = byRepo(both, 'storage')
  const editor = byRepo(both, 'editor')
  for (const [replacement, reason] of [
    [{ ...file, ...inspectSource(file.text + '\n') }, '文件内容已变化'],
    [{ ...file, ...inspectSource(file.text.replace('saveDraft', 'renamed')) }, '找不到函数'],
    [{ repo: file.repo, path: file.path, version: file.version }, '来源不可用']
  ]) {
    const view = explore([editor, replacement], 'both')
    assert.deepEqual(stale(view), ids(both.reverse(file)))
    assert.equal(find(view, 'no-overwrite').evidence[0].reason, reason)
  }
  const noHint = explore([file], 'both')
  assert.equal(find(noHint, 'no-overwrite').status, '已核实')
  assert.equal(find(noHint, 'no-overwrite').evidence[1].status, '待复核')
  assert.deepEqual(stale(noHint), ['both-copies', 'original', 'recovery'])
})
