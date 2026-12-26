import { rules } from '../../core/project/rules.ts'
import { assemble, type Topic } from './tree.ts'

export const start = '3.C'
export const boundary = start + '.4'
export const scenarios = [
  ['版本一致', '允许保存，生成新版本', '3.C.1.2'],
  ['双窗冲突', '旧稿不能覆盖新版，保留两稿', '3.C.4.1'],
  ['权限收回', '停止写入，保留本地草稿', '3.C.4.2'],
  ['网络中断', '仅暂存本地，恢复后重查版本', '3.C.4.3'],
  ['原稿已删', '另存副本，不恢复原稿', '3.C.4.4'],
  ['版本未知', '待核对，先取得当前版本', '3.C.2.3']
] as const

const modules = [
  ['工作空间', '新建空间 成员邀请 访问权限 角色分配 团队分组 偏好设置 资源配额 空间迁移 安全审计 归档空间'],
  ['内容组织', '节点命名 目录层次 移动分支 关联引用 标签管理 全文搜索 收藏路径 批量整理 模板复用 归档内容'],
  ['协作编辑', '创建草稿 编辑内容 保存草稿 版本对比 合并修改 冲突处理 撤销操作 恢复历史 提交审阅 采纳结果'],
  ['版本管理', '版本编号 快照生成 版本校验 保存记录 差异计算 历史查询 版本回滚 分支合并 变更摘要 清理策略'],
  ['审阅发布', '审阅范围 评审分配 评论批注 变更确认 驳回提案 审批流程 发布预览 发布权限 通知订阅 撤回发布']
] as const

const topics = '核心规则 执行条件 处理流程 例外与案例 数据校验 权限范围 状态变化 操作记录 关联影响 验收标准'.split(' ')
const checks = [
  '确定操作对象 检查生效范围 识别当前操作者 锁定目标版本 保留原有归属 检测重复操作 确认影响范围 返回操作结果 记录变更原因 提供返回路径',
  '身份已验证 当前空间可访问 目标对象存在 已取得最新版本 操作权限有效 前序任务已结束 必要字段完整 依赖资源就绪 网络状态正常 用户已确认范围',
  '读取现状 选择目标 比较差异 检查前提 预览影响 生成请求 提交处理 查询进度 核验结果 返回工作区',
  '权限已过期 多人同时操作 目标已移除 连接中断 首次使用 重复请求 空白内容 跨空间操作 离线后重试 只读访问',
  '唯一标识 所属空间 内容格式 长度限制 保留字段 版本编号 重复记录 引用完整性 时间顺序 校验失败提示',
  '空间所有者 空间管理员 内容作者 共同编辑者 指定审阅人 访客只读 临时授权 移交权限 撤回授权 继承上级权限',
  '尚未开始 正在准备 等待确认 正在处理 暂时中止 处理成功 部分完成 处理失败 已取消 已撤销',
  '操作者标识 目标路径 变更前内容 变更后内容 请求时间 完成时间 版本号 处理结果 失败原因 关联请求',
  '上级目录 下级内容 相邻分支 关联引用 搜索索引 权限继承 历史快照 审阅任务 通知范围 缓存刷新',
  '正常提交 重复操作 并发处理 撤销恢复 错误提示 键盘导航 窄屏呈现 权限变更 重新打开 历史追溯'
]

const save = [
  undefined,
  '编辑权限有效 基准版本可读取 当前版本已知 原稿仍然存在 网络连接正常 目标空间一致 草稿有实际改动 内容格式有效 请求标识唯一 上次提交已结束',
  '读取起草时的版本 取得最新版本号 比较两个版本号 相同则尝试提交 不同则查看差异 写入时再次核对 检查写入结果 核对保存时间 刷新基准版本 返回草稿',
  '另一窗口已先保存 编辑权限被收回 提交时网络中断 原稿已被删除 同一人打开两个窗口 两人分别改写标题 离线后重新连接 发起重复请求 只改动了空格 合并后再次保存',
  '检查草稿标识 校验版本格式 比较内容摘要 检查标题长度 过滤空白变更 验证节点归属 检查引用目标 验证请求来源 验证保存顺序 核对返回版本'
]

const evidence: Record<string, string[]> = {
  '4.C': [
    '保存前核对版本 版本号必须一致 写入时原子校验 版本过旧拒绝写入 缺失版本暂停提交 不得复用旧版本号 按文档隔离版本 旧稿保留独立副本 成功后返回新版本 保存后回读验证',
    '目标文档存在 已取得基准版本 当前版本可读取 版本归属一致 文档未被删除 调用者仍有权限 草稿来源明确 版本格式有效 写入目标唯一 未撤销提交'
  ],
  '3.D': [
    '保留两份内容 标记共同起点 并排显示两稿 标注新增段落 标注删除段落 对照同一处修改 区分作者与时间 冲突交给人决定 不自动覆盖正文 确认后再次校验'
  ]
}

export function sample(small = false) {
  const index = new Map<string, Topic>()
  function add(id: string, name: string, parent?: Topic) {
    const node: Topic = { id, name, parent, children: [], depth: parent ? parent.depth + 1 : 0, order: parent?.children.length ?? 0 }
    parent?.children.push(node)
    index.set(id, node)
    return node
  }
  const root = add('0', '文档工程')
  modules.forEach(([name, features], i) => {
    if (small && ![2, 3].includes(i)) return
    const group = add(String(i + 1), name, root)
    features.split(' ').forEach((feature, j) => {
      const code = String.fromCharCode(65 + j)
      const id = group.id + '.' + code
      if (small && ![start, '4.C', '3.D'].includes(id)) return
      const item = add(id, code+' · '+feature, group)
      topics.forEach((topic, k) => {
        if (small && (id !== start || k > 3)) return
        const rule = add(id + '.' + (k + 1), id === start && k === 2 ? '版本核对' : topic, item)
        const phrases = (id === start ? save[k] : evidence[id]?.[k]) ?? checks[k]!
        const items = id === start && k === 0 ? rules : phrases.split(' ').map(label => ({ label, id: undefined }))
        items.forEach(({ label, id: ruleId }, l) => {
          if (small && l >= (k === 3 ? 4 : 3)) return
          const leaf = add(rule.id + '.' + (l + 1), label, rule)
          if (ruleId) leaf.ruleId = ruleId
        })
      })
    })
  })
  for (const node of index.values()) {
    if (node.id === '4.C' || node.id === '3.D') node.links = [{id:start,why:'查看保存草稿的处理流程'}]
    if (node.id.startsWith(start)) node.links = node.id.startsWith(boundary)
      ? [{id:'3.D',why:'版本冲突时保留两稿并核对差异'}]
      : [{id:'4.C',why:'保存草稿前核对版本'}]
  }
  return assemble(root, index)
}
