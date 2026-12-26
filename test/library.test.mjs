import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mapTitles, connections, projectItems, linkedMaps, modules, scopes, directoryOf, directoryTarget, projectScope, peers, relationsFor, fileTarget } from '../src/core/project/v2-project.ts'
import { iterations } from '../src/core/board/preconfirm.ts'
import { apply } from '../src/core/board/desk-store.ts'
import { snapshot, mapDocument, initialBoards, item, pathOf, contentView } from '../src/core/board/desk-data.ts'
import { readerMap, openMap } from '../src/mod/reading/library.ts'
import { search } from '../src/mod/reading/tree.ts'
import { focusLayout } from '../src/mod/reading/canvas/focus.ts'
import { levelLayout, pairedLayout } from '../src/mod/reading/canvas/geometry.ts'

const maps = [
  ['system/mindmap-v2', 50, 6, '检索模块'],
  ['system/mindmap-v2-view', 40, 5, '科普展区'],
  ['system/agent-system', 18, 4, '贝壳路标']
]

test('只读入口默认主旨图，独立演练仍可选择', () => {
  assert.equal(openMap(null).key, maps[0][0])
  assert.equal(openMap('unknown').key, maps[0][0])
  for (const [key, count] of [['small', 23], ['large', 5556]]) {
    const book = openMap(key)
    assert.equal(book.start, '3.C')
    assert.equal(book.index.size, count)
    assert.equal(book.source, undefined)
  }
})

test('宽屏总览居中，拉宽窗口不拉长短标题之间的连线', () => {
  const { root } = openMap('system/mindmap-v2')
  const left = b => b.x - b.w / 2
  const right = b => b.x + b.w / 2
  for (const width of [1854, 2560]) {
    const o = { focus:root, width, height:830, spacing:10, expanded:new Set(), folded:new Set(), measure:(s, font) => s.length * font }
    const overview = focusLayout(o)
    const margin = Math.min(...overview.map(left))
    assert.ok(margin > 100)
    assert.equal(margin, width - Math.max(...overview.map(right)))
    for (const boxes of [overview, levelLayout(o, root, 3)]) {
      const first = boxes.find(b => b.key === '0/0/0')
      const lower = boxes.find(b => b.key === '0/1/0')
      assert.equal(left(first) - right(first.from), 48)
      assert.ok(lower.x === lower.from.x && lower.y > lower.from.y)
    }
  }
})

for (const [key, count, levels, keyword] of maps) {
  test(key + ' 直接展示内容，保留原文、编号、顺序和最深路径', () => {
    const book = openMap(key)
    assert.equal(book.index.size, count)
    assert.equal(book.levels, levels)
    assert.equal(search(book, keyword).length, 1)
    const check = (source,id,parent) => {
      const skip = ['待定区','确定区','常规','定制'].includes(source.label)
      const node = book.index.get(id)
      if (skip) assert.equal(node,undefined)
      else {
        assert.equal(node.name, id==='0' ? mapTitles[key] ?? source.label : source.label)
        assert.ok(!('grade' in node))
        assert.equal(node.parent,parent)
        if (parent) assert.equal(parent.children[node.order],node)
      }
      source.children.forEach((child,i)=>check(child,id+'/'+i,node ?? parent))
    }
    check(book.source.root,'0')
    assert.deepEqual(book.root.children.map(x=>x.id),[...book.index.values()].filter(n=>n.depth===1).map(n=>n.id))
  })

  test(key + ' 两种视图能读到每个焦点，长标题不重叠', () => {
    const book = openMap(key)
    for (const [width,height,spacing] of [[320,320,18],[375,712,10],[960,580,10],[1280,695,10],[1920,895,5]]) {
      for (const focus of book.index.values()) {
        const o = { focus, width, height, spacing, expanded:new Set(), folded:new Set(), measure:(s, font) => s.length * font }
        const levels = levelLayout(o, book.root, book.levels)
        assert.equal(levels.length, count)
        const local = focusLayout(o)
        if (width === 375 && focus === book.root) assert.ok(local.some(b => b.node.depth === 1 && !b.hidden))
        for (const boxes of [levels, local]) {
          assert.ok(boxes.some(b => b.key === focus.id))
          if (focus === book.root) assert.ok(Math.min(...boxes.map(b => b.y - b.h/2)) < 55)
          for (const [i,a] of boxes.entries()) {
            if (!a.hidden) assert.equal(a.lines.join(''), a.node.name.replace(/\r\n?|\n/g,''))
            if (boxes === local) {
              assert.ok(a.x >= a.w/2 && a.x+a.w/2 <= width)
              assert.ok(a.y >= a.h/2 && a.y+a.h/2 <= height)
            }
            for (const b of boxes.slice(0,i)) {
              assert.ok(Math.abs(b.x-a.x) >= (a.w+b.w)/2 || Math.abs(b.y-a.y) >= (a.h+b.h)/2)
            }
          }
        }
      }
    }
  })
}

