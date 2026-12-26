import './theme.css'
import { parseTheme, presets, type Theme } from './palette.ts'
import { button } from './ui.ts'

type Choice = Theme['base'] | 'classic' | 'custom'
type Settings = { choice: Choice, custom?: Theme }
const storageKey = 'mindmap.v2.theme.1'

function readSettings(): Settings {
  try {
    const { choice, custom } = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    const mod = custom ? parseTheme(custom) : undefined
    if (choice === 'light' || choice === 'dark' || choice === 'classic' || (choice === 'custom' && mod))
      return { choice, custom:mod }
  } catch {}
  return { choice:'light' }
}

function apply(theme?: Theme) {
  const root = document.documentElement
  if (!theme) {
    delete root.dataset.theme
    delete root.dataset.grid
    return
  }
  for (const [key,value] of Object.entries(theme.colors)) root.style.setProperty('--theme-'+key,value)
  root.style.setProperty('--theme-radius',theme.radius+'px')
  root.dataset.grid = theme.grid
  root.dataset.theme = theme.base
}

function saveFile(theme: Theme) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(theme,null,2)], {type:'application/json'}))
  link.download = 'mindmap.theme.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}

export function mountTheme(host: Element) {
  let settings = readSettings()
  const picker = document.createElement('dialog')
  picker.id = 'themePicker'
  picker.setAttribute('aria-labelledby','themeHeading')
  const trigger = button('主题',()=>picker.showModal())
  trigger.id = 'themeButton'
  trigger.setAttribute('aria-haspopup','dialog')
  trigger.setAttribute('aria-label','切换主题')
  const header = document.createElement('div')
  header.className = 'theme-heading'
  const title = document.createElement('strong')
  title.id = 'themeHeading'
  title.textContent = '外观主题'
  header.append(title,button('关闭',()=>picker.close()))
  const list = document.createElement('div')
  list.className = 'themes'
  const status = document.createElement('div')
  status.className = 'theme-status'
  status.setAttribute('role','status')
  const file = document.createElement('input')
  file.type = 'file'
  file.hidden = true
  file.accept = '.json,application/json'
  const actions = document.createElement('div')
  actions.className = 'theme-actions'
  const info = document.createElement('div')
  info.className = 'theme-info'
  const download = button('',()=>saveFile(current() ?? presets.dark))
  actions.append(button('导入主题',()=>file.click()),download)
  picker.append(header,list,info,actions,status,file)
  document.body.append(picker)
  host.append(trigger)

  function current() {
    const { choice } = settings
    return choice === 'classic' ? undefined : choice === 'custom' ? settings.custom : presets[choice]
  }
  function choose(choice: Choice, custom = settings.custom) {
    settings = {choice,custom}
    render()
    try {
      localStorage.setItem(storageKey,JSON.stringify(settings))
      status.textContent = '已应用「'+(current()?.name ?? '经典')+'」'
    } catch {
      status.textContent = '本机存储不可用，主题只在当前页面生效。'
    }
  }
  function render() {
    const active = current()
    apply(active)
    trigger.title = '切换主题 · '+(active?.name ?? '经典')
    download.textContent = active ? '导出当前主题' : '导出深色模板'
    info.textContent = '主题 MOD 只保存在此浏览器。可编辑导出的 JSON 后导入，'+
      (settings.custom ? '再次导入会替换已保存的自定义主题。' : '文件上限为 16 KB。')
    const focus = list.contains(document.activeElement)
    list.replaceChildren()
    function tile(key: Choice, label: string, colors: Pick<Theme['colors'],'canvas'|'panel'|'accent'|'related'>) {
      const option = button(label,()=>choose(key))
      option.setAttribute('aria-pressed',String(settings.choice === key))
      const sample = document.createElement('span')
      sample.className = 'theme-sample'
      sample.setAttribute('aria-hidden','true')
      for (const [token,value] of Object.entries(colors)) sample.style.setProperty('--sample-'+token,value)
      option.prepend(sample)
      list.append(option)
      if (focus && key === settings.choice) option.focus()
    }
    tile('light',presets.light.name,presets.light.colors)
    tile('dark',presets.dark.name,presets.dark.colors)
    tile('classic','经典',{canvas:'#0b1019',panel:'#121924',accent:'#61e7c9',related:'#c1afff'})
    if (settings.custom) tile('custom','自定义 · '+settings.custom.name,settings.custom.colors)
  }
  file.onchange = async () => {
    const input = file.files?.[0]
    file.value = ''
    if (!input) return
    try {
      if (input.size > 16*1024) throw Error('主题文件不能超过 16 KB。')
      const theme = parseTheme(JSON.parse(await input.text()))
      choose('custom',theme)
      list.lastElementChild?.scrollIntoView({block:'nearest'})
    } catch (error) {
      status.textContent = error instanceof SyntaxError ? '无法解析主题，请检查 JSON 格式。' :
        error instanceof Error ? error.message : '无法读取主题文件。'
    }
  }
  picker.onclose = () => { status.textContent = '' }
  window.addEventListener('storage',event=>{
    if (event.key === storageKey || event.key === null) {
      settings = readSettings()
      render()
      status.textContent = '主题已同步'
    }
  })
  render()
}
