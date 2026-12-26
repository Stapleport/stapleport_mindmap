import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalogLayout } from '../src/mod/reading/canvas/catalog-layout.ts'
import { focusLayout } from '../src/mod/reading/canvas/focus.ts'
import { levelLayout } from '../src/mod/reading/canvas/geometry.ts'
import { readerMap } from '../src/mod/reading/library.ts'

const items = [
  { id: 'root', label: '工程目录' },
  { id: 'a', parent: 'root', label: '产品' },
  { id: 'a1', parent: 'a', label: '入门' },
  { id: 'a2', parent: 'a', label: '两人同时修改同一份稿件时如何保留并比较各自的改动' },
  { id: 'b', parent: 'root', label: '开发\n测试\n发布' },
  { id: 'b1', parent: 'b', label: '验收' },
  { id: 'c', parent: 'root', label: '活动' },
  { id: 'c1', parent: 'c', label: '展台' },
  { id: 'c2', parent: 'c', label: '签到' }
]
const book = readerMap({ items })
const options = {
  width: 1200, height: 720, spacing: 10, measure: (text, font) => text.length * font,
  mode: 'dynamic', level: 3, zoom: 1, fit: true,
  focus: book.root, expanded: new Set(), folded: new Set()
}
const top = b => b.y - b.h / 2
const bottom = b => b.y + b.h / 2
const left = b => b.x - b.w / 2
const right = b => b.x + b.w / 2
const shape = boxes => boxes.map(b => [
  b.key, b.from?.key, b.col, b.w, b.h, b.lines, b.x - boxes[0].x, b.y - boxes[0].y,
  b.rail === undefined ? undefined : b.rail - b.x
])

function check(boxes, zoom, view) {
  const selected = boxes.find(b => b.node === view.focus && !b.hidden)
  assert.ok(selected)
  assert.ok(left(selected) >= 0 && right(selected) * zoom <= view.width)
  assert.ok(top(selected) >= 0 && bottom(selected) * zoom <= view.height)
  assert.equal(new Set(boxes.map(b => b.key)).size, boxes.length)
  for (const [i, b] of boxes.entries()) {
    if (b.from && !b.hidden) assert.equal(b.from.node, b.node.parent)
    if (b.rail !== undefined) assert.ok(b.rail < left(b))
    for (const a of boxes.slice(0, i))
      assert.ok(right(a) <= left(b) || right(b) <= left(a) || bottom(a) <= top(b) || bottom(b) <= top(a), a.key + ' / ' + b.key)
  }
}

test('图集与普通工作台共用瀑布排布，首行贴顶向右，其余分支从根下方接续', () => {
  for (const mode of ['dynamic', 'level']) for (const focus of book.index.values()) {
    const view = { ...options, mode, focus }
    const { boxes, zoom, expanded } = catalogLayout(view, book.root)
    const workbench = mode === 'dynamic' ? focusLayout(view) : levelLayout(view, book.root, view.level)
    assert.deepEqual(shape(boxes), shape(workbench))
    check(boxes, zoom, view)
    assert.equal(zoom, 1)
    assert.deepEqual(expanded, new Set(['root', 'a', 'b', 'c']))
    assert.equal(boxes.length, book.index.size)
    if (focus !== book.root) continue
    const [root, a, a1, a2, b, c] = ['root', 'a', 'a1', 'a2', 'b', 'c'].map(id => boxes.find(n => n.key === id))
    assert.ok(top(root) <= 20 && right(root) < left(a) && right(a) < left(a1))
    assert.equal(root.y, a.y)
    assert.equal(a.y, a1.y)
    assert.equal(a1.x, a2.x)
    assert.ok(top(a2) >= bottom(a1) + options.spacing)
    assert.equal(root.x, b.x)
    assert.equal(root.x, c.x)
    assert.equal(top(b), bottom(root) + 2 * options.spacing)
    assert.ok(top(c) > bottom(b))
    assert.deepEqual(b.lines, ['开发', '测试', '发布'])
  }
})

test('只折叠指定目录，重新展开时恢复子图顺序', () => {
  const folded = new Set(['a', 'c'])
  const layout = () => catalogLayout({ ...options, folded }, book.root)
  assert.deepEqual(layout().boxes.map(b => b.key), ['root', 'a', 'b', 'c', 'b1'])
  assert.deepEqual(layout().expanded, new Set(['root', 'b']))
  folded.add('root')
  assert.deepEqual(layout().boxes.map(b => b.key), ['root'])
  folded.clear()
  assert.deepEqual(layout().boxes.filter(b => b.from?.key === 'c').map(b => b.key), ['c1', 'c2'])
  assert.equal(options.expanded.size, 0)
})