function projectLayout(book, id, width = 1169, height = 602, spacing = 10, overrides = {}) {
  const focus = book.index.get(id)
  return focusLayout({
    focus, related: book.index.get(focus.links?.[0]?.id), width, height, spacing,
    expanded: new Set(), folded: new Set(), measure: (text, font) => text.length * font, ...overrides
  })
}

test('根节点下直接展开业务模块，左侧起点独立于总体架构的高度', () => {
  const book = readerMap(initialBoards().find(b => b.id === 'v2'))
  for (const [width, height, spacing] of [[1169,602,10], [1299,669,5], [730,602,10], [375,740,5]]) {
    for (const opts of [{}, { expanded: new Set(['protocol']) }, { folded: new Set(['architecture']) }]) {
      const boxes = projectLayout(book, 'root', width, height, spacing, opts)
      const get = id => boxes.find(b => b.key === id)
      const root = get('root'), lower = get('business')
      assert.equal(lower.from, root)
      assert.equal(lower.x, root.x)
      assert.equal(lower.y - lower.h / 2, root.y + root.h / 2 + 2 * spacing)
      assert.equal(get('architecture').y, root.y)
      const modules = boxes.filter(b => b.from === lower)
      assert.deepEqual(modules.map(b => b.key), lower.node.children.map(n => n.id))
      assert.ok(modules.every(b => b.col === root.col && b.y > lower.y))
      if (!opts.folded) assert.ok(get('shell').x > lower.x)
    }
  }
  const manual = projectLayout(book, 'root', 1169, 602, 10, { expanded: new Set(['decisions']) })
  assert.equal(manual.filter(b => b.from?.key === 'decisions').length, book.index.get('decisions').children.length)
  const folded = projectLayout(book, 'root', 1169, 602, 10, { folded: new Set(['business']) })
  assert.ok(folded.some(b => b.key === 'business'))
  assert.ok(!folded.some(b => b.from?.key === 'business'))
})

test('展开协议再回到根和两个分支，首行贴顶，收起和超高分支也保持起点', () => {
  const book = readerMap(initialBoards().find(b => b.id === 'v2'))
  const wide = projectLayout(book, 'business', 1850, 435)
  const tile = wide.find(b => b.key === 'focus')
  assert.ok(tile.group && tile.group.top < tile.y)
  assert.equal(tile.y, wide.find(b => b.key === 'business').y)
  for (const id of ['root', 'architecture', 'business']) {
    for (const opts of [
      {}, { expanded: new Set(['protocol']) }, { folded: new Set([id]) },
      { expanded: new Set(['decisions', 'business', 'architecture']) }
    ]) {
      const boxes = projectLayout(book, id, 1299, 669, 5, opts)
      const head = boxes.find(b => b.key === id)
      assert.ok(head.y - head.h / 2 <= 26 && head.y >= head.h / 2, id)
      assert.equal(boxes.find(b => b.key === 'root').y, head.y)
      const first = boxes.find(b => b.from === head)
      if (opts.folded) assert.equal(first, undefined)
      else assert.equal(first.y, head.y)
      if (opts.expanded?.has('protocol') && id !== 'business') {
        assert.deepEqual(boxes.filter(b => b.from?.key === 'protocol').map(b => b.key), ['task', 'citation'])
      }
    }
  }
})

