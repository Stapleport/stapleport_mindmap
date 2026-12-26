import { parseTheme, presets, type Theme } from './palette.ts'

export type Choice = Theme['base'] | 'classic' | 'custom'
export type Settings = { choice?: Choice, custom?: Theme }

export function parsePreference(raw: string | null): Settings {
  if (raw === null) return {}
  try {
    const { choice, custom } = JSON.parse(raw)
    let mod: Theme | undefined
    if (custom) {
      try { mod = parseTheme(custom) } catch {}
    }
    if (choice === 'light' || choice === 'dark' || choice === 'classic' || (choice === 'custom' && mod))
      return mod ? { choice, custom:mod } : { choice }
  } catch {}
  return {}
}

export function resolveTheme(settings: Settings, dark: boolean) {
  const choice = settings.choice ?? (dark ? 'dark' : 'light')
  const theme = choice === 'classic' ? undefined : choice === 'custom' ? settings.custom : presets[choice]
  return { choice, theme }
}
