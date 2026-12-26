const light = {
  canvas: '#f4f6fb', panel: '#ffffff', text: '#172744', muted: '#51647f',
  accent: '#414ab7', link: '#1c6097', related: '#713ca3', warning: '#915000'
}
const dark = {
  canvas: '#151929', panel: '#1d2338', text: '#f4f6ff', muted: '#b2bed8',
  accent: '#aab6ff', link: '#88cdfc', related: '#d4b1ff', warning: '#ffcb84'
}
export type Theme = {
  version: 1
  name: string
  base: 'light' | 'dark'
  colors: typeof light
  radius: number
  grid: 'dots' | 'lines' | 'none'
}
export const presets: Record<Theme['base'],Theme> = {
  light: { version: 1, name: '雾白', base: 'light', colors: light, radius: 8, grid: 'dots' },
  dark: { version: 1, name: '暮蓝', base: 'dark', colors: dark, radius: 8, grid: 'dots' }
}

function isObject(value: unknown): value is Record<string,unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function luminance(hex: string) {
  const channel = (start: number) => {
    const c = parseInt(hex.slice(start,start+2),16) / 255
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4
  }
  return .2126 * channel(1) + .7152 * channel(3) + .0722 * channel(5)
}

export function parseTheme(value: unknown): Theme {
  if (!isObject(value) || value.version !== 1) throw Error('请选择 version 为 1 的主题 JSON。')
  const { base, name } = value
  if (base !== 'light' && base !== 'dark') throw Error('base 必须是 light 或 dark。')
  const fallback = presets[base]
  if (Object.keys(value).some(key => !Object.hasOwn(fallback,key))) throw Error('主题包含不支持的字段。')
  if (typeof name !== 'string' || !name.trim() || name.length > 32 || /[\p{Cc}\p{Cf}]/u.test(name))
    throw Error('name 需为 1 到 32 个字符，不能含控制符。')
  const { grid = fallback.grid, radius = fallback.radius, colors = {} } = value
  if (grid !== 'dots' && grid !== 'lines' && grid !== 'none') throw Error('grid 只支持 dots、lines 或 none。')
  if (typeof radius !== 'number' || !Number.isInteger(radius) || radius < 0 || radius > 16)
    throw Error('radius 必须是 0 到 16 的整数。')
  if (!isObject(colors)) throw Error('colors 必须是配色对象。')
  const palette = {...fallback.colors}
  for (const [key,color] of Object.entries(colors)) {
    if (!Object.hasOwn(palette,key)) throw Error('colors 中有不支持的颜色名称。')
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw Error(key+' 需使用 #RRGGBB 格式。')
    palette[key as keyof typeof palette] = color
  }
  for (const bg of ['canvas','panel'] as const) {
    const surface = luminance(palette[bg])
    if (base === 'dark' ? surface > .08 : surface < .72) throw Error(bg+' 的亮度与 base 不符。')
    for (const [key,color] of Object.entries(palette)) {
      if (key === 'canvas' || key === 'panel') continue
      const ink = luminance(color)
      if ((Math.max(ink,surface)+.05) / (Math.min(ink,surface)+.05) < 4.5)
        throw Error(key+' 与 '+bg+' 的对比度需达到 4.5∶1。')
    }
  }
  return { version: 1, name: name.trim(), base, colors: palette, radius, grid }
}
