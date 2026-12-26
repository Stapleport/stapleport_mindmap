import type { Guide, Part } from './reading.ts'

export function agentGuide(nodes: {id:string,label:string}[], checks: Part[]): Guide {
  function check(expected:string) {
    const part = checks.find(p => p.expected === expected)
    if (!part) throw Error('缺少示例检查项 ' + expected)
    return part
  }
  function topic(id:string,title:string): Part {
    const n = nodes.find(node => node.id === id)
    if (!n) throw Error('找不到示例节点 ' + id)
    return { title, answer:n.label, claim:n.label, status:'摘读', refs:[{node:id, from:'原图', quote:n.label}] }
  }
  const counter = [
    check('确认柜台位置'),
    topic('0/1/1/1','到柜台后怎么取书？'),
    topic('0/1/1/2','离开柜台前要做什么？')
  ]
  const locker = [
    check('确认自助柜位置'),
    topic('0/1/2/1','如何打开柜门？'),
    topic('0/1/2/2','取完书还要做什么？'),
    check('说明柜门异常处理')
  ]
  return {
    title:'星湾书展领书指南',
    lead:'这是一个虚构的书展示例。选好领取方式后，可以逐项对照地点、步骤和注意事项。',
    summary:'柜台在东厅，自助柜在西厅。两种方式都要准备好取书码。',
    sections:[
      { title:'核对预约', answer:'确认日期、领取方式和取书码。', parts:[
        check('核对预约日期'),topic('0/1/0/0','先看预约单的哪些信息？'),topic('0/1/0/1','出发前需要准备什么？')
      ] },
      { title:'柜台领取', answer:'前往东厅，由工作人员递交图书。', parts:counter },
      { title:'自助柜领取', answer:'前往西厅，输入取书码开柜。', parts:locker }
    ],
    pairs:counter.map((part,i) => [part,locker[i]!])
  }
}
