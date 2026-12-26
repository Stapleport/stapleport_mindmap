import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalogLayout } from '../src/mod/reading/canvas/catalog-layout.ts'
import { readerMap } from '../src/mod/reading/library.ts'

const book = readerMap({ items: [
  { id: 'root', label: '工程目录' },
  { id: 'a', parent: 'root', label: '产品' },
  { id: 'a1', parent: 'a', label: '入门' },
  { id: 'a2', parent: 'a', label: '两人同时修改同一份稿件时如何保留并比较各自的改动' },
  { id: 'b', parent: 'root', label: '开发\n测试\n发布' },
  { id: 'b1', parent: 'b', label: '验收' },
  { id: 'c', parent: 'root', label: '活动' },
  { id: 'c1', parent: 'c', label: '展台' },
  { id: 'c2', parent: 'c', label: '签到' }
] })
const options = {
  width: 1200, height: 720, spacing: 10, measure: (text, font) => text.length * font,
  mode: 'dynamic', level: 3, zoom: 1, fit: true,
  focus: book.root, expanded: new Set(), folded: new Set()
}
const top = b => b.y - b.h / 2
const bottom = b => b.y + b.h / 2
const left = b => b.x - b.w / 2
const right = b => b.x + b.w / 2

test('目录中首项和其余同级始终对齐，父子跨列相连，多行标题保留间距', () => {
  for (const focus of book.index.values()) {
    const { boxes, zoom, expanded } = catalogLayout({ ...options, focus }, book.root)
    assert.equal(zoom, 1)
    assert.deepEqual(expanded, new Set(['root', 'a', 'b', 'c']))
    assert.deepEqual(boxes.map(b => b.key), [...book.index.keys()])
    assert.equal(new Set(boxes.map(b => b.w)).size, 1)
    for (const col of [0, 1, 2]) {
      const column = boxes.filter(b => b.col === col)
      assert.equal(new Set(column.map(b => b.x)).size, 1)
      for (const [i, b] of column.entries()) {
        assert.equal(b.node.depth, col)
        if (i) assert.ok(top(b) >= bottom(column[i - 1]) + options.spacing)
        if (col) {
          assert.equal(b.from, boxes.find(p => p.node === b.node.parent))
          assert.ok(left(b) > right(b.from))
        }
      }
    }
    const [root, a, a1, a2, b, b1, , , c2] = boxes
    assert.ok(a2.lines.length > 1)
    assert.deepEqual(b.lines, ['开发', '测试', '发布'])
    assert.equal(a.y, (top(a1) + bottom(a2)) / 2)
    assert.equal(b.y, b1.y)
    assert.equal(root.y, options.height / 2)
    assert.equal(top(a1) + bottom(c2), options.height)
    assert.equal(left(root) + right(c2), options.width)
  }
})

test('只折叠指定目录，重新展开时恢复子图顺序', () => {
  const folded = new Set(['a', 'c'])
  const keys = () => catalogLayout({ ...options, folded }, book.root).boxes.map(b => b.key)
  assert.deepEqual(keys(), ['root', 'a', 'b', 'b1', 'c'])
  folded.add('root')
  assert.deepEqual(keys(), ['root'])
  folded.clear()
  assert.deepEqual(keys(), [...book.index.keys()])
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
  assert.deepEqual(keys(), ['root', 'a', 'a1', 'a2', 'b', 'b1', 'c'])
  view.mode = 'dynamic'
  view.level = 1
  view.folded.clear()
  assert.deepEqual(keys(), [...book.index.keys()])
})

test('窄屏三列缩放后完整对齐，超高目录可纵向拖动，根和选中节点都能定位', () => {
  const height = 150
  for (const width of [320, 390]) for (const focus of book.index.values()) {
    const { boxes, zoom } = catalogLayout({ ...options, focus, width, height }, book.root)
    assert.equal(boxes.length, book.index.size)
    assert.ok(zoom >= .65 && zoom < 1)
    assert.ok(boxes[0].w >= 132 && boxes[0].w <= 248)
    assert.equal(new Set(boxes.map(b => b.w)).size, 1)
    assert.equal(new Set(boxes.map(b => b.x)).size, 3)
    assert.ok(boxes.every(b => left(b) >= 0 && (right(b) + 7) * zoom <= width))
    const selected = boxes.find(b => b.node === focus)
    assert.ok(top(selected) >= 0 && bottom(selected) * zoom <= height)
    if (focus === book.root) {
      assert.equal(boxes[0].y * zoom, height / 2)
      assert.ok(top(boxes[2]) < 0 && bottom(boxes.at(-1)) * zoom > height)
    }
  }
})

test('手动缩放保持列宽和换行，选中最右侧时移入视口，恢复自动缩放可以重新适配', () => {
  const view = { ...options, width: 320, height: 230, focus: book.index.get('c2') }
  const auto = catalogLayout(view, book.root)
  for (const zoom of [.4, 1, 1.5, 2]) {
    const manual = catalogLayout({ ...view, fit: false, zoom }, book.root)
    assert.equal(manual.zoom, zoom)
    assert.deepEqual(manual.boxes.map(b => [b.w, b.lines]), auto.boxes.map(b => [b.w, b.lines]))
    const selected = manual.boxes.at(-1)
    assert.ok(left(selected) >= 0 && right(selected) * zoom <= view.width)
    assert.ok(top(selected) >= 0 && bottom(selected) * zoom <= view.height)
    assert.equal(catalogLayout({ ...view, zoom }, book.root).zoom, auto.zoom)
  }
})

test('根直接关联子图时只占两列', () => {
  const { root } = readerMap({ items: [
    { id: 'r', label: '目录' }, { id: 'x', parent: 'r', label: '甲' }, { id: 'y', parent: 'r', label: '乙' }
  ] })
  const { boxes: [head, x, y] } = catalogLayout({ ...options, focus: root }, root)
  assert.equal(left(head) + right(y), options.width)
  assert.equal(x.x, y.x)
  assert.equal(head.y, (x.y + y.y) / 2)
})
