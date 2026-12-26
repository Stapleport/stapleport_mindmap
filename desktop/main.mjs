import { app, BrowserWindow, ipcMain, Menu, session, dialog, protocol } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { connect, ConnectionError, permitted, projectOrigin, projectRequest } from './connection.mjs'

protocol.registerSchemesAsPrivileged([{scheme:'mindmap',
  privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
const allowLocal = process.argv.includes('--allow-local')
const home = join(import.meta.dirname, 'launcher.html')
const icon = join(import.meta.dirname, 'logo.png')
const preferences = {nodeIntegration:false, sandbox:true, contextIsolation:true, webSecurity:true,
  webviewTag:false, devTools:!app.isPackaged, spellcheck:false, navigateOnDragDrop:false}
let launcher
let current

function restrict(contents, origin) {
  const stop = event => event.preventDefault()
  contents.setWindowOpenHandler(() => ({action:'deny'}))
  contents.on('will-attach-webview', stop)
  contents.on('will-redirect', stop)
  contents.on('will-frame-navigate', e => {
    if (!origin || !e.isMainFrame || !permitted(e.url, origin, 'GET', 'mainFrame')) stop(e)
  })
  contents.session.setPermissionRequestHandler((_, __, reply) => reply(false))
  contents.session.setPermissionCheckHandler(() => false)
  contents.session.on('will-download', (e, item) => {
    if (!origin || !item.getURL().startsWith('blob:'+origin+'/') || !/\.(json|md|txt)$/i.test(item.getFilename())) stop(e)
  })
}

function disconnect(attempt, error = '') {
  if (!attempt || current !== attempt) return
  current = undefined
  attempt.controller.abort()
  if (attempt.window && !attempt.window.isDestroyed()) attempt.window.destroy()
  if (attempt.partition) {
    attempt.partition.webRequest.onBeforeRequest(null)
    void attempt.partition.closeAllConnections()
    void attempt.partition.clearStorageData()
  }
  if (!launcher.isDestroyed()) {
    launcher.webContents.send('status', {error})
    launcher.show()
    launcher.focus()
  }
}

async function open(input) {
  if (current) return
  const attempt = {controller:new AbortController()}
  current = attempt
  const lost = message => disconnect(attempt, message)
  try {
    const {signal} = attempt.controller
    const {url, label, call} = await connect(input, signal, lost, allowLocal)
    signal.throwIfAborted()
    const origin = call ? projectOrigin : new URL(url).origin
    const partition = session.fromPartition('project-'+randomUUID(), {cache:false})
    attempt.partition = partition
    await partition.setProxy({mode:'direct'})
    signal.throwIfAborted()
    if (call) {
      partition.protocol.handle('mindmap',request => projectRequest(request,call))
      signal.addEventListener('abort',()=>partition.protocol.unhandle('mindmap'),{once:true})
    }
    partition.webRequest.onBeforeRequest((details, reply) => {
      reply({cancel:!permitted(details.url, origin, details.method, details.resourceType)})
    })
    const win = new BrowserWindow({
      icon, title:app.name+' · '+label+'   |   关闭窗口断开连接', width:1480, height:940,
      minWidth:720, minHeight:540, show:false, webPreferences:{...preferences, session:partition}
    })
    attempt.window = win
    restrict(win.webContents, origin)
    win.on('page-title-updated', e => e.preventDefault())
    win.on('closed', () => disconnect(attempt))
    win.webContents.on('render-process-gone', () => lost('工作台意外退出，请重新连接。'))
    win.webContents.on('will-prevent-unload', e => {
      const choice = dialog.showMessageBoxSync(win, {type:'warning', buttons:['继续编辑','断开连接'],
        message:'工作台仍有未保存内容，断开后会丢失。', cancelId:0, defaultId:0})
      if (choice === 1) e.preventDefault()
    })
    const timeout = setTimeout(() => lost('工作台打开超时，请检查工程主机。'), 25000)
    try { await win.loadURL(url) } finally { clearTimeout(timeout) }
    signal.throwIfAborted()
    launcher.hide()
    win.show()
    win.focus()
  } catch (e) {
    lost(e instanceof ConnectionError ? e.message : '无法打开工作台，请检查连接后重试。')
  }
}

function trusted(event) {
  return event.sender === launcher.webContents && event.senderFrame === launcher.webContents.mainFrame &&
    event.senderFrame.url === pathToFileURL(home).href
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{role:'appMenu'}] : []),
    {label:'工程', submenu:[
      {label:'刷新工作台', accelerator:'CmdOrCtrl+R', click:() => current?.window?.reload()},
      {label:'断开连接', accelerator:'CmdOrCtrl+Shift+D', click:() => current?.window?.close()},
      {role:'close',label:'关闭窗口'}
    ]},
    {role:'editMenu',label:'编辑'},
    {role:'windowMenu',label:'窗口'}
  ]))
  launcher = new BrowserWindow({icon, title:app.name, width:680, height:630, minWidth:500, minHeight:540,
    show:false, webPreferences:{...preferences, partition:'launcher', additionalArguments:allowLocal?['--allow-local']:[], preload:join(import.meta.dirname,'preload.cjs')}})
  restrict(launcher.webContents)
  launcher.on('closed', () => { disconnect(current); app.quit() })
  ipcMain.on('connect', (event, input) => { if (trusted(event)) void open(input) })
  ipcMain.on('cancel', event => { if (trusted(event)) disconnect(current) })
  await launcher.loadFile(home)
  launcher.show()
})
app.on('before-quit', () => { current?.controller.abort() })
