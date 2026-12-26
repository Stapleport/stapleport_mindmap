export function el<T extends HTMLElement = HTMLElement>(selector: string) {
  return document.querySelector<T>(selector)!
}
const icons: Record<string, string> = {
  map:'M8 12h2q2 0 2-2V7q0-2 2-2h2m-6 7q2 0 2 2v3q0 2 2 2h2M2 9h6v6H2zM16 2h6v6h-6zM16 16h6v6h-6z',
  stack:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  down:'m6 9 6 6 6-6', search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',
  aim:'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 2v4m0 12v4M2 12h4m12 0h4m-8 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  tree:'M9 3h6v5H9zm3 5v4m-7 4v-4h14v4M2 16h6v5H2zm14 0h6v5h-6z',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 3q-1 .4-1 2m0 3h.01',
  back:'M20 12H4m7-7-7 7 7 7', forward:'M4 12h16m-7-7 7 7-7 7',
  pin:'m14 3 7 7m-6-6-6 5-4 .5L14.5 19l.5-4 5-6M4 20l6-6',
  jump:'M6 18 18 6M7 6h11v11',
  bubble:'M21 12a9 9 0 0 1-12 8.5L3 22l1-5A9 9 0 1 1 21 12M8 10h8m-8 4h5',
  check:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6',
  warn:'M12 3 2 21h20L12 3zm0 6v5m0 3h.01',
  density:'M4 5h16M4 10h16M4 15h16M4 20h16',pause:'M8 5v14M16 5v14', play:'M6 4v16l13-8z',
  minus:'M5 12h14',plus:'M5 12h14M12 5v14',full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  folder:'M2 6q0-2 2-2h5l2 3h9q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
  dot:'M5 12h.1m7 0h.1m7 0h.1'
}
export function icon(name: string) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + icons[name] + '"/></svg>'
}
export function initIcons() {
  for (const i of document.querySelectorAll<HTMLElement>('i[data-icon]')) i.innerHTML = icon(i.dataset.icon!)
}

export function button(label: string, action: () => void) {
  const b = document.createElement('button')
  b.textContent = label
  b.onclick = action
  return b
}
