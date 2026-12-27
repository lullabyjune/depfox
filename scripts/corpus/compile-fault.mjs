// Compile the real entrypoint twice. The private esbuild loader must see
// exactly one matching location even for the unmodified control build.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export async function compileFault({ file, before, after, entry, test }, dir, mutate = true) {
  let changed = false
  const banner =
    entry === 'producer' || !entry
      ? "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url)"
      : ''
  await build({
    entryPoints: [entry ? 'packages/cli/src/' + entry + '.ts' : test],
    banner: { js: banner },
    outfile: join(dir, entry ? entry + '.js' : 'unit.mjs'),
    platform: 'node',
    bundle: true,
    format: 'esm',
    target: 'node22',
    plugins: [
      {
        name: 'fault',
        setup(builder) {
          builder.onLoad({ filter: /\.ts$/ }, ({ path }) => {
            if (path !== resolve(file)) return
            const text = readFileSync(path, 'utf8')
            assert.equal(
              text.split(before).length,
              2,
              'Refresh the fault injection point in ' + file,
            )
            changed = true
            return { contents: mutate ? text.replace(before, after) : text, loader: 'ts' }
          })
        },
      },
    ],
  })
  assert(changed, 'Experiment did not load ' + file)
}
