import { mountTheme } from '../shared/ui/theme.ts'

const nav = document.querySelector('nav')!
const sections = Array.from(document.querySelectorAll('main h2'))
const entries = sections.map(section => {
  const link = document.createElement('a')
  link.href = '#' + section.id
  link.textContent = section.textContent
  nav.append(link)
  return link
})

function markSection() {
  const bottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 2
  const current = bottom ? sections.length - 1 : sections.findLastIndex(section => section.getBoundingClientRect().top <= 118)
  entries.forEach((entry, i) => {
    if (i === current) entry.setAttribute('aria-current', 'location')
    else entry.removeAttribute('aria-current')
  })
}

document.querySelector('header button')!.addEventListener('click', () => window.print())
mountTheme(document.querySelector('header > div')!)
window.addEventListener('scroll', markSection, { passive: true })
window.addEventListener('resize', markSection)
markSection()
