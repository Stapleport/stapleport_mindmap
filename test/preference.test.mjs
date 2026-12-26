import test from 'node:test'
import assert from 'node:assert/strict'
import { presets } from '../src/shared/ui/palette.ts'
import { parsePreference, resolveTheme } from '../src/shared/ui/preference.ts'

test('没有已保存的偏好时，系统切换深浅色后使用对应预设',()=>{
  const settings = parsePreference(null)
  assert.deepEqual(resolveTheme(settings,false),{choice:'light',theme:presets.light})
  assert.deepEqual(resolveTheme(settings,true),{choice:'dark',theme:presets.dark})
  assert.deepEqual(settings,{})
})

test('已选的雾白、暮蓝不受系统偏好变化影响',()=>{
  for (const choice of ['light','dark']) {
    const settings = parsePreference(JSON.stringify({choice}))
    for (const dark of [true,false]) assert.deepEqual(resolveTheme(settings,dark),{choice,theme:presets[choice]})
  }
})

test('经典主题保留原始样式',()=>{
  const settings = parsePreference('{"choice":"classic"}')
  for (const dark of [true,false]) assert.deepEqual(resolveTheme(settings,dark),{choice:'classic',theme:undefined})
})

test('自定义主题跨页面保留，切换内置配色后可再次选用',()=>{
  const custom = {...presets.dark,name:'夜色',grid:'lines',radius:4}
  const saved = parsePreference(JSON.stringify({choice:'light',custom}))
  assert.deepEqual(saved.custom,custom)
  assert.equal(resolveTheme(saved,true).theme,presets.light)
  const restored = parsePreference(JSON.stringify({...saved,choice:'custom'}))
  assert.deepEqual(resolveTheme(restored,false),{choice:'custom',theme:custom})
})

test('错误设置回退到系统，损坏的自定义颜色不会覆盖已选的内置主题',()=>{
  const custom = {...presets.dark,colors:{canvas:'invalid'}}
  for (const raw of ['{','null','{}','{"choice":"other"}','{"choice":"custom"}',JSON.stringify({choice:'custom',custom})]) {
    const settings = parsePreference(raw)
    assert.equal(resolveTheme(settings,true).theme,presets.dark)
    assert.equal(resolveTheme(settings,false).theme,presets.light)
  }
  assert.deepEqual(parsePreference(JSON.stringify({choice:'dark',custom})),{choice:'dark'})
})
