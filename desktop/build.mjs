import { packager } from '@electron/packager'
import { listPackage } from '@electron/asar'
import { ZipArchive } from 'archiver'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, writeFile, copyFile, mkdtemp, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import assert from 'node:assert/strict'
import meta from './package.json' with {type:'json'}

const root = import.meta.dirname
const cache = join(root, '.cache')
const output = join(root, 'release')
const platforms = ['win32-x64','darwin-arm64','darwin-x64']
const requested = process.argv.slice(2)
const targets = requested.length ? requested : platforms
if (!targets.every(name => platforms.includes(name))) throw Error('可选目标 '+platforms.join('、'))
await mkdir(cache, {recursive:true})
await mkdir(output, {recursive:true})
const build = await mkdtemp(join(cache, 'build-'))
const dir = join(build, 'app')
await mkdir(join(dir, 'desktop'), {recursive:true})
await mkdir(join(dir, 'server'))
await mkdir(join(dir,'dist-host','assets'), {recursive:true})
const assets = await readdir(join(root,'..','dist-host','assets'))
for (const name of assets) assert.match(name,/^(?:desk-[\w-]+\.(?:css|js)|logo-[\w-]+\.png|[a-f0-9]{16}-(?:workspace\.mjs|SKILL\.md|install\.py))$/)
const files = ['main.mjs','ssh.mjs','preload.cjs','connection.mjs','launcher.html','launcher.css','launcher.js','logo.png']
  .map(name => 'desktop/'+name).concat('server/tunnel.mjs','dist-host/desk.html',assets.map(name=>'dist-host/assets/'+name))
for (const path of files) await copyFile(join(root, '..', path), join(dir, path))
const {name,productName,version,license} = meta
const electronVersion = meta.devDependencies.electron
await writeFile(join(dir, 'package.json'), JSON.stringify({name, productName, version, license, main:'desktop/main.mjs', type:'module'}))
const checksums = JSON.parse(await readFile(join(root,'node_modules/electron/checksums.json'),'utf8'))

async function sha(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

async function bundle(target) {
  const [platform,arch] = target.split('-')
  const binary = 'electron-v'+electronVersion+'-'+target+'.zip'
  const cached = join(cache,binary)
  const electronZipDir = existsSync(cached) ? cache : undefined
  if (electronZipDir) assert.equal(await sha(cached), checksums[binary])
  const [path] = await packager({dir, name:productName, platform, arch, electronVersion, electronZipDir, icon:join(root,'logo'),
    tmpdir:join(build,target), out:join(build,'packed'), asar:true, prune:false, appBundleId:'com.stapleport.mindmap.v2'})
  const mac = platform === 'darwin'
  await copyFile(join(root,'..','LICENSE'),join(path,'LICENSE-Stapleport-Mindmap.txt'))
  const app = join(path,productName+'.app')
  const resources = mac ? join(app,'Contents/Resources') : join(path,'resources')
  const contents = listPackage(join(resources,'app.asar')).map(entry => entry.slice(1).replaceAll('\\','/'))
  assert.deepEqual(contents.sort(), [...files,'desktop','server','dist-host','dist-host/assets','package.json'].sort())
  if (mac) {
    if (process.platform === 'darwin') {
      execFileSync('/usr/bin/codesign', ['--force','--deep','--sign','-','--timestamp=none',app], {stdio:'inherit'})
    } else {
      execFileSync(process.env.RCODESIGN || 'rcodesign', ['sign','--timestamp-url','none',app])
    }
  }
  const title = productName.replaceAll(' ','-')+'-'+version+'-'+target
  const zip = join(output,title+'.zip')
  const archive = new ZipArchive({zlib:{level:6}})
  const done = pipeline(archive,createWriteStream(zip))
  archive.directory(path, mac ? false : title)
  await archive.finalize()
  await done
  const hash = await sha(zip)
  await writeFile(zip+'.sha256',hash+'  '+title+'.zip\n')
  console.log(hash,zip)
}
await Promise.all(targets.map(bundle))