test('工作台装配完整显示四条规则，进入规则时保留原列和来路', () => {
  const book = readerMap(initialBoards().find(b => b.id === 'v2'))
  const boxes = projectLayout(book, 'shell', 1169, 740)
  const rules = boxes.filter(b => b.from?.key === 'shell')
  assert.deepEqual(rules.map(b => b.key), book.index.get('shell').children.map(n => n.id))
  assert.ok(rules.every(b => b.lines.length === 1))
  const get = id => boxes.find(b => b.key === id)
  assert.ok(rules[0].y < 60)
  for (const id of ['root', 'architecture', 'shell']) assert.equal(get(id).y, rules[0].y)
  assert.equal(get('business').x, get('root').x)
  assert.ok(get('business').y < get('reading').y)
  assert.equal(get('reading').col, get('business').col)
  assert.ok(get('reading').x > get('business').x)
  assert.equal(get('focus').x, get('architecture').x)
  assert.ok(get('focus').y < get('dialog').y)
  for (const id of ['mapping', 'protocol']) {
    const kids = boxes.filter(b => b.from === get(id))
    assert.deepEqual(kids.map(b => b.key), get(id).node.children.map(n => n.id))
    assert.ok(kids.every(b => b.col === get(id).col && b.y > get(id).y && b.x > get(id).x))
  }
  assert.ok(get('business').y > get('architecture').y)
  for (const id of ['board', 'business']) {
    const children = boxes.filter(b => b.from === get(id))
    assert.deepEqual(children.map(b => b.key), get(id).node.children.map(n => n.id))
    assert.ok(children.every(b => id === 'board'
      ? b.y > rules.at(-1).y && b.x === rules[0].x
      : b.x < get('shell').x))
  }
  const detail = projectLayout(book, 'compose', 1169, 740)
  for (const b of boxes) {
    const next = detail.find(t => t.key === b.key)
    assert.equal(next.x, b.x)
    assert.ok(Math.abs(next.y - b.y) < 12)
    assert.equal(next.from?.key, b.from?.key)
  }
  for (const key of ['business', 'architecture']) {
    const groups = projectLayout(book, key).filter(b => b.from?.key === key)
    assert.deepEqual(groups.map(b => b.key), book.index.get(key).children.map(n => n.id))
  }
})

test('左右分别利用余量，右侧长列、收起旁支和缩小画布不挤掉当前规则', () => {
  const book = readerMap(initialBoards().find(b => b.id === 'v2'))
  const children = (boxes, id) => boxes.filter(b => b.from?.key === id)
  const ids = id => book.index.get(id).children.map(n => n.id)
  const reverse = projectLayout(book, 'decisions')
  assert.deepEqual(children(reverse, 'decisions').map(b => b.key), ids('decisions'))
  assert.deepEqual(children(reverse, 'architecture').map(b => b.key), ids('architecture'))
  assert.deepEqual(ids('root'), ['architecture', 'business'])
  // Even when every rule would fit on the right, short branches can use
  // the space next to the main rules instead of running long connectors.
  const compact = projectLayout(book, 'shell', 1272, 648, 5)
  for (const id of ['shell', 'board', 'mapping', 'protocol']) {
    const items = children(compact, id)
    assert.deepEqual(items.map(b => b.key), ids(id))
    const inline = id === 'mapping' || id === 'protocol'
    assert.ok(items.every(b => (b.col === b.from.col) === inline))
  }
  const short = projectLayout(book, 'shell', 1169, 360)
  const side = children(short, 'business')
  assert.ok(side.length > 1 && side.at(-1).hidden)
  assert.deepEqual(side.flatMap(b => (b.hidden ?? [b.node]).map(n => n.id)), ids('business'))
  assert.deepEqual(children(short, 'shell').map(b => b.key), ids('shell'))
  const folded = projectLayout(book, 'shell', 1169, 602, 10, { folded: new Set(['business', 'board']) })
  assert.deepEqual(children(folded, 'shell').map(b => b.key), ids('shell'))
  assert.equal(children(folded, 'business').length + children(folded, 'board').length, 0)
})

test('长列的上下汇总不丢项，主动展开和收起仍然有效', () => {
  const book = readerMap(initialBoards().find(b => b.id === 'v2'))
  const rules = book.index.get('decisions').children
  const layout = (id, opts) => projectLayout(book, id, 1169, 410, 10, opts)
  for (const current of [rules[0], rules[5], rules.at(-1)]) {
    const list = layout(current.id).filter(b => b.from?.key === 'decisions')
    assert.deepEqual(list.flatMap(b => (b.hidden ?? [b.node]).map(n => n.id)), rules.map(n => n.id))
    assert.equal(!!list[0].hidden, current !== rules[0])
    assert.equal(!!list.at(-1).hidden, current !== rules.at(-1))
  }
  for (const mode of ['expanded', 'folded']) {
    const boxes = layout('decisions', { [mode]: new Set(['decisions']) })
    assert.equal(boxes.filter(b => b.from?.key === 'decisions' && !b.hidden).length, mode === 'expanded' ? rules.length : 0)
  }
})

