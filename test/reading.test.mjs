import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ancestry, search } from '../src/mod/reading/tree.ts'
import { sample, scenarios, start } from '../src/mod/reading/sample.ts'
import { focusLayout } from '../src/mod/reading/canvas/focus.ts'
import { levelLayout, pairedLayout } from '../src/mod/reading/canvas/geometry.ts'

const book = sample()
function options(key = start, scene = 0) {
  const focus = book.index.get(key)
  return {
    focus, hit: book.index.get(scenarios[scene][2]), related: book.index.get(focus.links?.[0]?.id),
    spacing: 10, width: 1280, height: 647, expanded: new Set(), folded: new Set(),
    measure: (s, size) => s.length * size
  }
}

test('五层节点与样本关系可追溯，搜索包含未显示分支', () => {
  assert.equal(book.index.size, 5556)
  assert.deepEqual([0, 1, 2, 3, 4].map(i => book.entries.filter(e => e.node.depth === i).length), [1, 5, 50, 500, 5000])
  for (const data of [book, sample(true)]) {
    for (const [, , id] of scenarios) assert.ok(data.index.has(id))
    for (const { node } of data.entries) {
      for (const link of node.links ?? []) assert.ok(data.index.has(link.id))
      assert.equal(ancestry(node).length, node.depth + 1)
    }
  }
  assert.equal(search(book, '审阅发布 撤回发布 验收标准 历史追溯')[0].node.id, '5.J.10.10')
  assert.equal(search(book, '3.c.4.1')[0].node.name, '另一窗口已先保存')
})

test('路径贴顶，显示项和折叠项合在一起覆盖全部同级', () => {
  for (const height of [360,647]) {
    const boxes = focusLayout({...options(), height})
    const root = boxes.find(b => b.node === book.root && !b.hidden)
    for (const id of ['3',start]) {
      const head = boxes.find(b => b.key === id)
      assert.equal(head.y, root.y)
      const children = boxes.filter(b => b.from === head)
      const items = children.flatMap(b => (b.hidden ?? [b.node]).map(n => n.id))
      assert.deepEqual(items.sort(), head.node.children.map(n => n.id).sort())
    }
    assert.ok(boxes.some(b => b.hidden))
  }
})

test('场景选中一条例外或待核对的条件，关联不改变归属', () => {
  for (const i of [1, 2, 3, 4, 5]) {
    const o = options(start, i)
    const boxes = focusLayout(o)
    assert.ok(boxes.find(b => b.hot && b.node === o.hit))
    assert.equal(boxes.find(b => b.hot).from.node.id, o.hit.parent.id)
    const detail = focusLayout(options(o.hit.id, i))
    const ref = detail.find(b => b.related)
    assert.equal(ref.node.id, o.hit.links[0].id)
    assert.notEqual(ref.node.parent, o.hit)
  }
})

test('加宽能深入、加高补同级，紧凑模式提高容量', () => {
  const layout = (params) => focusLayout({ ...options(), ...params }).filter(b => !b.hidden)
  const details = width => layout({width}).filter(b => b.node.depth === 4).length
  assert.ok(details(1280) > details(960))
  assert.ok(layout({height:880}).length > layout({height:360}).length)
  assert.ok(layout({spacing:5}).length > layout({spacing:18}).length)
  assert.ok(layout({width:1920}).some(b => b.group))
  assert.equal(layout({expanded:new Set([start])}).filter(b => b.node.parent?.id === start).length, 10)
  assert.equal(layout({folded:new Set([start])}).filter(b => b.node.parent?.id === start).length, 0)
})

test('根、内部节点、叶子在不同窗口下无重复或遮挡', () => {
  for (const width of [320,375,640,960,1080,1280,1680,1920]) {
    for (const height of [320,490,647,890]) {
      for (const spacing of [5,10,18]) {
        for (const key of ['0','1','3','3.A','3.C','3.J','3.C.1','3.C.4.1','3.C.4.10','5.J.10.10']) {
          const boxes = focusLayout({ ...options(key, 1), width, height, spacing })
          assert.equal(new Set(boxes.map(b => b.key)).size, boxes.length)
          assert.ok(boxes.some(b => b.key === key))
          for (const [i, b] of boxes.entries()) {
            assert.ok(b.x >= b.w/2 && b.x + b.w/2 <= width && b.y >= b.h/2 && b.y + b.h/2 <= height, [key,width,height,b.key].join(' '))
            for (const a of boxes.slice(0,i)) {
              assert.ok(Math.abs(a.x-b.x) >= (a.w+b.w)/2 || Math.abs(a.y-b.y) >= (a.h+b.h)/2)
            }
          }
        }
      }
    }
  }
})

