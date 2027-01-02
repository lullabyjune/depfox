import { readFileSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

const repo = 'lullabyjune/depfox'

function publishedTarget(target, image) {
  // In-page jumps belong to this README. External destinations are already portable.
  if (/^(?:#|https?:\/\/|mailto:)/i.test(target)) return target
  const [path] = target.split(/[?#]/)
  const local = relative(process.cwd(), resolve(path))
  if (!local || local === '..' || local.startsWith('..' + sep) || isAbsolute(local))
    throw new Error('README link outside the repository: ' + target)
  const info = statSync(local)
  if (image) {
    if (!info.isFile()) throw new Error('Expected README image: ' + target)
    return 'https://raw.githubusercontent.com/' + repo + '/main/' + target
  }
  const kind = info.isDirectory() ? 'tree' : 'blob'
  return 'https://github.com/' + repo + '/' + kind + '/main/' + target
}

// Only the link forms used by our README: inline links, images and HTML navigation.
function rewriteLinks(prose) {
  const markdown = /(!?\[[^\]\n]*\]\()([^\s)]+)\)/g
  const html = /\b(href|src)=(["'])([^"']+)\2/g
  return prose
    .replace(markdown, (_, label, url) => label + publishedTarget(url, label.startsWith('!')) + ')')
    .replace(
      html,
      (_, attr, quote, url) => attr + '=' + quote + publishedTarget(url, attr === 'src') + quote,
    )
}

export function packageReadme() {
  // Keep fenced blocks and inline code byte-for-byte, including JSX attributes.
  const code = /(^```[^\n]*\n[\s\S]*?^```[ \t]*\r?$|`[^`\n]*`)/gm
  return readFileSync('README.md', 'utf8')
    .split(code)
    .map((part, i) => (i % 2 ? part : rewriteLinks(part)))
    .join('')
}
