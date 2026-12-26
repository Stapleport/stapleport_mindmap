import { el } from './ui.ts'
import { action, hint, part } from './controls.ts'

export const modal = el<HTMLDialogElement>('#modal')
const body = el('#content')
let timer = 0
export function open(title: string, ...parts: HTMLElement[]) {
  el('#dialogTitle').textContent = title
  body.replaceChildren(...parts)
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
export function notice(message: string) {
  const node = el('#notice')
  node.textContent = message
  node.hidden = false
  clearTimeout(timer)
  timer = window.setTimeout(() => node.hidden = true, 3100)
}
export function fail(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (!modal.open) return notice(message)
  body.querySelector('.error')?.remove()
  const warning = part('p', message, 'error')
  warning.setAttribute('role', 'alert')
  body.append(warning)
  warning.scrollIntoView({ block: 'nearest' })
}
export function copy(input: HTMLTextAreaElement) {
  return action('复制到剪贴板', async () => {
    try {
      await navigator.clipboard.writeText(input.value)
      input.select()
      const note = hint('已复制')
      input.after(note)
      setTimeout(() => note.remove(), 1800)
    } catch { input.select(); fail('请手动复制选中文字') }
  }, 'soft')
}
export function download(name: string, data: unknown) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([typeof data === 'string' ? data : JSON.stringify(data, null, 2)], { type: 'text/plain;charset=utf-8' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
