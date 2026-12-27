import { execFileSync } from 'node:child_process'
import { cpSync, readFileSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { unpack } from '../corpus/assets.ts'

export const cli = resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js')
export const fixture = resolve('samples/react-enterprise')
export const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
export const reportRoot = resolve(
  '.depfox/verification',
  process.env.DEPFOX_CLI ? 'installed' : 'workspace',
)
export function daily(root) {
  unpack('workflows', root, join(fixture, 'workflow-v1'))
  cpSync(join(fixture, 'system'), root, { recursive: true, force: false, errorOnExist: true })
}
export function git(dir, ...args) {
  return execFileSync(
    'git',
    [
      '-c',
      'core.autocrlf=false',
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: dir, encoding: 'utf8' },
  ).trim()
}
export function commit(dir, label) {
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', label)
  return git(dir, 'rev-parse', 'HEAD')
}

export function invoke(cwd, ...args) {
  const allow = []
  if (args[0] === 'impact') {
    const files = [
      cli,
      join(dirname(cli), 'consumers/impact.js'),
      ...args.filter((_, i) => ['--snapshot', '--changes'].includes(args[i - 1])),
    ]
    allow.push('--permission', ...files.map((p) => '--allow-fs-read=' + p))
  }
  return JSON.parse(
    execFileSync(process.execPath, [...allow, cli, ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '' },
      maxBuffer: 32 * 1024 * 1024,
      stdio: 'pipe',
    }),
  )
}
