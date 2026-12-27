import { execFileSync } from 'node:child_process'
import { sample } from '../helpers.ts'
export function git(cwd: string, ...args: string[]) {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=DepFox',
      '-c',
      'user.email=test@depfox.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  ).trim()
}
export function commit(root: string) {
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'fixture')
  return git(root, 'rev-parse', 'HEAD')
}
export function branch() {
  const root = sample('workspace-ui')
  git(root, 'init', '-q', '-b', 'main')
  const base = commit(root)
  git(root, 'switch', '-qc', 'button')
  return { root, base }
}
