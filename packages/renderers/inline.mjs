import { readFileSync } from 'node:fs'
import { buildSync } from 'esbuild'
import { fileURLToPath, URL } from 'node:url'

// 源码试验与发行包使用相同的浏览器入口。正式打包时把这里替换成常量，
// 因而离线查询端不读取样式、源码或 esbuild，也不需要额外部署静态目录。
export function reportAssets() {
  const js = buildSync({
    entryPoints: [fileURLToPath(new URL('./src/browser/main.ts', import.meta.url))],
    write: false,
    platform: 'browser',
    format: 'iife',
    bundle: true,
    minify: true,
    target: 'es2022',
    charset: 'utf8',
    legalComments: 'none',
  }).outputFiles[0].text
  const css = ['report.css', 'map/map.css']
    .map((file) => readFileSync(new URL('./src/browser/' + file, import.meta.url), 'utf8'))
    .join('\n')
  return { js, css }
}

export function inlineReport() {
  let data
  return {
    name: 'inline-report',
    setup(build) {
      build.onLoad({ filter: /[\\/]renderers[\\/]inline\.mjs$/ }, () => {
        data ??= JSON.stringify(reportAssets())
        return { contents: 'export const reportAssets = () => (' + data + ')', loader: 'js' }
      })
    },
  }
}
