import { _electron } from 'playwright-core'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createWorkbench } from '../server/web.mjs'
import { writeWorkspace } from '../workspace.mjs'
import { pack, workspaceBoards } from '../src/core/board/workspace.ts'

const cache = join(import.meta.dirname,'.cache')
await mkdir(cache, {recursive:true})
const dir = await mkdtemp(join(cache,'smoke-'))
const workspace = join(dir,'project')
const boards = workspaceBoards()
writeWorkspace(pack(boards,boards[0]),workspace)
const token = randomBytes(32).toString('base64url')
const server = createWorkbench(workspace,token).listen(0,'127.0.0.1')
await once(server,'listening')
let app
try {
  app = await _electron.launch({args:[process.env.MINDMAP_DESKTOP_APP || import.meta.dirname,'--allow-local','--user-data-dir='+join(dir,'profile')],
    chromiumSandbox:process.getuid?.() !== 0, timeout:12000})
  const launcher = await app.firstWindow()
  launcher.setDefaultTimeout(6500)
  const errors = []
  const watch = page => page.on('pageerror', e => errors.push(e.name))
  watch(launcher)
  const checkBrand = async page => {
    assert.match(await page.title(), /Stapleport Mindmap/)
    const logo = page.locator('header img')
    await logo.evaluate(image => image.decode())
    assert.ok(await logo.evaluate(image => image.naturalWidth >= image.width))
    assert.equal(await page.locator('header strong').first().textContent(), 'Stapleport Mindmap')
  }
  await checkBrand(launcher)
  await launcher.screenshot({path:join(cache,'home.png')})
  await launcher.getByText('远程 SSH').click()
  await launcher.locator('[name=install]').fill('/opt/mindmap')
  await launcher.locator('[name=directory]').fill('/home/dev/project')
  await launcher.locator('[name=host]').fill('-invalid')
  await launcher.locator('[type=submit]').click()
  await launcher.getByRole('status').filter({hasText:'主机别名'}).waitFor()
  await launcher.getByText('本机服务').click()
  await launcher.locator('[name=port]').fill(String(server.address().port))
  await launcher.screenshot({path:join(cache,'launcher.png')})
  for (const first of [true,false]) {
    const opened = app.waitForEvent('window',{timeout:8000})
    await launcher.locator('[type=submit]').click()
    const desk = await opened
    watch(desk)
    desk.setDefaultTimeout(8000)
    const input = desk.getByLabel('工程连接码')
    await input.waitFor()
    assert.ok(await desk.evaluate(() => !window.require && !window.process && !window.launcher && !sessionStorage.length))
    assert.equal(await desk.evaluate(() => window.open('https://example.invalid') === null),true)
    assert.equal(await desk.evaluate(() => fetch('http://127.0.0.1:1/').then(()=>false,()=>true)),true)
    if (first) {
      await input.fill(token)
      await input.press('Enter')
      await input.waitFor({state:'hidden'})
      await desk.locator('#saved').filter({hasText:'版'}).waitFor()
      await desk.evaluate(() => location.assign('./desk.html?board=v2'))
      await desk.waitForURL('**/desk.html?board=v2')
      await desk.locator('#saved').filter({hasText:'版'}).waitFor()
      await checkBrand(desk)
      await desk.screenshot({path:join(cache,'desk.png')})
      assert.equal(await desk.evaluate(() => location.href.includes(sessionStorage.getItem('mindmap.connection'))),false)
    }
    await desk.close()
    await launcher.locator('[type=submit]:enabled').waitFor()
  }
  assert.deepEqual(errors,[])
  console.log('Electron 启动、别名校验、连接码、主机工作台、窗口与会话隔离通过')
} finally {
  await app?.close()
  server.closeAllConnections()
  server.close()
}
