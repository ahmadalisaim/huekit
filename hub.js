import './hub-theme.js'
import './hero-tour.css'
import './hero-tour.js'
import '@fontsource-variable/manrope'
import { tools } from './tools/catalog.js'

const search = document.querySelector('#tool-search')
const categories = document.querySelector('#tool-categories')
const grid = document.querySelector('#tool-grid')
const empty = document.querySelector('#tool-empty')
const status = document.querySelector('#tool-status')
let selected = 'All'
const options = ['All', ...new Set(tools.map(tool => tool.category))]
for (const name of options) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = name
  button.addEventListener('click', () => {
    selected = name
    render()
  })
  categories.append(button)
}
const el = (tag, cls, label) => {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (label) node.textContent = label
  return node
}
function render() {
  const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const matches = tools.filter(tool => (selected === 'All' || selected === tool.category) &&
    terms.every(term => [tool.title, tool.summary, tool.category, ...tool.keywords].join(' ').toLowerCase().includes(term)))
  for (const button of categories.children) button.setAttribute('aria-pressed', String(button.textContent === selected))
  grid.replaceChildren()
  for (const item of matches) {
    const link = el('a', 'card')
    link.href = item.path
    const icon = el('span', 'card-icon', item.icon)
    const label = el('div')
    label.append(el('h3', '', item.title), el('p', '', item.summary), el('span', 'card-tag', item.category))
    const arrow = el('span', 'card-arrow', '↗')
    arrow.setAttribute('aria-hidden', 'true')
    icon.setAttribute('aria-hidden', 'true')
    link.append(icon, label, arrow)
    grid.append(link)
  }
  empty.hidden = matches.length > 0
  status.textContent = matches.length === 1 ? '1 matching tool' : matches.length + ' matching tools'
}
search.addEventListener('input', render)
document.querySelector('#reset-filters').addEventListener('click', () => {
  selected = 'All'
  search.value = ''
  render()
  search.focus()
})
render()