test('按级视图覆盖完整样本，当前路径水平定位且贴顶', () => {
  for (const level of [3,4,5]) {
    const boxes = levelLayout(options(), book.root, level)
    assert.equal(boxes.length, [56,556,5556][level-3])
    assert.equal(boxes.find(b => b.key === start).x, 640)
    const head = boxes.find(b => b.key === start)
    assert.equal(head.y, boxes.find(b => b.node === book.root).y)
    assert.ok(head.y < 60)
  }
})

function example(prefix, branches, depth = 0) {
  const index = new Map()
  function add(parent, name = prefix.repeat(4)) {
    const n = {id:prefix + index.size, name, children:[], parent,
      order:parent?.children.length ?? 0, depth:(parent?.depth ?? -1)+1}
    parent?.children.push(n)
    index.set(n.id,n)
    return n
  }
  const root = add()
  for (let i=0; i<branches; i++) {
    const branch = add(root)
    for (let j=0; j<2+i%3; j++) add(branch)
  }
  const target = root.children.at(-1).children[0]
  let last = target
  for (let i=0; i<depth; i++) {
    last = add(last, i%3 ? '转交下一站' : '逐项核对入库凭证和随货标签后重新计算可用数量')
    if (i%2) add(last,'有差异时退回')
  }
  return {root, index, target, last, add}
}

function checkBoxes(boxes) {
  assert.equal(new Set(boxes.map(b => b.key)).size, boxes.length)
  for (const [i,b] of boxes.entries()) {
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y))
    if (!b.hidden && b.from) assert.equal(b.from.node.id, b.node.parent.id)
    for (const a of boxes.slice(0,i)) {
      assert.ok(Math.abs(a.x-b.x) >= (a.w+b.w)/2 || Math.abs(a.y-b.y) >= (a.h+b.h)/2, [a.key,b.key].join(' / '))
    }
  }
}

function checklist() {
  const { root, index, target, add } = example('货', 1)
  const parent = target.parent
  parent.name = '按批次验收与入库'
  while (parent.children.length < 11) add(parent)
  for (const child of parent.children) child.name = '第' + child.order + '批按送货单核对入库数量与成色'
  return { root, index, parent }
}

test('两列放不下整列同级时，从父节点下方接续，焦点仍在右列', () => {
  const { parent } = checklist()
  for (const focus of parent.children) {
    for (const [width, height] of [[488, 468], [320, 320]]) {
      const boxes = focusLayout({ ...options(), focus, hit: undefined, width, height })
      checkBoxes(boxes)
      const head = boxes.find(b => b.node === parent && !b.hidden)
      const peers = boxes.filter(b => b.from === head)
      const lower = peers.filter(b => b.col === head.col)
      assert.deepEqual(peers.flatMap(b => b.hidden ?? [b.node]), parent.children)
      assert.equal(peers.find(b => b.node === focus).col, head.col + 1)
      assert.ok(lower.some(b => !b.hidden))
      assert.ok(lower.every(b => b.y > head.y && b.rail >= 0 && b.rail < b.x - b.w/2))
      assert.equal(peers.filter((b, i) => i && b.col !== peers[i-1].col).length, 1)
      for (const b of boxes) assert.ok(b.x >= b.w/2 && b.x+b.w/2 <= width && b.y >= b.h/2 && b.y+b.h/2 <= height)
      if (width === 488) {
        assert.equal(lower.length, 5)
        assert.ok(peers.every(b => !b.hidden))
      } else assert.ok(peers.some(b => b.hidden))
      const expanded = focusLayout({ ...options(), focus, hit: undefined, width, height, expanded: new Set([parent.id]) })
      checkBoxes(expanded)
      const current = expanded.find(b => b.node === focus)
      assert.ok(current.y + current.h/2 <= height)
      assert.deepEqual(expanded.filter(b => b.from).map(b => b.node), parent.children)
    }
  }
})

