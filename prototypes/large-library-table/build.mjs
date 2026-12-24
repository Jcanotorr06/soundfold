import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const { outputFiles, metafile } = await build({
  entryPoints: ['table.jsx'],
  bundle: true,
  write: false,
  minify: true,
  metafile: true,
  legalComments: 'eof',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})

const css = await readFile('table.css', 'utf8')
const js = outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const packages = new Set()
for (const input of Object.keys(metafile.inputs)) {
  const match = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)
  if (match) packages.add(match[1])
}
const notices = await Promise.all([...packages].sort().map(async name => {
  const path = name === '@react-native/normalize-colors'
    ? 'react-native-license.txt' // The npm tarball omits the upstream MIT license.
    : `node_modules/${name}/LICENSE`
  const license = await readFile(path, 'utf8')
  return `${name}\n${license.trim()}`
}))
const noticeHtml = notices.join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
await mkdir('dist', { recursive: true })
await writeFile('dist/index.html', `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Soundfold — Large library table prototype</title>
<style>${css}</style>
<script>if (window.self !== window.top) document.documentElement.classList.add("embedded")</script>
<div id="root"></div>
<script>${js}</script>
<template id="third-party-licenses"><pre>${noticeHtml}</pre></template>
</html>
`)