test('按级只展示指定深度，可单独展开与收起目录，动态模式恢复可见分支', () => {
  const view = { ...options, mode: 'level', level: 1, expanded: new Set(), folded: new Set() }
  const keys = () => catalogLayout(view, book.root).boxes.map(b => b.key)
  assert.deepEqual(keys(), ['root'])
  view.level = 2
  assert.deepEqual(keys(), ['root', 'a', 'b', 'c'])
  view.expanded.add('a')
  assert.deepEqual(keys(), ['root', 'a', 'a1', 'a2', 'b', 'c'])
  view.expanded.clear()
  view.level = 3
  view.folded.add('c')
  assert.deepEqual(keys(), ['root', 'a', 'a1', 'a2', 'b', 'c', 'b1'])
  view.mode = 'dynamic'
  view.level = 1
  view.folded.clear()
  assert.deepEqual(new Set(keys()), new Set(book.index.keys()))
})

test('窄屏保留焦点，多行标题不重叠，按级超高时从顶部向下延伸', () => {
  for (const mode of ['dynamic', 'level']) for (const width of [320, 390]) for (const focus of book.index.values()) {
    const view = { ...options, mode, focus, width, height: 150 }
    const { boxes, zoom } = catalogLayout(view, book.root)
    check(boxes, zoom, view)
    assert.ok(zoom >= .65 && zoom <= 1)
    assert.ok(boxes.every(b => left(b) >= 0 && (right(b) + 7) * zoom <= width))
    if (mode === 'level') {
      assert.equal(boxes.length, book.index.size)
      assert.ok(boxes.find(b => b.key === 'a2').lines.length > 1)
      if (focus === book.root) {
        assert.ok(top(boxes[0]) >= 0 && boxes[0].y * zoom < view.height / 2)
        assert.ok(bottom(boxes.at(-1)) * zoom > view.height)
      }
    }
  }
})

test('手动缩放保持列宽和换行，选中最右侧时移入视口，恢复自动缩放可以重新适配', () => {
  const view = { ...options, width: 320, height: 230, focus: book.index.get('c2') }
  const auto = catalogLayout(view, book.root)
  assert.ok(auto.zoom < 1)
  for (const zoom of [.4, 1, 1.5, 2]) {
    const manual = catalogLayout({ ...view, fit: false, zoom }, book.root)
    assert.equal(manual.zoom, zoom)
    assert.deepEqual(shape(manual.boxes), shape(auto.boxes))
    check(manual.boxes, zoom, view)
    assert.equal(catalogLayout({ ...view, zoom }, book.root).zoom, auto.zoom)
  }
})

test('根直接关联子图时首项在右，其余子图沿根下方排列', () => {
  const { root } = readerMap({ items: [
    { id: 'r', label: '目录' }, { id: 'x', parent: 'r', label: '甲' }, { id: 'y', parent: 'r', label: '乙' }
  ] })
  const { boxes: [head, x, y] } = catalogLayout({ ...options, focus: root }, root)
  assert.equal(left(head) + right(x), options.width)
  assert.equal(head.y, x.y)
  assert.ok(left(x) > right(head))
  assert.equal(head.x, y.x)
  assert.ok(top(y) > bottom(head))
})

test('大图集动态汇总同级，展开可读全组，跳到末项能从窄屏找到它', () => {
  const links = Array.from({ length: 30 }, (_, i) => ({ id: 'map' + i, parent: 'a', label: '指南' + i }))
  const { root, index } = readerMap({ items: [...items.slice(0, 2), ...links, ...items.slice(4)] })
  const view = { ...options, focus: root, width: 690, height: 430 }
  const auto = catalogLayout(view, root)
  assert.ok(!auto.expanded.has('a'))
  const group = auto.boxes.filter(b => b.from?.key === 'a')
  assert.ok(group.some(b => b.hidden))
  assert.deepEqual(group.flatMap(b => b.hidden ?? [b.node]), index.get('a').children)
  const manual = catalogLayout({ ...view, expanded: new Set(['a']) }, root)
  assert.ok(manual.expanded.has('a'))
  assert.deepEqual(manual.boxes.filter(b => b.from?.key === 'a').map(b => b.key), links.map(n => n.id))
  for (const mode of ['dynamic', 'level']) {
    const jump = { ...view, width: 320, height: 260, mode, focus: index.get('map29') }
    const { boxes, zoom } = catalogLayout(jump, root)
    check(boxes, zoom, jump)
    assert.equal(boxes.find(b => b.key === 'map29').from.key, 'a')
  }
})

test('图集混入人工节点和多层分支，按级与动态都能定位各节点', () => {
  const { root, index } = readerMap({ items: [...items,
    { id: 'notes', parent: 'root', label: '待讨论' },
    { id: 'plan', parent: 'notes', label: '计划与文档' },
    { id: 'step', parent: 'plan', label: '整理术语' },
    { id: 'task', parent: 'step', label: '首次校对' },
    { id: 'more', parent: 'plan', label: '补充阅读材料' }
  ] })
  for (const mode of ['dynamic', 'level']) for (const width of [320, 680, 1200]) for (const focus of index.values()) {
    const view = { ...options, mode, focus, level: 5, width, height: 460 }
    const { boxes, zoom } = catalogLayout(view, root)
    check(boxes, zoom, view)
    if (mode === 'level') assert.equal(boxes.length, index.size)
  }
})
