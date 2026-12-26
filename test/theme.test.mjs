import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTheme, presets } from '../src/shared/ui/palette.ts'

test('主题可导出再导入，部分颜色从所选底色继承', () => {
  for (const theme of Object.values(presets)) assert.deepEqual(parseTheme(JSON.parse(JSON.stringify(theme))),theme)
  const mod = parseTheme({version:1, name:' 墨竹 ', base:'light', colors:{accent:'#00614d'}, grid:'lines', radius:0})
  assert.equal(mod.name,'墨竹')
  assert.equal(mod.grid,'lines')
  assert.equal(mod.radius,0)
  assert.equal(mod.colors.muted,presets.light.colors.muted)
  assert.equal(mod.colors.accent,'#00614d')
  assert.notEqual(presets.light.colors.accent,mod.colors.accent)
  assert.deepEqual(parseTheme(mod),mod)
})

test('格式、色彩对比和可修改字段校验', () => {
  const base = {version:1, name:'试用', base:'light'}
  for (const patch of [
    {version:2}, {name:' '}, {name:'a'.repeat(33)}, {name:'a\u202eb'}, {base:'constructor'},
    {colors:null}, {colors:[]}, {colors:{accent:'url(https://example.org)'}}, {colors:{text:'#fff'}},
    {colors:{text:'#ffffff'}}, {colors:{canvas:'#010203'}}, {colors:{panel:'#000000'}},
    {colors:{accent:'#234567;'}}, {colors:{constructor:'#234567'}}, {colors:{unknown:'#234567'}},
    JSON.parse('{"__proto__":{}}'), {script:'x'}, {grid:'url(x)'}, {radius:17}, {radius:1.5}, {radius:'9px'}
  ]) assert.throws(()=>parseTheme({...base,...patch}))
})