test('手动展开、按级和预确认保留两列全部同级，改字换行后两边共用位置', () => {
  const before = checklist()
  const { root, index, parent } = checklist()
  const focus = parent.children[1]
  focus.name += '，缺货则通知值班员补登'
  const o = { ...options(), focus, hit: undefined, width: 488, height: 360 }
  const { sides: [left, right] } = pairedLayout(o, before.index, index, focus.id)
  const manual = focusLayout({ ...o, expanded: new Set([parent.id]) })
  for (const boxes of [manual, levelLayout(o, root, 3), left, right]) {
    checkBoxes(boxes)
    const peers = boxes.filter(b => b.from?.key === parent.id)
    assert.deepEqual(peers.map(b => b.key), parent.children.map(n => n.id))
    assert.equal(new Set(peers.map(b => b.col)).size, 2)
  }
  const positions = boxes => boxes.map(b => [b.key, b.x, b.y, b.rail])
  assert.deepEqual(positions(left), positions(right))
  assert.ok(right.find(b => b.key === focus.id).h > left.find(b => b.key === focus.id).h)
})

test('同一棵树换编号和标题，三种视图展开相同内容时坐标一致', () => {
  for (const count of [1,3,5]) {
    let expected
    for (const prefix of ['货','站']) {
      const {root,index} = example(prefix,count)
      const o = {...options(), focus:root, hit:undefined, height:1350, expanded:new Set(index.keys())}
      const {sides} = pairedLayout(o,index,index,root.id)
      for (const boxes of [focusLayout(o), levelLayout(o,root,3), ...sides]) {
        checkBoxes(boxes)
        assert.equal(boxes.length,index.size)
        const positions = boxes.map(b => [b.x,b.y,b.w,b.h])
        expected ??= positions
        assert.deepEqual(positions,expected)
        const [head,first,...rest] = [root,...root.children].map(node=>boxes.find(b=>b.node===node))
        assert.equal(first.y,head.y)
        assert.ok(first.x>head.x && head.y<60)
        for (const sibling of rest) assert.ok(sibling.y>head.y && sibling.x===head.x)
      }
    }
  }
})

test('不等长分支新增深层流程和例外，双栏共用位置，按级展开不越过折叠节点', () => {
  for (const count of [1,3,7]) {
    const old = example('物',count)
    const {root,index,target,last} = example('物',count,10)
    target.name='入库时按箱核对货物及数量'
    for (const width of [320,560,980,1600]) {
      const o = {...options(), focus:last, hit:undefined, width, height:720}
      const focus = focusLayout(o)
      checkBoxes(focus)
      assert.ok(focus.some(b=>b.node===last && !b.hidden))
      for (const b of focus) assert.ok(b.x>=b.w/2 && b.x+b.w/2<=width && b.y>=b.h/2 && b.y+b.h/2<=o.height)
      const all = levelLayout(o,root,99)
      checkBoxes(all)
      assert.equal(all.length,index.size)
      const collapsed = levelLayout({...o,folded:new Set([target.id])},root,99)
      assert.equal(collapsed.length,old.index.size)
      const {sides:[left,right], width:w, height:h} = pairedLayout({...o,expanded:new Set(index.keys())},old.index,index,target.id)
      assert.equal(left.length,old.index.size)
      assert.equal(right.length,index.size)
      for (const boxes of [left,right]) {
        checkBoxes(boxes)
        for (const b of boxes) assert.ok(b.x>=b.w/2 && b.x+b.w/2<=w && b.y>=b.h/2 && b.y+b.h/2<=h)
      }
      for (const a of left) {
        const b = right.find(b=>b.key===a.key)
        assert.deepEqual([a.x,a.y],[b.x,b.y])
      }
    }
  }
})

test('左列被同级占满时相邻列继续展开，标题的换行计入节点高度', () => {
  const {root} = example('例',11)
  const branch = root.children[1]
  branch.children[0].name = '验货\n退回\n重检'
  const boxes = focusLayout({...options(),focus:root,hit:undefined,width:1380,height:640})
  checkBoxes(boxes)
  const lower = boxes.find(b=>b.node===branch && !b.hidden)
  const kids = boxes.filter(b=>b.from===lower && !b.hidden)
  assert.equal(kids.length,branch.children.length)
  assert.ok(kids.every(b=>b.x>lower.x))
  assert.deepEqual(kids[0].lines,['验货','退回','重检'])
  assert.equal(kids[0].h-kids[1].h,40)
})