function confirmedProject(plans) {
  let board = initialBoards().find(b => b.id === 'v2')
  for (const plan of plans) {
    board = apply(board, {board: board.id, target: plan.target, token: crypto.randomUUID(),
      base: board.revision, change: {action: '分层确认', plan, pick: [0, 1, 2]}, reason: ''})
  }
  return readerMap(board)
}

test('确认恢复窗口组合后，模块仍贴顶，左下展开架构，步骤和例外跟随父项', () => {
  const book = confirmedProject([iterations[1]])
  assert.equal(book.index.size, projectItems().length + 5)
  for (const width of [1089, 910]) {
    const boxes = projectLayout(book, 'windows', width, 619, 5)
    const get = id => boxes.find(b => b.key === id)
    const head = get('windows')
    assert.ok(head.y - head.h / 2 <= 16)
    for (const id of ['root', 'business', 'follow']) assert.equal(get(id).y, head.y)
    assert.equal(get('architecture').x, get('root').x)
    assert.ok(get('architecture').y > head.y && get('shell').y > get('architecture').y)
    const restore = get('restore')
    const steps = boxes.filter(b => b.from === restore)
    assert.deepEqual(steps.map(b => b.key), restore.node.children.map(n => n.id))
    if (width === 1089) assert.ok(steps[0].col > restore.col)
    else assert.ok(steps[0].col === restore.col && steps[0].y > restore.y)
    const extra = get('v2-restore-1-e0')
    assert.equal(extra.from, steps[1])
    assert.ok(steps[1].y < extra.y && extra.y < steps[2].y)
  }
  for (const id of ['windows','restore','v2-restore-1-s2']) {
    for (const options of [{}, {folded: new Set([id])}, {expanded: new Set([id])}]) {
      const boxes = projectLayout(book, id, 1089, 619, 5, options)
      const head = boxes.find(b => b.key === id)
      assert.ok(head.y - head.h / 2 < 35, id)
      assert.equal(boxes.some(b => b.from === head), !options.folded)
    }
  }
})

test('V2 每个焦点均可见，自动排布不重复、不越界、不重叠', () => {
  for (const book of [confirmedProject([]), confirmedProject(iterations)]) {
    for (const [width, height, spacing] of [[375, 680, 10], [860, 455, 18], [1169, 510, 10], [1169, 602, 10], [1500, 780, 5]]) {
      for (const id of book.index.keys()) {
        const boxes = projectLayout(book, id, width, height, spacing)
        const focus = boxes.find(b => b.key === id)
        assert.ok(focus, id)
        assert.equal(new Set(boxes.map(b => b.key)).size, boxes.length, id)
        for (const [i, a] of boxes.entries()) {
          assert.ok(a.x >= a.w / 2 && a.x + a.w / 2 <= width, id)
          assert.ok(a.y >= a.h / 2 && a.y + a.h / 2 <= height, id)
          for (const b of boxes.slice(0, i)) {
            assert.ok(Math.abs(b.x - a.x) >= (a.w + b.w) / 2 || Math.abs(b.y - a.y) >= (a.h + b.h) / 2, id)
          }
        }
      }
    }
  }
})

test('统一画布按当前工作稿显示，检索建议和讨论',()=>{
  const board = initialBoards().find(b=>b.id==='v2')
  board.items[1].label = '本机改动'
  board.items[2].notes = ['跨图试读']
  board.items[3].proposal = {text:'建议示例'}
  const book = readerMap(board)
  const boxes = focusLayout({focus:book.root,width:900,height:590,spacing:10,expanded:new Set(),folded:new Set(),measure:(s,font)=>s.length*font})
  assert.equal(boxes.filter(b=>!b.hidden && b.node.parent===book.root).length,2)
  assert.equal(boxes.filter(b=>!b.hidden && b.node.depth===2).length,12)
  assert.equal(book.index.get(board.items[1].id).name,'本机改动')
  assert.equal(search(book,'跨图试读')[0].node.id,board.items[2].id)
  assert.equal(search(book,'建议示例')[0].node.id,board.items[3].id)
})

