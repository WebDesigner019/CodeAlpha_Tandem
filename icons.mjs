// Generate a small SVG sprite for just the icons used by this application.
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
const { icons } = createRequire(import.meta.url)('lucide')
const names =
  'arrow-right plus x square-check-big circle-user-round users link log-out panel-left chevron-right search columns-3 list trash-2 check chevron-down menu user-plus arrow-up-right folder-kanban'.split(
    ' ',
  )
const symbols = names.map((name) => {
  const key = name.replace(/(^|-)([a-z])/g, (_, __, c) => c.toUpperCase()).replaceAll('-', '')
  const node = icons[key]
  if (!node) throw Error('Unknown icon ' + name)
  const paths = node[2]
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .map(([name, value]) => name + '="' + value + '"')
        .join(' ')
      return '<' + tag + ' ' + attributes + '/>'
    })
    .join('')
  return '<symbol id="' + name + '" viewBox="0 0 24 24">' + paths + '</symbol>'
})
const license = readFileSync('node_modules/lucide/LICENSE', 'utf8')
writeFileSync(
  'public/icons.svg',
  '<svg xmlns="http://www.w3.org/2000/svg">\n<!-- ' +
    license +
    ' -->\n' +
    symbols.join('\n') +
    '\n</svg>\n',
)