test('迭代图每条检查都能往返设计原文，跨图匹配最近的上级',()=>{
  for (const item of projectItems()) {
    const targets = connections('v2',item.id)
    assert.ok(targets.length)
    for (const {board,selected} of targets) {
      assert.ok(openMap(board).index.has(selected))
      assert.ok(connections(board,selected).some(d=>d.board==='v2' && d.selected===item.id))
    }
  }
  assert.equal(connections(linkedMaps[2],'0/0/0/0/3/2')[0].selected,'focus')
  assert.equal(connections(linkedMaps[1],'0/0/0/1/2/1/2')[0].selected,'pin')
  assert.deepEqual(connections('system/agent-system','0'),[])
  assert.deepEqual(connections('v2','user-added'),[])
})

test('架构和业务模块与代码双向关联，共享实现保留当前规则', () => {
  const board = initialBoards().find(b => b.id==='v2')
  assert.equal(relationsFor('architecture').length,24)
  assert.equal(relationsFor('business').length,33)
  assert.equal(relationsFor('root').length,57)
  for (const group of scopes) {
    assert.equal(directoryTarget(directoryOf(group)),group.id)
    assert.ok(peers(group.id).length)
    for (const link of peers(group.id)) {
      assert.notEqual(item(board,link.id).parent,item(board,group.id).parent)
      assert.ok(peers(link.id).some(p => p.id===group.id && p.why===link.why))
    }
    for (const check of group.checks) {
      assert.deepEqual(projectScope(pathOf(board,item(board,check[0]))),{group,check})
      assert.equal(fileTarget(check[2],check[0]),check[0])
    }
  }
  const store = 'src/core/board/desk-store.ts'
  assert.deepEqual(relationsFor(undefined,store).map(x=>x.id),['revision','archive','recover','conflicts','commit'])
  assert.equal(fileTarget(store,'decisions'),'archive')
})

test('旧版迭代图升级保留改字、例外和版本，撤销旧记录后仍能沿新架构定位', () => {
  const legacy = initialBoards().find(b => b.id==='v2')
  const originalChecks = 'focus questions width follow pin restore layers impact trace scope extract quote conflicts commit review import original release'.split(' ')
  legacy.items = legacy.items.filter(n=>n.id==='root'||modules.some(m=>m.id===n.id)||originalChecks.includes(n.id))
    .map(n=>n.parent==='business'?{...n,parent:'root'}:n)
  assert.equal(legacy.items.length,25)
  item(legacy,'reading').label='读懂问题'
  Object.assign(item(legacy,'decisions'),{label:'我的确认流程',state:'修改'})
  const extra = {id:'my-extra',parent:'conflicts',label:'例外 · 断线'}
  legacy.items.push(extra)
  const original = {...item(legacy,'windows')}
  item(legacy,'windows').label='两个窗口'
  legacy.revision=1
  legacy.log=[{revision:1,focus:'windows',action:'修改',before:[original],after:[{...item(legacy,'windows')}],token:'old'}]
  const upgraded=contentView(legacy)
  assert.equal(contentView(upgraded),upgraded)
  assert.equal(item(upgraded,'reading').label,'脑图阅读与定位')
  assert.equal(item(upgraded,'decisions').label,'我的确认流程')
  assert.equal(projectScope(pathOf(upgraded,extra)).check[0],'conflicts')
  assert.equal(upgraded.revision,1)
  const request={board:'v2',target:'windows',base:1,token:'undo',reason:'',change:{action:'撤销'}}
  const undone=apply(legacy,request)
  assert.equal(item(undone,'windows').parent,'business')
  assert.equal(item(undone,'windows').label,original.label)
  assert.deepEqual(item(undone,extra.id),extra)
  assert.equal(undone.log[0].before[0].parent,'root')
  assert.equal(apply(legacy,{...request,target:'board',change:{action:'讨论',text:'核对版本'}}).revision,2)
  assert.equal(item(legacy,'windows').parent,'root')
  assert.equal(item(legacy,'reading').label,'读懂问题')
})

test('有架构层的旧图只刷新内置文案，保留个人批注、改名、提案和验收',()=>{
  const old = initialBoards().find(b=>b.id==='v2')
  old.question='总体架构如何支撑业务模块，具体实现在哪里？'
  item(old,'decisions').label='修改与确认'
  item(old,'decisions').notes=['先看效果']
  item(old,'engineering').label='自定义追溯'
  Object.assign(item(old,'trace'),{label:'对照样本工程的两版实现',state:'修改'})
  Object.assign(item(old,'commit'),{label:'事务保存后回读记录',proposal:{text:'补充说明'}})
  Object.assign(item(old,'conflicts'),{label:'拒绝旧版本覆盖新稿',verification:{result:'通过'}})
  const fresh=contentView(old)
  assert.match(fresh.question,/拒绝或归档/)
  assert.equal(item(fresh,'decisions').label,'改图、确认与归档')
  assert.deepEqual(item(fresh,'decisions').notes,['先看效果'])
  for (const id of ['engineering','trace','commit','conflicts']) assert.deepEqual(item(fresh,id),item(old,id))
  assert.equal(contentView(fresh),fresh)
  assert.equal(fresh.revision,0)
  assert.equal(item(old,'decisions').label,'修改与确认')
})

test('便携树只带业务字段，旧版展示属性和历史界面状态不随图传播', () => {
  const raw = {label:'测试',wrap:true,level:88,vtext:'别名',children:[{label:'条件',level:1,children:[]}]}
  const board = snapshot(raw)
  assert.deepEqual(board.snapshot.original,raw)
  assert.ok(board.items.every(n=>!n.locked && !('grade' in n)))
  Object.assign(board.items[1],{grade:3,x:26,color:'blue',notes:['仅在发货前适用'],locked:true})
  const file = mapDocument(board)
  assert.deepEqual(file,{format:'mindmap/1',root:{id:'0',label:'测试',children:[
    {id:'0/0',label:'条件',locked:true,notes:['仅在发货前适用'],children:[]}]},relations:[]})
  assert.deepEqual(mapDocument(snapshot(file)),file)
  for (const b of initialBoards()) {
    const tree = mapDocument(contentView(b))
    assert.deepEqual(mapDocument(snapshot(JSON.parse(JSON.stringify(tree)))),tree)
  }
})

test('节点关联随图迁移，忽略归档端点，拒绝悬空、自指和重复关系', () => {
  const file = mapDocument(initialBoards().find(b=>b.id==='v2'))
  assert.equal(file.relations.length,8)
  const copy = snapshot(file)
  assert.notEqual(copy.id,'v2')
  const {index} = readerMap(copy)
  for (const {from,to,why} of file.relations) {
    assert.ok(index.get(from).links.some(l=>l.id===to && l.why===why))
    assert.ok(index.get(to).links.some(l=>l.id===from && l.why===why))
  }
  const {from,to,why} = file.relations[0]
  const absent = {...copy,items:copy.items.filter(n=>n.id!==to && n.parent!==to)}
  assert.ok(mapDocument(absent).relations.every(r=>r.to!==to))
  assert.ok(!readerMap(absent).index.get(from).links?.some(l=>l.id===to))
  for (const r of [{from,to:'missing',why},{from,to:from,why},{from:to,to:from,why}])
    assert.throws(()=>snapshot({...file,relations:[...file.relations,r]}),/关联/)
  file.root.children[0].id = file.root.id
  assert.throws(()=>snapshot(file),/编号/)
})

test('所有节点与项目改名编号后，动态、按级与预确认布局完全一致', () => {
  const measure = (s,font)=>s.length*font
  for (const board of initialBoards().map(contentView)) {
    const remap = new Map(board.items.map((n,i)=>[n.id,'item-'+i]))
    const copy = {...board,id:'independent',items:board.items.map(n=>({...n,id:remap.get(n.id),parent:remap.get(n.parent)})),
      relations:board.relations?.map(r=>({...r,from:remap.get(r.from),to:remap.get(r.to)}))}
    const layout = b=>{
      const {root,index} = readerMap(b)
      const focus = [...index.values()].sort((a,b)=>b.depth-a.depth)[0]
      const o = {focus,width:1150,height:640,measure,spacing:8,expanded:new Set(),folded:new Set()}
      return [focusLayout(o),levelLayout(o,root,4),...pairedLayout(o,index,index,focus.id).sides]
        .map(boxes=>boxes.map(({x,y,w,h,lines,from})=>[x,y,w,h,lines,from?.x,from?.y]))
    }
    assert.deepEqual(layout(board),layout(copy))
  }
})
